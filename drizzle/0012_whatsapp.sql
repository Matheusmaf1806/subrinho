-- WhatsApp (Cloud API oficial da Meta): conexões, CRM, conversas, modelos, automações e disparos por agência.
CREATE TABLE IF NOT EXISTS "wa_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"label" text,
	"phone_number_id" text NOT NULL,
	"waba_id" text NOT NULL,
	"display_phone" text,
	"verified_name" text,
	"access_token" text NOT NULL,
	"app_secret" text NOT NULL,
	"verify_token" text NOT NULL,
	"webhook_key" text NOT NULL,
	"graph_version" text DEFAULT 'v26.0' NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"status_detail" text,
	"quality_rating" text,
	"messaging_limit" text,
	"name_status" text,
	"webhook_verified_at" timestamp with time zone,
	"last_webhook_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"timezone" text DEFAULT 'America/Sao_Paulo' NOT NULL,
	"business_hours" jsonb DEFAULT '{"1":[{"from":540,"to":1080}],"2":[{"from":540,"to":1080}],"3":[{"from":540,"to":1080}],"4":[{"from":540,"to":1080}],"5":[{"from":540,"to":1080}]}'::jsonb NOT NULL,
	"welcome_enabled" boolean DEFAULT false NOT NULL,
	"welcome_text" text,
	"away_enabled" boolean DEFAULT false NOT NULL,
	"away_text" text,
	"away_cooldown_minutes" integer DEFAULT 240 NOT NULL,
	"auto_close_hours" integer DEFAULT 0 NOT NULL,
	"auto_assign" text DEFAULT 'NONE' NOT NULL,
	"auto_assign_team_id" uuid,
	"agent_visibility" text DEFAULT 'ALL' NOT NULL,
	"opt_out_keywords" text DEFAULT 'SAIR, PARAR, STOP, DESCADASTRAR, CANCELAR ENVIOS' NOT NULL,
	"opt_out_reply" text DEFAULT 'Pronto, você não vai mais receber nossas mensagens automáticas. Para voltar, responda VOLTAR.',
	"opt_in_keywords" text DEFAULT 'VOLTAR, START' NOT NULL,
	"opt_in_reply" text DEFAULT 'Que bom ter você de volta! Você voltou a receber nossas novidades.',
	"send_rate_per_minute" integer DEFAULT 60 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"automation_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"conversation_id" uuid,
	"status" text DEFAULT 'RUNNING' NOT NULL,
	"step_index" integer DEFAULT 0 NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"account_id" uuid,
	"name" text NOT NULL,
	"kind" text DEFAULT 'FLOW' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"trigger" jsonb NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stop_on_reply" boolean DEFAULT false NOT NULL,
	"once_per_contact" boolean DEFAULT true NOT NULL,
	"only_business_hours" boolean DEFAULT false NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_broadcast_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"broadcast_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"message_id" uuid,
	"error" text,
	"replied_at" timestamp with time zone,
	"sent_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_broadcasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"template_id" uuid,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"audience" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"rate_per_minute" integer,
	"total" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"locked_until" timestamp with time zone,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_contact_tags" (
	"contact_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_contact_tags_contact_id_tag_id_pk" PRIMARY KEY("contact_id","tag_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"wa_id" text NOT NULL,
	"name" text,
	"profile_name" text,
	"email" text,
	"stage_id" uuid,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"opted_out" boolean DEFAULT false NOT NULL,
	"opted_out_at" timestamp with time zone,
	"blocked" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'INBOUND' NOT NULL,
	"last_inbound_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"assignee_id" uuid,
	"team_id" uuid,
	"snoozed_until" timestamp with time zone,
	"cycle_id" uuid,
	"last_message_at" timestamp with time zone,
	"last_inbound_at" timestamp with time zone,
	"last_outbound_at" timestamp with time zone,
	"last_message_preview" text,
	"last_message_direction" text,
	"awaiting_reply" boolean DEFAULT false NOT NULL,
	"unread_count" integer DEFAULT 0 NOT NULL,
	"away_sent_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_cycles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_by" text NOT NULL,
	"first_inbound_at" timestamp with time zone,
	"first_response_at" timestamp with time zone,
	"first_responder_id" uuid,
	"assignee_id" uuid,
	"inbound_count" integer DEFAULT 0 NOT NULL,
	"outbound_count" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by_id" uuid,
	"close_category" text,
	"close_note" text
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_feed" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"conversation_id" uuid,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" text DEFAULT 'TEXT' NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_files" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_mentions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"type" text NOT NULL,
	"wa_message_id" text,
	"status" text NOT NULL,
	"error_code" text,
	"error_title" text,
	"error_detail" text,
	"body" text,
	"media" jsonb,
	"payload" jsonb,
	"reply_to_wa_id" text,
	"reactions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"author_id" uuid,
	"author_name" text,
	"source" text DEFAULT 'AGENT' NOT NULL,
	"automation_run_id" uuid,
	"broadcast_id" uuid,
	"mentions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"wa_timestamp" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_snippets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"shortcut" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"file_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#64748B' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_lost" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#0EA5E9' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_team_members" (
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "wa_team_members_team_id_user_id_pk" PRIMARY KEY("team_id","user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"meta_id" text,
	"name" text NOT NULL,
	"language" text NOT NULL,
	"category" text NOT NULL,
	"status" text NOT NULL,
	"rejected_reason" text,
	"components" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_upload_parts" (
	"upload_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "wa_upload_parts_upload_id_idx_pk" PRIMARY KEY("upload_id","idx")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"parts" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_user_state" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"away" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_assigned_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wa_webhook_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"account_id" uuid,
	"signature_ok" boolean NOT NULL,
	"payload" jsonb,
	"error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "wa_accounts" ADD CONSTRAINT "wa_accounts_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_automation_runs" ADD CONSTRAINT "wa_automation_runs_automation_id_wa_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."wa_automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_automation_runs" ADD CONSTRAINT "wa_automation_runs_contact_id_wa_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."wa_contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_automation_runs" ADD CONSTRAINT "wa_automation_runs_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_automations" ADD CONSTRAINT "wa_automations_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_automations" ADD CONSTRAINT "wa_automations_account_id_wa_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."wa_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_broadcast_recipients" ADD CONSTRAINT "wa_broadcast_recipients_broadcast_id_wa_broadcasts_id_fk" FOREIGN KEY ("broadcast_id") REFERENCES "public"."wa_broadcasts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_broadcast_recipients" ADD CONSTRAINT "wa_broadcast_recipients_contact_id_wa_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."wa_contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_broadcasts" ADD CONSTRAINT "wa_broadcasts_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_broadcasts" ADD CONSTRAINT "wa_broadcasts_account_id_wa_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."wa_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_broadcasts" ADD CONSTRAINT "wa_broadcasts_template_id_wa_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."wa_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_contact_tags" ADD CONSTRAINT "wa_contact_tags_contact_id_wa_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."wa_contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_contact_tags" ADD CONSTRAINT "wa_contact_tags_tag_id_wa_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."wa_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD CONSTRAINT "wa_contacts_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_contacts" ADD CONSTRAINT "wa_contacts_stage_id_wa_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."wa_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_account_id_wa_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."wa_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_contact_id_wa_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."wa_contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_assignee_id_affiliate_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."affiliate_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD CONSTRAINT "wa_conversations_team_id_wa_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."wa_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_cycles" ADD CONSTRAINT "wa_cycles_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_fields" ADD CONSTRAINT "wa_fields_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_files" ADD CONSTRAINT "wa_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_files" ADD CONSTRAINT "wa_files_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_mentions" ADD CONSTRAINT "wa_mentions_user_id_affiliate_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."affiliate_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_mentions" ADD CONSTRAINT "wa_mentions_message_id_wa_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."wa_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_snippets" ADD CONSTRAINT "wa_snippets_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_snippets" ADD CONSTRAINT "wa_snippets_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_stages" ADD CONSTRAINT "wa_stages_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_tags" ADD CONSTRAINT "wa_tags_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_team_members" ADD CONSTRAINT "wa_team_members_team_id_wa_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."wa_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_team_members" ADD CONSTRAINT "wa_team_members_user_id_affiliate_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."affiliate_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_teams" ADD CONSTRAINT "wa_teams_affiliate_id_affiliates_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_templates" ADD CONSTRAINT "wa_templates_account_id_wa_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."wa_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_upload_parts" ADD CONSTRAINT "wa_upload_parts_upload_id_wa_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."wa_uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_user_state" ADD CONSTRAINT "wa_user_state_user_id_affiliate_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."affiliate_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_accounts_phone_uq" ON "wa_accounts" USING btree ("phone_number_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_accounts_webhook_uq" ON "wa_accounts" USING btree ("webhook_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_accounts_affiliate_idx" ON "wa_accounts" USING btree ("affiliate_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_runs_due_idx" ON "wa_automation_runs" USING btree ("status","next_run_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_runs_contact_idx" ON "wa_automation_runs" USING btree ("contact_id","automation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_runs_automation_idx" ON "wa_automation_runs" USING btree ("automation_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_automations_affiliate_idx" ON "wa_automations" USING btree ("affiliate_id","active");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_broadcast_recipients_uq" ON "wa_broadcast_recipients" USING btree ("broadcast_id","contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_broadcast_recipients_status_idx" ON "wa_broadcast_recipients" USING btree ("broadcast_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_broadcasts_affiliate_idx" ON "wa_broadcasts" USING btree ("affiliate_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_broadcasts_due_idx" ON "wa_broadcasts" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_contact_tags_tag_idx" ON "wa_contact_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_contacts_wa_uq" ON "wa_contacts" USING btree ("affiliate_id","wa_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_contacts_stage_idx" ON "wa_contacts" USING btree ("affiliate_id","stage_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_conversations_uq" ON "wa_conversations" USING btree ("account_id","contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_conversations_list_idx" ON "wa_conversations" USING btree ("affiliate_id","status","last_message_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_conversations_assignee_idx" ON "wa_conversations" USING btree ("affiliate_id","assignee_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_cycles_report_idx" ON "wa_cycles" USING btree ("affiliate_id","opened_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_cycles_conversation_idx" ON "wa_cycles" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_feed_affiliate_idx" ON "wa_feed" USING btree ("affiliate_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_fields_key_uq" ON "wa_fields" USING btree ("affiliate_id","key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_files_affiliate_idx" ON "wa_files" USING btree ("affiliate_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_mentions_user_idx" ON "wa_mentions" USING btree ("user_id","read_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_messages_wamid_uq" ON "wa_messages" USING btree ("wa_message_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_messages_conversation_idx" ON "wa_messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_messages_affiliate_idx" ON "wa_messages" USING btree ("affiliate_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_snippets_uq" ON "wa_snippets" USING btree ("affiliate_id","shortcut");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_stages_affiliate_idx" ON "wa_stages" USING btree ("affiliate_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_tags_name_uq" ON "wa_tags" USING btree ("affiliate_id",lower("name"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_team_members_user_idx" ON "wa_team_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_teams_affiliate_idx" ON "wa_teams" USING btree ("affiliate_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wa_templates_uq" ON "wa_templates" USING btree ("account_id","name","language");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_webhook_log_account_idx" ON "wa_webhook_log" USING btree ("account_id","received_at");
