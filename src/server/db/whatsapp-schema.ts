/**
 * WhatsApp (Cloud API oficial da Meta): atendimento, CRM, automações e disparos de cada agência.
 *
 * Tudo é isolado por `affiliate_id`: cada agência conecta o(s) próprio(s) número(s) e só enxerga o
 * que é dela. Credenciais da Meta ficam cifradas (sealSecret) e nunca voltam para o navegador.
 * Estados são texto (não enum) para evoluir sem migração de tipo.
 */
import { sql } from "drizzle-orm";
import { bigserial, boolean, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { affiliates, affiliateUsers, files } from "./schema";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

// ───────────── Tipos dos campos JSON ─────────────

/** Faixa de horário em minutos desde 00:00 (ex.: 540 = 09:00). */
export type WaHoursRange = { from: number; to: number };
/** Horário de atendimento: dia da semana (0 = domingo) → faixas. Vazio = fechado. */
export type WaBusinessHours = Record<string, WaHoursRange[]>;

export type WaMedia = {
  fileId?: string | null;
  waMediaId?: string | null;
  mime?: string | null;
  size?: number | null;
  filename?: string | null;
  sha256?: string | null;
  /** Áudio gravado no app (mensagem de voz). */
  voice?: boolean;
  animated?: boolean;
  /** PENDING: ainda baixando da Meta · READY · FAILED · TOO_LARGE */
  state?: "PENDING" | "READY" | "FAILED" | "TOO_LARGE";
  error?: string | null;
};

export type WaReaction = { by: "contact" | "agent"; emoji: string; userId?: string | null; at: string };

export type WaTemplateComponent = {
  type: "HEADER" | "BODY" | "FOOTER" | "BUTTONS";
  format?: "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION";
  text?: string;
  example?: Record<string, unknown>;
  buttons?: { type: string; text: string; url?: string; phone_number?: string; example?: string[] }[];
};

/** Valor de variável: texto fixo ou campo do contato (name, phone, email, custom:<key>). */
export type WaParam = { kind: "text"; value: string } | { kind: "field"; field: string; fallback?: string };

export type WaTemplateParams = {
  header?: WaParam[];
  /** Mídia do cabeçalho (arquivo enviado ou link público). */
  headerMedia?: { fileId?: string; link?: string; filename?: string } | null;
  body?: WaParam[];
  /** Parâmetro do botão de URL dinâmica, por índice do botão. */
  buttons?: Record<string, WaParam>;
};

export type WaAudience = {
  all?: boolean;
  tagIds?: string[];
  excludeTagIds?: string[];
  stageIds?: string[];
  /** Só quem falou com a agência nos últimos N dias. */
  activeDays?: number | null;
};

export type WaTrigger =
  | { type: "CONVERSATION_OPENED"; onlyNewContacts?: boolean }
  | { type: "KEYWORD"; keywords: string[]; match: "exact" | "contains" }
  | { type: "TAG_ADDED"; tagId: string }
  | { type: "STAGE_CHANGED"; stageId: string }
  | { type: "CONTACT_CREATED" }
  | { type: "FORM_LEAD" }
  | { type: "CONVERSATION_CLOSED" }
  | { type: "MANUAL" }
  | WaCommentTrigger;

/**
 * Comentário num post do Instagram vira mensagem no Direct (resposta privada da Meta: uma por comentário,
 * até 7 dias depois). A conta do Instagram é a da automação (accountId).
 */
export type WaCommentTrigger = {
  type: "IG_COMMENT";
  /** Posts que valem; vazio = qualquer post ou reel (inclusive os próximos). */
  mediaIds: string[];
  /** Como mostrar os posts escolhidos sem perguntar à Meta. */
  media?: { id: string; caption: string | null; thumb: string | null; permalink: string | null }[];
  /** "any" responde qualquer comentário. */
  match: "any" | "contains" | "exact";
  keywords: string[];
  /** Mensagem do Direct (aceita {{nome}} e links). */
  dm: string;
  /** Respostas públicas no comentário; uma sorteada a cada vez. Vazio = não responde em público. */
  publicReplies: string[];
};

export type WaCondition =
  | { field: "tag"; op: "has" | "not_has"; tagId: string }
  | { field: "stage"; op: "is" | "is_not"; stageId: string }
  | { field: "replied"; op: "yes" | "no" }
  | { field: "window"; op: "open" | "closed" }
  | { field: "hours"; op: "open" | "closed" }
  | { field: "assigned"; op: "yes" | "no" }
  | { field: "custom"; key: string; op: "equals" | "not_equals" | "contains" | "empty" | "not_empty"; value?: string };

export type WaStep =
  | { id: string; type: "SEND_TEXT"; text: string }
  | { id: string; type: "SEND_TEMPLATE"; templateId: string; params: WaTemplateParams }
  | { id: string; type: "SEND_MEDIA"; fileId: string; mediaType: "image" | "video" | "document" | "audio"; caption?: string; filename?: string }
  | { id: string; type: "WAIT"; amount: number; unit: "minutes" | "hours" | "days" }
  | { id: string; type: "WAIT_HOURS" }
  | { id: string; type: "CONDITION"; all: WaCondition[]; then: "next" | "stop" | string; else: "next" | "stop" | string }
  | { id: string; type: "ADD_TAG" | "REMOVE_TAG"; tagId: string }
  | { id: string; type: "SET_STAGE"; stageId: string }
  | { id: string; type: "SET_FIELD"; key: string; value: string }
  | { id: string; type: "ASSIGN"; mode: "user" | "round_robin" | "least_open" | "unassign"; userId?: string; teamId?: string }
  | { id: string; type: "ADD_NOTE"; text: string }
  | { id: string; type: "CLOSE"; note?: string }
  | { id: string; type: "STOP" };

export type WaRunLog = { at: string; step?: string; msg: string; ok?: boolean };

// ───────────── Conexão ─────────────

/** Número do WhatsApp Business da agência, ligado pela Cloud API. */
export const waAccounts = pgTable(
  "wa_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    label: text("label"),
    phoneNumberId: text("phone_number_id").notNull(),
    wabaId: text("waba_id").notNull(),
    displayPhone: text("display_phone"),
    verifiedName: text("verified_name"),
    /** Token de acesso (usuário do sistema), cifrado. */
    accessToken: text("access_token").notNull(),
    /** Chave secreta do app (assinatura X-Hub-Signature-256), cifrada. */
    appSecret: text("app_secret").notNull(),
    /** Token de verificação do webhook (aparece para a agência copiar). */
    verifyToken: text("verify_token").notNull(),
    /** Parte aleatória da URL do webhook desta conexão. */
    webhookKey: text("webhook_key").notNull(),
    graphVersion: text("graph_version").notNull().default("v26.0"),
    /**
     * WHATSAPP (número da Cloud API) ou INSTAGRAM (Direct do Instagram ligado a uma página conectada em Captação).
     * No Instagram: phoneNumberId = "ig:<id do Instagram>", wabaId = id da página, token = token da página.
     */
    channel: text("channel").notNull().default("WHATSAPP"),
    /** Instagram: a página de Captação que trouxe o acesso. */
    leadPageId: uuid("lead_page_id").references((): AnyPgColumn => waLeadPages.id, { onDelete: "set null" }),
    status: text("status").notNull().default("PENDING"), // PENDING | CONNECTED | ERROR | DISABLED
    statusDetail: text("status_detail"),
    qualityRating: text("quality_rating"), // GREEN | YELLOW | RED | UNKNOWN
    messagingLimit: text("messaging_limit"), // TIER_250 | TIER_1K | TIER_2K | TIER_10K | TIER_100K | TIER_UNLIMITED
    nameStatus: text("name_status"),
    webhookVerifiedAt: ts("webhook_verified_at"),
    lastWebhookAt: ts("last_webhook_at"),
    lastCheckedAt: ts("last_checked_at"),
    // ── Atendimento ──
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    businessHours: jsonb("business_hours")
      .$type<WaBusinessHours>()
      .notNull()
      .default({ "1": [{ from: 540, to: 1080 }], "2": [{ from: 540, to: 1080 }], "3": [{ from: 540, to: 1080 }], "4": [{ from: 540, to: 1080 }], "5": [{ from: 540, to: 1080 }] }),
    welcomeEnabled: boolean("welcome_enabled").notNull().default(false),
    welcomeText: text("welcome_text"),
    awayEnabled: boolean("away_enabled").notNull().default(false),
    awayText: text("away_text"),
    /** Não repete a mensagem de ausência para a mesma conversa antes deste intervalo. */
    awayCooldownMinutes: integer("away_cooldown_minutes").notNull().default(240),
    /** Fecha sozinha após N horas sem resposta do cliente à última mensagem da agência (0 = nunca). */
    autoCloseHours: integer("auto_close_hours").notNull().default(0),
    /** Atribuição automática de conversas novas: NONE | ROUND_ROBIN | LEAST_OPEN. */
    autoAssign: text("auto_assign").notNull().default("NONE"),
    autoAssignTeamId: uuid("auto_assign_team_id"),
    /** ALL: agentes veem todas · MINE: só as suas, as da equipe e as sem dono. */
    agentVisibility: text("agent_visibility").notNull().default("ALL"),
    optOutKeywords: text("opt_out_keywords").notNull().default("SAIR, PARAR, STOP, DESCADASTRAR, CANCELAR ENVIOS"),
    optOutReply: text("opt_out_reply").default("Pronto, você não vai mais receber nossas mensagens automáticas. Para voltar, responda VOLTAR."),
    optInKeywords: text("opt_in_keywords").notNull().default("VOLTAR, START"),
    optInReply: text("opt_in_reply").default("Que bom ter você de volta! Você voltou a receber nossas novidades."),
    /** Envios automáticos (disparos e automações) por minuto. */
    sendRatePerMinute: integer("send_rate_per_minute").notNull().default(60),
    // ── Agente de IA ──
    aiEnabled: boolean("ai_enabled").notNull().default(false),
    aiName: text("ai_name").notNull().default("Assistente virtual"),
    /** Como o agente deve agir (tom, o que pode prometer, o que nunca faz). */
    aiInstructions: text("ai_instructions"),
    /** Base de conhecimento em texto livre: pacotes, preços, políticas, perguntas frequentes. */
    aiKnowledge: text("ai_knowledge"),
    /** ALWAYS | OUT_OF_HOURS | UNASSIGNED */
    aiMode: text("ai_mode").notNull().default("ALWAYS"),
    aiHandoffKeywords: text("ai_handoff_keywords").notNull().default("atendente, humano, falar com alguém, falar com uma pessoa, consultor"),
    /** Depois de N respostas na mesma abertura, passa para a equipe. */
    aiMaxReplies: integer("ai_max_replies").notNull().default(10),
    aiHandoffTeamId: uuid("ai_handoff_team_id"),
    // ── Pesquisa de satisfação ──
    csatEnabled: boolean("csat_enabled").notNull().default(false),
    csatQuestion: text("csat_question").notNull().default("Como você avalia o nosso atendimento?"),
    csatAskComment: boolean("csat_ask_comment").notNull().default(true),
    csatThanks: text("csat_thanks").notNull().default("Obrigado pela avaliação! Ela ajuda muito a nossa equipe."),
    // ── Chamadas de voz ──
    callingEnabled: boolean("calling_enabled").notNull().default(false),
    callIconVisible: boolean("call_icon_visible").notNull().default(true),
    callingSyncedAt: ts("calling_synced_at"),
    // ── Coexistência com o app WhatsApp Business do celular ──
    coexistence: boolean("coexistence").notNull().default(false),
    historyRequestedAt: ts("history_requested_at"),
    historyProgress: integer("history_progress"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_accounts_phone_uq").on(t.phoneNumberId), uniqueIndex("wa_accounts_webhook_uq").on(t.webhookKey), index("wa_accounts_affiliate_idx").on(t.affiliateId)],
);

// ───────────── CRM ─────────────

export const waTeams = pgTable(
  "wa_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("wa_teams_affiliate_idx").on(t.affiliateId)],
);

export const waTeamMembers = pgTable(
  "wa_team_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => waTeams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => affiliateUsers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index("wa_team_members_user_idx").on(t.userId)],
);

/** Presença do atendente na caixa de entrada (para distribuir conversas só entre quem está online). */
export const waUserState = pgTable("wa_user_state", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => affiliateUsers.id, { onDelete: "cascade" }),
  affiliateId: uuid("affiliate_id").notNull(),
  away: boolean("away").notNull().default(false),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  lastAssignedAt: ts("last_assigned_at"),
});

