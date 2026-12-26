-- Direct do Instagram na caixa de entrada: o Instagram ligado a uma página conectada vira mais um canal.
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "channel" text DEFAULT 'WHATSAPP' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD COLUMN IF NOT EXISTS "lead_page_id" uuid REFERENCES "wa_lead_pages"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "wa_lead_pages" ADD COLUMN IF NOT EXISTS "ig_user_id" text;--> statement-breakpoint
ALTER TABLE "wa_lead_pages" ADD COLUMN IF NOT EXISTS "ig_username" text;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "ig_username" text;
