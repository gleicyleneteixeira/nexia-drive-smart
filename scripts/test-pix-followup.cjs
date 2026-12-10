// Teste de lógica do follow-up de Pix pendente — dados falsos, sem rede/banco.
// Roda com: TZ=America/Sao_Paulo node scripts/test-pix-followup.cjs
// Cobre: cadência 20 min / +6h / +2d, janela 7 dias, parar ao pagar/expirar,
// não duplicar, não mandar de madrugada, código Pix só na 1ª tentativa.
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const STUBS = "/tmp/stubs-followup";
fs.mkdirSync(STUBS, { recursive: true });
fs.writeFileSync(
  path.join(STUBS, "supabase-client-server.js"),
  "export const supabaseAdmin = {};\n",
);
fs.writeFileSync(
  path.join(STUBS, "efi-pay.js"),
  'export const getPixChargeStatus = async () => "ATIVA";\nexport const isEfiConfigured = () => true;\n',
);
fs.writeFileSync(
  path.join(STUBS, "viperconnect.js"),
  "export const sendWhatsAppSequence = async () => ({ ok: true, sent: true, parts: 1 });\n",
);

function bundle(entry, out, extraArgs = "") {
  execSync(
    `npx esbuild ${entry} --bundle --platform=node --format=cjs --outfile=${out} --log-level=error ` +
      `--alias:@/integrations/supabase/client.server=${STUBS}/supabase-client-server.js ` +
      `--alias:@/lib/efi-pay.server=${STUBS}/efi-pay.js ` +
      `--alias:@/lib/viperconnect=${STUBS}/viperconnect.js ${extraArgs}`,
    { cwd: ROOT, stdio: "pipe" },
  );
  return require(out);
}

const logic = bundle("src/lib/pix-followup.logic.ts", "/tmp/followup-logic.cjs");
const server = bundle("src/lib/pix-followup.server.ts", "/tmp/followup-server.cjs");

let pass = 0;
let fail = 0;
function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`  OK  ${name}`);
  } else {
    fail++;
    console.log(`  FALHOU  ${name} ${extra}`);
  }
}
const D = (iso) => new Date(iso);
const TX = (over = {}) => ({
  txid: "tx1",
  user_id: "u1",
  status: "ATIVA",
  plan_type: "1_month",
  amount: 29.9,
  pix_copia_e_cola: "00020126580014BR.GOV.BCB.PIX0136fake-codigo-pix",
  created_at: "2026-12-10T10:00:00-03:00",
  ...over,
});
const PROF = (over = {}) => ({ phone: "5531999990000", display_name: "MARIA SILVA", status: "pendente_pagamento", ...over });
const decide = (over) =>
  logic.decideFollowUp({
    tx: TX(),
    profile: PROF(),
    attempts: [],
    hasNewerCharge: false,
    now: D("2026-12-10T10:20:00-03:00"),
    ...over,
  });

console.log("— decisão: cadência —");
check("19 min: ainda não", decide({ now: D("2026-12-10T10:19:00-03:00") }).action === "skip");
check(
  "20 min: manda tentativa 1 com código",
  (() => {
    const r = decide({ now: D("2026-12-10T10:20:00-03:00") });
    return r.action === "send" && r.attempt === 1 && r.includeCode === true;
  })(),
);
check(
  "54 min: tentativa 1 ainda com código",
  decide({ now: D("2026-12-10T10:54:00-03:00") }).includeCode === true,
);
check(
  "56 min: tentativa 1 sem código (expirou)",
  (() => {
    const r = decide({ now: D("2026-12-10T10:56:00-03:00") });
    return r.action === "send" && r.includeCode === false;
  })(),
);
check(
  "6h depois da 1ª: manda tentativa 2 sem código",
  (() => {
    const r = decide({
      now: D("2026-12-10T16:20:00-03:00"),
      attempts: [{ attempt: 1, status: "sent", sent_at: "2026-12-10T10:20:00-03:00" }],
    });
    return r.action === "send" && r.attempt === 2 && r.includeCode === false;
  })(),
);
check(
  "5h59 depois da 1ª: ainda não",
  decide({
    now: D("2026-12-10T16:19:00-03:00"),
    attempts: [{ attempt: 1, status: "sent", sent_at: "2026-12-10T10:20:00-03:00" }],
  }).action === "skip",
);
check(
  "2 dias depois da 2ª: manda tentativa 3",
  (() => {
    const r = decide({
      now: D("2026-12-12T16:20:00-03:00"),
      attempts: [
        { attempt: 1, status: "sent", sent_at: "2026-12-10T10:20:00-03:00" },
        { attempt: 2, status: "sent", sent_at: "2026-12-10T16:20:00-03:00" },
      ],
    });
    return r.action === "send" && r.attempt === 3;
  })(),
);
check(
  "2 dias - 1 min depois da 2ª: ainda não",
  decide({
    now: D("2026-12-12T16:19:00-03:00"),
    attempts: [
      { attempt: 1, status: "sent", sent_at: "2026-12-10T10:20:00-03:00" },
      { attempt: 2, status: "sent", sent_at: "2026-12-10T16:20:00-03:00" },
    ],
  }).action === "skip",
);

