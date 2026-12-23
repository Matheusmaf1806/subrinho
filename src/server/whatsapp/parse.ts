/**
 * Leitura do webhook da Cloud API: transforma o JSON da Meta em eventos simples. Puro (sem banco).
 * Formato: entry[].changes[] com field "messages" (mensagens e status), "message_template_status_update",
 * "phone_number_quality_update" e "account_update".
 */

export type InboundMedia = { id: string; mime: string | null; sha256?: string | null; caption?: string | null; filename?: string | null; voice?: boolean; animated?: boolean };

export type InboundMessage = {
  kind: "message";
  phoneNumberId: string;
  from: string;
  profileName: string | null;
  waMessageId: string;
  timestamp: Date;
  type: string;
  body: string | null;
  media: InboundMedia | null;
  payload: Record<string, unknown> | null;
  replyToWaId: string | null;
  /** Mensagem encaminhada (o WhatsApp avisa). */
  forwarded: boolean;
  /** Reação: alvo e emoji ("" = reação removida). */
  reaction: { messageId: string; emoji: string } | null;
  /** Origem em anúncio de clique para o WhatsApp. */
  referral: Record<string, unknown> | null;
  /** Mensagem enviada pelo app do WhatsApp Business no mesmo número (coexistência). */
  echo?: boolean;
  /** Veio do histórico importado do app (coexistência): não abre conversa nem dispara nada. */
  history?: boolean;
  historyStatus?: string | null;
};

export type StatusUpdate = {
  kind: "status";
  phoneNumberId: string;
  waMessageId: string;
  status: "sent" | "delivered" | "read" | "failed" | "deleted" | string;
  timestamp: Date;
  recipient: string | null;
  error: { code: string; title: string; detail: string | null } | null;
  pricing: Record<string, unknown> | null;
};

export type TemplateUpdate = { kind: "template"; wabaId: string | null; metaId: string | null; name: string | null; language: string | null; event: string; reason: string | null };
export type QualityUpdate = { kind: "quality"; wabaId: string | null; displayPhone: string | null; event: string; limit: string | null };
export type AccountUpdate = { kind: "account"; wabaId: string | null; event: string; detail: Record<string, unknown> };

/** Chamada de voz (campo "calls" do webhook). */
export type CallEvent = {
  kind: "call";
  phoneNumberId: string;
  callId: string;
  /** connect (tocando ou atendida pelo cliente), terminate (fim) ou status (ligação da agência: RINGING, ACCEPTED, REJECTED). */
  event: "connect" | "terminate" | "status";
  direction: "USER_INITIATED" | "BUSINESS_INITIATED" | string;
  from: string;
  to: string;
  profileName: string | null;
  sdp: string | null;
  sdpType: string | null;
  status: string | null;
  duration: number | null;
  startTime: Date | null;
  endTime: Date | null;
  timestamp: Date;
};

/** Coexistência: contato adicionado ou removido no app do WhatsApp Business. */
export type ContactSyncEvent = { kind: "contactSync"; phoneNumberId: string; action: "add" | "remove" | string; phone: string; fullName: string | null; firstName: string | null };

/** Coexistência: lote do histórico de conversas do app (até 6 meses). */
export type HistoryEvent = {
  kind: "history";
  phoneNumberId: string;
  phase: number | null;
  progress: number | null;
  error: string | null;
  threads: { phone: string; messages: InboundMessage[] }[];
};

export type WebhookEvent = InboundMessage | StatusUpdate | TemplateUpdate | QualityUpdate | AccountUpdate | CallEvent | ContactSyncEvent | HistoryEvent;

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const tsOf = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
};

function vcardName(c: Any): string {
  return c?.name?.formatted_name || [c?.name?.first_name, c?.name?.last_name].filter(Boolean).join(" ") || "Contato";
}

