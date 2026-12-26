/**
 * Formulários da Meta (Lead Ads) simulados: token, página, formulários, leads, inscrição e aviso assinado.
 * Também o Direct do Instagram ligado à página: perfil, envio, anexos e mensagens do cliente (objeto "instagram"),
 * e os comentários nos posts: aviso de comentário, resposta privada (uma por comentário) e resposta pública.
 * Usado pelo servidor local (server.ts) e por tests/whatsapp-leads.test.ts. Nunca fala com a Meta.
 */
import { createHmac } from "node:crypto";

type Answer = { name: string; values: string[] };
export type SimLead = { id: string; form_id: string; created_time: string; ad_id?: string; ad_name?: string; campaign_id?: string; campaign_name?: string; field_data: Answer[]; test?: boolean };

const QUESTIONS = [
  { key: "voce_ja_tem_passaporte_valido?", label: "Você já tem passaporte válido?", type: "CUSTOM", options: [{ key: "sim,_e_ja_tenho_data", value: "Sim, e já tenho data" }, { key: "nao", value: "Não" }] },
  { key: "para_qual_destino_voce_quer_ir?", label: "Para qual destino você quer ir?", type: "CUSTOM", options: [{ key: "paris", value: "Paris" }, { key: "dubai", value: "Dubai" }] },
  { key: "em_que_mes_voce_pretende_viajar?", label: "Em que mês você pretende viajar?", type: "CUSTOM", options: [{ key: "março_de_2027", value: "Março de 2027" }] },
  { key: "quantas_pessoas_vao_viajar?", label: "Quantas pessoas vão viajar?", type: "CUSTOM", options: [{ key: "2", value: "2" }, { key: "3_ou_mais", value: "3 ou mais" }] },
  { key: "qual_o_orcamento_por_pessoa?", label: "Qual o orçamento por pessoa?", type: "CUSTOM", options: [{ key: "de_r$_6_mil_a_r$_10_mil", value: "De R$ 6 mil a R$ 10 mil" }] },
  { key: "email", label: "Email", type: "EMAIL" },
  { key: "full_name", label: "Nome completo", type: "FULL_NAME" },
  { key: "phone_number", label: "Número de telefone", type: "PHONE" },
];