/** Etapas do funil (lifecycle). */
export const waStages = pgTable(
  "wa_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#64748B"),
    position: integer("position").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    isLost: boolean("is_lost").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("wa_stages_affiliate_idx").on(t.affiliateId, t.position)],
);

export const waTags = pgTable(
  "wa_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#0EA5E9"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_tags_name_uq").on(t.affiliateId, sql`lower(${t.name})`)],
);

export const waFields = pgTable(
  "wa_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: text("type").notNull().default("TEXT"), // TEXT | NUMBER | DATE | LIST | CHECKBOX | EMAIL | URL
    options: jsonb("options").$type<string[]>().notNull().default([]),
    position: integer("position").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_fields_key_uq").on(t.affiliateId, t.key)],
);

export const waContacts = pgTable(
  "wa_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** Número no formato do WhatsApp: só dígitos com DDI (ex.: 5511987654321). No Instagram: "ig:<id do cliente na página>". */
    waId: text("wa_id").notNull(),
    name: text("name"),
    /** Nome do perfil no WhatsApp (vem da Meta). */
    profileName: text("profile_name"),
    /** Contato do Instagram (waId "ig:<id>"): o @ do perfil. */
    igUsername: text("ig_username"),
    email: text("email"),
    stageId: uuid("stage_id").references(() => waStages.id, { onDelete: "set null" }),
    custom: jsonb("custom").$type<Record<string, string>>().notNull().default({}),
    optedOut: boolean("opted_out").notNull().default(false),
    optedOutAt: ts("opted_out_at"),
    blocked: boolean("blocked").notNull().default(false),
    source: text("source").notNull().default("INBOUND"), // INBOUND | MANUAL | IMPORT | FORM
    /** De onde o lead veio na primeira vez que deu para saber: LINK (link/QR de captação), AD (anúncio de clique para WhatsApp), FORM (formulário da Meta) ou COMMENT (comentou num post do Instagram). */
    originKind: text("origin_kind"),
    /** Nome do link ou título do anúncio. */
    originName: text("origin_name"),
    /** id do link de captação ou id do anúncio na Meta. */
    originRef: text("origin_ref"),
    originAt: ts("origin_at"),
    lastInboundAt: ts("last_inbound_at"),
    /** Permissão do cliente para a agência ligar (Calling API), e quando foi pedida. */
    callPermissionUntil: ts("call_permission_until"),
    callPermissionAskedAt: ts("call_permission_asked_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_contacts_wa_uq").on(t.affiliateId, t.waId), index("wa_contacts_stage_idx").on(t.affiliateId, t.stageId), index("wa_contacts_origin_idx").on(t.affiliateId, t.originKind, t.originRef)],
);

