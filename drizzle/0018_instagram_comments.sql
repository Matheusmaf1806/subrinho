-- Comentário no Instagram vira mensagem no Direct: cada comentário recebido fica registrado (resposta única, números por automação).
CREATE TABLE IF NOT EXISTS "wa_ig_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL REFERENCES "affiliates"("id") ON DELETE cascade,
	"account_id" uuid NOT NULL REFERENCES "wa_accounts"("id") ON DELETE cascade,
	"automation_id" uuid REFERENCES "wa_automations"("id") ON DELETE set null,
	"contact_id" uuid REFERENCES "wa_contacts"("id") ON DELETE set null,
	"comment_id" text NOT NULL,
	"media_id" text,
	"from_ig_id" text,
	"username" text,
	"text" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"detail" text,
	"dm_message_id" text,
	"reply_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_ig_comments_uq" ON "wa_ig_comments" ("account_id","comment_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_ig_comments_automation_idx" ON "wa_ig_comments" ("automation_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_ig_comments_person_idx" ON "wa_ig_comments" ("account_id","from_ig_id");
