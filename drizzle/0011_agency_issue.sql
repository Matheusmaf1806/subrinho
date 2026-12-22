-- Item digitado pela agência no orçamento: quem compra e emite é a agência, então o custo dele volta no repasse.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "agency_cost_brl" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN IF NOT EXISTS "agency_cost" numeric(14, 2) DEFAULT '0' NOT NULL;
