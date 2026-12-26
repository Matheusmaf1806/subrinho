/**
 * Comentou no post, recebeu no Direct: leitura do aviso e regras (sem banco) e o caminho inteiro com banco real e
 * a Meta simulada (scripts/meta-sim/leads.ts). Banco próprio: <TEST_DATABASE_URL>_igc.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { commentMatches, normalizeCommentTrigger, parseInstagramComments, pickReply } from "../src/server/whatsapp/instagram-rules";
import { createLeadSimulator } from "../scripts/meta-sim/leads";

const IG = "17841400000000001";
const change = (value: Record<string, unknown>, field = "comments") => ({ object: "instagram", entry: [{ id: IG, time: 1_767_000_000, changes: [{ field, value }] }] });

describe("aviso de comentário", () => {
  it("lê quem comentou, onde e o quê", () => {
    const [c] = parseInstagramComments(change({ from: { id: "555", username: "maria.viaja" }, media: { id: "1800", media_product_type: "REELS" }, id: "1789", text: "Eu quero!" }));
    expect(c).toMatchObject({ phoneNumberId: `ig:${IG}`, commentId: "1789", mediaId: "1800", mediaType: "REELS", fromId: "555", username: "maria.viaja", text: "Eu quero!", parentId: null });
    expect(c.at.toISOString()).toBe(new Date(1_767_000_000_000).toISOString());
  });

  it("ignora a própria conta (a resposta pública também gera aviso), outros campos e lixo", () => {
    expect(parseInstagramComments(change({ from: { id: IG, username: "arcanu" }, media: { id: "1" }, id: "2", text: "Te mandei no Direct" }))).toEqual([]);
    expect(parseInstagramComments(change({ id: "3", text: "x" }, "mentions"))).toEqual([]);
    expect(parseInstagramComments({ object: "page", entry: [] })).toEqual([]);
    expect(parseInstagramComments(null)).toEqual([]);
  });

  it("post e palavra do comentário", () => {
    const t = { mediaIds: [], match: "contains" as const, keywords: ["eu quero", "roteiro"] };
    expect(commentMatches(t, { mediaId: "1", text: "EU QUERO!!! 😍" })).toBe(true);
    expect(commentMatches(t, { mediaId: "1", text: "Manda o rotéiro" })).toBe(true);
    expect(commentMatches(t, { mediaId: "1", text: "que lindo" })).toBe(false);
    expect(commentMatches({ ...t, match: "exact" }, { mediaId: "1", text: "eu quero muito" })).toBe(false);
    expect(commentMatches({ ...t, match: "exact" }, { mediaId: "1", text: "Eu quero" })).toBe(true);
    expect(commentMatches({ mediaIds: ["9"], match: "any", keywords: [] }, { mediaId: "1", text: "x" })).toBe(false);
    expect(commentMatches({ mediaIds: ["9"], match: "any", keywords: [] }, { mediaId: "9", text: "x" })).toBe(true);
  });

  it("resposta pública sorteada, sem vazias", () => {
    expect(pickReply(["a", " ", "b"], () => 0.99)).toBe("b");
    expect(pickReply(["a", "b"], () => 0)).toBe("a");
    expect(pickReply(["", "  "])).toBeNull();
  });

  it("confere o gatilho vindo da tela", () => {
    expect(normalizeCommentTrigger({ match: "contains", keywords: [" "], dm: "oi" })).toEqual({ error: expect.stringMatching(/palavra/) });
    expect(normalizeCommentTrigger({ match: "any", dm: "  " })).toEqual({ error: expect.stringMatching(/Direct/) });
    expect(normalizeCommentTrigger({ match: "any", dm: "á".repeat(501) })).toEqual({ error: expect.stringMatching(/1.000/) });
    const r = normalizeCommentTrigger({ match: "any", keywords: ["x"], dm: " Oi ", mediaIds: ["1", "1", "bad id!"], media: [{ id: "1", caption: "c", thumb: "javascript:alert(1)", permalink: "https://ig/p/1" }, { id: "7", caption: null, thumb: null, permalink: null }], publicReplies: ["", " Valeu "] });
    expect(r).toEqual({ trigger: { type: "IG_COMMENT", mediaIds: ["1"], media: [{ id: "1", caption: "c", thumb: null, permalink: "https://ig/p/1" }], match: "any", keywords: [], dm: "Oi", publicReplies: ["Valeu"] } });
  });
});

const base = process.env.TEST_DATABASE_URL;
const url = base ? base.replace(/\/([^/?]+)(\?.*)?$/, (_m, n: string, q = "") => `/${n}_igc${q}`) : null;
const BASE = "https://painel.test";

describe.skipIf(!url)("comentou no post, recebeu no Direct (Meta simulada)", () => {
  const sim = createLeadSimulator();
  const realFetch = globalThis.fetch;
  let D: typeof import("@/server/db");
  let s: typeof import("@/server/db/whatsapp-schema");
  let b: typeof import("@/server/db/schema");
  let L: typeof import("@/server/whatsapp/leads");
  let A: typeof import("@/server/whatsapp/accounts");
  let C: typeof import("@/server/whatsapp/instagram-comments");
  let admin: typeof import("@/server/whatsapp/admin");
  let crm: typeof import("@/server/whatsapp/crm");
  let orm: typeof import("drizzle-orm");
  let a1: string;
  let page: import("@/server/db/whatsapp-schema").WaLeadPage;
  let acc: import("@/server/db/whatsapp-schema").WaAccount;
  let tagId: string;
  let stageId: string;
  let main: string;
  const user = randomUUID();
  const [P1, P2, P3, P4] = ["18000000000000101", "18000000000000102", "18000000000000103", "18000000000000104"];

  const contactOf = async (waId: string) => (await D.db.select().from(s.waContacts).where(orm.eq(s.waContacts.waId, waId)))[0];
  const convOf = async (contactId: string) => (await D.db.select().from(s.waConversations).where(orm.eq(s.waConversations.contactId, contactId)))[0];
  const msgs = async (conversationId: string) => D.db.select().from(s.waMessages).where(orm.eq(s.waMessages.conversationId, conversationId)).orderBy(s.waMessages.createdAt);
  const row = async (commentId: string) => (await D.db.select().from(s.waIgComments).where(orm.eq(s.waIgComments.commentId, commentId)))[0];
  const comment = (o: Parameters<typeof sim.igComment>[0]) => sim.igComment(o);
  const automation = (o: Omit<Partial<import("@/server/whatsapp/admin").AutomationInput>, "trigger"> & { trigger?: Partial<import("@/server/db/whatsapp-schema").WaCommentTrigger> } = {}) =>
    admin.saveAutomation(a1, user, {
      name: "Comentou EU QUERO",
      accountId: acc.id,
      kind: "FLOW",
      active: true,
      stopOnReply: false,
      oncePerContact: false,
      onlyBusinessHours: false,
      steps: [],
      ...o,
      trigger: { type: "IG_COMMENT", mediaIds: [], media: [], match: "contains", keywords: ["eu quero"], dm: "Oi, {{primeiro_nome}}! O roteiro da {{agencia}}: https://arcanu.test/paris", publicReplies: ["Te mandei no Direct!"], ...o.trigger },
    } as import("@/server/whatsapp/admin").AutomationInput);

  beforeAll(async () => {
    const pgc = new pg.Client({ connectionString: base });
    await pgc.connect();
    const name = new URL(url!).pathname.slice(1);
    if (!(await pgc.query("select 1 from pg_database where datname = $1", [name])).rowCount) await pgc.query(`create database "${name}"`);
    await pgc.end();
    process.env.DATABASE_URL = url!;
    process.env.WHATSAPP_GRAPH_BASE = "http://meta.sim";
    process.env.CRON_SECRET ??= "test-cron-secret";
    [D, s, b, L, A, C, admin, crm, orm] = await Promise.all([
      import("@/server/db"),
      import("@/server/db/whatsapp-schema"),
      import("@/server/db/schema"),
      import("@/server/whatsapp/leads"),
      import("@/server/whatsapp/accounts"),
      import("@/server/whatsapp/instagram-comments"),
      import("@/server/whatsapp/admin"),
      import("@/server/whatsapp/crm"),
      import("drizzle-orm"),
    ]);
    await D.db.execute(orm.sql`drop schema if exists public cascade`);
    await D.db.execute(orm.sql`drop schema if exists drizzle cascade`);
    await D.db.execute(orm.sql`create schema public`);
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(D.db, { migrationsFolder: "./drizzle" });
    [{ id: a1 }] = await D.db.insert(b.affiliates).values([{ name: "Arcanu", slug: "arcanu" }]).returning();
    await crm.ensureDefaults(a1);
    [{ id: tagId }] = await D.db.insert(s.waTags).values({ affiliateId: a1, name: "Veio do Instagram" }).returning();
    stageId = (await D.db.select().from(s.waStages).where(orm.eq(s.waStages.affiliateId, a1)).orderBy(s.waStages.position)).at(-2)!.id;
    globalThis.fetch = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const u = i instanceof Request ? i.url : String(i);
      return u.startsWith("http://meta.sim") ? (await sim.handle(new Request(u, init)))! : realFetch(i, init);
    }) as typeof fetch;
    const keyOf = (u: string) => new URL(u).pathname.split("/").pop()!;
    sim.setVerifier((u) => L.verifyLeadWebhook(keyOf(u), new URL(u).searchParams));
    // o mesmo caminho da rota: grava, responde 200 e trata depois
    sim.setDelivery(async (u, raw, sig) => {
      const r = await L.receiveLeadWebhook(keyOf(u), raw, sig);
      for (const f of r.followUps ?? []) await f();
      await A.runEffects(r.effects);
      for (const id of r.comments ?? []) await C.processComment(id);
    });
    page = await L.connectLeadPage(a1, { token: sim.config.userToken, secret: sim.config.secret, pageId: sim.config.pageId }, BASE);
    page = await L.setInstagramDirect(a1, page.id, true, BASE);
    acc = (await D.db.select().from(s.waAccounts).where(orm.eq(s.waAccounts.channel, "INSTAGRAM")))[0];
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await D?.closeDb();
  });
  beforeEach(() => {
    Object.assign(sim.config, { down: false, invalidToken: false });
  });

  it("ligar o Direct com a permissão já inscreve os comentários", async () => {
    expect(page.checks).toMatchObject({ igCommentsMissing: [], igComments: "OK" });
    expect(sim.igSubscription!.fields).toContain("comments");
    expect(await L.instagramCommentsSetup(a1, acc.id, BASE)).toMatchObject({ ok: true, problem: null, username: "arcanu.sim" });
    const { media } = await C.instagramPosts(a1, acc.id);
    expect(media.map((m) => [m.id, m.type])).toEqual([
      [P1, "IMAGE"],
      [P2, "REEL"],
      [P3, "CAROUSEL"],
      [P4, "IMAGE"],
    ]);
    expect(media[1].thumb).toMatch(/^data:image\/svg/);
  });

  it("salvar: barra etapa de envio, conta errada e mensagem vazia", async () => {
    await expect(automation({ steps: [{ id: "s1", type: "SEND_TEXT", text: "Oi de novo" }] })).rejects.toThrow(/Tire as etapas de envio/);
    await expect(automation({ accountId: null })).rejects.toThrow(/conta do Instagram/);
    await expect(automation({ trigger: { dm: " " } })).rejects.toThrow(/mensagem que vai no Direct/);
    const [wa] = await D.db.insert(s.waAccounts).values({ affiliateId: a1, phoneNumberId: "990001", wabaId: "880001", displayPhone: "+55 11 90000-0001", accessToken: "x", appSecret: "x", verifyToken: "x", webhookKey: randomUUID(), status: "CONNECTED" }).returning();
    await expect(automation({ accountId: wa.id })).rejects.toThrow(/precisa de uma conta do Instagram/);
    await D.db.delete(s.waAccounts).where(orm.eq(s.waAccounts.id, wa.id));
  });

  it("comentou EU QUERO: Direct, contato com origem, nota, resposta pública e etapas", async () => {
    main = await automation({
      steps: [
        { id: "t", type: "ADD_TAG", tagId },
        { id: "f", type: "SET_STAGE", stageId },
      ],
    });
    const r = await comment({ from: "17841499000000001", username: "maria.viaja", text: "EU QUERO!!! 😍", mediaId: P1 });
    expect(r.delivered).toBe(true);
    const sent = sim.igSent.at(-1)!;
    expect(sent).toMatchObject({ to: "17841499000000001", message: { comment_id: r.commentId, text: "Oi, maria.viaja! O roteiro da Arcanu: https://arcanu.test/paris" } });
    expect(sim.igReplies.at(-1)).toMatchObject({ commentId: r.commentId, message: "Te mandei no Direct!" });

    const c = await contactOf("ig:17841499000000001");
    expect(c).toMatchObject({ affiliateId: a1, profileName: "maria.viaja", igUsername: "maria.viaja", originKind: "COMMENT", originRef: P1, stageId });
    expect(c.originName).toMatch(/^Paris em março/);
    expect(await D.db.select().from(s.waContactTags).where(orm.eq(s.waContactTags.contactId, c.id))).toMatchObject([{ tagId }]);

    const conv = await convOf(c.id);
    expect(conv).toMatchObject({ accountId: acc.id, status: "CLOSED", lastMessageDirection: "OUT", awaitingReply: false });
    const list = (await msgs(conv.id)).filter((m) => m.direction !== "EVENT");
    expect(list.map((m) => [m.direction, m.source])).toEqual(
      expect.arrayContaining([
        ["NOTE", "SYSTEM"],
        ["OUT", "AUTOMATION"],
      ]),
    );
    expect(list.find((m) => m.direction === "NOTE")!.body).toMatch(/@maria\.viaja comentou no post "Paris em março.*": "EU QUERO!!! 😍"\nhttps:\/\/www\.instagram\.com\/p\/SIM1\//s);
    expect(list.find((m) => m.direction === "OUT")).toMatchObject({ status: "SENT", waMessageId: sent.mid, body: sent.message.text });

    expect(await row(r.commentId)).toMatchObject({ status: "SENT", automationId: main, contactId: c.id, dmMessageId: sent.mid, replyId: sim.igReplies.at(-1)!.id, detail: null });
  });

  it("comentário sem a palavra não recebe nada", async () => {
    const before = sim.igSent.length;
    const r = await comment({ from: "17841499000000002", username: "joao", text: "que lindo", mediaId: P1 });
    expect(sim.igSent.length).toBe(before);
    expect(await row(r.commentId)).toMatchObject({ status: "SKIPPED", automationId: null, detail: expect.stringMatching(/Nenhuma automação/) });
    expect(await contactOf("ig:17841499000000002")).toBeUndefined();
  });

  it("a mesma pessoa no mesmo post não recebe de novo, e o aviso repetido não duplica", async () => {
    const before = sim.igSent.length;
    const r = await comment({ from: "17841499000000001", username: "maria.viaja", text: "eu quero tb", mediaId: P1 });
    expect(sim.igSent.length).toBe(before);
    expect(await row(r.commentId)).toMatchObject({ status: "SKIPPED", detail: expect.stringMatching(/já recebeu a mensagem por este post/) });

    const first = (await D.db.select().from(s.waIgComments).where(orm.eq(s.waIgComments.status, "SENT")))[0];
    const raw = JSON.stringify(change({ from: { id: first.fromIgId, username: first.username }, media: { id: first.mediaId }, id: first.commentId, text: first.text }));
    const again = await L.receiveLeadWebhook(page.webhookKey, raw, sim.sign(raw));
    expect(again).toMatchObject({ status: 200, comments: [] });
    expect((await D.db.select().from(s.waIgComments).where(orm.eq(s.waIgComments.commentId, first.commentId))).length).toBe(1);
    // aviso sem assinatura certa é recusado
    expect((await L.receiveLeadWebhook(page.webhookKey, raw, "sha256=errada")).status).toBe(401);
  });

  it("post escolhido vence qualquer post; em outro post a mesma pessoa recebe", async () => {
    const dubai = await automation({ name: "Reel de Dubai", trigger: { mediaIds: [P2], media: [{ id: P2, caption: "Dubai", thumb: null, permalink: null }], match: "any", keywords: [], dm: "Dubai com 30% off! Quer as datas?", publicReplies: [] } });
    const before = sim.igReplies.length;
    const r = await comment({ from: "17841499000000003", username: "carla", text: "eu quero", mediaId: P2 });
    expect(sim.igSent.at(-1)).toMatchObject({ to: "17841499000000003", message: { text: "Dubai com 30% off! Quer as datas?" } });
    expect(sim.igReplies.length).toBe(before); // sem resposta pública nesta
    expect(await row(r.commentId)).toMatchObject({ status: "SENT", automationId: dubai });

    // maria já recebeu pelo post 1; no post 3 recebe de novo (uma por post)
    const r3 = await comment({ from: "17841499000000001", username: "maria.viaja", text: "Eu quero", mediaId: P3 });
    expect(await row(r3.commentId)).toMatchObject({ status: "SENT", automationId: main });
  });

  it("uma por pessoa em qualquer post, quando a automação pede", async () => {
    const [a] = await D.db.select().from(s.waAutomations).where(orm.eq(s.waAutomations.id, main));
    await automation({ id: main, steps: a.steps, oncePerContact: true });
    const before = sim.igSent.length;
    const r = await comment({ from: "17841499000000001", username: "maria.viaja", text: "eu quero!", mediaId: P4 });
    expect(sim.igSent.length).toBe(before);
    expect(await row(r.commentId)).toMatchObject({ status: "SKIPPED", detail: expect.stringMatching(/já recebeu a mensagem desta automação/) });
    await automation({ id: main, steps: a.steps, oncePerContact: false });
  });

  it("quando a pessoa responde no Direct, a conversa abre no mesmo contato", async () => {
    const c = await contactOf("ig:17841499000000003");
    await sim.igMessage({ from: "17841499000000003", name: "Carla Dias", username: "carla", text: "Quero sim! Em julho" });
    const conv = await convOf(c.id);
    expect(conv).toMatchObject({ status: "OPEN", lastMessageDirection: "IN" });
    expect((await msgs(conv.id)).filter((m) => m.direction === "IN")).toMatchObject([{ body: "Quero sim! Em julho" }]);
    // só tinha o @ do comentário: na primeira resposta ganha o nome do perfil
    expect(await contactOf("ig:17841499000000003")).toMatchObject({ profileName: "Carla Dias", igUsername: "carla" });
  });

  it("comentário com mais de 7 dias não recebe (regra do Instagram)", async () => {
    const before = sim.igSent.length;
    const r = await comment({ from: "17841499000000004", username: "pedro", text: "eu quero", mediaId: P1, at: new Date(Date.now() - 8 * 86400_000) });
    expect(sim.igSent.length).toBe(before);
    expect(await row(r.commentId)).toMatchObject({ status: "SKIPPED", detail: expect.stringMatching(/7 dias/) });
  });

  it("Meta fora do ar: fica na fila e o agendador manda depois, uma vez só", async () => {
    sim.config.down = true;
    const r = await comment({ from: "17841499000000005", username: "lia", text: "Eu quero", mediaId: P1 });
    expect(await row(r.commentId)).toMatchObject({ status: "PENDING", detail: expect.stringMatching(/./) });
    sim.config.down = false;
    // a trava do primeiro tratamento ainda vale
    expect(await C.processComment((await row(r.commentId)).id)).toBeNull();
    await D.db.execute(orm.sql`update wa_ig_comments set handled_at = now() - interval '3 minutes', created_at = now() - interval '2 minutes' where comment_id = ${r.commentId}`);
    expect(await C.processPendingComments(Date.now() + 10_000)).toBe(1);
    expect(await row(r.commentId)).toMatchObject({ status: "SENT" });
    expect(sim.igSent.filter((x) => x.message.comment_id === r.commentId)).toHaveLength(1);
    expect(await C.processPendingComments(Date.now() + 10_000)).toBe(0);
  });

  it("a Meta recusa a resposta privada: o erro fica anotado", async () => {
    const r = await comment({ from: "17841499000000008", username: "leo", text: "eu quero", mediaId: P1 });
    expect(await row(r.commentId)).toMatchObject({ status: "SENT" });
    // como se a conta já tivesse respondido por fora (pelo app do Instagram): a Meta só aceita uma por comentário
    const id = (await row(r.commentId)).id;
    await D.db.update(s.waIgComments).set({ status: "PENDING", handledAt: null, dmMessageId: null, replyId: null }).where(orm.eq(s.waIgComments.id, id));
    expect(await C.processComment(id)).toBe("FAILED");
    expect(await row(r.commentId)).toMatchObject({ status: "FAILED", detail: expect.stringMatching(/already has a private reply/) });
  });

  it("números e últimos comentários da automação", async () => {
    const list = await admin.listAutomations(a1);
    const m = list.find((x) => x.id === main)!;
    // maria (post 1 e post 3) e lia receberam; leo ficou com erro; o resto não casou ou foi pulado
    expect(m.comments).toMatchObject({ sent: 3, failed: 1 });
    const recent = await C.recentComments(a1, main);
    // a hora do comentário vem da Meta em segundos: comentários do mesmo segundo empatam
    expect(recent.find((x) => x.username === "leo")).toMatchObject({ status: "FAILED", detail: expect.stringMatching(/private reply/) });
  });

  it("sem a permissão de comentários, explica o que fazer", async () => {
    const all = sim.config.scopes;
    sim.config.scopes = all.filter((x) => x !== "instagram_manage_comments");
    await D.db.update(s.waLeadPages).set({ checks: { ...page.checks, igComments: undefined } }).where(orm.eq(s.waLeadPages.id, page.id));
    const ready = await L.instagramCommentsSetup(a1, acc.id, BASE);
    expect(ready).toMatchObject({ ok: false, problem: expect.stringMatching(/Entrar com o Facebook/) });
    sim.config.scopes = all;
    // sem pedir de novo à Meta a cada abertura do editor: só muda depois de entrar com o Facebook ou Testar conexão
    expect(await L.instagramCommentsSetup(a1, acc.id, BASE)).toMatchObject({ ok: false });
    await L.checkLeadPage((await D.db.select().from(s.waLeadPages).where(orm.eq(s.waLeadPages.id, page.id)))[0], BASE);
    expect(await L.instagramCommentsSetup(a1, acc.id, BASE)).toMatchObject({ ok: true });
  });

  it("Direct desligado: comentários não são tratados", async () => {
    await L.setInstagramDirect(a1, page.id, false, BASE);
    const before = sim.igSent.length;
    await comment({ from: "17841499000000009", username: "ana", text: "eu quero", mediaId: P1 });
    expect(sim.igSent.length).toBe(before);
    await L.setInstagramDirect(a1, page.id, true, BASE);
  });

  it("dois comentários seguidos da mesma pessoa, tratados ao mesmo tempo: uma mensagem só", async () => {
    const ids: string[] = [];
    const keyOf = (u: string) => new URL(u).pathname.split("/").pop()!;
    // só grava (como antes do 200); o tratamento vem depois, em paralelo
    sim.setDelivery(async (u, raw, sig) => {
      ids.push(...((await L.receiveLeadWebhook(keyOf(u), raw, sig)).comments ?? []));
    });
    await comment({ from: "17841499000000010", username: "duda", text: "eu quero", mediaId: P1 });
    await comment({ from: "17841499000000010", username: "duda", text: "EU QUERO!!", mediaId: P1 });
    sim.setDelivery(async (u, raw, sig) => {
      const r = await L.receiveLeadWebhook(keyOf(u), raw, sig);
      for (const f of r.followUps ?? []) await f();
      await A.runEffects(r.effects);
      for (const id of r.comments ?? []) await C.processComment(id);
    });
    const before = sim.igSent.length;
    const out = await Promise.all(ids.map((id) => C.processComment(id)));
    expect(out.sort()).toEqual(["SENT", "SKIPPED"]);
    expect(sim.igSent.length).toBe(before + 1);
  });

  it("retomada depois de mandar: não manda de novo nem repete a nota", async () => {
    const r = await comment({ from: "17841499000000011", username: "gabi", text: "eu quero", mediaId: P1 });
    const first = await row(r.commentId);
    expect(first).toMatchObject({ status: "SENT", dmMessageId: expect.any(String), replyId: expect.any(String) });
    const conv = await convOf(first.contactId!);
    const count = (await msgs(conv.id)).length;
    const [sent, replies] = [sim.igSent.length, sim.igReplies.length];
    // como se o servidor tivesse caído antes de terminar
    await D.db.update(s.waIgComments).set({ status: "PENDING", handledAt: null }).where(orm.eq(s.waIgComments.id, first.id));
    expect(await C.processComment(first.id)).toBe("SENT");
    expect([sim.igSent.length, sim.igReplies.length]).toEqual([sent, replies]);
    expect((await msgs(conv.id)).length).toBe(count);
    expect(await row(r.commentId)).toMatchObject({ status: "SENT", dmMessageId: first.dmMessageId, contactId: first.contactId });
    // as etapas (etiqueta, funil) também não rodam de novo
    expect(await D.db.select().from(s.waAutomationRuns).where(orm.eq(s.waAutomationRuns.contactId, first.contactId!))).toHaveLength(1);
  });

  it("caiu antes de registrar: a retomada registra contato e conversa sem mandar de novo", async () => {
    const r = await comment({ from: "17841499000000012", username: "theo", text: "eu quero", mediaId: P1 });
    const first = await row(r.commentId);
    const c = await contactOf("ig:17841499000000012");
    // apaga o que foi registrado, mantendo o id da mensagem enviada
    await D.db.delete(s.waContacts).where(orm.eq(s.waContacts.id, c.id));
    await D.db.update(s.waIgComments).set({ status: "PENDING", handledAt: null }).where(orm.eq(s.waIgComments.id, first.id));
    const sent = sim.igSent.length;
    expect(await C.processComment(first.id)).toBe("SENT");
    expect(sim.igSent.length).toBe(sent);
    const again = await contactOf("ig:17841499000000012");
    expect(again).toMatchObject({ originKind: "COMMENT", igUsername: "theo" });
    expect((await msgs((await convOf(again.id)).id)).find((m) => m.direction === "OUT")).toMatchObject({ waMessageId: first.dmMessageId });
  });

  it("automação desligada antes da retomada: o que já saiu é registrado mesmo assim", async () => {
    const r = await comment({ from: "17841499000000013", username: "nina", text: "eu quero", mediaId: P1 });
    const first = await row(r.commentId);
    await D.db.delete(s.waContacts).where(orm.eq(s.waContacts.id, first.contactId!));
    await D.db.update(s.waIgComments).set({ status: "PENDING", handledAt: null }).where(orm.eq(s.waIgComments.id, first.id));
    await admin.setAutomationActive(a1, main, false);
    expect(await C.processComment(first.id)).toBe("SENT");
    const c = await contactOf("ig:17841499000000013");
    expect((await msgs((await convOf(c.id)).id)).find((m) => m.direction === "OUT")).toMatchObject({ waMessageId: first.dmMessageId, body: first.dmText });
    await admin.setAutomationActive(a1, main, true);
  });

  it("quem já conversava pelo Direct mantém o nome do perfil e a origem ao comentar", async () => {
    await sim.igMessage({ from: "17841499000000020", name: "Bruna Lima", username: "bruna", text: "Oi! Vocês fazem Paris?" });
    const before = await contactOf("ig:17841499000000020");
    expect(before).toMatchObject({ profileName: "Bruna Lima", originKind: null });
    const r = await comment({ from: "17841499000000020", username: "bruna", text: "eu quero", mediaId: P1 });
    expect(await row(r.commentId)).toMatchObject({ status: "SENT", contactId: before.id });
    expect(await contactOf("ig:17841499000000020")).toMatchObject({ profileName: "Bruna Lima", originKind: null });
  });

  it("Meta instável por muito tempo: para depois de 6 tentativas e devolve a vez ao comentário seguinte", async () => {
    sim.config.down = true;
    const r = await comment({ from: "17841499000000030", username: "caio", text: "eu quero", mediaId: P1 });
    const r2 = await comment({ from: "17841499000000030", username: "caio", text: "EU QUERO", mediaId: P1 });
    expect(await row(r2.commentId)).toMatchObject({ status: "SKIPPED", detail: expect.stringMatching(/outro comentário/) });
    const id = (await row(r.commentId)).id;
    let tries = 1;
    while ((await row(r.commentId)).status === "PENDING" && tries < 20) {
      await D.db.update(s.waIgComments).set({ handledAt: null }).where(orm.eq(s.waIgComments.id, id));
      await C.processComment(id);
      tries++;
    }
    expect(await row(r.commentId)).toMatchObject({ status: "FAILED", attempts: 5 });
    expect(tries).toBe(6);
    // o segundo comentário volta para a fila e sai quando a Meta voltar
    expect(await row(r2.commentId)).toMatchObject({ status: "PENDING", automationId: null });
    sim.config.down = false;
    await D.db.execute(orm.sql`update wa_ig_comments set created_at = now() - interval '2 minutes' where comment_id = ${r2.commentId}`);
    expect(await C.processPendingComments(Date.now() + 10_000)).toBe(1);
    expect(await row(r2.commentId)).toMatchObject({ status: "SENT" });
  });

  it("tempo esgotado e depois recusa: a vez não passa, para a pessoa não receber duas", async () => {
    const r = await comment({ from: "17841499000000040", username: "rafa", text: "eu quero", mediaId: P1 });
    const r2 = await comment({ from: "17841499000000040", username: "rafa", text: "EU QUERO", mediaId: P1 });
    const first = await row(r.commentId);
    expect(first.status).toBe("SENT");
    // como se a primeira tentativa tivesse ficado sem resposta da Meta, mas a mensagem tivesse sido entregue
    await D.db.update(s.waIgComments).set({ status: "PENDING", handledAt: null, dmMessageId: null, replyId: null, attempts: 1, deliveryUnknown: true }).where(orm.eq(s.waIgComments.id, first.id));
    await D.db.update(s.waIgComments).set({ status: "SKIPPED", detail: "Esta pessoa já está recebendo a mensagem por outro comentário" }).where(orm.eq(s.waIgComments.commentId, r2.commentId));
    expect(await C.processComment(first.id)).toBe("FAILED");
    expect(await row(r2.commentId)).toMatchObject({ status: "SKIPPED" });
  });

  it("depois da falha sem resposta, o comentário seguinte da pessoa também não recebe", async () => {
    const r3 = await comment({ from: "17841499000000040", username: "rafa", text: "eu quero!", mediaId: P1 });
    expect(await row(r3.commentId)).toMatchObject({ status: "SKIPPED", detail: expect.stringMatching(/pode ter chegado/) });
  });

  it("excluir o contato apaga o texto e o nome dos comentários, e a automação não manda de novo", async () => {
    const [ct] = await D.db.select().from(s.waContacts).where(orm.eq(s.waContacts.waId, "ig:17841499000000040"));
    await crm.deleteContact(a1, ct.id);
    const left = await D.db.select().from(s.waIgComments).where(orm.eq(s.waIgComments.fromIgId, "17841499000000040"));
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((x) => x.text === "" && x.username === null && x.dmText === null && x.contactId === null)).toBe(true);
    const before = sim.igSent.length;
    await comment({ from: "17841499000000040", username: "rafa", text: "eu quero", mediaId: P1 });
    expect(sim.igSent.length).toBe(before);
  });

  it("sem automação de comentário ligada, o comentário nem é guardado; o que não virou nada sai em 30 dias", async () => {
    const on = await D.db.select({ id: s.waAutomations.id }).from(s.waAutomations).where(orm.and(orm.eq(s.waAutomations.accountId, acc.id), orm.eq(s.waAutomations.active, true)));
    await D.db.update(s.waAutomations).set({ active: false }).where(orm.eq(s.waAutomations.accountId, acc.id));
    const r = await comment({ from: "17841499000000041", username: "bia", text: "eu quero", mediaId: P1 });
    expect(await row(r.commentId)).toBeUndefined();
    await D.db.update(s.waAutomations).set({ active: true }).where(orm.inArray(s.waAutomations.id, on.map((x) => x.id)));
    const r2 = await comment({ from: "17841499000000041", username: "bia", text: "só olhando", mediaId: P1 });
    expect(await row(r2.commentId)).toMatchObject({ status: "SKIPPED", contactId: null });
    await D.db.update(s.waIgComments).set({ createdAt: new Date(Date.now() - 31 * 86400_000) }).where(orm.eq(s.waIgComments.commentId, r2.commentId));
    await C.processPendingComments(Date.now() + 5_000);
    expect(await row(r2.commentId)).toBeUndefined();
  });
});