function readMessage(m: Any, phoneNumberId: string, profile: string | null, echo = false): InboundMessage {
  const type = String(m.type ?? "unsupported");
  let body: string | null = null;
  let media: InboundMedia | null = null;
  let payload: Record<string, unknown> | null = null;
  let reaction: InboundMessage["reaction"] = null;

  switch (type) {
    case "text":
      body = m.text?.body ?? "";
      break;
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      const x = m[type] ?? {};
      media = { id: String(x.id ?? ""), mime: x.mime_type ?? null, sha256: x.sha256 ?? null, caption: x.caption ?? null, filename: x.filename ?? null, voice: !!x.voice, animated: !!x.animated };
      body = x.caption ?? null;
      break;
    }
    case "location": {
      const l = m.location ?? {};
      payload = { latitude: l.latitude, longitude: l.longitude, name: l.name ?? null, address: l.address ?? null, url: l.url ?? null };
      body = [l.name, l.address].filter(Boolean).join(" · ") || null;
      break;
    }
    case "contacts": {
      const list = Array.isArray(m.contacts) ? m.contacts : [];
      payload = {
        contacts: list.map((c: Any) => ({
          name: vcardName(c),
          phones: (c.phones ?? []).map((p: Any) => ({ phone: p.phone ?? null, waId: p.wa_id ?? null, type: p.type ?? null })),
          emails: (c.emails ?? []).map((e: Any) => e.email).filter(Boolean),
          org: c.org?.company ?? null,
        })),
      };
      body = list.map(vcardName).join(", ") || null;
      break;
    }
    case "reaction":
      reaction = { messageId: String(m.reaction?.message_id ?? ""), emoji: String(m.reaction?.emoji ?? "") };
      body = reaction.emoji || null;
      break;
    case "button":
      body = m.button?.text ?? null;
      payload = { payload: m.button?.payload ?? null };
      break;
    case "interactive": {
      const i = m.interactive ?? {};
      if (i.type === "call_permission_reply" || i.call_permission_reply) {
        const c = i.call_permission_reply ?? {};
        const ok = c.response === "accept";
        body = ok ? (c.is_permanent ? "Permitiu ligações (sempre)" : "Permitiu ligações por 7 dias") : "Não permitiu ligações";
        payload = { interactiveType: "call_permission_reply", response: c.response ?? null, permanent: !!c.is_permanent, expiresAt: c.expiration_timestamp ? tsOf(c.expiration_timestamp).toISOString() : null, source: c.response_source ?? null };
        break;
      }
      const r = i.button_reply ?? i.list_reply ?? i.nfm_reply ?? {};
      body = r.title ?? r.body ?? null;
      payload = { interactiveType: i.type ?? null, id: r.id ?? null, description: r.description ?? null, response: r.response_json ?? null };
      break;
    }
    case "order":
      body = "Pedido pelo catálogo";
      payload = { order: m.order ?? null };
      break;
    case "system":
      body = m.system?.body ?? null;
      payload = { system: m.system ?? null };
      break;
    default: {
      const err = Array.isArray(m.errors) ? m.errors[0] : null;
      // unsupported.type diz o que era (album, poll_creation, edit…)
      payload = { original: type, unsupported: m.unsupported?.type ? String(m.unsupported.type) : null, error: err ? { code: err.code, title: err.title, detail: err.error_data?.details ?? err.message ?? null } : null };
      body = null;
    }
  }

  return {
    kind: "message",
    phoneNumberId,
    from: String(echo ? (m.to ?? "") : (m.from ?? "")),
    profileName: profile,
    waMessageId: String(m.id ?? ""),
    timestamp: tsOf(m.timestamp),
    type: ["text", "image", "video", "audio", "document", "sticker", "location", "contacts", "reaction", "button", "interactive", "order", "system"].includes(type) ? type : "unsupported",
    body,
    media,
    payload,
    replyToWaId: m.context?.id && !m.context?.forwarded ? String(m.context.id) : null,
    forwarded: !!(m.context?.forwarded || m.context?.frequently_forwarded),
    reaction,
    referral: m.referral ?? null,
    echo,
  };
}