/**
 * Link de captação: endereço curto (/w/<código>) e QR code que abrem o WhatsApp com uma mensagem pronta.
 * A mensagem leva o código; quando o cliente manda, o contato ganha a origem, a etiqueta e a etapa do link.
 */
export const waEntryLinks = pgTable(
  "wa_entry_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => waAccounts.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    message: text("message").notNull(),
    tagId: uuid("tag_id").references(() => waTags.id, { onDelete: "set null" }),
    stageId: uuid("stage_id").references(() => waStages.id, { onDelete: "set null" }),
    clicks: integer("clicks").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_entry_links_code_uq").on(t.code), uniqueIndex("wa_entry_links_name_uq").on(t.affiliateId, sql`lower(${t.name})`)],
);

export const waContactTags = pgTable(
  "wa_contact_tags",
  {
    contactId: uuid("contact_id")
      .notNull()
      .references(() => waContacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => waTags.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.tagId] }), index("wa_contact_tags_tag_idx").on(t.tagId)],
);

// ───────────── Conversas e mensagens ─────────────

/** Uma conversa por contato e número. Abre e fecha várias vezes (cada abertura vira um ciclo). */
export const waConversations = pgTable(
  "wa_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => waAccounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => waContacts.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("OPEN"), // OPEN | SNOOZED | CLOSED
    assigneeId: uuid("assignee_id").references(() => affiliateUsers.id, { onDelete: "set null" }),
    teamId: uuid("team_id").references(() => waTeams.id, { onDelete: "set null" }),
    snoozedUntil: ts("snoozed_until"),
    cycleId: uuid("cycle_id"),
    lastMessageAt: ts("last_message_at"),
    /** Última mensagem do cliente: abre a janela de 24 h. */
    lastInboundAt: ts("last_inbound_at"),
    lastOutboundAt: ts("last_outbound_at"),
    lastMessagePreview: text("last_message_preview"),
    lastMessageDirection: text("last_message_direction"),
    /** Última mensagem é do cliente e ninguém respondeu ainda. */
    awaitingReply: boolean("awaiting_reply").notNull().default(false),
    unreadCount: integer("unread_count").notNull().default(0),
    awaySentAt: ts("away_sent_at"),
    /** Agente de IA atendendo esta conversa (para quando passa para a equipe ou alguém responde). */
    aiActive: boolean("ai_active").notNull().default(false),
    aiReplies: integer("ai_replies").notNull().default(0),
    /** Resposta da IA agendada (junta mensagens seguidas do cliente antes de responder). */
    aiPendingAt: ts("ai_pending_at"),
    /** Pesquisa de satisfação em andamento: ciclo avaliado e etapa (SCORE | COMMENT). */
    csatCycleId: uuid("csat_cycle_id"),
    csatStage: text("csat_stage"),
    openedAt: ts("opened_at"),
    closedAt: ts("closed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("wa_conversations_uq").on(t.accountId, t.contactId),
    index("wa_conversations_list_idx").on(t.affiliateId, t.status, t.lastMessageAt),
    index("wa_conversations_assignee_idx").on(t.affiliateId, t.assigneeId, t.status),
  ],
);

/** Cada abertura de conversa (base dos relatórios: primeira resposta, resolução, atendente). */
export const waCycles = pgTable(
  "wa_cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => waConversations.id, { onDelete: "cascade" }),
    openedAt: ts("opened_at").notNull().defaultNow(),
    openedBy: text("opened_by").notNull(), // CONTACT | AGENT | AUTOMATION
    firstInboundAt: ts("first_inbound_at"),
    firstResponseAt: ts("first_response_at"),
    firstResponderId: uuid("first_responder_id"),
    assigneeId: uuid("assignee_id"),
    inboundCount: integer("inbound_count").notNull().default(0),
    outboundCount: integer("outbound_count").notNull().default(0),
    closedAt: ts("closed_at"),
    closedById: uuid("closed_by_id"),
    closeCategory: text("close_category"),
    closeNote: text("close_note"),
    csatScore: integer("csat_score"),
    csatComment: text("csat_comment"),
    csatAt: ts("csat_at"),
    aiHandled: boolean("ai_handled").notNull().default(false),
    handoffAt: ts("handoff_at"),
  },
  (t) => [index("wa_cycles_report_idx").on(t.affiliateId, t.openedAt), index("wa_cycles_conversation_idx").on(t.conversationId)],
);

/**
 * Linha do tempo da conversa: mensagens (IN/OUT), notas internas (NOTE) e eventos (EVENT:
 * atribuição, fechamento, etiqueta…). Tudo na mesma tabela para a tela e o tempo real ficarem simples.
 */
export const waMessages = pgTable(
  "wa_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => waConversations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull(),
    accountId: uuid("account_id").notNull(),
    direction: text("direction").notNull(), // IN | OUT | NOTE | EVENT
    /** text | image | audio | video | document | sticker | location | contacts | template | interactive | button | unsupported | note | event */
    type: text("type").notNull(),
    waMessageId: text("wa_message_id"),
    /** RECEIVED | PENDING | SENT | DELIVERED | READ | FAILED */
    status: text("status").notNull(),
    errorCode: text("error_code"),
    errorTitle: text("error_title"),
    errorDetail: text("error_detail"),
    body: text("body"),
    media: jsonb("media").$type<WaMedia>(),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    replyToWaId: text("reply_to_wa_id"),
    reactions: jsonb("reactions").$type<WaReaction[]>().notNull().default([]),
    authorId: uuid("author_id"),
    authorName: text("author_name"),
    source: text("source").notNull().default("AGENT"), // CONTACT | AGENT | AUTOMATION | BROADCAST | SYSTEM
    automationRunId: uuid("automation_run_id"),
    broadcastId: uuid("broadcast_id"),
    mentions: jsonb("mentions").$type<string[]>().notNull().default([]),
    /** Momento informado pela Meta (mensagens recebidas). */
    waTimestamp: ts("wa_timestamp"),
    sentAt: ts("sent_at"),
    deliveredAt: ts("delivered_at"),
    readAt: ts("read_at"),
    failedAt: ts("failed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("wa_messages_wamid_uq").on(t.waMessageId),
    index("wa_messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("wa_messages_affiliate_idx").on(t.affiliateId, t.createdAt),
    index("wa_messages_account_idx").on(t.accountId, t.createdAt),
    index("wa_messages_contact_idx").on(t.contactId, t.createdAt),
  ],
);

/** Menções (@fulano) em notas internas: aparecem no sino do atendente. */
export const waMentions = pgTable(
  "wa_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => affiliateUsers.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => waMessages.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull(),
    readAt: ts("read_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("wa_mentions_user_idx").on(t.userId, t.readAt)],
);

/** Fila de mudanças para o tempo real (SSE): a tela pede "o que mudou depois do número X". */
export const waFeed = pgTable(
  "wa_feed",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    affiliateId: uuid("affiliate_id").notNull(),
    conversationId: uuid("conversation_id"),
    kind: text("kind").notNull(), // message | conversation | contact | mention
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("wa_feed_affiliate_idx").on(t.affiliateId, t.seq)],
);

/** Webhooks recebidos (depuração e auditoria); limpos depois de 7 dias. */
export const waWebhookLog = pgTable(
  "wa_webhook_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: uuid("account_id"),
    signatureOk: boolean("signature_ok").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    error: text("error"),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index("wa_webhook_log_account_idx").on(t.accountId, t.receivedAt)],
);

/** Arquivos (tabela files) que pertencem a uma agência no WhatsApp: mídia recebida, enviada e anexos. */
export const waFiles = pgTable(
  "wa_files",
  {
    fileId: uuid("file_id")
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("wa_files_affiliate_idx").on(t.affiliateId)],
);

