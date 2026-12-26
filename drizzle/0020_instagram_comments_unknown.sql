-- Resposta no Direct sem retorno da Meta (tempo esgotado): pode ter sido entregue, então a vez não passa para outro comentário da mesma pessoa.
ALTER TABLE "wa_ig_comments" ADD COLUMN IF NOT EXISTS "delivery_unknown" boolean DEFAULT false NOT NULL;