console.log("— decisão: paradas —");
check("3 tentativas feitas: para", decide({ attempts: [1, 2, 3].map((a) => ({ attempt: a, status: "sent", sent_at: "2026-12-10T10:20:00-03:00" })) }).action === "stop");
check("transação CONCLUIDA: para", decide({ tx: TX({ status: "CONCLUIDA" }) }).action === "stop");
check("perfil ativo: para", decide({ profile: PROF({ status: "ativo" }) }).action === "stop");
check("transação RECUSADO: para", decide({ tx: TX({ status: "RECUSADO" }) }).action === "stop");
check(
  "criada há 7 dias + 1 min: para (janela)",
  decide({ tx: TX({ created_at: "2026-12-03T10:19:00-03:00" }), now: D("2026-12-10T10:20:00-03:00") }).action === "stop",
);
check(
  "criada há 6d23h: ainda vale",
  decide({ tx: TX({ created_at: "2026-12-03T10:21:00-03:00" }), now: D("2026-12-10T10:20:00-03:00") }).action === "send",
);
check("outra cobrança mais recente: pula", decide({ hasNewerCharge: true }).reason === "superseded");
check("sem telefone: pula sem gastar tentativa", decide({ profile: PROF({ phone: "" }) }).reason === "no-phone");

console.log("— madrugada (Brasília) —");
check("22h é quieto", logic.isQuietHour(D("2026-12-10T22:00:00-03:00")) === true);
check("03h é quieto", logic.isQuietHour(D("2026-12-10T03:00:00-03:00")) === true);
check("07:59 é quieto", logic.isQuietHour(D("2026-12-10T07:59:00-03:00")) === true);
check("08:00 não é quieto", logic.isQuietHour(D("2026-12-10T08:00:00-03:00")) === false);
check("19:59 não é quieto", logic.isQuietHour(D("2026-12-10T19:59:00-03:00")) === false);
check("20:00 é quieto", logic.isQuietHour(D("2026-12-10T20:00:00-03:00")) === true);
check(
  "vencimento 22:00 adia p/ 08:00 do dia seguinte",
  logic.nextSendableTime(D("2026-12-10T22:00:00-03:00")).toISOString() === "2026-12-11T11:00:00.000Z",
);
check(
  "vencimento 03:00 adia p/ 08:00 do mesmo dia",
  logic.nextSendableTime(D("2026-12-10T03:00:00-03:00")).toISOString() === "2026-12-10T11:00:00.000Z",
);
check(
  "vencimento 10:00 não mexe",
  logic.nextSendableTime(D("2026-12-10T10:00:00-03:00")).toISOString() === "2026-12-10T13:00:00.000Z",
);
check(
  "1ª tentativa devida 20:10 (criada 19:50) adia p/ 08:00 seguinte",
  (() => {
    const r = decide({
      tx: TX({ created_at: "2026-12-10T19:50:00-03:00" }),
      now: D("2026-12-10T20:30:00-03:00"),
    });
    return r.action === "skip" && r.reason === "deferred-quiet";
  })(),
);

console.log("— mensagens —");
check("texto 1 tem código e valor", logic.FOLLOWUP_MESSAGES.attempt1_code.includes("{codigo}") && logic.FOLLOWUP_MESSAGES.attempt1_code.includes("{valor}"));
check("texto 2 tem link, sem código", logic.FOLLOWUP_MESSAGES.attempt2.includes("{link}") && !logic.FOLLOWUP_MESSAGES.attempt2.includes("{codigo}"));
check("texto 3 é o último lembrete", logic.FOLLOWUP_MESSAGES.attempt3.includes("Último lembrete"));
check("texto 3 avisa que não volta a incomodar", logic.FOLLOWUP_MESSAGES.attempt3.includes("não vamos mais te incomodar"));

// ── Simulação do job com banco/envio falsos ─────────────────────────────
console.log("— job (simulação com fakes) —");

