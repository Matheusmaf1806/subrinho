/**
 * Servidor do simulador da Meta para desenvolvimento: imita a Graph API (o app aponta para cá com
 * WHATSAPP_GRAPH_BASE) e tem um "celular" em http://localhost:4545 para mandar mensagens como cliente.
 * Nunca fala com a Meta de verdade.
 *
 *   SIM_PORT=4545 APP_URL=http://localhost:3100 DATABASE_URL=… npx tsx scripts/meta-sim/server.ts
 *
 * O endereço do webhook é descoberto no banco (wa_accounts com o phone_number_id do simulador);
 * crie a conexão antes com `npx tsx scripts/meta-sim/setup.ts`.
 */
import { createServer, type IncomingMessage } from "node:http";
import { Pool } from "pg";
import { createLeadSimulator } from "./leads";
import { createMetaSimulator } from "./simulator";

const PORT = Number(process.env.SIM_PORT ?? 4545);
const APP_URL = (process.env.APP_URL ?? "http://localhost:3100").replace(/\/$/, "");
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, max: 2 }) : null;

const sim = createMetaSimulator({ statusDelayMs: Number(process.env.SIM_STATUS_DELAY_MS ?? 900) });

const leadSim = createLeadSimulator();

type Bubble = { id: string; dir: "in" | "out"; type: string; text: string; at: number; status?: string; media?: string | null; mime?: string | null; filename?: string | null; buttons?: string[]; replyTo?: string | null; reaction?: string | null; options?: { id: string; title: string; description?: string }[]; listButton?: string; permission?: boolean };
const log = new Map<string, Bubble[]>(); // por número do cliente
const customers = new Map<string, string>([
  ["5511987654321", "Maria Souza"],
  ["5521998765432", "João Pereira"],
  ["5531991112222", "Carla Mendes"],
]);
const statusOf = new Map<string, string>();

function push(phone: string, b: Bubble) {
  const list = log.get(phone) ?? [];
  list.push(b);
  log.set(phone, list.slice(-400));
}

async function webhookUrl(): Promise<string | null> {
  if (process.env.SIM_WEBHOOK_URL) return process.env.SIM_WEBHOOK_URL;
  if (!pool) return null;
  const r = await pool.query<{ webhook_key: string }>("select webhook_key from wa_accounts where phone_number_id = $1 limit 1", [sim.config.phoneNumberId]);
  return r.rows[0] ? `${APP_URL}/api/whatsapp/webhook/${r.rows[0].webhook_key}` : null;
}

// entrega dos webhooks ao app (descobre a URL a cada envio: a conexão pode ter sido recriada)
sim.setWebhookHandler(async (raw, signature) => {
  // status de leitura também aparecem no celular
  try {
    const p = JSON.parse(raw) as { entry?: { changes?: { value?: { statuses?: { id: string; status: string }[] } }[] }[] };
    for (const s of p.entry?.[0]?.changes?.[0]?.value?.statuses ?? []) statusOf.set(s.id, s.status);
  } catch {
    // ignora
  }
  const url = await webhookUrl();
  if (!url) {
    console.warn("[sim] sem conexão no banco: rode scripts/meta-sim/setup.ts");
    return 0;
  }
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature }, body: raw });
    if (!r.ok) console.warn("[sim] webhook respondeu", r.status, await r.text().catch(() => ""));
    return r.status;
  } catch (e) {
    console.warn("[sim] webhook falhou:", (e as Error).message);
    return 0;
  }
});

