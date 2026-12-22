-- WhatsApp: índices para os caminhos quentes (limite por minuto, respostas a disparos, mídia pendente,
-- adiamentos e fechamento automático, trava de envios por execução de automação).
CREATE INDEX IF NOT EXISTS "wa_messages_account_idx" ON "wa_messages" ("account_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_messages_contact_idx" ON "wa_messages" ("contact_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_messages_run_idx" ON "wa_messages" ("automation_run_id") WHERE "automation_run_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_messages_media_pending_idx" ON "wa_messages" ("created_at") WHERE ("media"->>'state') = 'PENDING';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_broadcast_recipients_contact_idx" ON "wa_broadcast_recipients" ("contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_conversations_snoozed_idx" ON "wa_conversations" ("snoozed_until") WHERE "status" = 'SNOOZED';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_conversations_open_outbound_idx" ON "wa_conversations" ("last_outbound_at") WHERE "status" = 'OPEN';
