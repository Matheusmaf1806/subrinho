-- Retomada segura da resposta no Direct: texto enviado, tentativas e as etapas já iniciadas.
ALTER TABLE "wa_ig_comments" ADD COLUMN IF NOT EXISTS "dm_text" text;--> statement-breakpoint
ALTER TABLE "wa_ig_comments" ADD COLUMN IF NOT EXISTS "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_ig_comments" ADD COLUMN IF NOT EXISTS "steps_started" boolean DEFAULT false NOT NULL;