class FakeDb {
  constructor() {
    this.txs = [];
    this.profiles = new Map();
    this.attempts = [];
  }
  async listPendingTransactions(sinceIso, limit) {
    return this.txs
      .filter((t) => t.status === "ATIVA" && t.created_at >= sinceIso)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(0, limit);
  }
  async getProfile(userId) {
    return this.profiles.get(userId) ?? null;
  }
  async getLatestActiveTx(userId) {
    const list = this.txs
      .filter((t) => t.user_id === userId && t.status === "ATIVA")
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return list.length ? { txid: list[0].txid } : null;
  }
  async getAttempts(txid) {
    return this.attempts.filter((a) => a.txid === txid).map((a) => ({ ...a }));
  }
  async claimAttempt(txid, userId, attempt) {
    if (this.attempts.some((a) => a.txid === txid && a.attempt === attempt)) return false;
    this.attempts.push({ txid, user_id: userId, attempt, status: "sending", sent_at: null });
    return true;
  }
  async markAttemptSent(txid, attempt, sentAt) {
    const row = this.attempts.find((a) => a.txid === txid && a.attempt === attempt);
    if (row) {
      row.status = "sent";
      row.sent_at = sentAt.toISOString();
    }
  }
  async deleteAttempt(txid, attempt) {
    this.attempts = this.attempts.filter((a) => !(a.txid === txid && a.attempt === attempt));
  }
  async markTxStatus(txid, status) {
    const tx = this.txs.find((t) => t.txid === txid);
    if (tx) tx.status = status;
  }
  async hasSentFollowupForActiveCharges(userId, sinceIso) {
    const txids = this.txs
      .filter((t) => t.user_id === userId && t.status === "ATIVA" && t.created_at >= sinceIso)
      .map((t) => t.txid);
    return this.attempts.some((a) => txids.includes(a.txid) && a.status === "sent");
  }
}

function makeEnv() {
  const db = new FakeDb();
  const sends = [];
  let failNext = 0;
  const sender = async (to, body, name, vars) => {
    if (failNext > 0) {
      failNext--;
      return { ok: false, error: "falha simulada" };
    }
    sends.push({ to, body, name, vars });
    return { ok: true };
  };
  let efi = {};
  const efiCheck = async (txid) => efi[txid] ?? "ATIVA";
  return {
    db,
    sends,
    sender,
    efiCheck,
    setEfi: (m) => {
      efi = m;
    },
    failNext: (n) => {
      failNext = n;
    },
    run: (now) => server.runPixFollowup({ db, sender, efiCheck, now: D(now) }),
  };
}

const txA = TX({ txid: "txA", user_id: "u1" });

