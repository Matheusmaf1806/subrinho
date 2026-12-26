/**
 * Formulários da Meta (Lead Ads) simulados: token, página, formulários, leads, inscrição e aviso assinado.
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
    scopes: ["leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads"],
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
    const p = req.method === "POST" ? new URLSearchParams(await req.text()) : url.searchParams;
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
        if (req.method === "GET") return Response.json({ data: subscription ? [{ object: "page", callback_url: subscription.callback_url, active: true, fields: subscription.fields.map((name) => ({ name, version: "v26.0" })) }] : [] });
        const cb = p.get("callback_url")!;
        const u = new URL(cb);
        u.searchParams.set("hub.mode", "subscribe");
        u.searchParams.set("hub.verify_token", p.get("verify_token") ?? "");
        u.searchParams.set("hub.challenge", "4321");
        const v = await verify(u.href).catch(() => ({ status: 0, body: "" }));
        if (v.status !== 200 || v.body !== "4321") return fail(400, 2200, "(#2200) Callback verification failed");
        subscription = { callback_url: cb, fields: (p.get("fields") ?? "").split(",") };
        return Response.json({ success: true });
      }
      return fail(400, 100, "Unsupported app request");
    }
    if (config.invalidToken || (token !== config.userToken && token !== config.pageToken && token !== config.shortToken)) return fail(401, 190, "Error validating access token: Session has expired");
    if (p.get("appsecret_proof") !== createHmac("sha256", config.secret).update(token).digest("hex")) return fail(400, 100, "Invalid appsecret_proof provided in the API argument");
    if (node === "app") return Response.json({ id: config.appId, name: "App simulado" });
    if (node === "me" && edge === "accounts") return Response.json({ data: [{ id: config.pageId, name: "Arcanu (simulada)", access_token: config.pageToken }] });
    if (node === "me") return Response.json({ id: config.pageId, name: "Arcanu (simulada)" });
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
