// Follow-up inteligente de pagamento Pix pendente — ORQUESTRAÇÃO (servidor).
//
// Roda a partir do endpoint POST /api/pix/followup (protegido por segredo),
// chamado por um agendador externo a cada 10–15 min. Sem agendador, nada
// é enviado — este arquivo só define COMO rodar, não agenda nada sozinho.
//
// Fluxo por cobrança pendente (status ATIVA, criada há até 7 dias):
//   1. decide (lógica pura) se é hora de alguma tentativa;
//   2. confere o status REAL na Efí antes de mandar (não cobra quem pagou
//      há pouco e o webhook ainda não confirmou);
//   3. reserva a tentativa (unique txid+attempt — duas execuções do job ao
//      mesmo tempo nunca mandam duplicado);
//   4. envia pelo ViperConnect e grava o envio; se falhar, apaga a reserva
//      para a próxima execução tentar de novo (não queima a tentativa).
//
// Regras de parada: pagou, cancelou, 7 dias, 3 tentativas, ou o usuário
// gerou outra cobrança mais recente (a antiga está superada).
//
// ATENÇÃO — expiração do código: a cobrança Efí vale 1 hora. Por isso só a
// 1ª tentativa (20 min) leva o código copia-e-cola; a 2ª e a 3ª levam o link
// do checkout para gerar um novo código. Se a 1ª atrasar (ex.: caiu de
// madrugada e foi adiada para as 08h) e o código já expirou, ela também
// sai com o link. "Expirar" aqui NÃO para a régua — parar por expiração
// seria matar as tentativas 2 e 3, que existem justamente porque o código
// expirou. O que para a régua é cancelamento explícito ou fim da janela.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getPixChargeStatus, isEfiConfigured } from "@/lib/efi-pay.server";
import { sendWhatsAppSequence } from "@/lib/viperconnect";
import {
  PIX_FOLLOWUP_CONFIG,
  decideFollowUp,
  formatBrl,
  pickFollowupMessage,
  type FollowupAttemptLike,
  type FollowupProfileLike,
  type FollowupTxLike,
} from "./pix-followup.logic";

const BATCH_LIMIT = 200;

export function getFollowupSiteUrl(): string {
  const raw = (process.env.PUBLIC_SITE_URL || "https://nexia-drive-simulado.vercel.app").trim();
  return raw.replace(/\/$/, "");
}

// ── Acesso a dados (injetável — o teste usa um fake em memória) ──────────

export interface FollowupDb {
  listPendingTransactions(sinceIso: string, limit: number): Promise<FollowupTxLike[]>;
  getProfile(userId: string): Promise<FollowupProfileLike | null>;
  getLatestActiveTx(userId: string): Promise<{ txid: string } | null>;
  getAttempts(txid: string): Promise<FollowupAttemptLike[]>;
  /** Reserva a tentativa. false = outro job já reservou (não manda). */
  claimAttempt(txid: string, userId: string, attempt: number): Promise<boolean>;
  markAttemptSent(txid: string, attempt: number, sentAt: Date): Promise<void>;
  /** Apaga a reserva (envio falhou — a tentativa NÃO foi queimada). */
  deleteAttempt(txid: string, attempt: number): Promise<void>;
  markTxStatus(txid: string, status: string): Promise<void>;
  /** true = o usuário já recebeu follow-up de uma cobrança ainda ativa. */
  hasSentFollowupForActiveCharges(userId: string, sinceIso: string): Promise<boolean>;
}

