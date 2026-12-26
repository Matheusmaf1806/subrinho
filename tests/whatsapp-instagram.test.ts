/**
 * Direct do Instagram na caixa de entrada: leitura do aviso (sem banco) e o caminho inteiro com banco real e a
 * Meta simulada (scripts/meta-sim/leads.ts). Banco próprio: <TEST_DATABASE_URL>_ig.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { igAttachmentProblem, igTextTooLong, parseInstagram } from "../src/server/whatsapp/instagram-rules";
import { instagramErrorMessage } from "../src/server/whatsapp/instagram-client";
import { parseMetaJson } from "../src/server/whatsapp/lead-rules";
import { formatPhone } from "../src/server/whatsapp/rules";
import { createLeadSimulator } from "../scripts/meta-sim/leads";

const IG = "17841400000000001";
const ev = (messaging: unknown[], id = IG) => ({ object: "instagram", entry: [{ id, time: 1, messaging }] });
const from = (o: Record<string, unknown>) => ({ sender: { id: "991" }, recipient: { id: IG }, timestamp: 1_767_000_000_000, ...o });

describe("aviso do Instagram", () => {
  it("texto vira mensagem da conta ig:<id> e do contato ig:<IGSID>", () => {
    const [m] = parseInstagram(ev([from({ message: { mid: "m1", text: "Oi, quero ir pra Orlando" } })]));
    expect(m).toMatchObject({ kind: "message", phoneNumberId: `ig:${IG}`, from: "ig:991", waMessageId: "m1", type: "text", body: "Oi, quero ir pra Orlando", media: null });
    expect((m as { timestamp: Date }).timestamp.toISOString()).toBe(new Date(1_767_000_000_000).toISOString());
  });

  it("anexos: foto e arquivo baixam pelo endereço, compartilhamento vira texto com o link", () => {
    const out = parseInstagram(
      ev([
        from({
          message: {
            mid: "m2",
            attachments: [
              { type: "image", payload: { url: "https://cdn.ig/a.jpg" } },
              { type: "file", payload: { url: "https://cdn.ig/b.pdf" } },
              { type: "ig_reel", payload: { url: "https://cdn.ig/r.mp4" } },
            ],
          },
        }),
      ]),
    );
    expect(out.map((x) => (x as { waMessageId: string }).waMessageId)).toEqual(["m2", "m2:2", "m2:3"]);
    expect(out[0]).toMatchObject({ type: "image", media: { id: "https://cdn.ig/a.jpg" } });
    expect(out[1]).toMatchObject({ type: "document", media: { id: "https://cdn.ig/b.pdf" } });
    expect(out[2]).toMatchObject({ type: "text", body: "Compartilhou um reel\nhttps://cdn.ig/r.mp4", media: null });
  });

  it("reação, leitura, resposta a story e anúncio", () => {
    const [r, read, story, ad] = parseInstagram(
      ev([
        from({ reaction: { mid: "m9", action: "react", reaction: "love", emoji: "❤️" } }),
        from({ read: { mid: "m8" } }),
        from({ message: { mid: "m3", text: "Que lindo!", reply_to: { story: { id: "s1", url: "https://cdn.ig/s.jpg" } } } }),
        from({ message: { mid: "m4", text: "Quero saber mais", referral: { ad_id: "120001", source: "ADS", type: "OPEN_THREAD", ads_context_data: { ad_title: "Orlando 2027" } } } }),
      ]),
    );
    expect(r).toMatchObject({ type: "reaction", reaction: { messageId: "m9", emoji: "❤️" } });
    expect(read).toMatchObject({ kind: "status", status: "read", waMessageId: "m8" });
    expect(story).toMatchObject({ body: "Respondeu ao seu story: Que lindo!", payload: { story: { id: "s1" } } });
    expect(ad).toMatchObject({ referral: { source_type: "ad", source_id: "120001", headline: "Orlando 2027" } });
    expect(parseInstagram(ev([from({ reaction: { mid: "m9", action: "unreact" } })]))[0]).toMatchObject({ reaction: { messageId: "m9", emoji: "" } });
  });

  it("ignora eco da própria conta, apagada, outro objeto e lixo", () => {
    expect(parseInstagram(ev([{ sender: { id: IG }, recipient: { id: "991" }, timestamp: 1, message: { mid: "e1", text: "x" } }]))).toEqual([]);
    expect(parseInstagram(ev([from({ message: { mid: "e2", text: "x", is_echo: true } })]))).toEqual([]);
    expect(parseInstagram(ev([from({ message: { mid: "d1", is_deleted: true } })]))).toEqual([]);
    expect(parseInstagram({ object: "page", entry: [] })).toEqual([]);
    expect(parseInstagram(null)).toEqual([]);
    expect(parseInstagram(ev([from({ message: { mid: "u1", is_unsupported: true } })]))[0]).toMatchObject({ type: "text", body: "Mensagem que o Instagram só mostra no app" });
  });

  it("id grande sem aspas não perde dígitos", () => {
    const raw = `{"object":"instagram","entry":[{"id":17841400000000001,"time":1,"messaging":[{"sender":{"id":9007199254740993},"recipient":{"id":17841400000000001},"timestamp":1,"message":{"mid":"m1","text":"oi"}}]}]}`;
    expect(parseInstagram(parseMetaJson(raw))[0]).toMatchObject({ phoneNumberId: "ig:17841400000000001", from: "ig:9007199254740993" });
  });

  it("regras do canal", () => {
    expect(igTextTooLong("a".repeat(1000))).toBe(false);
    expect(igTextTooLong("á".repeat(501))).toBe(true);
    expect(igAttachmentProblem("image", "image/jpeg", 1024)).toBeNull();
    expect(igAttachmentProblem("image", "image/webp", 1024)).toMatch(/PNG, JPG ou GIF/);
    expect(igAttachmentProblem("image", "image/png", 9 * 1024 * 1024)).toMatch(/8 MB/);
    expect(igAttachmentProblem("document", "application/msword", 10)).toMatch(/PDF/);
    expect(igAttachmentProblem("audio", "audio/ogg", 10)).toMatch(/AAC/);
    expect(igAttachmentProblem("sticker", "image/webp", 10)).toMatch(/não aceita/);
    expect(formatPhone("ig:991")).toBe("Instagram");
    expect(instagramErrorMessage(10, 2534022, null)).toMatch(/24 horas/);
    expect(instagramErrorMessage(10, 2018278, null)).toMatch(/24 horas/);
    expect(instagramErrorMessage(200, 2534041, null)).toMatch(/Ferramentas conectadas/);
  });
});

const base = process.env.TEST_DATABASE_URL;
const url = base ? base.replace(/\/([^/?]+)(\?.*)?$/, (_m, n: string, q = "") => `/${n}_ig${q}`) : null;
const BASE = "https://painel.test";

describe.skipIf(!url)("Direct do Instagram de ponta a ponta (Meta simulada)", () => {
  const sim = createLeadSimulator();
  const realFetch = globalThis.fetch;
  let D: typeof import("@/server/db");
  let s: typeof import("@/server/db/whatsapp-schema");
  let b: typeof import("@/server/db/schema");
  let L: typeof import("@/server/whatsapp/leads");
  let I: typeof import("@/server/whatsapp/inbox");
  let A: typeof import("@/server/whatsapp/accounts");
  let store: typeof import("@/server/whatsapp/store");
  let crm: typeof import("@/server/whatsapp/crm");
  let orm: typeof import("drizzle-orm");
  let a1: string;
  let a2: string;
  let page: import("@/server/db/whatsapp-schema").WaLeadPage;
  const actor = { id: null, name: "Ana" };
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);

  const igAccount = async () => (await D.db.select().from(s.waAccounts).where(orm.eq(s.waAccounts.channel, "INSTAGRAM")))[0];
  const contactOf = async (waId: string) => (await D.db.select().from(s.waContacts).where(orm.eq(s.waContacts.waId, waId)))[0];
  const convOf = async (contactId: string) => (await D.db.select().from(s.waConversations).where(orm.eq(s.waConversations.contactId, contactId)))[0];
  const msgs = async (conversationId: string) => D.db.select().from(s.waMessages).where(orm.eq(s.waMessages.conversationId, conversationId)).orderBy(s.waMessages.createdAt);

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: base });
    await admin.connect();
    const name = new URL(url!).pathname.slice(1);
    if (!(await admin.query("select 1 from pg_database where datname = $1", [name])).rowCount) await admin.query(`create database "${name}"`);
    await admin.end();
    process.env.DATABASE_URL = url!;
    process.env.WHATSAPP_GRAPH_BASE = "http://meta.sim";
    process.env.CRON_SECRET ??= "test-cron-secret";
    [D, s, b, L, I, A, store, crm, orm] = await Promise.all([
      import("@/server/db"),
      import("@/server/db/whatsapp-schema"),
      import("@/server/db/schema"),
      import("@/server/whatsapp/leads"),
      import("@/server/whatsapp/inbox"),
      import("@/server/whatsapp/accounts"),
      import("@/server/whatsapp/store"),
      import("@/server/whatsapp/crm"),
      import("drizzle-orm"),
    ]);
    await D.db.execute(orm.sql`drop schema if exists public cascade`);
    await D.db.execute(orm.sql`drop schema if exists drizzle cascade`);
    await D.db.execute(orm.sql`create schema public`);
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(D.db, { migrationsFolder: "./drizzle" });
    const affs = await D.db.insert(b.affiliates).values([{ name: "Arcanu", slug: "arcanu" }, { name: "Outra", slug: "outra" }]).returning();
    [a1, a2] = affs.map((x) => x.id);
    await crm.ensureDefaults(a1);
    await crm.ensureDefaults(a2);
    globalThis.fetch = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const u = i instanceof Request ? i.url : String(i);
      // anexo recebido: o endereço da Meta já vem assinado, sem token
      if (u.startsWith("http://cdn.sim/")) return new Response(new Uint8Array(JPEG), { headers: { "Content-Type": "image/jpeg", "Content-Length": String(JPEG.length) } });
      return u.startsWith("http://meta.sim") ? (await sim.handle(new Request(u, init)))! : realFetch(i, init);
    }) as typeof fetch;
    const keyOf = (u: string) => new URL(u).pathname.split("/").pop()!;
    sim.setVerifier((u) => L.verifyLeadWebhook(keyOf(u), new URL(u).searchParams));
    sim.setDelivery(async (u, raw, sig) => {
      const r = await L.receiveLeadWebhook(keyOf(u), raw, sig);
      for (const f of r.followUps ?? []) await f();
      await A.runEffects(r.effects);
      for (const id of r.ids) await L.processLead(id);
    });
    page = await L.connectLeadPage(a1, { token: sim.config.userToken, secret: sim.config.secret, pageId: sim.config.pageId }, BASE);
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await D?.closeDb();
  });
  beforeEach(() => {
    Object.assign(sim.config, { down: false, invalidToken: false });
  });

  it("acha o Instagram da página ao conectar, sem ligar o Direct sozinho", async () => {
    expect(page).toMatchObject({ igUserId: IG, igUsername: "arcanu.sim" });
    expect(page.checks.igMissing).toEqual([]);
    expect(await igAccount()).toBeUndefined();
    expect(sim.pageFields).toEqual(["leadgen"]);
    expect(sim.igSubscription).toBeNull();
  });

  it("sem permissão ou sem Instagram ligado, explica o que fazer", async () => {
    const all = sim.config.scopes;
    sim.config.scopes = all.filter((x) => x !== "instagram_manage_messages");
    await expect(L.setInstagramDirect(a1, page.id, true, BASE)).rejects.toThrow(/não inclui as mensagens do Instagram/);
    sim.config.scopes = all;
    const ig = sim.config.ig;
    sim.config.ig = null;
    await expect(L.setInstagramDirect(a1, page.id, true, BASE)).rejects.toThrow(/não tem uma conta profissional do Instagram/);
    sim.config.ig = ig;
    expect(await igAccount()).toBeUndefined();
  });

  it("ligar cria a conta do Direct e inscreve página e app nas mensagens", async () => {
    page = await L.setInstagramDirect(a1, page.id, true, BASE);
    const acc = await igAccount();
    expect(acc).toMatchObject({ affiliateId: a1, channel: "INSTAGRAM", phoneNumberId: `ig:${IG}`, wabaId: sim.config.pageId, displayPhone: "@arcanu.sim", label: "Instagram @arcanu.sim", status: "CONNECTED", leadPageId: page.id });
    expect(acc.accessToken).not.toContain("SIMPAGE");
    expect(sim.pageFields).toEqual(["leadgen", "messages"]);
    expect(sim.igSubscription).toMatchObject({ callback_url: `${BASE}/api/whatsapp/leads/${page.webhookKey}`, fields: ["messages", "messaging_seen", "message_reactions", "comments"] });
    expect(page.checks).toMatchObject({ igWebhook: "OK", igSubscribed: true });
  });

  it("mensagem do cliente abre conversa com nome e @ do perfil", async () => {
    const r = await sim.igMessage({ from: "991000000000001", text: "Oi, quero ir pra Orlando" });
    expect(r.delivered).toBe(true);
    const c = await contactOf("ig:991000000000001");
    expect(c).toMatchObject({ affiliateId: a1, profileName: "Joana Viajante", igUsername: "joana.viaja" });
    const conv = await convOf(c.id);
    expect(conv).toMatchObject({ accountId: (await igAccount()).id, status: "OPEN", unreadCount: 1 });
    expect((await msgs(conv.id)).filter((m) => m.direction === "IN")).toMatchObject([{ type: "text", body: "Oi, quero ir pra Orlando", waMessageId: r.mid }]);
    // mesmo aviso de novo não duplica
    const again = await L.receiveLeadWebhook(page.webhookKey, JSON.stringify({ object: "instagram", entry: [{ id: IG, time: 1, messaging: [{ sender: { id: "991000000000001" }, recipient: { id: IG }, timestamp: Date.now(), message: { mid: r.mid, text: "Oi, quero ir pra Orlando" } }] }] }), "sha256=errada");
    expect(again.status).toBe(401);
  });

  it("responde pelo Direct, e a leitura do cliente marca como lida", async () => {
    const c = await contactOf("ig:991000000000001");
    const conv = await convOf(c.id);
    const r = await I.sendMessage({ conversationId: conv.id, content: { type: "text", body: "Oi, Joana! Para quando?" }, actor });
    expect(r.ok).toBe(true);
    expect(sim.igSent.at(-1)).toMatchObject({ to: "991000000000001", message: { text: "Oi, Joana! Para quando?" } });
    expect(r.message).toMatchObject({ status: "SENT", waMessageId: sim.igSent.at(-1)!.mid });
    await sim.igMessage({ from: "991000000000001", readUpTo: sim.igSent.at(-1)!.mid });
    const [out] = (await msgs(conv.id)).filter((m) => m.direction === "OUT");
    expect(out.status).toBe("READ");
    // coração do cliente vira selo
    await sim.igMessage({ from: "991000000000001", reactTo: out.waMessageId! });
    expect((await msgs(conv.id)).find((m) => m.id === out.id)!.reactions).toMatchObject([{ by: "contact", emoji: "❤️" }]);
  });

  it("o que o Instagram não aceita é barrado antes de chamar a Meta", async () => {
    const conv = await convOf((await contactOf("ig:991000000000001")).id);
    const sent = sim.igSent.length;
    await expect(I.sendMessage({ conversationId: conv.id, content: { type: "location", latitude: 1, longitude: 1 }, actor })).rejects.toThrow(/não aceita este tipo/);
    await expect(I.sendMessage({ conversationId: conv.id, content: { type: "template", templateId: "00000000-0000-0000-0000-000000000000", params: {} }, actor })).rejects.toThrow(/não tem modelos/);
    await expect(I.sendMessage({ conversationId: conv.id, content: { type: "text", body: "ã".repeat(600) }, actor })).rejects.toThrow(/1.000 caracteres/);
    await expect(I.startConversation(a1, (await igAccount()).id, "+55 11 98765-4321", null, actor)).rejects.toThrow(/quando o cliente manda mensagem/);
    expect(sim.igSent.length).toBe(sent);
  });

  it("foto vai e volta: anexo do cliente é guardado e o da equipe sobe para a Meta", async () => {
    await sim.igMessage({ from: "991000000000001", attachment: { type: "image", url: "http://cdn.sim/foto.jpg" } });
    const conv = await convOf((await contactOf("ig:991000000000001")).id);
    const img = (await msgs(conv.id)).find((m) => m.type === "image" && m.direction === "IN")!;
    expect(img.media).toMatchObject({ state: "READY", mime: "image/jpeg", size: JPEG.length });
    const fileId = await D.db.transaction((tx) => store.saveFile(tx, a1, { data: JPEG, mime: "image/jpeg", filename: "orçamento.jpg" }));
    const r = await I.sendMessage({ conversationId: conv.id, content: { type: "image", fileId, caption: "Seu roteiro" }, actor });
    expect(r.ok).toBe(true);
    const [att, caption] = sim.igSent.slice(-2);
    expect(att.message).toMatchObject({ attachment: { type: "image", payload: { attachment_id: expect.any(String) } } });
    expect(caption.message).toEqual({ text: "Seu roteiro" });
    expect(r.message.waMessageId).toBe(att.mid);
  });

  it("fora da janela de 24 h não deixa responder", async () => {
    const conv = await convOf((await contactOf("ig:991000000000001")).id);
    await D.db.update(s.waConversations).set({ lastInboundAt: new Date(Date.now() - 25 * 3_600_000) }).where(orm.eq(s.waConversations.id, conv.id));
    await expect(I.sendMessage({ conversationId: conv.id, content: { type: "text", body: "Oi?" }, actor })).rejects.toThrow(/no Instagram só dá para responder até 24 h/);
  });

  it("lead do formulário continua entrando com o Direct ligado, e nunca abre conversa no Instagram", async () => {
    const l = await sim.submit({ phone: "+5511912345678" });
    const [row] = await D.db.select().from(s.waLeads).where(orm.eq(s.waLeads.leadgenId, l.id));
    expect(row).toMatchObject({ status: "DONE", conversationId: null });
    expect(await contactOf("5511912345678")).toBeTruthy();
  });

  it("outra agência não pega o mesmo Instagram; desligar para de receber", async () => {
    await expect(L.connectLeadPage(a2, { token: sim.config.userToken, secret: sim.config.secret, pageId: sim.config.pageId }, BASE)).rejects.toThrow(/outra agência/);
    await L.setInstagramDirect(a1, page.id, false, BASE);
    expect((await igAccount()).status).toBe("DISABLED");
    expect(sim.pageFields).toEqual(["leadgen"]);
    expect((await sim.igMessage({ from: "991000000000002", text: "Alô" })).delivered).toBe(false);
    expect(await contactOf("ig:991000000000002")).toBeUndefined();
  });

  it("religar reaproveita a conta; desconectar a página desliga o Direct", async () => {
    page = await L.setInstagramDirect(a1, page.id, true, BASE);
    const acc = await igAccount();
    expect(acc.status).toBe("CONNECTED");
    expect(await D.db.select().from(s.waAccounts).where(orm.eq(s.waAccounts.channel, "INSTAGRAM"))).toHaveLength(1);
    const checked = await A.checkAccount(acc, BASE);
    expect(checked.status).toBe("CONNECTED");
    await L.disconnectLeadPage(a1, page.id, BASE);
    // o código de acesso sai junto (a política de privacidade promete isso)
    expect(await igAccount()).toMatchObject({ status: "DISABLED", leadPageId: null, accessToken: "", appSecret: "" });
    expect(sim.pageFields).toEqual([]);
  });

  it("conectar de novo depois de desconectar: o aviso do app passa para a chave nova", async () => {
    // a chave antiga sumiu com a página; o app da Meta continua apontando para ela até alguém trocar
    const stale = sim.subscription!.callback_url;
    page = await L.connectLeadPage(a1, { token: sim.config.userToken, secret: sim.config.secret, pageId: sim.config.pageId }, BASE);
    expect(stale.endsWith(page.webhookKey)).toBe(false);
    expect(sim.subscription!.callback_url).toBe(`${BASE}/api/whatsapp/leads/${page.webhookKey}`);
    page = await L.setInstagramDirect(a1, page.id, true, BASE);
    expect(sim.igSubscription!.callback_url).toBe(`${BASE}/api/whatsapp/leads/${page.webhookKey}`);
    // e o que chega pelo Direct entra de novo
    expect((await sim.igMessage({ from: "991000000000003", text: "Voltei" })).delivered).toBe(true);
    expect(await contactOf("ig:991000000000003")).toMatchObject({ waId: "ig:991000000000003" });
    // desligar o Direct também tira o código de acesso da conta; religar copia da página de novo
    await L.setInstagramDirect(a1, page.id, false, BASE);
    expect(await igAccount()).toMatchObject({ status: "DISABLED", accessToken: "" });
    await L.setInstagramDirect(a1, page.id, true, BASE);
    expect((await igAccount()).accessToken).not.toBe("");
  });
});