async function main() {
  // R1: caminho feliz — 3 tentativas, sem duplicar em re-execução.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    let s = await env.run("2026-12-10T10:19:00-03:00");
    check("R1 10:19 nada enviado", env.sends.length === 0 && s.sent.length === 0);
    s = await env.run("2026-12-10T10:20:00-03:00");
    check("R1 10:20 tentativa 1 enviada", s.sent.length === 1 && s.sent[0].attempt === 1 && s.sent[0].withCode === true);
    check("R1 texto 1 contém o código", env.sends[0].vars.codigo.includes("fake-codigo-pix"));
    s = await env.run("2026-12-10T10:20:00-03:00");
    check("R1 re-execução no mesmo instante não duplica", env.sends.length === 1);
    s = await env.run("2026-12-10T16:20:00-03:00");
    check("R1 16:20 tentativa 2 enviada (link)", s.sent.length === 1 && s.sent[0].attempt === 2 && s.sent[0].withCode === false);
    check("R1 texto 2 tem link do checkout", env.sends[1].vars.link.endsWith("/checkout"));
    s = await env.run("2026-12-12T16:20:00-03:00");
    check("R1 2 dias depois tentativa 3 enviada", s.sent.length === 1 && s.sent[0].attempt === 3);
    s = await env.run("2026-12-12T16:21:00-03:00");
    check("R1 depois das 3, nada mais", env.sends.length === 3 && s.sent.length === 0);
    // Concorrência: duas execuções ao mesmo tempo no horário da tentativa 1 de outro tx.
    const env2 = makeEnv();
    env2.db.txs.push(TX({ txid: "txB", user_id: "u2" }));
    env2.db.profiles.set("u2", PROF());
    const [r1, r2] = await Promise.all([env2.run("2026-12-10T10:20:00-03:00"), env2.run("2026-12-10T10:20:00-03:00")]);
    check("R1 duas execuções simultâneas mandam 1x só", env2.sends.length === 1 && r1.sent.length + r2.sent.length === 1);
  }

  // R2: pagou depois da 1ª — para.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    await env.run("2026-12-10T10:20:00-03:00");
    env.db.txs[0].status = "CONCLUIDA";
    env.db.profiles.set("u1", PROF({ status: "ativo" }));
    const s = await env.run("2026-12-10T16:20:00-03:00");
    check("R2 pagou: tentativa 2 não sai", env.sends.length === 1 && s.sent.length === 0);
  }

  // R3: criada 19:50 — 1ª adiada p/ 08:00, sem código (link); 2ª às 14:00.
  {
    const env = makeEnv();
    env.db.txs.push(TX({ txid: "txC", user_id: "u1", created_at: "2026-12-10T19:50:00-03:00" }));
    env.db.profiles.set("u1", PROF());
    let s = await env.run("2026-12-10T20:30:00-03:00");
    check("R3 20:30 nada (madrugada)", env.sends.length === 0);
    s = await env.run("2026-12-11T08:00:00-03:00");
    check("R3 08:00 seguinte tentativa 1 sem código", s.sent.length === 1 && s.sent[0].withCode === false);
    s = await env.run("2026-12-11T14:00:00-03:00");
    check("R3 14:00 tentativa 2", s.sent.length === 1 && s.sent[0].attempt === 2);
  }

  // R4: nova cobrança supera a antiga (a nova só existe a partir das 12:00).
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    await env.run("2026-12-10T10:20:00-03:00");
    env.db.txs.push(TX({ txid: "txD", user_id: "u1", created_at: "2026-12-10T12:00:00-03:00" }));
    const s = await env.run("2026-12-10T12:20:00-03:00");
    check("R4 cobrança antiga superada; nova recebe tentativa 1", env.sends.length === 2 && s.sent.length === 1 && s.sent[0].txid === "txD");
    const s2 = await env.run("2026-12-10T16:20:00-03:00");
    check("R4 antiga não recebe tentativa 2", env.sends.length === 2 && s2.sent.length === 0);
  }

  // R5: envio falha 1x — tenta de novo sem queimar a tentativa.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    env.failNext(1);
    let s = await env.run("2026-12-10T10:20:00-03:00");
    check("R5 falha: nada enviado, tentativa não queimada", env.sends.length === 0 && s.failed.length === 1);
    s = await env.run("2026-12-10T10:21:00-03:00");
    check("R5 próxima execução reenvia a mesma tentativa 1", env.sends.length === 1 && s.sent.length === 1 && s.sent[0].attempt === 1);
  }

  // R6: criada há 6 dias — 1ª e 2ª cabem na janela, 3ª não.
  {
    const env = makeEnv();
    env.db.txs.push(TX({ txid: "txE", user_id: "u1", created_at: "2026-12-04T10:00:00-03:00" }));
    env.db.profiles.set("u1", PROF());
    let s = await env.run("2026-12-10T10:00:00-03:00");
    check("R6 6 dias: tentativa 1 sai", s.sent.length === 1 && s.sent[0].attempt === 1);
    s = await env.run("2026-12-10T16:00:00-03:00");
    check("R6 tentativa 2 sai (ainda dentro dos 7 dias)", s.sent.length === 1 && s.sent[0].attempt === 2);
    s = await env.run("2026-12-12T16:00:00-03:00");
    check("R6 tentativa 3 não sai (passou dos 7 dias)", env.sends.length === 2 && s.sent.length === 0);
  }

  // R7: sem telefone — nada enviado.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF({ phone: "" }));
    const s = await env.run("2026-12-10T10:20:00-03:00");
    check("R7 sem telefone: nada enviado", env.sends.length === 0 && s.sent.length === 0);
  }

  // R8: Efí diz que pagou antes da 1ª — não manda, marca CONCLUIDA.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    env.setEfi({ txA: "CONCLUIDA" });
    const s = await env.run("2026-12-10T10:20:00-03:00");
    check("R8 Efí pagou: não manda e marca a transação", env.sends.length === 0 && env.db.txs[0].status === "CONCLUIDA");
  }

  // R9: Efí diz que o usuário cancelou — para, sem mandar.
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    env.setEfi({ txA: "REMOVIDA_PELO_USUARIO_RECEBEDOR" });
    const s = await env.run("2026-12-10T10:20:00-03:00");
    check("R9 Efí cancelado: não manda", env.sends.length === 0 && s.stopped.length === 1);
  }

  // R10: Efí diz que expirou por tempo — segue com link (não para a régua).
  {
    const env = makeEnv();
    env.db.txs.push({ ...txA });
    env.db.profiles.set("u1", PROF());
    env.setEfi({ txA: "REMOVIDA_PELO_PSP" });
    const s = await env.run("2026-12-10T10:20:00-03:00");
    check("R10 Efí expirado por tempo: manda tentativa 1 com link", s.sent.length === 1 && s.sent[0].withCode === false);
  }

  console.log(`\n${pass} OK, ${fail} FALHARAM`);
  process.exit(fail ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