function describe(body: Record<string, unknown>): Omit<Bubble, "id" | "dir" | "at"> {
  const type = String(body.type);
  const o = (body[type] ?? {}) as Record<string, unknown>;
  const ctx = (body.context as { message_id?: string } | undefined)?.message_id ?? null;
  switch (type) {
    case "text":
      return { type, text: String(o.body ?? ""), replyTo: ctx };
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      const id = String(o.id ?? "");
      const m = sim.media.get(id);
      return { type, text: String(o.caption ?? ""), media: id ? `/sim-media/${id}` : String(o.link ?? ""), mime: m?.mime ?? null, filename: String(o.filename ?? m?.filename ?? ""), replyTo: ctx };
    }
    case "template": {
      const t = o as { name: string; language: { code: string }; components?: { type: string; parameters?: { type: string; text?: string; image?: { id?: string } }[] }[] };
      const tpl = sim.templates.find((x) => x.name === t.name);
      const comps = (tpl?.components ?? []) as { type: string; text?: string; format?: string; buttons?: { text: string }[] }[];
      const bodyText = comps.find((c) => c.type === "BODY")?.text ?? "";
      const params = t.components?.find((c) => c.type === "body")?.parameters ?? [];
      let i = 0;
      const text = bodyText.replace(/\{\{\s*\w+\s*\}\}/g, () => params[i++]?.text ?? "");
      const headerImg = t.components?.find((c) => c.type === "header")?.parameters?.[0]?.image?.id;
      return { type, text, media: headerImg ? `/sim-media/${headerImg}` : null, mime: headerImg ? sim.media.get(headerImg)?.mime ?? "image/jpeg" : null, buttons: comps.find((c) => c.type === "BUTTONS")?.buttons?.map((b) => b.text) ?? [] };
    }
    case "location":
      return { type, text: `📍 ${o.name ?? "Localização"} ${o.address ?? ""} (${o.latitude}, ${o.longitude})` };
    case "contacts": {
      const list = (o as unknown as { name: { formatted_name: string }; phones: { phone: string }[] }[]) ?? [];
      return { type, text: `👤 ${Array.isArray(body.contacts) ? (body.contacts as { name: { formatted_name: string }; phones: { phone: string }[] }[]).map((c) => `${c.name?.formatted_name} ${c.phones?.[0]?.phone ?? ""}`).join(", ") : list}` };
    }
    case "reaction":
      return { type, text: "", reaction: String(o.emoji ?? ""), replyTo: String(o.message_id ?? "") };
    case "interactive": {
      const i = o as { type?: string; body?: { text?: string }; action?: { button?: string; buttons?: { reply: { id: string; title: string } }[]; sections?: { rows: { id: string; title: string; description?: string }[] }[] } };
      if (i.type === "list") return { type, text: String(i.body?.text ?? ""), options: (i.action?.sections ?? []).flatMap((s) => s.rows.map((r) => ({ id: r.id, title: r.title, description: r.description ?? "" }))), listButton: i.action?.button ?? "Ver opções" };
      if (i.type === "button") return { type, text: String(i.body?.text ?? ""), options: (i.action?.buttons ?? []).map((x) => ({ id: x.reply.id, title: x.reply.title })) };
      if (i.type === "call_permission_request") return { type, text: `📞 ${i.body?.text ?? "A empresa pede permissão para ligar para você"}`, options: [{ id: "accept", title: "Permitir ligações" }, { id: "reject", title: "Não permitir" }], permission: true };
      return { type, text: `[interativa ${i.type ?? ""}]` };
    }
    default:
      return { type, text: `[${type}]` };
  }
}

// ───────── IA simulada: regras simples sobre a base de conhecimento ─────────

type SimAiRequest = { model: string; system?: { type: string; text: string }[] | string; messages?: { role: string; content: unknown }[] };

function textOf(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => (x && typeof x === "object" && "text" in x ? String((x as { text: unknown }).text) : "")).join("\n");
  return "";
}
const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function simAiDecide(b: SimAiRequest): { action: "reply" | "handoff"; message: string; reason: string | null; summary: string | null } {
  const system = typeof b.system === "string" ? b.system : (b.system ?? []).map((x) => x.text).join("\n");
  const name = /Você é (.+?), o assistente virtual/.exec(system)?.[1] ?? "Assistente";
  const knowledge = (system.split("## Base de conhecimento")[1] ?? "").trim();
  const userTexts = (b.messages ?? []).filter((m) => m.role === "user").map((m) => textOf(m.content));
  const last = norm(userTexts[userTexts.length - 1] ?? "");
  const firstTurn = (b.messages ?? []).length <= 1;
  if (/(fechar|reserv|compr|pagar|pix|cartao|cancel|reclam|absurdo|pessima|reembolso|falar com)/.test(last)) {
    return { action: "handoff", message: "Perfeito! Vou passar você para um dos nossos consultores, que já continua por aqui. 😊", reason: /reclam|absurdo|pessima|reembolso/.test(last) ? "Cliente insatisfeito" : "Cliente quer fechar a compra", summary: `O cliente escreveu: ${userTexts.slice(-4).join(" / ").slice(0, 400)}` };
  }
  if (/audio de voz/.test(last)) return { action: "reply", message: "Ainda não consigo ouvir áudios por aqui. Pode me escrever em texto? 🙏", reason: null, summary: null };
  const words = last.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  let best = "";
  let score = 0;
  for (const line of knowledge.split(/\n+/)) {
    const l = norm(line);
    const sc = words.filter((w) => l.includes(w)).length;
    if (sc > score) {
      score = sc;
      best = line.trim().replace(/^[-*]\s*/, "");
    }
  }
  if (score > 0) return { action: "reply", message: `${firstTurn ? `Oi! Aqui é ${name}. ` : ""}${best}\n\nQuer que eu veja mais alguma coisa? Se quiser fechar, chamo um consultor.`, reason: null, summary: null };
  if (/^(oi|ola|bom dia|boa tarde|boa noite)/.test(last)) return { action: "reply", message: `Oi! Aqui é ${name}, assistente virtual da agência. Para onde você quer viajar e em quais datas?`, reason: null, summary: null };
  return { action: "reply", message: "Me conta um pouco mais: qual destino, quais datas e quantas pessoas vão viajar? Assim eu já adianto as opções.", reason: null, summary: null };
}