export function createSupabaseFollowupDb(): FollowupDb {
  return {
    async listPendingTransactions(sinceIso, limit) {
      const { data, error } = await supabaseAdmin
        .from("pix_transactions")
        .select("txid, user_id, status, plan_type, amount, pix_copia_e_cola, created_at")
        .eq("status", "ATIVA")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: true })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []) as FollowupTxLike[];
    },
    async getProfile(userId) {
      const { data, error } = await supabaseAdmin
        .from("profiles")
        .select("phone, display_name, status")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? null) as FollowupProfileLike | null;
    },
    async getLatestActiveTx(userId) {
      const { data, error } = await supabaseAdmin
        .from("pix_transactions")
        .select("txid")
        .eq("user_id", userId)
        .eq("status", "ATIVA")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? null) as { txid: string } | null;
    },
    async getAttempts(txid) {
      const { data, error } = await supabaseAdmin
        .from("pix_followup_attempts")
        .select("attempt, status, sent_at")
        .eq("txid", txid)
        .order("attempt", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as FollowupAttemptLike[];
    },
    async claimAttempt(txid, userId, attempt) {
      const { error } = await supabaseAdmin.from("pix_followup_attempts").insert({
        txid,
        user_id: userId,
        attempt,
        status: "sending",
      });
      if (!error) return true;
      // 23505 = violação da unique (txid, attempt): outro job reservou.
      if ((error as { code?: string }).code === "23505") return false;
      throw new Error(error.message);
    },
    async markAttemptSent(txid, attempt, sentAt) {
      const { error } = await supabaseAdmin
        .from("pix_followup_attempts")
        .update({ status: "sent", sent_at: sentAt.toISOString() })
        .eq("txid", txid)
        .eq("attempt", attempt);
      if (error) throw new Error(error.message);
    },
    async deleteAttempt(txid, attempt) {
      const { error } = await supabaseAdmin
        .from("pix_followup_attempts")
        .delete()
        .eq("txid", txid)
        .eq("attempt", attempt);
      if (error) throw new Error(error.message);
    },
    async markTxStatus(txid, status) {
      const { error } = await supabaseAdmin
        .from("pix_transactions")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("txid", txid);
      if (error) throw new Error(error.message);
    },
    async hasSentFollowupForActiveCharges(userId, sinceIso) {
      const { data: txs, error: txErr } = await supabaseAdmin
        .from("pix_transactions")
        .select("txid")
        .eq("user_id", userId)
        .eq("status", "ATIVA")
        .gte("created_at", sinceIso);
      if (txErr) throw new Error(txErr.message);
      const txids = (txs ?? []).map((t) => t.txid);
      if (txids.length === 0) return false;
      const { data, error } = await supabaseAdmin
        .from("pix_followup_attempts")
        .select("id")
        .in("txid", txids)
        .eq("status", "sent")
        .limit(1);
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
}

// ── Envio e conferência Efí (injetáveis) ──────────────────────────────────

export type FollowupSender = (
  to: string,
  body: string,
  name: string,
  vars: Record<string, string>,
) => Promise<{ ok: boolean; error?: string }>;

async function defaultSender(
  to: string,
  body: string,
  name: string,
  vars: Record<string, string>,
): Promise<{ ok: boolean; error?: string }> {
  const res = await sendWhatsAppSequence({ to, body, name, vars, delaySec: 3 });
  return { ok: res.ok, error: res.error };
}

/**
 * Status real na Efí. null = sem informação (Efí não configurada ou
 * cobrança de teste) — nesses casos vale o status do banco.
 */
export type FollowupEfiCheck = (txid: string) => Promise<string | null>;

async function defaultEfiCheck(txid: string): Promise<string | null> {
  if (!isEfiConfigured()) return null;
  if (txid.startsWith("sim_") || txid.startsWith("mock_")) return null;
  try {
    return await getPixChargeStatus(txid);
  } catch (err) {
    console.warn(`Follow-up: falha ao consultar Efí para ${txid}:`, (err as Error).message);
    return null; // sem informação — não bloqueia o envio por falha de rede
  }
}

export interface FollowupDeps {
  db?: FollowupDb;
  sender?: FollowupSender;
  efiCheck?: FollowupEfiCheck;
  now?: Date;
}

export interface FollowupRunSummary {
  checked: number;
  sent: Array<{ txid: string; user_id: string; attempt: number; withCode: boolean }>;
  skipped: Array<{ txid: string; reason: string }>;
  stopped: Array<{ txid: string; reason: string }>;
  failed: Array<{ txid: string; attempt: number; error: string }>;
  errors: string[];
}

function isPaidRemote(status: string): boolean {
  const s = status.toUpperCase();
  return s === "CONCLUIDA" || s === "PAID" || s === "REALIZADO";
}

function isCancelledRemote(status: string): boolean {
  const s = status.toUpperCase();
  return (
    s === "REMOVIDA_PELO_USUARIO_RECEBEDOR" ||
    s === "RECUSADO" ||
    s === "REFUSED" ||
    s.includes("CANCEL")
  );
}

/** Expirou por tempo (Efí removeu) — NÃO para a régua, só tira o código. */
function isTimeExpiredRemote(status: string): boolean {
  const s = status.toUpperCase();
  return s === "REMOVIDA_PELO_PSP" || s.includes("EXPIR");
}

export async function runPixFollowup(deps: FollowupDeps = {}): Promise<FollowupRunSummary> {
  const db = deps.db ?? createSupabaseFollowupDb();
  const sender = deps.sender ?? defaultSender;
  const efiCheck = deps.efiCheck ?? defaultEfiCheck;
  const now = deps.now ?? new Date();
  const summary: FollowupRunSummary = {
    checked: 0,
    sent: [],
    skipped: [],
    stopped: [],
    failed: [],
    errors: [],
  };

  const sinceIso = new Date(
    now.getTime() - PIX_FOLLOWUP_CONFIG.windowDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  let txs: FollowupTxLike[];
  try {
    txs = await db.listPendingTransactions(sinceIso, BATCH_LIMIT);
  } catch (err) {
    summary.errors.push(`listar pendentes: ${(err as Error).message}`);
    return summary;
  }
  summary.checked = txs.length;

  for (const tx of txs) {
    try {
      const profile = await db.getProfile(tx.user_id);
      if (!profile) {
        summary.skipped.push({ txid: tx.txid, reason: "no-profile" });
        continue;
      }
      const latest = await db.getLatestActiveTx(tx.user_id);
      const hasNewerCharge = !!latest && latest.txid !== tx.txid;
      const attempts = await db.getAttempts(tx.txid);

      const decision = decideFollowUp({ tx, profile, attempts, hasNewerCharge, now });
      if (decision.action === "stop") {
        summary.stopped.push({ txid: tx.txid, reason: decision.reason });
        continue;
      }
      if (decision.action === "skip") {
        summary.skipped.push({ txid: tx.txid, reason: decision.reason });
        continue;
      }

      // Conferência na Efí antes de mandar (não cobra quem pagou agora há pouco).
      const remote = await efiCheck(tx.txid);
      if (remote && isPaidRemote(remote)) {
        await db.markTxStatus(tx.txid, "CONCLUIDA");
        summary.stopped.push({ txid: tx.txid, reason: "paid-by-efi" });
        continue;
      }
      if (remote && isCancelledRemote(remote)) {
        await db.markTxStatus(tx.txid, remote);
        summary.stopped.push({ txid: tx.txid, reason: "cancelled-by-efi" });
        continue;
      }
      // Expirada por tempo ou status desconhecido: segue (sem código).
      const codeExpiredRemote = remote ? isTimeExpiredRemote(remote) : false;

      // Reserva idempotente: se outro job já reservou, não manda.
      const claimed = await db.claimAttempt(tx.txid, tx.user_id, decision.attempt);
      if (!claimed) {
        summary.skipped.push({ txid: tx.txid, reason: "duplicate" });
        continue;
      }

      const includeCode = decision.includeCode && !codeExpiredRemote && !!tx.pix_copia_e_cola;
      const template = pickFollowupMessage(decision.attempt, includeCode);
      const siteUrl = getFollowupSiteUrl();
      const vars: Record<string, string> = {
        codigo: tx.pix_copia_e_cola ?? "",
        link: `${siteUrl}/checkout`,
        valor: formatBrl(tx.amount),
      };
      const res = await sender(
        profile.phone ?? "",
        template,
        profile.display_name || "aluno(a)",
        vars,
      );
      if (!res.ok) {
        await db.deleteAttempt(tx.txid, decision.attempt);
        summary.failed.push({
          txid: tx.txid,
          attempt: decision.attempt,
          error: res.error ?? "falha no envio",
        });
        continue;
      }
      await db.markAttemptSent(tx.txid, decision.attempt, now);
      summary.sent.push({
        txid: tx.txid,
        user_id: tx.user_id,
        attempt: decision.attempt,
        withCode: includeCode,
      });
    } catch (err) {
      summary.errors.push(`${tx.txid}: ${(err as Error).message}`);
    }
  }
  return summary;
}

/**
 * true = o usuário já recebeu follow-up de uma cobrança ainda ativa e
 * dentro da janela. Usado para a régua antiga de "abandoned" não duplicar
 * a mensagem. Nunca lança para o chamador decidir: em erro, devolve false
 * (fluxo antigo segue — a tabela pode ainda não existir).
 */
export async function hasPixFollowupForUser(userId: string): Promise<boolean> {
  try {
    const db = createSupabaseFollowupDb();
    const sinceIso = new Date(
      Date.now() - PIX_FOLLOWUP_CONFIG.windowDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    return await db.hasSentFollowupForActiveCharges(userId, sinceIso);
  } catch {
    return false;
  }
}
