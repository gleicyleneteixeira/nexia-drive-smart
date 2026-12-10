-- Follow-up de pagamento Pix pendente (3 tentativas: 20 min, +6h, +2 dias;
-- janela de 7 dias; só 08h–20h). Uma linha por tentativa ENVIADA (ou
-- reservada no momento do envio). A unique (txid, attempt) é a trava de
-- idempotência: duas execuções do job ao mesmo tempo nunca mandam a mesma
-- tentativa duas vezes — a segunda reserva falha com 23505 e desiste.
-- Falha de envio apaga a reserva (a tentativa não é queimada).
CREATE TABLE IF NOT EXISTS public.pix_followup_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  txid text NOT NULL,
  user_id uuid NOT NULL,
  attempt smallint NOT NULL CHECK (attempt BETWEEN 1 AND 3),
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  sent_at timestamptz,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pix_followup_attempts_unique UNIQUE (txid, attempt)
);

CREATE INDEX IF NOT EXISTS pix_followup_attempts_user_idx
  ON public.pix_followup_attempts (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS pix_followup_attempts_txid_idx
  ON public.pix_followup_attempts (txid, attempt);

COMMENT ON TABLE public.pix_followup_attempts IS
  'Tentativas de follow-up por WhatsApp para cobranças Pix pendentes (máx. 3 por cobrança).';

ALTER TABLE public.pix_followup_attempts ENABLE ROW LEVEL SECURITY;

-- Só o service_role (servidor) lê/escreve. Nenhum acesso direto do cliente.
GRANT ALL ON public.pix_followup_attempts TO service_role;
