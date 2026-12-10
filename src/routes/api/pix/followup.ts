import { createFileRoute } from "@tanstack/react-router";
import { runPixFollowup } from "@/lib/pix-followup.server";

// Follow-up de pagamento Pix pendente — endpoint do agendador.
//
// POST /api/pix/followup → roda uma passada da régua (20 min / +6h / +2d,
// no máximo 3 tentativas por cobrança, só 08h–20h, janela de 7 dias).
// GET  /api/pix/followup → saúde do endpoint (sem dados, sem segredo).
//
// Autenticação: o agendador manda o segredo no header Authorization
// (Bearer) ou x-followup-secret. O segredo vive em FOLLOWUP_CRON_SECRET
// (ou CRON_SECRET, o que o Vercel Cron já usa). Sem segredo configurado,
// o endpoint recusa tudo (fail closed) — o job não roda "aberto".
//
// Agendamento (não existe cron no repo hoje — ver relatório):
//   • Vercel Cron (plano Pro): vercel.json com "crons" apontando para cá;
//   • ou um agendador externo gratuito (ex.: cron-job.org) chamando o POST
//     a cada 10–15 min com o segredo. O job é idempotente: rodar 2x não
//     manda duplicado (reserva por unique txid+attempt).

function isAuthorized(request: Request): boolean {
  const secret = (process.env.FOLLOWUP_CRON_SECRET || process.env.CRON_SECRET || "").trim();
  if (!secret) return false;
  const auth = (request.headers.get("authorization") || "").trim();
  const header = (request.headers.get("x-followup-secret") || "").trim();
  return auth === `Bearer ${secret}` || header === secret;
}

export const Route = createFileRoute("/api/pix/followup")({
  server: {
    handlers: {
      GET: async () => {
        return new Response(JSON.stringify({ ok: true, service: "pix-followup" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
      POST: async ({ request }) => {
        if (!isAuthorized(request)) {
          return new Response(JSON.stringify({ error: "Unauthorized." }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }
        try {
          const summary = await runPixFollowup();
          return new Response(JSON.stringify({ ok: true, ...summary }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (err) {
          console.error("Erro no job de follow-up Pix:", err);
          return new Response(
            JSON.stringify({
              error: err instanceof Error ? err.message : "Internal Server Error",
            }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }
      },
    },
  },
});
