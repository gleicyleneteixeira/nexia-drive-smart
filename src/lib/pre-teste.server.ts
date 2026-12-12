// Links do pré-teste com validade de 24h: o código carrega o vencimento e
// uma assinatura que só o servidor sabe fazer. Quem repassa o link repassa
// junto o prazo — depois de 24h, todas as cópias morrem. O link fixo antigo
// não funciona mais.
import { createHmac, timingSafeEqual } from "crypto";

export const PRE_TESTE_LINK_TTL_MS = 24 * 60 * 60 * 1000;
// Tolerância no envio do resultado: quem começou dentro do prazo não perde
// o resultado se terminar um pouco depois do vencimento.
export const PRE_TESTE_SUBMIT_GRACE_MS = 2 * 60 * 60 * 1000;

function secret(): string {
  const s = process.env.PRE_TESTE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("Segredo do pré-teste não configurado no servidor.");
  return s;
}

function sign(expiresAtUnix: number): string {
  return createHmac("sha256", secret())
    .update(`nexia-pre-teste:${expiresAtUnix}`)
    .digest("base64url")
    .slice(0, 22);
}

/** Gera um código novo, válido por 24h a partir de agora. */
export function mintPreTesteCodigo(now = Date.now()): { codigo: string; expiresAt: string } {
  const expiresAtUnix = Math.floor((now + PRE_TESTE_LINK_TTL_MS) / 1000);
  return {
    codigo: `${expiresAtUnix}.${sign(expiresAtUnix)}`,
    expiresAt: new Date(expiresAtUnix * 1000).toISOString(),
  };
}

export type PreTesteCodigoStatus = "valid" | "expired" | "invalid";

function parseAndVerify(codigo: string): number | null {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{22})$/.exec((codigo ?? "").trim());
  if (!m) return null;
  const expiresAtUnix = Number(m[1]);
  const a = Buffer.from(m[2]);
  const b = Buffer.from(sign(expiresAtUnix));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return expiresAtUnix;
}

/** Abertura da página: o link ainda vale? */
export function checkPreTesteCodigo(codigo: string, now = Date.now()): PreTesteCodigoStatus {
  const expiresAtUnix = parseAndVerify(codigo);
  if (expiresAtUnix === null) return "invalid";
  return now <= expiresAtUnix * 1000 ? "valid" : "expired";
}

/** Envio do resultado: assinatura certa e dentro do prazo + tolerância. */
export function preTesteCodigoAceito(codigo: string, now = Date.now()): boolean {
  const expiresAtUnix = parseAndVerify(codigo);
  if (expiresAtUnix === null) return false;
  return now <= expiresAtUnix * 1000 + PRE_TESTE_SUBMIT_GRACE_MS;
}
