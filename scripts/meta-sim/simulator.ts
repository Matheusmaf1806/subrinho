/**
 * Simulador local da WhatsApp Cloud API (Graph API + webhooks assinados) para desenvolvimento e testes.
 * Nunca fala com a Meta de verdade.
 *
 * Imita: envio de mensagens (todos os tipos), confirmação de leitura, upload/download de mídia,
 * dados do número, inscrição do app, modelos (listar, criar com aprovação automática, apagar) e
 * os webhooks de status (enviada → entregue → lida) e de mensagens do cliente.
 *
 * Regras para testar erros: número que termina em 0000 falha na entrega (131026); 1313 recebe 130429
 * (limite de taxa) uma vez; mensagem de texto "#erro" volta erro 131009 na hora.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";

export type SimMessage = { id: string; to: string; type: string; body: Record<string, unknown>; at: number; phoneNumberId: string };
export type SimTemplate = { id: string; name: string; language: string; category: string; status: string; components: unknown[] };
export type SimConfig = { token: string; appSecret: string; webhookUrl: string | null; phoneNumberId: string; wabaId: string; displayPhone: string; verifiedName: string; statusDelayMs: number; autoRead: boolean };

type Media = { id: string; data: Buffer; mime: string; filename: string };

export function createMetaSimulator(cfg: Partial<SimConfig> = {}) {
  const config: SimConfig = {
    token: "sim-token-0123456789abcdefghijklmnopqrstuvwxyz",
    appSecret: "0123456789abcdef0123456789abcdef",
    webhookUrl: null,
    phoneNumberId: "100000000000001",
    wabaId: "200000000000001",
    displayPhone: "+55 11 4000-0000",
    verifiedName: "Agência Simulada",
    statusDelayMs: 300,
    autoRead: true,
    ...cfg,
  };
  const sent: SimMessage[] = [];
  const reads: string[] = [];
  const media = new Map<string, Media>();
  const templates: SimTemplate[] = [
    { id: "9001", name: "hello_world", language: "en_US", category: "UTILITY", status: "APPROVED", components: [{ type: "HEADER", format: "TEXT", text: "Hello World" }, { type: "BODY", text: "Welcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API." }, { type: "FOOTER", text: "WhatsApp Business Platform sample message" }] },
    { id: "9002", name: "retomar_atendimento", language: "pt_BR", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Olá, {{1}}! Aqui é da {{2}}. Podemos continuar o seu atendimento por aqui?", example: { body_text: [["Maria", "Viagens da Ana"]] } }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Sim, vamos" }, { type: "QUICK_REPLY", text: "Agora não" }] }] },
    { id: "9003", name: "promo_ferias", language: "pt_BR", category: "MARKETING", status: "APPROVED", components: [{ type: "HEADER", format: "IMAGE", example: { header_handle: ["https://example.com/a.jpg"] } }, { type: "BODY", text: "{{nome}}, as férias de julho estão chegando! Pacotes para {{destino}} com até 10x sem juros.", example: { body_text_named_params: [{ param_name: "nome", example: "Maria" }, { param_name: "destino", example: "Gramado" }] } }, { type: "FOOTER", text: "Responda SAIR para não receber mais" }, { type: "BUTTONS", buttons: [{ type: "URL", text: "Ver pacotes", url: "https://exemplo.com/{{1}}", example: ["ferias"] }] }] },
    { id: "9004", name: "pagamento_pendente", language: "pt_BR", category: "UTILITY", status: "REJECTED", components: [{ type: "BODY", text: "Seu pagamento está pendente." }] },
  ];
  const webhooks: unknown[] = [];
  /** Ligações (Calling API). */
  const calls = new Map<string, SimCall>();
  const callPermissions = new Set<string>();
  const settings: { calling: Record<string, unknown> | null } = { calling: null };
  let lastSync: string[] = [];
  const failedOnce = new Set<string>();
  let onWebhook: ((raw: string, signature: string) => Promise<unknown>) | null = null;
  let seq = 0;
  const queue: (() => Promise<void>)[] = [];

  const wamid = () => `wamid.SIM${Date.now().toString(36)}${(seq++).toString(36)}${randomBytes(4).toString("hex")}`.toUpperCase().replace("WAMID.", "wamid.");
  const err = (status: number, code: number, message: string, details?: string) =>
    Response.json({ error: { message, type: "OAuthException", code, error_data: details ? { messaging_product: "whatsapp", details } : undefined, fbtrace_id: "SIMTRACE" } }, { status });

  async function deliver(payload: unknown) {
    webhooks.push(payload);
    const raw = JSON.stringify(payload);
    const signature = `sha256=${createHmac("sha256", config.appSecret).update(raw).digest("hex")}`;
    if (onWebhook) return onWebhook(raw, signature);
    if (!config.webhookUrl) return null;
    try {
      const r = await fetch(config.webhookUrl, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature }, body: raw });
      return r.status;
    } catch (e) {
      console.error("[simulador] webhook falhou:", e instanceof Error ? e.message : e);
      return null;
    }
  }

  const envelope = (value: Record<string, unknown>, field = "messages") => ({
    object: "whatsapp_business_account",
    entry: [{ id: config.wabaId, changes: [{ field, value: { messaging_product: "whatsapp", metadata: { display_phone_number: config.displayPhone.replace(/\D/g, ""), phone_number_id: config.phoneNumberId }, ...value } }] }],
  });

  function statusPayload(id: string, to: string, status: string, error?: { code: number; title: string; details?: string }) {
    return envelope({
      statuses: [
        {
          id,
          status,
          timestamp: String(Math.floor(Date.now() / 1000)),
          recipient_id: to,
          ...(status === "sent" ? { conversation: { id: "CONV" + id.slice(-6), origin: { type: "service" } }, pricing: { billable: true, pricing_model: "PMP", category: "service" } } : {}),
          ...(error ? { errors: [{ code: error.code, title: error.title, message: error.title, error_data: { details: error.details ?? error.title } }] } : {}),
        },
      ],
    });
  }

  /** Agenda os status de uma mensagem enviada (enviada → entregue → lida, ou falha). */
  function scheduleStatuses(m: SimMessage) {
    const d = config.statusDelayMs;
    const run = async () => {
      if (m.to.endsWith("0000")) {
        await deliver(statusPayload(m.id, m.to, "failed", { code: 131026, title: "Message undeliverable", details: "Número sem WhatsApp (simulado)" }));
        return;
      }
      await deliver(statusPayload(m.id, m.to, "sent"));
      await sleep(d);
      await deliver(statusPayload(m.id, m.to, "delivered"));
      if (config.autoRead) {
        await sleep(d);
        await deliver(statusPayload(m.id, m.to, "read"));
      }
    };
    // modo de teste: os status ficam na fila até flush() (como na vida real, chegam depois da resposta)
    if (d <= 0) {
      queue.push(run);
      return;
    }
    setTimeout(() => void run(), d);
  }

  const callsEnvelope = (call: SimCall, extra: Record<string, unknown>) =>
    envelope(
      {
        contacts: [{ profile: { name: call.name }, wa_id: call.phone }],
        calls: [{ id: call.id, from: call.direction === "USER_INITIATED" ? call.phone : config.displayPhone.replace(/\D/g, ""), to: call.direction === "USER_INITIATED" ? config.displayPhone.replace(/\D/g, "") : call.phone, direction: call.direction, timestamp: String(Math.floor(Date.now() / 1000)), ...extra }],
      },
      "calls",
    );

  /** Fim da ligação: a Meta manda "terminate" com a duração. */
  async function terminate(call: SimCall, failed = false) {
    if (call.status === "ENDED") return;
    const answered = call.answeredAt != null;
    call.status = "ENDED";
    call.endedAt = Date.now();
    const duration = answered ? Math.max(1, Math.round((call.endedAt - call.answeredAt!) / 1000)) : 0;
    await deliver(
      callsEnvelope(call, {
        event: "terminate",
        status: failed || !answered ? "FAILED" : "COMPLETED",
        ...(answered ? { start_time: String(Math.floor(call.answeredAt! / 1000)), end_time: String(Math.floor(call.endedAt / 1000)), duration } : {}),
      }),
    );
  }

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    // arquivo de mídia (URL temporária)
    if (parts[0] === "media-file") {
      if (req.headers.get("authorization") !== `Bearer ${config.token}`) return new Response("unauthorized", { status: 401 });
      const m = media.get(parts[1]);
      if (!m) return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(m.data), { headers: { "Content-Type": m.mime, "Content-Length": String(m.data.length) } });
    }
    if (!/^v\d+\.\d$/.test(parts[0] ?? "")) return new Response("not found", { status: 404 });
    if (req.headers.get("authorization") !== `Bearer ${config.token}`) return err(401, 190, "Invalid OAuth access token - Cannot parse access token");
    const node = parts[1];
    const edge = parts[2];

    if (node === config.phoneNumberId && edge === "messages" && req.method === "POST") {
      const b = (await req.json()) as Record<string, unknown>;
      if (b.status === "read") {
        reads.push(String(b.message_id));
        return Response.json({ success: true });
      }
      const to = String(b.to ?? "");
      const type = String(b.type ?? "text");
      if (!/^\d{8,15}$/.test(to)) return err(400, 100, "Invalid parameter", "to inválido");
      if (type === "text" && (b.text as { body?: string })?.body === "#erro") return err(400, 131009, "Parameter value is not valid", "Texto de erro simulado");
      if (to.endsWith("1313") && !failedOnce.has(to)) {
        failedOnce.add(to);
        return err(400, 130429, "Rate limit hit", "Limite simulado");
      }
      if (type === "template") {
        const t = b.template as { name: string; language: { code: string }; components?: { type: string; parameters: unknown[] }[] };
        const tpl = templates.find((x) => x.name === t.name && x.language === t.language?.code);
        if (!tpl || tpl.status !== "APPROVED") return err(404, 132001, "Template name does not exist in the translation", `${t.name} (${t.language?.code})`);
        const body = (tpl.components as { type: string; text?: string }[]).find((c) => c.type === "BODY");
        const need = new Set([...(body?.text ?? "").matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1])).size;
        const got = t.components?.find((c) => c.type === "body")?.parameters?.length ?? 0;
        if (need !== got) return err(400, 132000, "Number of parameters does not match the expected number of params", `esperado ${need}, recebido ${got}`);
      }
      if (["image", "audio", "video", "document", "sticker"].includes(type)) {
        const obj = b[type] as { id?: string; link?: string };
        if (obj?.id && !media.has(obj.id)) return err(400, 131053, "Media upload error", "mídia não encontrada");
      }
      if (type !== "reaction" && type !== "template") {
        // janela de 24 h é responsabilidade do app: o simulador só aceita
      }
      const m: SimMessage = { id: wamid(), to, type, body: b, at: Date.now(), phoneNumberId: node };
      sent.push(m);
      scheduleStatuses(m);
      return Response.json({ messaging_product: "whatsapp", contacts: [{ input: to, wa_id: to }], messages: [{ id: m.id, ...(type === "template" ? { message_status: "accepted" } : {}) }] });
    }

    if (node === config.phoneNumberId && edge === "calls" && req.method === "POST") {
      const b = (await req.json()) as { call_id?: string; action?: string; to?: string; session?: { sdp_type?: string; sdp?: string } };
      const sdp = b.session?.sdp ?? null;
      if (b.action === "connect") {
        if (settings.calling?.status !== "ENABLED") return err(400, 138000, "Calling is not enabled", "Ligue as chamadas no número");
        const to = String(b.to ?? "");
        if (!/^\d{8,15}$/.test(to)) return err(400, 100, "Invalid parameter", "to inválido");
        if (!callPermissions.has(to)) return err(400, 138006, "No approved call permission", "O cliente não deu permissão");
        if (!sdp?.startsWith("v=") || b.session?.sdp_type !== "offer") return err(400, 100, "Invalid parameter", "session.sdp inválida");
        const call: SimCall = { id: `wacid.SIM${randomBytes(6).toString("hex").toUpperCase()}`, phone: to, name: "", direction: "BUSINESS_INITIATED", status: "RINGING", offer: sdp, answer: null, preAccepted: null, startedAt: Date.now(), answeredAt: null, endedAt: null };
        calls.set(call.id, call);
        setTimeout(() => void deliver(envelope({ statuses: [{ id: call.id, type: "call", status: "RINGING", timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: to }] })), 50);
        return Response.json({ messaging_product: "whatsapp", calls: [{ id: call.id }] });
      }
      const call = calls.get(String(b.call_id ?? ""));
      if (!call) return err(400, 100, "Invalid parameter", "call_id desconhecido");
      if (call.status === "ENDED") return err(400, 138007, "Call already ended", "A ligação já terminou");
      switch (b.action) {
        case "pre_accept":
          if (!sdp?.startsWith("v=") || b.session?.sdp_type !== "answer") return err(400, 100, "Invalid parameter", "session.sdp inválida");
          call.preAccepted = sdp;
          return Response.json({ messaging_product: "whatsapp", success: true });
        case "accept":
          if (!sdp?.startsWith("v=")) return err(400, 100, "Invalid parameter", "session.sdp inválida");
          if (call.preAccepted && call.preAccepted !== sdp) return err(400, 100, "Invalid parameter", "A SDP do accept tem de ser igual à do pre_accept");
          call.answer = sdp;
          call.status = "ACCEPTED";
          call.answeredAt = Date.now();
          return Response.json({ messaging_product: "whatsapp", success: true });
        case "reject":
          call.status = "REJECTED";
          setTimeout(() => void terminate(call, true), 30);
          return Response.json({ messaging_product: "whatsapp", success: true });
        case "terminate":
          setTimeout(() => void terminate(call), 30);
          return Response.json({ messaging_product: "whatsapp", success: true });
      }
      return err(400, 100, "Invalid parameter", "action inválida");
    }

    if (node === config.phoneNumberId && edge === "settings" && req.method === "POST") {
      const b = (await req.json()) as { calling?: Record<string, unknown> };
      if (b.calling) settings.calling = { ...(settings.calling ?? {}), ...b.calling };
      return Response.json({ success: true });
    }

    if (node === config.phoneNumberId && edge === "smb_app_data" && req.method === "POST") {
      const b = (await req.json()) as { sync_type?: string };
      const kind = String(b.sync_type ?? "");
      if (kind !== "smb_app_state_sync" && kind !== "history") return err(400, 100, "Invalid parameter", "sync_type inválido");
      lastSync.push(kind);
      setTimeout(() => void (kind === "history" ? sendHistory() : sendAppContacts()), Math.max(config.statusDelayMs, 30));
      return Response.json({ messaging_product: "whatsapp", request_id: `REQ${randomBytes(4).toString("hex")}` });
    }

    if (node === config.phoneNumberId && edge === "media" && req.method === "POST") {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof Blob)) return err(400, 100, "Missing file");
      const data = Buffer.from(await file.arrayBuffer());
      const id = String(7000000000000 + media.size + Math.floor(Math.random() * 1000));
      media.set(id, { id, data, mime: String(fd.get("type") || file.type), filename: (file as File).name ?? "file" });
      return Response.json({ id });
    }

    if (node === config.phoneNumberId && !edge && req.method === "GET") {
      return Response.json({ id: config.phoneNumberId, display_phone_number: config.displayPhone, verified_name: config.verifiedName, quality_rating: "GREEN", messaging_limit_tier: "TIER_1K", name_status: "APPROVED", code_verification_status: "VERIFIED", throughput: { level: "STANDARD" } });
    }

    if (node === config.wabaId && edge === "subscribed_apps") return Response.json({ success: true });

    if (node === config.wabaId && edge === "message_templates") {
      if (req.method === "GET") return Response.json({ data: templates, paging: { cursors: { before: "a", after: "b" } } });
      if (req.method === "POST") {
        const b = (await req.json()) as SimTemplate;
        if (templates.some((t) => t.name === b.name && t.language === b.language)) return err(400, 100, "Template already exists", "duplicado");
        const t: SimTemplate = { id: String(9100 + templates.length), name: b.name, language: b.language, category: b.category, status: "PENDING", components: b.components };
        templates.push(t);
        setTimeout(() => {
          t.status = "APPROVED";
          void deliver({ object: "whatsapp_business_account", entry: [{ id: config.wabaId, changes: [{ field: "message_template_status_update", value: { event: "APPROVED", message_template_id: Number(t.id), message_template_name: t.name, message_template_language: t.language, reason: "NONE" } }] }] });
        }, Math.max(config.statusDelayMs * 3, 50));
        return Response.json({ id: t.id, status: "PENDING", category: t.category });
      }
      if (req.method === "DELETE") {
        const name = url.searchParams.get("name");
        const hsm = url.searchParams.get("hsm_id");
        for (let i = templates.length - 1; i >= 0; i--) if (templates[i].name === name && (!hsm || templates[i].id === hsm)) templates.splice(i, 1);
        return Response.json({ success: true });
      }
    }

    // GET /{media-id}
    if (media.has(node) && req.method === "GET") {
      const m = media.get(node)!;
      return Response.json({ messaging_product: "whatsapp", url: `${url.origin}/media-file/${m.id}`, mime_type: m.mime, sha256: createHash("sha256").update(m.data).digest("hex"), file_size: m.data.length, id: m.id });
    }
    return err(400, 100, `Unsupported request: ${req.method} ${url.pathname}`);
  }

  // ───────── Lado do cliente (o "celular") ─────────

  function addMedia(data: Buffer, mime: string, filename = "arquivo"): string {
    const id = String(8000000000000 + media.size + Math.floor(Math.random() * 1000));
    media.set(id, { id, data, mime, filename });
    return id;
  }

  /** Coexistência: contatos salvos no app do celular. */
  async function sendAppContacts() {
    await deliver(
      envelope(
        {
          state_sync: [
            { type: "contact", contact: { full_name: "Rafaela Costa", first_name: "Rafaela", phone_number: "5541992223333" }, action: "add", metadata: { timestamp: String(Math.floor(Date.now() / 1000)) } },
            { type: "contact", contact: { full_name: "Lucas Andrade", first_name: "Lucas", phone_number: "5551993334444" }, action: "add", metadata: { timestamp: String(Math.floor(Date.now() / 1000)) } },
          ],
        },
        "smb_app_state_sync",
      ),
    );
  }

  /** Coexistência: histórico das conversas do app, em duas fases. */
  async function sendHistory() {
    const biz = config.displayPhone.replace(/\D/g, "");
    const day = 86400;
    const now = Math.floor(Date.now() / 1000);
    const msg = (id: string, from: string, at: number, text: string, status?: string) => ({ from, id: `wamid.HIST${id}`, timestamp: String(at), type: "text", text: { body: text }, ...(status ? { history_context: { status } } : {}) });
    await deliver(
      envelope(
        {
          history: [
            {
              metadata: { phase: 0, chunk_order: 1, progress: 50 },
              threads: [
                {
                  id: "5541992223333",
                  messages: [
                    msg("A1", "5541992223333", now - 20 * day, "Oi! Vi o anúncio do pacote para Bonito, ainda tem vaga em setembro?"),
                    msg("A2", biz, now - 20 * day + 600, "Oi, Rafaela! Tem sim, saída dia 12. Te mando os detalhes?", "READ"),
                    msg("A3", "5541992223333", now - 20 * day + 900, "Manda sim, por favor"),
                  ],
                },
              ],
            },
          ],
        },
        "history",
      ),
    );
    await sleep(Math.max(config.statusDelayMs, 30));
    await deliver(
      envelope(
        {
          history: [
            {
              metadata: { phase: 2, chunk_order: 1, progress: 100 },
              threads: [{ id: "5551993334444", messages: [msg("B1", "5551993334444", now - 90 * day, "Bom dia, vocês fazem cruzeiro pela costa brasileira?"), msg("B2", biz, now - 90 * day + 1200, "Bom dia, Lucas! Fazemos sim. Quantas pessoas?", "DELIVERED")] }],
            },
          ],
        },
        "history",
      ),
    );
  }

  /** Cliente liga para a agência pelo WhatsApp (o navegador do "celular" manda a oferta SDP). */
  async function customerCalls(from: string, name: string, sdp: string) {
    const call: SimCall = { id: `wacid.SIM${randomBytes(6).toString("hex").toUpperCase()}`, phone: from, name, direction: "USER_INITIATED", status: "RINGING", offer: sdp, answer: null, preAccepted: null, startedAt: Date.now(), answeredAt: null, endedAt: null };
    calls.set(call.id, call);
    const result = await deliver(callsEnvelope(call, { event: "connect", session: { sdp_type: "offer", sdp } }));
    return { call, result };
  }

  /** Cliente atende a ligação da agência (manda a resposta SDP). */
  async function customerAnswers(callId: string, sdp: string) {
    const call = calls.get(callId);
    if (!call || call.status !== "RINGING") return null;
    call.answer = sdp;
    call.status = "ACCEPTED";
    call.answeredAt = Date.now();
    await deliver(envelope({ statuses: [{ id: call.id, type: "call", status: "ACCEPTED", timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: call.phone }] }));
    await deliver(callsEnvelope(call, { event: "connect", session: { sdp_type: "answer", sdp } }));
    return call;
  }

  /** Cliente recusa a ligação da agência ou desliga. */
  async function customerHangsUp(callId: string) {
    const call = calls.get(callId);
    if (!call || call.status === "ENDED") return null;
    if (call.status === "RINGING" && call.direction === "BUSINESS_INITIATED") {
      call.status = "REJECTED";
      await deliver(envelope({ statuses: [{ id: call.id, type: "call", status: "REJECTED", timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: call.phone }] }));
    }
    await terminate(call);
    return call;
  }

  /** Cliente manda mensagem para a agência (gera o webhook assinado). */
  async function customerSends(from: string, name: string, message: Record<string, unknown>) {
    const perm = (message.interactive as { type?: string; call_permission_reply?: { response?: string } } | undefined) ?? null;
    if (perm?.type === "call_permission_reply") {
      if (perm.call_permission_reply?.response === "accept") callPermissions.add(from);
      else callPermissions.delete(from);
    }
    const id = wamid();
    const payload = envelope({ contacts: [{ profile: { name }, wa_id: from }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), ...message }] });
    const result = await deliver(payload);
    return { id, result };
  }

  return {
    config,
    sent,
    reads,
    media,
    templates,
    webhooks,
    handle,
    deliver,
    envelope,
    statusPayload,
    addMedia,
    customerSends,
    calls,
    callPermissions,
    settings,
    get syncRequests() {
      return lastSync;
    },
    customerCalls,
    customerAnswers,
    customerHangsUp,
    /** Entrega os status que ficaram na fila (modo de teste). */
    async flush() {
      while (queue.length) await queue.shift()!();
    },
    setWebhookHandler(h: typeof onWebhook) {
      onWebhook = h;
    },
    reset() {
      sent.length = 0;
      reads.length = 0;
      webhooks.length = 0;
      failedOnce.clear();
      calls.clear();
      callPermissions.clear();
      settings.calling = null;
      lastSync = [];
    },
  };
}

export type MetaSimulator = ReturnType<typeof createMetaSimulator>;

export type SimCall = {
  id: string;
  phone: string;
  name: string;
  direction: "USER_INITIATED" | "BUSINESS_INITIATED";
  status: "RINGING" | "ACCEPTED" | "REJECTED" | "ENDED";
  offer: string | null;
  answer: string | null;
  preAccepted: string | null;
  startedAt: number;
  answeredAt: number | null;
  endedAt: number | null;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