/** Envio de arquivos em partes (a Vercel limita o corpo da requisição a ~4,5 MB). */
export const waUploads = pgTable("wa_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  affiliateId: uuid("affiliate_id").notNull(),
  userId: uuid("user_id").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  parts: integer("parts").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const waUploadParts = pgTable(
  "wa_upload_parts",
  {
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => waUploads.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.idx] })],
);

// ───────────── Modelos, respostas rápidas ─────────────

export const waTemplates = pgTable(
  "wa_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => waAccounts.id, { onDelete: "cascade" }),
    metaId: text("meta_id"),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(), // MARKETING | UTILITY | AUTHENTICATION
    status: text("status").notNull(), // APPROVED | PENDING | REJECTED | PAUSED | DISABLED | IN_APPEAL
    rejectedReason: text("rejected_reason"),
    components: jsonb("components").$type<WaTemplateComponent[]>().notNull().default([]),
    syncedAt: ts("synced_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_templates_uq").on(t.accountId, t.name, t.language)],
);

export const waSnippets = pgTable(
  "wa_snippets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    shortcut: text("shortcut").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_snippets_uq").on(t.affiliateId, t.shortcut)],
);

// ───────────── Automações (fluxos e sequências) ─────────────

export const waAutomations = pgTable(
  "wa_automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** null = vale para todos os números da agência. */
    accountId: uuid("account_id").references(() => waAccounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("FLOW"), // FLOW | SEQUENCE
    active: boolean("active").notNull().default(false),
    trigger: jsonb("trigger").$type<WaTrigger>().notNull(),
    steps: jsonb("steps").$type<WaStep[]>().notNull().default([]),
    /** Sequência: para quando o contato responde. */
    stopOnReply: boolean("stop_on_reply").notNull().default(false),
    oncePerContact: boolean("once_per_contact").notNull().default(true),
    /** Mensagens só dentro do horário de atendimento (espera o próximo horário). */
    onlyBusinessHours: boolean("only_business_hours").notNull().default(false),
    createdById: uuid("created_by_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("wa_automations_affiliate_idx").on(t.affiliateId, t.active)],
);

export const waAutomationRuns = pgTable(
  "wa_automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => waAutomations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => waContacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => waConversations.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("RUNNING"), // RUNNING | WAITING | DONE | STOPPED | FAILED
    stepIndex: integer("step_index").notNull().default(0),
    nextRunAt: ts("next_run_at").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    attempts: integer("attempts").notNull().default(0),
    log: jsonb("log").$type<WaRunLog[]>().notNull().default([]),
    lastError: text("last_error"),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("wa_runs_due_idx").on(t.status, t.nextRunAt), index("wa_runs_contact_idx").on(t.contactId, t.automationId), index("wa_runs_automation_idx").on(t.automationId, t.status)],
);

// ───────────── Disparos em massa ─────────────

export const waBroadcasts = pgTable(
  "wa_broadcasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => waAccounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    templateId: uuid("template_id").references(() => waTemplates.id, { onDelete: "set null" }),
    params: jsonb("params").$type<WaTemplateParams>().notNull().default({}),
    audience: jsonb("audience").$type<WaAudience>().notNull().default({}),
    status: text("status").notNull().default("DRAFT"), // DRAFT | SCHEDULED | SENDING | PAUSED | DONE | CANCELLED | FAILED
    scheduledAt: ts("scheduled_at"),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    ratePerMinute: integer("rate_per_minute"),
    total: integer("total").notNull().default(0),
    lastError: text("last_error"),
    lockedUntil: ts("locked_until"),
    createdById: uuid("created_by_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("wa_broadcasts_affiliate_idx").on(t.affiliateId, t.createdAt), index("wa_broadcasts_due_idx").on(t.status, t.scheduledAt)],
);

export const waBroadcastRecipients = pgTable(
  "wa_broadcast_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    broadcastId: uuid("broadcast_id")
      .notNull()
      .references(() => waBroadcasts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => waContacts.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("PENDING"), // PENDING | SENT | DELIVERED | READ | FAILED | SKIPPED
    messageId: uuid("message_id"),
    error: text("error"),
    repliedAt: ts("replied_at"),
    sentAt: ts("sent_at"),
  },
  (t) => [uniqueIndex("wa_broadcast_recipients_uq").on(t.broadcastId, t.contactId), index("wa_broadcast_recipients_status_idx").on(t.broadcastId, t.status), index("wa_broadcast_recipients_contact_idx").on(t.contactId)],
);

export type WaAccount = typeof waAccounts.$inferSelect;
export type WaContact = typeof waContacts.$inferSelect;
export type WaEntryLink = typeof waEntryLinks.$inferSelect;
export type WaConversation = typeof waConversations.$inferSelect;
export type WaMessage = typeof waMessages.$inferSelect;
export type WaTemplate = typeof waTemplates.$inferSelect;
export type WaAutomation = typeof waAutomations.$inferSelect;
export type WaBroadcast = typeof waBroadcasts.$inferSelect;

// ───────────── Chamadas de voz (Calling API) ─────────────

export const waCalls = pgTable(
  "wa_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => waAccounts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => waConversations.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull(),
    waCallId: text("wa_call_id"),
    direction: text("direction").notNull(), // IN | OUT
    /** RINGING | ACCEPTED | ENDED | MISSED | REJECTED | FAILED */
    status: text("status").notNull().default("RINGING"),
    offerSdp: text("offer_sdp"),
    answerSdp: text("answer_sdp"),
    agentId: uuid("agent_id"),
    answeredAt: ts("answered_at"),
    endedAt: ts("ended_at"),
    duration: integer("duration"),
    error: text("error"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_calls_wa_uq").on(t.waCallId), index("wa_calls_affiliate_idx").on(t.affiliateId, t.createdAt)],
);
export type WaCall = typeof waCalls.$inferSelect;

// ───────────── Notificações push (app instalável) ─────────────

export const waPushSubs = pgTable(
  "wa_push_subs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => affiliateUsers.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastOkAt: ts("last_ok_at"),
  },
  (t) => [uniqueIndex("wa_push_subs_endpoint_uq").on(t.endpoint), index("wa_push_subs_user_idx").on(t.userId)],
);

// ───────────── Formulários da Meta (Lead Ads) ─────────────

/** O que a última conferência da conexão encontrou (mostrado na tela). */
export type WaLeadChecks = {
  /** Permissões que faltam no token. */
  missing?: string[];
  /** Quando o token vence (ISO). Vazio = não vence. */
  tokenExpiresAt?: string | null;
  /** A página avisa o app a cada lead novo. */
  subscribed?: boolean;
  /** Aviso na hora: OK, OTHER (o app já avisa outro sistema) ou FAILED. */
  webhook?: "OK" | "OTHER" | "FAILED";
  webhookDetail?: string | null;
  /** Permissões do Direct do Instagram que faltam no token. */
  igMissing?: string[];
  /** A página avisa o app das mensagens do Instagram ("messages"). */
  igSubscribed?: boolean;
  /** Aviso das mensagens do Instagram (objeto "instagram" do app). */
  igWebhook?: "OK" | "OTHER" | "FAILED";
  igWebhookDetail?: string | null;
  /** Permissão de comentários do Instagram que falta no token (automação por comentário). */
  igCommentsMissing?: string[];
  /** Aviso de comentários do Instagram ligado (campo "comments"). */
  igComments?: "OK" | "FAILED";
};

export type WaLeadQuestion = { key: string; label: string; type: string; options?: { key: string; value: string }[] };
export type WaLeadAnswer = { key: string; label: string; value: string };
/** Automações que o lead ainda precisa disparar (gravado junto com o contato, apagado depois de disparar). */
export type WaLeadEffects = { tagId?: string | null; stageId?: string | null };

/** Página do Facebook (e o Instagram ligado a ela) cujos formulários caem no CRM. */
export const waLeadPages = pgTable(
  "wa_lead_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    pageId: text("page_id").notNull(),
    pageName: text("page_name").notNull(),
    appId: text("app_id").notNull(),
    appName: text("app_name"),
    graphVersion: text("graph_version").notNull(),
    /** Token da página, cifrado. */
    accessToken: text("access_token").notNull(),
    /** Chave secreta do app, cifrada. */
    appSecret: text("app_secret").notNull(),
    verifyToken: text("verify_token").notNull(),
    webhookKey: text("webhook_key").notNull(),
    status: text("status").notNull().default("CONNECTED"), // CONNECTED | ERROR
    statusDetail: text("status_detail"),
    checks: jsonb("checks").$type<WaLeadChecks>().notNull().default({}),
    accountId: uuid("account_id").references((): AnyPgColumn => waAccounts.id, { onDelete: "set null" }),
    tagId: uuid("tag_id").references(() => waTags.id, { onDelete: "set null" }),
    stageId: uuid("stage_id").references(() => waStages.id, { onDelete: "set null" }),
    /** Instagram profissional ligado à página (achado ao conectar ou conferir). */
    igUserId: text("ig_user_id"),
    igUsername: text("ig_username"),
    /** Leads anteriores a esta data entram só como contato: sem conversa aberta e sem automação. */
    liveFrom: ts("live_from").notNull().defaultNow(),
    /** Leads mais antigos que isto não são buscados (escolha feita ao conectar). */
    syncFrom: ts("sync_from").notNull().defaultNow(),
    /** Até quando a conferência periódica já buscou tudo na Meta. */
    syncedUntil: ts("synced_until").notNull().defaultNow(),
    nextSyncAt: ts("next_sync_at").notNull().defaultNow(),
    lastSyncAt: ts("last_sync_at"),
    webhookVerifiedAt: ts("webhook_verified_at"),
    lastWebhookAt: ts("last_webhook_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_lead_pages_page_uq").on(t.pageId), uniqueIndex("wa_lead_pages_key_uq").on(t.webhookKey), index("wa_lead_pages_affiliate_idx").on(t.affiliateId)],
);
export type WaLeadPage = typeof waLeadPages.$inferSelect;

export const waLeadForms = pgTable(
  "wa_lead_forms",
  {
    leadPageId: uuid("lead_page_id")
      .notNull()
      .references(() => waLeadPages.id, { onDelete: "cascade" }),
    formId: text("form_id").notNull(),
    name: text("name").notNull(),
    status: text("status"),
    questions: jsonb("questions").$type<WaLeadQuestion[]>().notNull().default([]),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "wa_lead_forms_pk", columns: [t.leadPageId, t.formId] })],
);