export function parseWebhook(body: unknown): WebhookEvent[] {
  const out: WebhookEvent[] = [];
  const b = (body ?? {}) as Any;
  if (b.object && b.object !== "whatsapp_business_account") return out;
  for (const entry of Array.isArray(b.entry) ? b.entry : []) {
    const wabaId = entry?.id ? String(entry.id) : null;
    for (const ch of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = (ch?.value ?? {}) as Any;
      const field = String(ch?.field ?? "");
      if (field === "messages" || field === "smb_message_echoes") {
        const phoneNumberId = String(v.metadata?.phone_number_id ?? "");
        const profiles = new Map<string, string>();
        for (const c of Array.isArray(v.contacts) ? v.contacts : []) if (c?.wa_id) profiles.set(String(c.wa_id), c?.profile?.name ?? null);
        for (const m of Array.isArray(v.messages) ? v.messages : []) out.push(readMessage(m, phoneNumberId, profiles.get(String(m.from)) ?? null));
        for (const m of Array.isArray(v.message_echoes) ? v.message_echoes : []) out.push(readMessage(m, phoneNumberId, null, true));
        for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
          const err = Array.isArray(s.errors) ? s.errors[0] : null;
          out.push({
            kind: "status",
            phoneNumberId,
            waMessageId: String(s.id ?? ""),
            status: String(s.status ?? ""),
            timestamp: tsOf(s.timestamp),
            recipient: s.recipient_id ? String(s.recipient_id) : null,
            error: err ? { code: String(err.code ?? ""), title: String(err.title ?? err.message ?? "Erro"), detail: err.error_data?.details ?? err.message ?? null } : null,
            pricing: s.pricing ?? null,
          });
        }
      } else if (field === "calls") {
        const phoneNumberId = String(v.metadata?.phone_number_id ?? "");
        const profiles = new Map<string, string>();
        for (const c of Array.isArray(v.contacts) ? v.contacts : []) if (c?.wa_id) profiles.set(String(c.wa_id), c?.profile?.name ?? null);
        for (const c of Array.isArray(v.calls) ? v.calls : []) {
          const ev = String(c.event ?? "").toLowerCase();
          out.push({
            kind: "call",
            phoneNumberId,
            callId: String(c.id ?? ""),
            event: ev === "terminate" ? "terminate" : "connect",
            direction: String(c.direction ?? "USER_INITIATED"),
            from: String(c.from ?? ""),
            to: String(c.to ?? ""),
            profileName: profiles.get(String(c.from)) ?? null,
            sdp: c.session?.sdp ?? null,
            sdpType: c.session?.sdp_type ?? null,
            status: c.status ? String(c.status).toUpperCase() : null,
            duration: c.duration != null ? Number(c.duration) : null,
            startTime: c.start_time ? tsOf(c.start_time) : null,
            endTime: c.end_time ? tsOf(c.end_time) : null,
            timestamp: tsOf(c.timestamp),
          });
        }
        for (const st of Array.isArray(v.statuses) ? v.statuses : []) {
          if (st?.type !== "call") continue;
          out.push({ kind: "call", phoneNumberId, callId: String(st.id ?? ""), event: "status", direction: "BUSINESS_INITIATED", from: "", to: String(st.recipient_id ?? ""), profileName: null, sdp: null, sdpType: null, status: String(st.status ?? "").toUpperCase(), duration: null, startTime: null, endTime: null, timestamp: tsOf(st.timestamp) });
        }
      } else if (field === "smb_app_state_sync") {
        const phoneNumberId = String(v.metadata?.phone_number_id ?? "");
        for (const st of Array.isArray(v.state_sync) ? v.state_sync : []) {
          if (st?.type !== "contact" || !st.contact?.phone_number) continue;
          out.push({ kind: "contactSync", phoneNumberId, action: String(st.action ?? "add"), phone: String(st.contact.phone_number), fullName: st.contact.full_name ?? null, firstName: st.contact.first_name ?? null });
        }
      } else if (field === "history") {
        const phoneNumberId = String(v.metadata?.phone_number_id ?? "");
        for (const h of Array.isArray(v.history) ? v.history : []) {
          const err = Array.isArray(h.errors) ? h.errors[0] : null;
          const threads = (Array.isArray(h.threads) ? h.threads : []).map((t: Any) => ({
            phone: String(t.id ?? ""),
            messages: (Array.isArray(t.messages) ? t.messages : []).map((m: Any) => {
              // mensagem do histórico: "from" é o cliente (recebida) ou o próprio número (enviada pelo app)
              const fromBusiness = String(m.from ?? "") !== String(t.id ?? "");
              const msg = readMessage(fromBusiness ? { ...m, to: t.id } : m, phoneNumberId, null, fromBusiness);
              return { ...msg, history: true, historyStatus: m.history_context?.status ?? null };
            }),
          }));
          out.push({ kind: "history", phoneNumberId, phase: h.metadata?.phase != null ? Number(h.metadata.phase) : null, progress: h.metadata?.progress != null ? Number(h.metadata.progress) : null, error: err ? String(err.message ?? err.title ?? err.code) : null, threads });
        }
      } else if (field === "message_template_status_update") {
        out.push({ kind: "template", wabaId, metaId: v.message_template_id ? String(v.message_template_id) : null, name: v.message_template_name ?? null, language: v.message_template_language ?? null, event: String(v.event ?? ""), reason: v.reason && v.reason !== "NONE" ? String(v.reason) : null });
      } else if (field === "phone_number_quality_update") {
        out.push({ kind: "quality", wabaId, displayPhone: v.display_phone_number ?? null, event: String(v.event ?? ""), limit: v.current_limit ?? v.messaging_limit_tier ?? null });
      } else if (field === "account_update") {
        out.push({ kind: "account", wabaId, event: String(v.event ?? ""), detail: v });
      }
    }
  }
  return out;
}

/** Ordem do status (nunca volta: "lida" não vira "entregue" se os webhooks chegarem fora de ordem). */
export const STATUS_RANK: Record<string, number> = { PENDING: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };
