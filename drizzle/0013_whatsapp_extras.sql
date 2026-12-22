-- WhatsApp: agente de IA, pesquisa de satisfação (CSAT), chamadas de voz, coexistência com o app do celular,
-- notificações push do app instalável (PWA) e permissão de chamada por contato.
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_name" text DEFAULT 'Assistente virtual' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_instructions" text;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_knowledge" text;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_mode" text DEFAULT 'ALWAYS' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_handoff_keywords" text DEFAULT 'atendente, humano, falar com alguém, falar com uma pessoa, consultor' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_max_replies" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "ai_handoff_team_id" uuid;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "csat_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "csat_question" text DEFAULT 'Como você avalia o nosso atendimento?' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "csat_ask_comment" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "csat_thanks" text DEFAULT 'Obrigado pela avaliação! Ela ajuda muito a nossa equipe.' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "calling_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "call_icon_visible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "calling_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "coexistence" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "history_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "history_progress" integer;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN IF NOT EXISTS "ai_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN IF NOT EXISTS "ai_replies" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN IF NOT EXISTS "ai_pending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN IF NOT EXISTS "csat_cycle_id" uuid;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN IF NOT EXISTS "csat_stage" text;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD COLUMN IF NOT EXISTS "csat_score" integer;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD COLUMN IF NOT EXISTS "csat_comment" text;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD COLUMN IF NOT EXISTS "csat_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD COLUMN IF NOT EXISTS "ai_handled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD COLUMN IF NOT EXISTS "handoff_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "call_permission_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "call_permission_asked_at" timestamp with time zone;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"wa_call_id" text,
	"direction" text NOT NULL,
	"status" text DEFAULT 'RINGING' NOT NULL,
	"offer_sdp" text,
	"answer_sdp" text,
	"agent_id" uuid,
	"answered_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration" integer,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_calls_account_fk" FOREIGN KEY ("account_id") REFERENCES "wa_accounts"("id") ON DELETE cascade,
	CONSTRAINT "wa_calls_conversation_fk" FOREIGN KEY ("conversation_id") REFERENCES "wa_conversations"("id") ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_calls_wa_uq" ON "wa_calls" ("wa_call_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_calls_affiliate_idx" ON "wa_calls" ("affiliate_id","created_at");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_push_subs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_ok_at" timestamp with time zone,
	CONSTRAINT "wa_push_subs_user_fk" FOREIGN KEY ("user_id") REFERENCES "affiliate_users"("id") ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_push_subs_endpoint_uq" ON "wa_push_subs" ("endpoint");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_push_subs_user_idx" ON "wa_push_subs" ("user_id");