export function createLeadSimulator() {
  const config = {
    appId: "700000000000001",
    secret: "abcdef0123456789abcdef0123456789",
    userToken: "SIMUSER0123456789abcdefghijklmnopqrstuvwxyz",
    /** Token curto que sai do "Entrar com o Facebook" (vira o userToken na troca por longa duração). */
    shortToken: "SIMUSERSHORT0123456789abcdefghijklmnopqrstu",
    pageToken: "SIMPAGE0123456789abcdefghijklmnopqrstuvwxyz",
    pageId: "847000000000001",
    scopes: ["leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads", "instagram_basic", "instagram_manage_messages", "pages_messaging", "instagram_manage_comments"],
    /** Instagram profissional ligado à página (null = página sem Instagram). */
    ig: { id: "17841400000000001", username: "arcanu.sim" } as { id: string; username: string } | null,
    /** Falhas para testar. */
    down: false,
    invalidToken: false,
    denyAds: false,
    pageSize: 100,
  };
  const forms = [
    { id: "900000000000021", name: "2.1 Passagens 2027 | Qualificado", status: "ACTIVE", questions: QUESTIONS },
    { id: "900000000000010", name: "Antigo", status: "ARCHIVED", questions: QUESTIONS },
  ];
  const leads = new Map<string, SimLead>();
  const calls: string[] = [];
  let subscription: { callback_url: string; fields: string[] } | null = null;
  let igSubscription: { callback_url: string; fields: string[] } | null = null;
  /** O que a conta mandou pelo Direct. */
  const igSent: { to: string; mid: string; message: Record<string, unknown> }[] = [];
  /** Perfis de quem escreve no Direct (IGSID → nome e @). */
  const igProfiles = new Map<string, { name: string; username: string }>();
  /** Posts e reels da conta. */
  const igPosts = [
    { id: "18000000000000101", caption: "Paris em março: roteiro de 7 dias com tudo incluso ✈️\nComente EU QUERO que eu te mando no Direct", media_type: "IMAGE", media_product_type: "FEED", color: "#e85d75", label: "Paris" },
    { id: "18000000000000102", caption: "Dubai com 30% off só esta semana", media_type: "VIDEO", media_product_type: "REELS", color: "#f2a541", label: "Dubai" },
    { id: "18000000000000103", caption: "Cancún para a família toda 🏝️", media_type: "CAROUSEL_ALBUM", media_product_type: "FEED", color: "#2bb3a3", label: "Cancún" },
    { id: "18000000000000104", caption: "Lisboa e Porto em 10 dias", media_type: "IMAGE", media_product_type: "FEED", color: "#5b7cfa", label: "Lisboa" },
  ];
  /** Comentários recebidos: quem comentou, onde, e se já ganhou a resposta privada. */
  const igComments = new Map<string, { from: string; username: string; text: string; mediaId: string; at: number; privateReply: string | null }>();
  /** Respostas públicas que a conta deixou nos comentários. */
  const igReplies: { commentId: string; id: string; message: string }[] = [];
  let pageFields: string[] = [];
  let verify: (url: string) => Promise<{ status: number; body: string }> = async (url) => {
    const r = await fetch(url);
    return { status: r.status, body: await r.text() };
  };
  let deliver: (url: string, raw: string, signature: string) => Promise<unknown> = (url, raw, signature) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature }, body: raw });
  let seq = 0;
  /** Códigos do login: cada um vale uma vez e só para o endereço de retorno pedido. */
  const codes = new Map<string, string>();

  const fail = (status: number, code: number, message: string, sub?: number) => Response.json({ error: { message, type: "OAuthException", code, ...(sub ? { error_subcode: sub } : {}), fbtrace_id: "SIM" } }, { status });
  const sign = (raw: string, secret = config.secret) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

  /** O POST que a Meta manda (ids sem aspas, como na vida real). */
  function payload(l: SimLead, pageId = config.pageId): string {
    const t = Math.floor(new Date(l.created_time).getTime() / 1000);
    return `{"object":"page","entry":[{"id":"${pageId}","time":${t},"changes":[{"field":"leadgen","value":{"leadgen_id":${l.id},"page_id":${pageId},"form_id":${l.form_id},${l.ad_id ? `"ad_id":${l.ad_id},"adgroup_id":${l.ad_id},` : ""}"created_time":${t}}}]}]}`;
  }

  /** Cliente preenche o formulário. notify=false simula aviso perdido. */
  async function submit(o: { phone?: string; name?: string; email?: string; answers?: Record<string, string>; at?: Date; ad?: string | null; formId?: string; test?: boolean; raw?: Answer[]; notify?: boolean } = {}): Promise<SimLead> {
    // maior que 2^53: arredondar o número faria o lead sumir
    const id = `90071992547409${String(93 + seq++).padStart(4, "0")}`;
    const a = { "voce_ja_tem_passaporte_valido?": "sim,_e_ja_tenho_data", "para_qual_destino_voce_quer_ir?": "paris", "em_que_mes_voce_pretende_viajar?": "março_de_2027", "quantas_pessoas_vao_viajar?": "2", "qual_o_orcamento_por_pessoa?": "de_r$_6_mil_a_r$_10_mil", ...o.answers };
    const l: SimLead = {
      id,
      form_id: o.formId ?? forms[0].id,
      created_time: (o.at ?? new Date()).toISOString().replace(/\.\d+Z$/, "+0000"),
      ...(o.ad === null || o.test ? {} : { ad_id: "120000000000001", ad_name: o.ad ?? "A | Paris 1 | Oferta", campaign_id: "120000000000009", campaign_name: "Passagens 2027" }),
      field_data: o.raw ?? [...Object.entries(a).map(([name, v]) => ({ name, values: [v] })), { name: "email", values: [o.email ?? "maria@example.com"] }, { name: "full_name", values: [o.name ?? "Maria Souza"] }, { name: "phone_number", values: [o.phone ?? "+5511987654321"] }],
      test: o.test,
    };
    leads.set(id, l);
    if (o.notify !== false && subscription && pageFields.includes("leadgen")) {
      const raw = payload(l);
      await deliver(subscription.callback_url, raw, sign(raw));
    }
    return l;
  }

  const view = (l: SimLead, fields: string) => Object.fromEntries(Object.entries(l).filter(([k]) => fields.split(",").includes(k)));

  /** null = não é daqui (o simulador do WhatsApp responde). */
  async function handle(req: Request): Promise<Response | null> {
    const url = new URL(req.url);
    const [version, node, edge] = url.pathname.split("/").filter(Boolean);
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const app = token.startsWith(`${config.appId}|`);
    if (!/^v\d+\.\d$/.test(version ?? "") || !(app || token.startsWith("SIMUSER") || token.startsWith("SIMPAGE"))) return null;
    const raw = req.method === "POST" ? await req.text() : "";
    const ctype = req.headers.get("content-type") ?? "";
    const json = ctype.includes("application/json") && raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const p = req.method === "POST" && !json && !ctype.includes("multipart/") ? new URLSearchParams(raw) : url.searchParams;
    calls.push(`${req.method} ${node}${edge ? `/${edge}` : ""}`);
    if (config.down) return fail(503, 2, "Service temporarily unavailable");
    if (app) {
      if (token !== `${config.appId}|${config.secret}`) return fail(400, 1, "Error validating client secret.");
      if (node === "debug_token") {
        const t = p.get("input_token");
        if (t === config.shortToken) return Response.json({ data: { app_id: config.appId, type: "USER", expires_at: Math.floor(Date.now() / 1000) + 3600, is_valid: true, scopes: config.scopes } });
        return Response.json({ data: { app_id: config.appId, type: t === config.pageToken ? "PAGE" : "SYSTEM_USER", expires_at: 0, is_valid: true, scopes: config.scopes } });
      }
      if (node === "oauth" && edge === "access_token") {
        if (p.get("client_id") !== config.appId || p.get("client_secret") !== config.secret) return fail(400, 1, "Error validating client secret.");
        if (p.get("grant_type") === "fb_exchange_token") return p.get("fb_exchange_token") === config.shortToken ? Response.json({ access_token: config.userToken, token_type: "bearer", expires_in: 5_183_944 }) : fail(400, 190, "Invalid OAuth access token.");
        const code = p.get("code") ?? "";
        const uri = codes.get(code);
        if (!uri) return fail(400, 100, "This authorization code has been used.", 36009);
        if (uri !== p.get("redirect_uri")) return fail(400, 100, "Error validating verification code. Please make sure your redirect_uri is identical to the one you used in the OAuth dialog request", 36008);
        codes.delete(code);
        return Response.json({ access_token: config.shortToken, token_type: "bearer", expires_in: 3600 });
      }
      if (node === config.appId && edge === "subscriptions") {
        const list = (o: string, sub: typeof subscription) => (sub ? [{ object: o, callback_url: sub.callback_url, active: true, fields: sub.fields.map((name) => ({ name, version: "v26.0" })) }] : []);
        if (req.method === "GET") return Response.json({ data: [...list("page", subscription), ...list("instagram", igSubscription)] });
        const cb = p.get("callback_url")!;
        const u = new URL(cb);
        u.searchParams.set("hub.mode", "subscribe");
        u.searchParams.set("hub.verify_token", p.get("verify_token") ?? "");
        u.searchParams.set("hub.challenge", "4321");
        const v = await verify(u.href).catch(() => ({ status: 0, body: "" }));
        if (v.status !== 200 || v.body !== "4321") return fail(400, 2200, "(#2200) Callback verification failed");
        const sub = { callback_url: cb, fields: (p.get("fields") ?? "").split(",") };
        if (p.get("object") === "instagram") igSubscription = sub;
        else subscription = sub;
        return Response.json({ success: true });
      }
      return fail(400, 100, "Unsupported app request");
    }
    if (config.invalidToken || (token !== config.userToken && token !== config.pageToken && token !== config.shortToken)) return fail(401, 190, "Error validating access token: Session has expired");
    if ((p.get("appsecret_proof") ?? url.searchParams.get("appsecret_proof")) !== createHmac("sha256", config.secret).update(token).digest("hex")) return fail(400, 100, "Invalid appsecret_proof provided in the API argument");
    if (node === "app") return Response.json({ id: config.appId, name: "App simulado" });
    if (node === "me" && edge === "accounts") return Response.json({ data: [{ id: config.pageId, name: "Arcanu (simulada)", access_token: config.pageToken }] });
    if (node === "me") return Response.json({ id: config.pageId, name: "Arcanu (simulada)" });
    // ── Direct do Instagram ──
    if (node === config.pageId && !edge && (url.searchParams.get("fields") ?? "").startsWith("instagram_business_account")) {
      if (!config.scopes.includes("instagram_basic")) return fail(403, 10, "(#10) Requires instagram_basic permission");
      return Response.json({ id: config.pageId, ...(config.ig ? { instagram_business_account: { id: config.ig.id, username: config.ig.username } } : {}) });
    }
    if (node === config.pageId && edge === "message_attachments" && req.method === "POST") {
      if (!raw.includes("instagram")) return fail(400, 100, "(#100) platform is required");
      return Response.json({ attachment_id: `1800000000${String(++seq).padStart(5, "0")}` });
    }
    if (node === config.pageId && edge === "messages" && req.method === "POST") {
      if (!config.scopes.includes("instagram_manage_messages")) return fail(403, 10, "(#10) Requires instagram_manage_messages permission", 2018278);
      const b = json ?? {};
      const commentId = (b.recipient as { comment_id?: string } | undefined)?.comment_id;
      if (commentId) {
        // resposta privada: uma por comentário, até 7 dias
        const c = igComments.get(String(commentId));
        if (!c) return fail(400, 100, "(#100) Invalid comment id");
        if (c.privateReply) return fail(400, 100, "(#100) This comment already has a private reply");
        if (Date.now() - c.at > 7 * 86400_000) return fail(400, 100, "(#100) The comment is too old to reply privately");
        const mid = `aWdfZAG1faXRlbTpQUlY${String(++seq).padStart(6, "0")}`;
        c.privateReply = mid;
        igProfiles.set(c.from, igProfiles.get(c.from) ?? { name: c.username, username: c.username });
        igSent.push({ to: c.from, mid, message: { ...((b.message ?? {}) as Record<string, unknown>), comment_id: commentId } });
        return Response.json({ recipient_id: c.from, message_id: mid });
      }
      const to = String((b.recipient as { id?: string } | undefined)?.id ?? "");
      if (b.sender_action) return Response.json({ recipient_id: to });
      if (!igProfiles.has(to)) return fail(400, 100, "No matching user found", 2534014);
      const mid = `aWdfZAG1faXRlbTpTSU0${String(++seq).padStart(6, "0")}`;
      igSent.push({ to, mid, message: (b.message ?? {}) as Record<string, unknown> });
      return Response.json({ recipient_id: to, message_id: mid });
    }
    if (igComments.has(node ?? "") && edge === "replies" && req.method === "POST") {
      if (!config.scopes.includes("instagram_manage_comments")) return fail(403, 10, "(#10) Requires instagram_manage_comments permission");
      const id = `1790000000${String(++seq).padStart(7, "0")}`;
      igReplies.push({ commentId: node!, id, message: String((json ?? {}).message ?? p.get("message") ?? "") });
      return Response.json({ id });
    }
    if (config.ig && node === config.ig.id && edge === "media" && req.method === "GET") {
      if (!config.scopes.includes("instagram_basic")) return fail(403, 10, "(#10) Requires instagram_basic permission");
      const thumb = (color: string, label: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${color}"/><text x="60" y="68" font-family="sans-serif" font-size="20" font-weight="700" fill="white" text-anchor="middle">${label}</text></svg>`)}`;
      return Response.json({
        data: igPosts.map((m, i) => ({
          id: m.id,
          caption: m.caption,
          media_type: m.media_type,
          media_product_type: m.media_product_type,
          ...(m.media_type === "VIDEO" ? { thumbnail_url: thumb(m.color, m.label) } : { media_url: thumb(m.color, m.label) }),
          permalink: `https://www.instagram.com/p/SIM${i + 1}/`,
          timestamp: new Date(Date.now() - (i + 1) * 86400_000).toISOString().replace(/\.\d+Z$/, "+0000"),
        })),
      });
    }
    const post = igPosts.find((m) => m.id === node);
    if (post && !edge && req.method === "GET") return Response.json({ id: post.id, caption: post.caption, permalink: `https://www.instagram.com/p/SIM${igPosts.indexOf(post) + 1}/` });
    if (igProfiles.has(node ?? "") && !edge) {
      const pr = igProfiles.get(node!)!;
      return Response.json({ id: node, name: pr.name, username: pr.username });
    }
    if (!config.scopes.includes("leads_retrieval")) return fail(403, 200, "(#200) Requires leads_retrieval permission to manage the object");
    if (node === config.pageId && edge === "leadgen_forms") return Response.json({ data: forms.map(({ id, name, status }) => ({ id, name, status })) });
    if (node === config.pageId && edge === "subscribed_apps") {
      if (req.method === "GET") return Response.json({ data: pageFields.length ? [{ id: config.appId, subscribed_fields: pageFields }] : [] });
      pageFields = req.method === "DELETE" ? [] : (p.get("subscribed_fields") ?? "").split(",");
      return Response.json({ success: true });
    }
    const fields = p.get("fields") ?? "id,created_time,form_id,field_data";
    if (config.denyAds && /ad_name|campaign/.test(fields)) return fail(403, 200, "(#200) Requires ads_management permission");
    const form = forms.find((f) => f.id === node);
    if (form && edge === "test_leads") {
      if (req.method === "GET") return Response.json({ data: [...leads.values()].filter((l) => l.test && l.form_id === form.id).map((l) => ({ id: l.id })) });
      if ([...leads.values()].some((l) => l.test && l.form_id === form.id)) return fail(400, 100, "Test lead already exists");
      const raw = p.get("field_data") ? (JSON.parse(p.get("field_data")!) as Answer[]) : form.questions.map((q) => ({ name: q.key, values: [`<test lead: dummy data for ${q.key}>`] }));
      const l = await submit({ test: true, raw, formId: form.id });
      return Response.json({ id: l.id });
    }
    if (form && edge === "leads") {
      const since = (JSON.parse(p.get("filtering") ?? "[]") as { value: number }[])[0]?.value ?? 0;
      const list = [...leads.values()].filter((l) => !l.test && l.form_id === form.id && new Date(l.created_time).getTime() / 1000 > since).reverse();
      const from = Number(p.get("after") ?? 0);
      const to = from + config.pageSize;
      return Response.json({ data: list.slice(from, to).map((l) => view(l, fields)), paging: { cursors: { after: String(to) }, ...(to < list.length ? { next: "https://graph.facebook.com/next" } : {}) } });
    }
    if (form) return Response.json({ id: form.id, name: form.name, status: form.status, questions: form.questions });
    const lead = leads.get(node);
    if (lead && req.method === "DELETE") return Response.json({ success: leads.delete(node) });
    if (lead) return Response.json(view(lead, fields));
    return fail(400, 100, `Unsupported get request. Object with ID '${node}' does not exist`, 33);
  }

  /** Cliente manda mensagem no Direct (texto, anexo, reação ou leitura). Só chega se a página e o app estiverem inscritos. */
  async function igMessage(o: { from?: string; name?: string; username?: string; text?: string; attachment?: { type: string; url: string }; reactTo?: string; readUpTo?: string } = {}): Promise<{ mid: string | null; delivered: boolean }> {
    if (!config.ig) throw new Error("A página simulada não tem Instagram");
    const from = o.from ?? "991000000000001";
    igProfiles.set(from, { name: o.name ?? "Joana Viajante", username: o.username ?? "joana.viaja" });
    const at = Date.now();
    let event: Record<string, unknown>;
    let mid: string | null = null;
    if (o.reactTo) event = { reaction: { mid: o.reactTo, action: "react", reaction: "love", emoji: "❤️" } };
    else if (o.readUpTo) event = { read: { mid: o.readUpTo } };
    else {
      mid = `aWdfZAG1faXRlbTpDTEk${String(++seq).padStart(6, "0")}`;
      event = { message: { mid, ...(o.text != null ? { text: o.text } : {}), ...(o.attachment ? { attachments: [{ type: o.attachment.type, payload: { url: o.attachment.url } }] } : {}) } };
    }
    const body = JSON.stringify({ object: "instagram", entry: [{ id: config.ig.id, time: at, messaging: [{ sender: { id: from }, recipient: { id: config.ig.id }, timestamp: at, ...event }] }] });
    const ok = !!igSubscription && igSubscription.fields.includes("messages") && pageFields.includes("messages");
    if (ok) await deliver(igSubscription!.callback_url, body, sign(body));
    return { mid, delivered: ok };
  }

  /** Alguém comenta num post. Só chega se o app estiver inscrito no campo "comments" do Instagram. */
  async function igComment(o: { from?: string; username?: string; text?: string; mediaId?: string; parentId?: string; at?: Date; fromAccount?: boolean } = {}): Promise<{ commentId: string; delivered: boolean }> {
    if (!config.ig) throw new Error("A página simulada não tem Instagram");
    const from = o.fromAccount ? config.ig.id : (o.from ?? "17841499000000001");
    const username = o.fromAccount ? config.ig.username : (o.username ?? "joana.viaja");
    const commentId = `1789000000${String(++seq).padStart(7, "0")}`;
    const mediaId = o.mediaId ?? igPosts[0].id;
    const at = (o.at ?? new Date()).getTime();
    igComments.set(commentId, { from, username, text: o.text ?? "Eu quero!", mediaId, at, privateReply: null });
    const value = { from: { id: from, username }, media: { id: mediaId, media_product_type: igPosts.find((m) => m.id === mediaId)?.media_product_type ?? "FEED" }, id: commentId, text: o.text ?? "Eu quero!", ...(o.parentId ? { parent_id: o.parentId } : {}) };
    const body = JSON.stringify({ object: "instagram", entry: [{ id: config.ig.id, time: Math.floor(at / 1000), changes: [{ field: "comments", value }] }] });
    const ok = !!igSubscription && igSubscription.fields.includes("comments") && pageFields.length > 0;
    if (ok) await deliver(igSubscription!.callback_url, body, sign(body));
    return { commentId, delivered: ok };
  }

  /** A pessoa aprova na "janela da Meta": devolve o código que volta no endereço de retorno. */
  function authorize(redirectUri: string): string {
    const code = `SIMCODE${String(++seq).padStart(6, "0")}`;
    codes.set(code, redirectUri);
    return code;
  }

  return {
    config,
    authorize,
    forms,
    leads,
    calls,
    handle,
    submit,
    igMessage,
    igComment,
    igComments,
    igReplies,
    igPosts,
    igSent,
    igProfiles,
    get igSubscription() {
      return igSubscription;
    },
    payload,
    sign,
    get subscription() {
      return subscription;
    },
    set subscription(v) {
      subscription = v;
    },
    get pageFields() {
      return pageFields;
    },
    set pageFields(v) {
      pageFields = v;
    },
    setVerifier(v: typeof verify) {
      verify = v;
    },
    setDelivery(d: typeof deliver) {
      deliver = d;
    },
  };
}
