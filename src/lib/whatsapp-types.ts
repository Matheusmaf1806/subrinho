/** Formatos que a caixa de entrada do WhatsApp troca com o servidor (usados no navegador e no servidor). */

export type ConvStatus = "OPEN" | "SNOOZED" | "CLOSED";

export type ConversationRow = {
  id: string;
  status: ConvStatus;
  accountId: string;
  contact: { id: string; name: string; waId: string; phone: string; optedOut: boolean; blocked: boolean; stageId: string | null };
  assigneeId: string | null;
  teamId: string | null;
  lastMessageAt: string | null;
  lastInboundAt: string | null;
  lastMessagePreview: string | null;
  lastMessageDirection: string | null;
  lastMessageStatus: string | null;
  unreadCount: number;
  awaitingReply: boolean;
  snoozedUntil: string | null;
  tagIds: string[];
};

export type MessageMedia = { fileId?: string | null; mime?: string | null; size?: number | null; filename?: string | null; voice?: boolean; animated?: boolean; state?: string; error?: string | null };

export type MessageRow = {
  id: string;
  direction: "IN" | "OUT" | "NOTE" | "EVENT";
  type: string;
  status: string;
  body: string | null;
  media: MessageMedia | null;
  payload: Record<string, unknown> | null;
  replyTo: { id: string; direction: string; type: string; body: string | null; authorName: string | null } | null;
  reactions: { by: "contact" | "agent"; emoji: string; userId?: string | null }[];
  authorId: string | null;
  authorName: string | null;
  source: string;
  /** Ordem no banco (use para ordenar e paginar). */
  createdAt: string;
  /** Hora para mostrar: a do celular do cliente nas recebidas. */
  at: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  errorTitle: string | null;
  errorCode: string | null;
  mentions: string[];
};

export type ConversationDetail = {
  conversation: ConversationRow & {
    cycleOpenedAt: string | null;
    firstResponseAt: string | null;
    /** Agente de IA do número (null quando desligado ou sem chave configurada). */
    ai: { name: string; active: boolean; replies: number; max: number } | null;
    /** Nota da pesquisa de satisfação do atendimento atual. */
    csat: { score: number; comment: string | null } | null;
    /** O número tem chamadas de voz ligadas. */
    /** Ligações ligadas no número: até quando o cliente deixou a agência ligar. */
    calling: { permissionUntil: string | null; askedAt: string | null } | null;
  };
  contact: {
    id: string;
    name: string | null;
    profileName: string | null;
    waId: string;
    phone: string;
    email: string | null;
    stageId: string | null;
    custom: Record<string, string>;
    tagIds: string[];
    optedOut: boolean;
    blocked: boolean;
    createdAt: string;
    /** De onde o lead veio (link de captação, anúncio da Meta ou cadastro da equipe). */
    origin: { kind: "LINK" | "AD" | "FORM" | "COMMENT" | "TEAM"; name: string } | null;
    otherConversations: { id: string; accountId: string; status: string; lastMessageAt: string | null }[];
    runs: { id: string; automationName: string; status: string; nextRunAt: string }[];
    orders: { id: string; number: number; status: string; total: string; createdAt: string }[];
  };
  messages: MessageRow[];
  hasMore: boolean;
};

export type Bootstrap = {
  me: { id: string; name: string; isAdmin: boolean; away: boolean; teamIds: string[] };
  agency: { id: string; name: string };
  users: { id: string; name: string; role: string; online: boolean }[];
  teams: { id: string; name: string; memberIds: string[] }[];
  tags: { id: string; name: string; color: string }[];
  stages: { id: string; name: string; color: string; isLost: boolean }[];
  fields: { key: string; label: string; type: string; options: string[] }[];
  snippets: { id: string; shortcut: string; title: string; body: string; fileId: string | null }[];
  templates: { id: string; accountId: string; name: string; language: string; category: string; status: string; components: unknown[] }[];
  /** channel: WHATSAPP ou INSTAGRAM (Direct, sem modelos, ligações nem localização). */
  accounts: { id: string; label: string | null; displayPhone: string | null; verifiedName: string | null; status: string; qualityRating: string | null; channel: "WHATSAPP" | "INSTAGRAM" }[];
  automations: { id: string; name: string }[];
  closeCategories: string[];
  head: number;
};

export type Counts = { mine: number; unassigned: number; all: number; mentions: number; teams: Record<string, number>; snoozed: number; unreplied: number };

export const CLOSE_CATEGORIES = ["Venda fechada", "Dúvida resolvida", "Orçamento enviado", "Sem resposta do cliente", "Não é cliente", "Spam"];

export function fileUrl(fileId: string, download = false) {
  return `/api/afiliado/whatsapp/files/${fileId}${download ? "?download=1" : ""}`;
}