let seen = 0;
function syncSent() {
  for (; seen < sim.sent.length; seen++) {
    const m = sim.sent[seen];
    const d = describe(m.body);
    if (d.type === "reaction") {
      const list = log.get(m.to) ?? [];
      const target = list.find((b) => b.id === d.replyTo);
      if (target) target.reaction = d.reaction || null;
      continue;
    }
    push(m.to, { id: m.id, dir: "out", at: m.at, ...d });
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    if (url.pathname === "/" || url.pathname === "/phone") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(PHONE_HTML);
      return;
    }
    if (url.pathname.startsWith("/sim-media/")) {
      const m = sim.media.get(url.pathname.split("/")[2]);
      if (!m) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "Content-Type": m.mime, "Content-Length": m.data.length });
      res.end(m.data);
      return;
    }
    if (url.pathname === "/sim/state") {
      syncSent();
      const threads = [...customers.entries()].map(([phone, name]) => {
        const msgs = (log.get(phone) ?? []).map((b) => ({ ...b, status: b.dir === "out" ? undefined : statusOf.get(b.id) }));
        return { phone, name, messages: msgs };
      });
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      const calls = [...sim.calls.values()]
        .filter((c) => c.status !== "ENDED" || (c.endedAt ?? 0) > Date.now() - 4000)
        .map((c) => ({ id: c.id, phone: c.phone, direction: c.direction, status: c.status, offer: c.direction === "BUSINESS_INITIATED" ? c.offer : null, answer: c.direction === "USER_INITIATED" ? c.answer : null, answeredAt: c.answeredAt }));
      res.end(JSON.stringify({ threads, calls, callingEnabled: sim.settings.calling?.status === "ENABLED", permissions: [...sim.callPermissions], webhook: await webhookUrl(), templates: sim.templates.map((t) => ({ name: t.name, status: t.status })) }));
      return;
    }
    if (url.pathname === "/sim/send" && req.method === "POST") {
      const b = JSON.parse((await readBody(req)).toString("utf8")) as { phone: string; name?: string; kind: string; optionId?: string; text?: string; data?: string; mime?: string; filename?: string; replyTo?: string; emoji?: string; lat?: number; lng?: number; referral?: Record<string, unknown> };
      const phone = b.phone.replace(/\D/g, "");
      const name = b.name || customers.get(phone) || "Cliente";
      customers.set(phone, name);
      let message: Record<string, unknown>;
      let bubble: Omit<Bubble, "id" | "dir" | "at">;
      const context = b.replyTo ? { context: { from: sim.config.displayPhone.replace(/\D/g, ""), id: b.replyTo } } : {};
      switch (b.kind) {
        case "text":
          // referral: cliente chegou por um anúncio de clique para WhatsApp
          message = { type: "text", text: { body: b.text ?? "" }, ...context, ...(b.referral ? { referral: b.referral } : {}) };
          bubble = { type: "text", text: b.text ?? "", replyTo: b.replyTo ?? null };
          break;
        case "button":
          message = { type: "button", button: { text: b.text, payload: b.text }, ...context };
          bubble = { type: "button", text: b.text ?? "" };
          break;
        case "choice": {
          // resposta a lista ou botões de uma mensagem interativa
          const src = (log.get(phone) ?? []).find((x) => x.id === b.replyTo);
          const opt = src?.options?.find((x) => x.id === b.optionId);
          if (src?.permission) {
            const accept = b.optionId === "accept";
            message = { type: "interactive", interactive: { type: "call_permission_reply", call_permission_reply: { response: accept ? "accept" : "reject", is_permanent: false, ...(accept ? { expiration_timestamp: Math.floor(Date.now() / 1000) + 7 * 86400 } : {}), response_source: "user_action" } }, context: { from: sim.config.displayPhone.replace(/\D/g, ""), id: b.replyTo } };
            bubble = { type: "interactive", text: accept ? "✅ Permitiu ligações" : "🚫 Não permitiu ligações" };
          } else {
            const list = !!src?.listButton;
            const reply = { id: b.optionId, title: opt?.title ?? b.text ?? "", ...(list && opt?.description ? { description: opt.description } : {}) };
            message = { type: "interactive", interactive: list ? { type: "list_reply", list_reply: reply } : { type: "button_reply", button_reply: reply }, context: { from: sim.config.displayPhone.replace(/\D/g, ""), id: b.replyTo } };
            bubble = { type: "interactive", text: `${opt?.title ?? ""}${opt?.description ? ` ${opt.description}` : ""}` };
          }
          break;
        }
        case "reaction":
          message = { type: "reaction", reaction: { message_id: b.replyTo, emoji: b.emoji ?? "" } };
          bubble = { type: "reaction", text: "", reaction: b.emoji ?? "", replyTo: b.replyTo };
          break;
        case "location":
          message = { type: "location", location: { latitude: b.lat ?? -23.5614, longitude: b.lng ?? -46.6559, name: b.text || "Av. Paulista", address: "São Paulo, SP" } };
          bubble = { type: "location", text: `📍 ${b.text || "Av. Paulista"}` };
          break;
        case "contacts":
          message = { type: "contacts", contacts: [{ name: { formatted_name: b.text || "Pedro Lima", first_name: "Pedro" }, phones: [{ phone: "+55 11 91234-5678", wa_id: "5511912345678", type: "CELL" }] }] };
          bubble = { type: "contacts", text: `👤 ${b.text || "Pedro Lima"}` };
          break;
        case "unsupported":
          message = { type: "unsupported", errors: [{ code: 131051, title: "Message type unknown", message: "Message type unknown", error_data: { details: "Message type is currently not supported." } }] };
          bubble = { type: "unsupported", text: "[tipo não suportado]" };
          break;
        default: {
          // image | video | audio | document | sticker | voice
          const data = Buffer.from(b.data ?? "", "base64");
          const kind = b.kind === "voice" ? "audio" : b.kind;
          const mime = b.mime || "application/octet-stream";
          const id = sim.addMedia(data, mime, b.filename || "arquivo");
          const media: Record<string, unknown> = { id, mime_type: mime, sha256: "sim" };
          if (b.kind === "voice") media.voice = true;
          if (kind === "document") media.filename = b.filename;
          if (b.text && kind !== "audio" && kind !== "sticker") media.caption = b.text;
          message = { type: kind, [kind]: media, ...context };
          bubble = { type: kind, text: b.text ?? "", media: `/sim-media/${id}`, mime, filename: b.filename ?? null };
        }
      }
      const r = await sim.customerSends(phone, name, message);
      if (bubble.type === "reaction") {
        const target = (log.get(phone) ?? []).find((x) => x.id === b.replyTo);
        if (target) target.reaction = b.emoji || null;
      } else push(phone, { id: r.id, dir: "in", at: Date.now(), ...bubble });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, id: r.id, webhookStatus: r.result }));
      return;
    }
    if (url.pathname.startsWith("/sim/call") && req.method === "POST") {
      const b = JSON.parse((await readBody(req)).toString("utf8")) as { phone?: string; callId?: string; sdp?: string };
      let out: unknown = null;
      if (url.pathname === "/sim/call") {
        const phone = String(b.phone ?? "").replace(/\D/g, "");
        const r = await sim.customerCalls(phone, customers.get(phone) ?? "Cliente", String(b.sdp ?? ""));
        out = { id: r.call.id, webhookStatus: r.result };
      } else if (url.pathname === "/sim/call/answer") out = await sim.customerAnswers(String(b.callId), String(b.sdp ?? ""));
      else if (url.pathname === "/sim/call/hangup") out = await sim.customerHangsUp(String(b.callId));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: !!out, ...(out && typeof out === "object" && "id" in out ? { id: (out as { id: string }).id } : {}) }));
      return;
    }
    if (url.pathname === "/sim/customer" && req.method === "POST") {
      const b = JSON.parse((await readBody(req)).toString("utf8")) as { phone: string; name: string };
      customers.set(b.phone.replace(/\D/g, ""), b.name || "Cliente");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ok":true}');
      return;
    }

    // janela de login da Meta ("Entrar com o Facebook"): aprovar devolve um código; cancelar, o erro da Meta
    if (/^\/v\d+\.\d\/dialog\/oauth$/.test(url.pathname) && req.method === "GET") {
      const q = url.searchParams;
      const redirect = q.get("redirect_uri") ?? "";
      if (q.get("client_id") !== leadSim.config.appId || !/^https?:\/\//.test(redirect)) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("App ou endereço de retorno inválido");
        return;
      }
      const back = (extra: Record<string, string>) => {
        const u = new URL(redirect);
        for (const [k, v] of Object.entries({ ...extra, state: q.get("state") ?? "" })) u.searchParams.set(k, v);
        return u.href;
      };
      if (q.get("aprovar") === "1") {
        res.writeHead(302, { Location: back({ code: leadSim.authorize(redirect) }) });
        res.end();
        return;
      }
      const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
      const ok = new URL(url.href);
      ok.searchParams.set("aprovar", "1");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Entrar com o Facebook (simulador)</title>
<body style="font-family:system-ui;background:#f0f2f5;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="background:#fff;border-radius:12px;padding:28px;max-width:380px;box-shadow:0 2px 12px #0002">
<p style="color:#1877f2;font-weight:700;font-size:22px;margin:0 0 8px">facebook <small style="color:#65676b;font-size:12px">simulador</small></p>
<h1 style="font-size:18px;margin:0 0 6px">App simulado quer acessar</h1>
<p style="color:#65676b;font-size:14px">Página Arcanu (simulada) e os leads dos formulários: ${esc((q.get("scope") ?? "configuração " + (q.get("config_id") ?? "")).replace(/,/g, ", "))}</p>
<a id="ok" href="${esc(ok.href)}" style="display:block;text-align:center;background:#1877f2;color:#fff;padding:11px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:16px">Continuar como Matheus</a>
<a id="no" href="${esc(back({ error: "access_denied", error_reason: "user_denied", error_description: "Permissions error" }))}" style="display:block;text-align:center;color:#65676b;padding:10px;font-size:14px">Cancelar</a>
</main></body>`);
      return;
    }

    // cliente manda mensagem no Direct do Instagram (corpo opcional: from, name, username, text, attachment, reactTo, readUpTo)
    if (url.pathname === "/sim/ig" && req.method === "POST") {
      const b = (await readBody(req)).toString("utf8");
      const r = await leadSim.igMessage(b ? JSON.parse(b) : {});
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(r));
      return;
    }
    // alguém comenta num post (corpo opcional: text, username, from, mediaId)
    if (url.pathname === "/sim/ig/comment" && req.method === "POST") {
      const b = (await readBody(req)).toString("utf8");
      const r = await leadSim.igComment(b ? JSON.parse(b) : {});
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(r));
      return;
    }
    // respostas públicas que a conta deixou nos comentários
    if (url.pathname === "/sim/ig/replies" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(leadSim.igReplies));
      return;
    }
    // o que a conta mandou pelo Direct
    if (url.pathname === "/sim/ig/sent" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(leadSim.igSent));
      return;
    }
    // alguém preenche o formulário da Meta (corpo opcional: phone, name, email, ad, notify)
    if (url.pathname === "/sim/lead" && req.method === "POST") {
      const b = (await readBody(req)).toString("utf8");
      const l = await leadSim.submit(b ? JSON.parse(b) : {});
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: l.id }));
      return;
    }

    // API de mensagens da Anthropic simulada (agente de IA sem chave e sem custo)
    if (url.pathname === "/v1/messages" && req.method === "POST") {
      const b = JSON.parse((await readBody(req)).toString("utf8")) as SimAiRequest;
      const last = [...(b.messages ?? [])].reverse().find((m) => m.role === "user");
      if (/#erro-ia/i.test(textOf(last?.content))) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "Erro simulado da IA" } }));
        return;
      }
      const decision = simAiDecide(b);
      console.log(`[sim] IA → ${decision.action}: ${decision.message.slice(0, 60)}`);
      res.writeHead(200, { "Content-Type": "application/json", "request-id": `req_sim_${Date.now()}` });
      res.end(JSON.stringify({ id: `msg_sim_${Date.now()}`, type: "message", role: "assistant", model: b.model, content: [{ type: "text", text: JSON.stringify(decision) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 120, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }));
      return;
    }

    // Graph API simulada
    const body = req.method === "GET" || req.method === "HEAD" || req.method === "DELETE" ? undefined : await readBody(req);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const make = () => new Request(url, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined });
    const r = (await leadSim.handle(make())) ?? (await sim.handle(make()));
    syncSent();
    const out = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, Object.fromEntries(r.headers.entries()));
    res.end(out);
    if (url.pathname.endsWith("/messages") || url.pathname.includes("/media")) console.log(`[sim] ${req.method} ${url.pathname} → ${r.status}`);
  } catch (e) {
    console.error("[sim] erro:", e);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: (e as Error).message, code: 1 } }));
  }
});

server.listen(PORT, () => {
  console.log(`[sim] Graph API simulada em http://localhost:${PORT} (token ${sim.config.token.slice(0, 12)}…)`);
  console.log(`[sim] Formulários da Meta: token ${leadSim.config.userToken} · chave secreta ${leadSim.config.secret}`);
  console.log(`[sim] Celular do cliente: http://localhost:${PORT}/`);
});

