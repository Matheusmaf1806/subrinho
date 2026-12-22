-- WhatsApp: formulários de cadastro da Meta (Instagram e Facebook) entrando direto no CRM.
CREATE TABLE IF NOT EXISTS "wa_lead_pages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id" uuid NOT NULL REFERENCES "affiliates"("id") ON DELETE cascade,
  "page_id" text NOT NULL,
  "page_name" text NOT NULL,
  "app_id" text NOT NULL,
  "app_name" text,
  "graph_version" text NOT NULL,
  "access_token" text NOT NULL,
  "app_secret" text NOT NULL,
  "verify_token" text NOT NULL,
  "webhook_key" text NOT NULL,
  "status" text DEFAULT 'CONNECTED' NOT NULL,
  "status_detail" text,
  "checks" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "account_id" uuid REFERENCES "wa_accounts"("id") ON DELETE set null,
  "tag_id" uuid REFERENCES "wa_tags"("id") ON DELETE set null,
  "stage_id" uuid REFERENCES "wa_stages"("id") ON DELETE set null,
  "live_from" timestamp with time zone DEFAULT now() NOT NULL,
  "sync_from" timestamp with time zone DEFAULT now() NOT NULL,
  "synced_until" timestamp with time zone DEFAULT now() NOT NULL,
  "next_sync_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_sync_at" timestamp with time zone,
  "webhook_verified_at" timestamp with time zone,
  "last_webhook_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_lead_pages_page_uq" ON "wa_lead_pages" ("page_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_lead_pages_key_uq" ON "wa_lead_pages" ("webhook_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_lead_pages_affiliate_idx" ON "wa_lead_pages" ("affiliate_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_lead_forms" (
  "lead_page_id" uuid NOT NULL REFERENCES "wa_lead_pages"("id") ON DELETE cascade,
  "form_id" text NOT NULL,
  "name" text NOT NULL,
  "status" text,
  "questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "wa_lead_forms_pk" PRIMARY KEY ("lead_page_id", "form_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_leads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id" uuid NOT NULL REFERENCES "affiliates"("id") ON DELETE cascade,
  "lead_page_id" uuid REFERENCES "wa_lead_pages"("id") ON DELETE set null,
  "leadgen_id" text NOT NULL,
  "form_id" text,
  "form_name" text,
  "ad_id" text,
  "ad_name" text,
  "campaign_name" text,
  "raw" jsonb,
  "answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "name" text,
  "email" text,
  "phone" text,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_error" text,
  "effects" jsonb,
  "contact_id" uuid REFERENCES "wa_contacts"("id") ON DELETE set null,
  "conversation_id" uuid REFERENCES "wa_conversations"("id") ON DELETE set null,
  "lead_at" timestamp with time zone DEFAULT now() NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "processed_at" timestamp with time zone
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_leads_leadgen_uq" ON "wa_leads" ("affiliate_id", "leadgen_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_leads_recent_idx" ON "wa_leads" ("affiliate_id", "lead_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_leads_contact_idx" ON "wa_leads" ("contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_leads_due_idx" ON "wa_leads" ("next_attempt_at") WHERE "status" = 'PENDING' OR "effects" IS NOT NULL;