export const waLeads = pgTable(
  "wa_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    leadPageId: uuid("lead_page_id").references(() => waLeadPages.id, { onDelete: "set null" }),
    leadgenId: text("leadgen_id").notNull(),
    formId: text("form_id"),
    formName: text("form_name"),
    adId: text("ad_id"),
    adName: text("ad_name"),
    campaignName: text("campaign_name"),
    /** Resposta da Meta como veio. */
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    answers: jsonb("answers").$type<WaLeadAnswer[]>().notNull().default([]),
    name: text("name"),
    email: text("email"),
    phone: text("phone"),
    /** PENDING · DONE · NO_PHONE (sem telefone válido) · TEST (lead de teste da Meta) · FAILED · DELETED (contato excluído) */
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lastError: text("last_error"),
    effects: jsonb("effects").$type<WaLeadEffects>(),
    contactId: uuid("contact_id").references(() => waContacts.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => waConversations.id, { onDelete: "set null" }),
    /** Quando a pessoa enviou o formulário. */
    leadAt: ts("lead_at").notNull().defaultNow(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [
    uniqueIndex("wa_leads_leadgen_uq").on(t.affiliateId, t.leadgenId),
    index("wa_leads_recent_idx").on(t.affiliateId, t.leadAt),
    index("wa_leads_contact_idx").on(t.contactId),
    index("wa_leads_due_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'PENDING' or ${t.effects} is not null`),
  ],
);
export type WaLead = typeof waLeads.$inferSelect;

// ───────────── Comentários do Instagram (automação por comentário) ─────────────

export const waIgComments = pgTable(
  "wa_ig_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => waAccounts.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").references(() => waAutomations.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => waContacts.id, { onDelete: "set null" }),
    commentId: text("comment_id").notNull(),
    mediaId: text("media_id"),
    fromIgId: text("from_ig_id"),
    username: text("username"),
    text: text("text"),
    /** PENDING (tratando) | SENT (Direct enviado) | SKIPPED (nenhuma automação ou já recebeu) | FAILED */
    status: text("status").notNull().default("PENDING"),
    detail: text("detail"),
    dmMessageId: text("dm_message_id"),
    replyId: text("reply_id"),
    /** Texto que foi no Direct (para registrar na conversa se a retomada vier depois de mandar). */
    dmText: text("dm_text"),
    /** Tentativas de mandar quando a Meta falha de forma passageira. */
    attempts: integer("attempts").notNull().default(0),
    /** As etapas da automação já começaram (a retomada não roda de novo). */
    stepsStarted: boolean("steps_started").notNull().default(false),
    /** Alguma tentativa ficou sem resposta da Meta (tempo esgotado): a mensagem pode ter sido entregue. */
    deliveryUnknown: boolean("delivery_unknown").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    handledAt: ts("handled_at"),
  },
  (t) => [uniqueIndex("wa_ig_comments_uq").on(t.accountId, t.commentId), index("wa_ig_comments_automation_idx").on(t.automationId, t.createdAt), index("wa_ig_comments_person_idx").on(t.accountId, t.fromIgId)],
);
export type WaIgComment = typeof waIgComments.$inferSelect;