const PHONE_HTML = /* html */ `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Celular simulado · WhatsApp</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.4 system-ui,-apple-system,sans-serif;background:#e9e5de;color:#111;display:flex;height:100vh}
aside{width:260px;background:#fff;border-right:1px solid #ddd;display:flex;flex-direction:column}
aside h1{font-size:15px;margin:0;padding:14px;border-bottom:1px solid #eee;background:#075e54;color:#fff}
.c{padding:10px 14px;border-bottom:1px solid #f0f0f0;cursor:pointer}.c.on{background:#eef7f4}.c b{display:block}.c small{color:#666}
.add{padding:10px;display:flex;gap:6px;flex-wrap:wrap}.add input{flex:1;min-width:0;padding:6px;border:1px solid #ccc;border-radius:6px}
main{flex:1;display:flex;flex-direction:column;min-width:0}
header{background:#075e54;color:#fff;padding:12px 16px;font-weight:600}
#msgs{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:6px;background:#efeae2}
.b{max-width:70%;padding:6px 9px;border-radius:8px;box-shadow:0 1px 1px rgba(0,0,0,.1);position:relative;white-space:pre-wrap;word-break:break-word}
.in{align-self:flex-end;background:#d9fdd3}.out{align-self:flex-start;background:#fff}
.b img,.b video{max-width:240px;border-radius:6px;display:block}.meta{font-size:11px;color:#667;text-align:right;margin-top:2px}
.btns{display:flex;flex-direction:column;gap:4px;margin-top:6px}.btns button{border:0;background:#f1f5f9;color:#0a7cff;padding:6px;border-radius:6px;cursor:pointer}
.r{position:absolute;bottom:-10px;right:6px;background:#fff;border-radius:10px;padding:0 4px;font-size:13px;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.act{font-size:11px;color:#0a7cff;cursor:pointer;margin-right:8px}
footer{padding:10px;background:#f0f0f0;display:flex;gap:6px;flex-wrap:wrap;align-items:center}
footer input[type=text]{flex:1;min-width:160px;padding:10px;border:1px solid #ccc;border-radius:20px}
footer button,label.f{padding:8px 12px;border:0;border-radius:18px;background:#128c7e;color:#fff;cursor:pointer;font-size:13px}
label.f input{display:none}.reply{font-size:12px;background:#fff;padding:4px 8px;border-left:3px solid #128c7e;width:100%}
.warn{background:#fff3cd;padding:8px 12px;font-size:12px}
header{display:flex;align-items:center;justify-content:space-between}header button{border:0;background:#fff;color:#075e54;border-radius:16px;padding:6px 12px;cursor:pointer;font-weight:600}
#call:not(:empty){background:#075e54;color:#fff;padding:10px 14px;display:flex;align-items:center;gap:10px}#call button{border:0;border-radius:16px;padding:6px 14px;cursor:pointer;font-weight:600}.ok{background:#25d366;color:#fff}.no{background:#e53935;color:#fff}
</style></head><body>
<aside><h1>📱 Celular simulado</h1><div id="list"></div>
<div class="add"><input id="np" placeholder="5511999990000"><input id="nn" placeholder="Nome"><button onclick="addC()">+</button></div>
<div style="padding:10px;font-size:11px;color:#666">Números terminados em 0000 não recebem (erro 131026). 1313 recebe limite de taxa uma vez. O texto #erro falha na hora.</div></aside>
<main><header id="h"><span id="ht">Escolha um contato</span><button id="cb" onclick="callNow()" style="display:none">📞 Ligar</button></header><div id="warn"></div><div id="call"></div><div id="msgs"></div><audio id="ra" autoplay></audio>
<footer><div id="rp" class="reply" style="display:none"></div>
<input id="t" type="text" placeholder="Mensagem do cliente" onkeydown="if(event.key==='Enter')send('text')">
<button onclick="send('text')">Enviar</button>
<label class="f">📷 Foto<input type="file" accept="image/*" onchange="file(this,'image')"></label>
<label class="f">🎥 Vídeo<input type="file" accept="video/*" onchange="file(this,'video')"></label>
<label class="f">📄 Arquivo<input type="file" onchange="file(this,'document')"></label>
<label class="f">🎤 Voz<input type="file" accept="audio/*" onchange="file(this,'voice')"></label>
<button onclick="rec()" id="rb">⏺ Gravar</button>
<button onclick="send('location')">📍</button><button onclick="send('contacts')">👤</button><button onclick="send('unsupported')">❓</button>
</footer></main>
<script>
let cur=null,replyTo=null,state={threads:[]},mr=null,chunks=[];
async function load(){const r=await fetch('/sim/state');state=await r.json();render()}
function render(){
 renderCall();
 document.getElementById('warn').innerHTML=state.webhook?'':'<div class="warn">Sem conexão no banco: rode <code>npx tsx scripts/meta-sim/setup.ts</code></div>';
 const l=document.getElementById('list');l.innerHTML='';
 for(const t of state.threads){const d=document.createElement('div');d.className='c'+(t.phone===cur?' on':'');d.innerHTML='<b>'+esc(t.name)+'</b><small>+'+t.phone+'</small>';d.onclick=()=>{cur=t.phone;replyTo=null;render()};l.appendChild(d)}
 const t=state.threads.find(x=>x.phone===cur);const m=document.getElementById('msgs');
 if(!t){m.innerHTML='';return}
 document.getElementById('ht').textContent=t.name+' · +'+t.phone;document.getElementById('cb').style.display=pc?'none':'';
 const atEnd=m.scrollHeight-m.scrollTop-m.clientHeight<60;
 m.innerHTML=t.messages.map(b=>{let media='';if(b.media){if((b.mime||'').startsWith('image/')||b.type==='image'||b.type==='sticker')media='<img src="'+b.media+'">';else if((b.mime||'').startsWith('video/')||b.type==='video')media='<video controls src="'+b.media+'"></video>';else if(b.type==='audio'||(b.mime||'').startsWith('audio/'))media='<audio controls src="'+b.media+'"></audio>';else media='<a href="'+b.media+'" target=_blank>📄 '+esc(b.filename||'arquivo')+'</a>'}
 const opts=(b.options||[]).length?'<div class="btns">'+(b.listButton?'<small style="color:#667">'+esc(b.listButton)+':</small>':'')+b.options.map(o=>'<button onclick="choose(\\''+b.id+'\\',\\''+esc(o.id)+'\\')">'+esc(o.title)+(o.description?' <small>'+esc(o.description)+'</small>':'')+'</button>').join('')+'</div>':'';
 const btns=(b.buttons||[]).length?'<div class="btns">'+b.buttons.map(x=>'<button onclick="btn(\\''+esc(x).replace(/'/g,'')+'\\',\\''+b.id+'\\')">'+esc(x)+'</button>').join('')+'</div>':'';
 const tick=b.dir==='in'?({sent:'✓',delivered:'✓✓',read:'✓✓ lida'}[b.status]||''):'';
 const acts=b.dir==='out'?'<span class="act" onclick="setReply(\\''+b.id+'\\')">responder</span><span class="act" onclick="react(\\''+b.id+'\\',\\'❤️\\')">❤️</span><span class="act" onclick="react(\\''+b.id+'\\',\\'👍\\')">👍</span>':'';
 return '<div class="b '+b.dir+'">'+media+esc(b.text||'')+btns+opts+'<div class="meta">'+acts+new Date(b.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+' '+tick+'</div>'+(b.reaction?'<span class="r">'+b.reaction+'</span>':'')+'</div>'}).join('');
 if(atEnd)m.scrollTop=m.scrollHeight;
 const rp=document.getElementById('rp');rp.style.display=replyTo?'block':'none';rp.innerHTML=replyTo?'Respondendo a uma mensagem · <a href="#" onclick="replyTo=null;render();return false">cancelar</a>':'';
}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
async function post(body){if(!cur)return alert('Escolha um contato');const t=state.threads.find(x=>x.phone===cur);await fetch('/sim/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:cur,name:t&&t.name,replyTo,...body})});replyTo=null;load()}
function send(kind){const i=document.getElementById('t');if(kind==='text'&&!i.value.trim())return;post({kind,text:i.value});i.value=''}
function btn(text){post({kind:'button',text})}
function choose(id,optionId){replyTo=id;post({kind:'choice',optionId})}
function setReply(id){replyTo=id;render();document.getElementById('t').focus()}
function react(id,emoji){fetch('/sim/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:cur,kind:'reaction',replyTo:id,emoji})}).then(load)}
function file(inp,kind){const f=inp.files[0];inp.value='';if(!f)return;const r=new FileReader();r.onload=()=>{post({kind,data:String(r.result).split(',')[1],mime:f.type||'application/octet-stream',filename:f.name,text:kind==='image'||kind==='video'||kind==='document'?document.getElementById('t').value:''});document.getElementById('t').value=''};r.readAsDataURL(f)}
async function rec(){const b=document.getElementById('rb');if(mr){mr.stop();return}const s=await navigator.mediaDevices.getUserMedia({audio:true});const type=MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')?'audio/ogg;codecs=opus':'audio/webm;codecs=opus';mr=new MediaRecorder(s,{mimeType:type});chunks=[];mr.ondataavailable=e=>chunks.push(e.data);mr.onstop=()=>{s.getTracks().forEach(t=>t.stop());const mt=(mr.mimeType||type).split(';')[0];const blob=new Blob(chunks,{type:mt});const r=new FileReader();r.onload=()=>post({kind:'voice',data:String(r.result).split(',')[1],mime:mt,filename:'voz.'+(mt.includes('ogg')?'ogg':'webm')});r.readAsDataURL(blob);mr=null;b.textContent='⏺ Gravar'};mr.start();b.textContent='⏹ Parar'}
async function addC(){const p=document.getElementById('np').value.replace(/\\D/g,''),n=document.getElementById('nn').value;if(!p)return;await fetch('/sim/customer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:p,name:n})});cur=p;load()}
// ── Ligações pelo WhatsApp (WebRTC de verdade, entre este celular e o navegador do atendente) ──
let pc=null,callId=null,tone=null,handled={},seenCall=false;
function ice(p){return new Promise(r=>{if(p.iceGatheringState==='complete')return r();const t=setTimeout(r,2500);p.addEventListener('icegatheringstatechange',()=>{if(p.iceGatheringState==='complete'){clearTimeout(t);r()}})})}
async function micOrTone(){try{return await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){const ctx=new AudioContext();const o=ctx.createOscillator();o.frequency.value=440;const g=ctx.createGain();g.gain.value=.05;const d=ctx.createMediaStreamDestination();o.connect(g).connect(d);o.start();tone=ctx;return d.stream}}
async function newPc(){pc=new RTCPeerConnection();const s=await micOrTone();s.getTracks().forEach(t=>pc.addTrack(t,s));pc.ontrack=e=>{document.getElementById('ra').srcObject=e.streams[0]};pc.onconnectionstatechange=()=>renderCall();return pc}
function endLocal(){if(pc){pc.getSenders().forEach(x=>x.track&&x.track.stop());pc.close()}pc=null;callId=null;seenCall=false;if(tone){tone.close();tone=null}render()}
async function callNow(){if(!cur||pc)return;await newPc();await pc.setLocalDescription(await pc.createOffer());await ice(pc);const r=await fetch('/sim/call',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:cur,sdp:pc.localDescription.sdp})}).then(r=>r.json());callId=r.id;render()}
async function answer(id){const c=(state.calls||[]).find(x=>x.id===id);if(!c||pc)return;cur=c.phone;callId=id;await newPc();await pc.setRemoteDescription({type:'offer',sdp:c.offer});await pc.setLocalDescription(await pc.createAnswer());await ice(pc);await fetch('/sim/call/answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({callId:id,sdp:pc.localDescription.sdp})});render()}
async function hang(id){await fetch('/sim/call/hangup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({callId:id})});endLocal()}
function renderCall(){const el=document.getElementById('call');const cs=state.calls||[];
 const mine=callId&&cs.find(x=>x.id===callId);if(mine)seenCall=true;
 if(mine&&mine.direction==='USER_INITIATED'&&mine.answer&&pc&&!pc.remoteDescription&&!handled[mine.id]){handled[mine.id]=1;pc.setRemoteDescription({type:'answer',sdp:mine.answer})}
 if(callId&&pc&&((!mine&&seenCall)||(mine&&(mine.status==='ENDED'||mine.status==='REJECTED')))){endLocal();el.innerHTML='';return}
 if(mine){const who=(state.threads.find(t=>t.phone===mine.phone)||{}).name||'';const st=mine.status==='ACCEPTED'?('Em ligação com a agência'+(pc&&pc.connectionState==='connected'?' · áudio conectado':' · conectando áudio…')):(mine.direction==='USER_INITIATED'?'Chamando a agência…':'');el.innerHTML='📞 '+esc(who)+' · '+st+' <button class="no" onclick="hang(\\''+mine.id+'\\')">Desligar</button>';return}
 const ring=cs.find(x=>x.direction==='BUSINESS_INITIATED'&&x.status==='RINGING');
 if(ring){const who=(state.threads.find(t=>t.phone===ring.phone)||{}).name||ring.phone;el.innerHTML='📲 A agência está ligando para '+esc(who)+' <button class="ok" onclick="answer(\\''+ring.id+'\\')">Atender</button><button class="no" onclick="hang(\\''+ring.id+'\\')">Recusar</button>';return}
 el.innerHTML=''}
load();setInterval(load,1200);
</script></body></html>`;
