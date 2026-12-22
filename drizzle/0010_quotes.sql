-- Orçamentos: a agência monta a proposta na loja, o cliente abre pelo link, escolhe e paga.
ALTER TYPE "category" ADD VALUE IF NOT EXISTS 'FLIGHT';--> statement-breakpoint
CREATE TYPE "quote_status" AS ENUM('DRAFT', 'SENT', 'PAID', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "quote_selection" AS ENUM('INCLUDED', 'OPTIONAL', 'ALTERNATIVE');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" serial NOT NULL,
	"token" text NOT NULL UNIQUE,
	"affiliate_id" uuid NOT NULL REFERENCES "affiliates"("id"),
	"created_by_affiliate_user_id" uuid REFERENCES "affiliate_users"("id"),
	"status" "quote_status" DEFAULT 'DRAFT' NOT NULL,
	"title" text NOT NULL,
	"client_name" text NOT NULL,
	"client_email" text,
	"client_phone" text,
	"destination" text,
	"start_date" date,
	"end_date" date,
	"pax" jsonb NOT NULL,
	"cover_url" text,
	"message" text,
	"conditions" text,
	"valid_until" date,
	"show_item_prices" boolean DEFAULT true NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"first_viewed_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"paid_order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quote_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" uuid NOT NULL REFERENCES "quotes"("id") ON DELETE cascade,
	"position" integer DEFAULT 0 NOT NULL,
	"category" "category" NOT NULL,
	"supplier_code" text NOT NULL,
	"product_id" text NOT NULL,
	"option_id" text,
	"title" text NOT NULL,
	"subtitle" text,
	"image_url" text,
	"location" text,
	"service_date" date,
	"service_end_date" date,
	"pax" jsonb NOT NULL,
	"lines" jsonb NOT NULL,
	"cost_currency" "currency" NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"internal_note" text,
	"selection" "quote_selection" DEFAULT 'INCLUDED' NOT NULL,
	"price_valid_until" timestamp with time zone,
	"affiliate_margin_override_pct" numeric(7, 4),
	"override_by_affiliate_user_id" uuid,
	"issue" text,
	"quoted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quotes_affiliate_idx" ON "quotes" ("affiliate_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quote_items_quote_idx" ON "quote_items" ("quote_id","position");--> statement-breakpoint
ALTER TABLE "carts" ADD COLUMN IF NOT EXISTS "quote_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "carts_quote_uq" ON "carts" ("quote_id");
