-- WhatsApp: origem dos leads (link de captação ou anúncio da Meta) e links de captação com QR code.
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "origin_kind" text;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "origin_name" text;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "origin_ref" text;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD COLUMN IF NOT EXISTS "origin_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_contacts_origin_idx" ON "wa_contacts" ("affiliate_id", "origin_kind", "origin_ref");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_entry_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id" uuid NOT NULL REFERENCES "affiliates"("id") ON DELETE cascade,
  "account_id" uuid REFERENCES "wa_accounts"("id") ON DELETE set null,
  "name" text NOT NULL,
  "code" text NOT NULL,
  "message" text NOT NULL,
  "tag_id" uuid REFERENCES "wa_tags"("id") ON DELETE set null,
  "stage_id" uuid REFERENCES "wa_stages"("id") ON DELETE set null,
  "clicks" integer DEFAULT 0 NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_entry_links_code_uq" ON "wa_entry_links" ("code");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_entry_links_name_uq" ON "wa_entry_links" ("affiliate_id", lower("name"));
