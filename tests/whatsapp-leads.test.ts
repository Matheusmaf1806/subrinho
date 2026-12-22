/**
 * Formulários da Meta (Lead Ads) no CRM: leitura das respostas (sem banco) e o caminho inteiro com banco
 * real e a Meta simulada (scripts/meta-sim/leads.ts). Banco próprio: <TEST_DATABASE_URL>_leads.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { fieldLabel, leadNote, parseLeadgen, parseMetaJson, readLead, standardField } from "../src/server/whatsapp/lead-rules";
import { createLeadSimulator } from "../scripts/meta-sim/leads";

describe("respostas do formulário", () => {
  const sim = createLeadSimulator();
  const questions = sim.forms[0].questions;

  it("troca a chave da opção pelo texto e separa nome, e-mail e telefone", async () => {
    const l = await sim.submit({ notify: false });
    const d = readLead(l.field_data, questions);
    expect(d).toMatchObject({ name: "Maria Souza", email: "maria@example.com", waId: "5511987654321", test: false });
    expect(d.answers.map((a) => a.value)).toEqual(["Sim, e já tenho data", "Paris", "Março de 2027", "2", "De R$ 6 mil a R$ 10 mil"]);
    expect(d.answers[1].label).toBe("Para qual destino você quer ir?");
  });

  it("sem as perguntas, ainda reconhece os campos padrão e deixa a chave legível", () => {
    const d = readLead([{ name: "nome_completo", values: ["Ana"] }, { name: "telefone", values: ["(11) 98765-4321"] }, { name: "faixa_de_preco", values: ["mais_de_10_mil"] }]);
    expect(d).toMatchObject({ name: "Ana", waId: "5511987654321", answers: [{ label: "Faixa de preco", value: "Mais de 10 mil" }] });
  });

  it("primeiro nome e sobrenome, telefone em pergunta própria, valores ruins", () => {
    expect(readLead([{ name: "first_name", values: ["Ana"] }, { name: "last_name", values: ["Lima"] }, { name: "qual_seu_whatsapp?", values: ["11 98765-4321"] }])).toMatchObject({ name: "Ana Lima", waId: "5511987654321" });
    expect(readLead([{ name: "phone_number", values: ["123"] }, { name: "email", values: ["nada"] }])).toMatchObject({ waId: null, phone: "123", email: null });
    expect(readLead(null)).toMatchObject({ waId: null, answers: [] });
    expect(readLead([{ name: "full_name", values: ["<test lead: dummy data for full_name>"] }]).test).toBe(true);
  });

  it("não arredonda id maior que 2^53 e ignora o que não é lead", async () => {
    const l = await sim.submit({ notify: false });
    expect(parseLeadgen(parseMetaJson(sim.payload(l)))[0]).toMatchObject({ leadgenId: l.id, formId: l.form_id, pageId: sim.config.pageId });
    expect(parseLeadgen({ object: "page", entry: [{ id: "1", changes: [{ field: "feed", value: {} }] }] })).toEqual([]);
    expect(parseLeadgen({ object: "instagram" })).toEqual([]);
    expect(parseLeadgen(null)).toEqual([]);
  });

  it("nome do campo curto e campo padrão certo", () => {
    expect(fieldLabel("Você já tem passaporte válido e data definida para a sua próxima viagem?").length).toBeLessThanOrEqual(50);
    expect(standardField("Para qual destino você quer ir?")).toBe("destino");
    expect(standardField("Qual o orçamento por pessoa?")).toBe("orcamento");
    expect(standardField("Você já tem passaporte?")).toBeNull();
    expect(leadNote({ formName: "F", adName: null, campaignName: null, email: null, answers: [{ key: "k", label: "Quando?", value: "Março" }] })).toBe("*Novo lead do formulário F*\nQuando? Março");
  });
});

const base = process.env.TEST_DATABASE_URL;
const url = base ? base.replace(/\/([^/?]+)(\?.*)?$/, (_m, n: string, q = "") => `/${n}_leads${q}`) : null;
const BASE = "https://painel.test";

describe.skipIf(!url)("leads de ponta a ponta (Meta simulada)", () => {
  const sim = createLeadSimulator();
  const realFetch = globalThis.fetch;
  let D: typeof import("@/server/db");
  let s: typeof import("@/server/db/whatsapp-schema");
  let b: typeof import("@/server/db/schema");
  let L: typeof import("@/server/whatsapp/leads");
  let crm: typeof import("@/server/whatsapp/crm");
  let q: typeof import("@/server/whatsapp/entry-links");
  let orm: typeof import("drizzle-orm");
  let a1: string;
  let a2: string;
  let page: import("@/server/db/whatsapp-schema").WaLeadPage;
  let tagId: string;
  let stageId: string;
  let lastStatus = 0;
  /** Falso = o servidor "caiu" logo depois de gravar o aviso. */
  let process_ = true;

  const contact = async (waId: string, aff = a1) => (await D.db.select().from(s.waContacts).where(orm.and(orm.eq(s.waContacts.waId, waId), orm.eq(s.waContacts.affiliateId, aff))))[0];
  const lead = async (id: string) => (await D.db.select().from(s.waLeads).where(orm.eq(s.waLeads.leadgenId, id)))[0];
  const count = async (t: "wa_contacts" | "wa_leads" | "wa_conversations" | "wa_automation_runs") => Number((await D.db.execute<{ n: number }>(orm.sql`select count(*)::int as n from ${orm.sql.raw(t)}`)).rows[0].n);
  const due = () => D.db.execute(orm.sql`update wa_leads set next_attempt_at = now() where status = 'PENDING' or effects is not null`);
  const reload = async () => (page = await L.leadPageOf(a1, page.id));
  const tick = () => L.tickLeads(Date.now() + 20_000);
  const connect = (aff: string, over: Partial<Parameters<typeof L.connectLeadPage>[1]> = {}) => L.connectLeadPage(aff, { token: sim.config.userToken, secret: sim.config.secret, pageId: sim.config.pageId, ...over }, BASE);

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: base });
    await admin.connect();
    const name = new URL(url!).pathname.slice(1);
    if (!(await admin.query("select 1 from pg_database where datname = $1", [name])).rowCount) await admin.query(`create database "${name}"`);
    await admin.end();
    process.env.DATABASE_URL = url!;
    process.env.WHATSAPP_GRAPH_BASE = "http://meta.sim";
    process.env.CRON_SECRET ??= "test-cron-secret";
    [D, s, b, L, crm, q, orm] = await Promise.all([import("@/server/db"), import("@/server/db/whatsapp-schema"), import("@/server/db/schema"), import("@/server/whatsapp/leads"), import("@/server/whatsapp/crm"), import("@/server/whatsapp/entry-links"), import("drizzle-orm")]);
    await D.db.execute(orm.sql`drop schema if exists public cascade`);
    await D.db.execute(orm.sql`drop schema if exists drizzle cascade`);
    await D.db.execute(orm.sql`create schema public`);
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(D.db, { migrationsFolder: "./drizzle" });
    const affs = await D.db.insert(b.affiliates).values([{ name: "Arcanu", slug: "arcanu" }, { name: "Outra", slug: "outra" }]).returning();
    [a1, a2] = affs.map((x) => x.id);
    await crm.ensureDefaults(a1);
    await crm.ensureDefaults(a2);
    [{ id: tagId }] = await D.db.insert(s.waTags).values({ affiliateId: a1, name: "Passagens 2027" }).returning();
    [{ id: stageId }] = await D.db.select().from(s.waStages).where(orm.and(orm.eq(s.waStages.affiliateId, a1), orm.eq(s.waStages.name, "Interessado")));
    globalThis.fetch = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const u = i instanceof Request ? i.url : String(i);
      return u.startsWith("http://meta.sim") ? (await sim.handle(new Request(u, init)))! : realFetch(i, init);
    }) as typeof fetch;
    const keyOf = (u: string) => new URL(u).pathname.split("/").pop()!;
    sim.setVerifier((u) => L.verifyLeadWebhook(keyOf(u), new URL(u).searchParams));
    sim.setDelivery(async (u, raw, sig) => {
      const r = await L.receiveLeadWebhook(keyOf(u), raw, sig);
      lastStatus = r.status;
      if (process_) for (const id of r.ids) await L.processLead(id);
    });
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await D?.closeDb();
  });
  beforeEach(() => {
    Object.assign(sim.config, { down: false, invalidToken: false, denyAds: false, pageSize: 100 });
    process_ = true;
  });

  it("recusa chave de outro app, token sem permissão e não devolve o token da página", async () => {
    await expect(L.findLeadPages(a1, sim.config.userToken, "f".repeat(32))).rejects.toThrow(/chave secreta/);
    const all = sim.config.scopes;
    sim.config.scopes = all.filter((x) => x !== "leads_retrieval");
    await expect(connect(a1)).rejects.toThrow(/leads_retrieval/);
    sim.config.scopes = all;
    const f = await L.findLeadPages(a1, sim.config.userToken, sim.config.secret);
    expect(f.pages).toEqual([{ id: sim.config.pageId, name: "Arcanu (simulada)", taken: null }]);
    expect(JSON.stringify(f)).not.toContain(sim.config.pageToken);
  });

  it("não toma o aviso de outro sistema sem confirmação", async () => {
    sim.subscription = { callback_url: "https://outro.exemplo/hook", fields: ["feed", "leadgen"] };
    sim.pageFields = ["feed"];
    page = await connect(a1, { tagId, stageId });
    expect(page.checks).toMatchObject({ webhook: "OTHER", webhookDetail: "outro.exemplo", subscribed: true });
    expect(sim.subscription?.callback_url).toBe("https://outro.exemplo/hook");
    page = await L.checkLeadPage(page, BASE, true);
    expect(page.checks.webhook).toBe("OK");
    expect(sim.subscription?.callback_url).toBe(`${BASE}/api/whatsapp/leads/${page.webhookKey}`);
    expect(sim.subscription?.fields).toEqual(["feed", "leadgen"]);
    expect(sim.pageFields).toEqual(["feed", "leadgen"]);
    expect((await reload()).webhookVerifiedAt).not.toBeNull();
    expect(page.accessToken + page.appSecret).not.toMatch(/SIMPAGE|abcdef0123/);
    await expect(connect(a2)).rejects.toThrow(/outra agência/);
  });

  it("sem número conectado, o lead vira contato completo", async () => {
    const l = await sim.submit();
    expect(lastStatus).toBe(200);
    expect(await lead(l.id)).toMatchObject({ status: "DONE", adName: "A | Paris 1 | Oferta", campaignName: "Passagens 2027", conversationId: null });
    const c = await contact("5511987654321");
    expect(c).toMatchObject({ name: "Maria Souza", email: "maria@example.com", source: "FORM", stageId, originKind: "FORM", originName: "A | Paris 1 | Oferta" });
    expect(c.custom).toMatchObject({ destino: "Paris", viajantes: "2" });
    // faixa que não existe na lista padrão e mês sem dia ganham campo próprio
    expect(Object.values(c.custom)).toEqual(expect.arrayContaining(["De R$ 6 mil a R$ 10 mil", "Março de 2027", "Sim, e já tenho data"]));
    expect(await D.db.select().from(s.waContactTags).where(orm.eq(s.waContactTags.contactId, c.id))).toHaveLength(1);
  });

  it("assinatura errada, chave desconhecida e corpo quebrado não gravam nada", async () => {
    const n = await count("wa_leads");
    const raw = sim.payload(await sim.submit({ notify: false, at: new Date(Date.now() - 40 * 86_400_000) }));
    expect((await L.receiveLeadWebhook(page.webhookKey, raw, sim.sign(raw, "0".repeat(32)))).status).toBe(401);
    expect((await L.receiveLeadWebhook(page.webhookKey, raw, null)).status).toBe(401);
    expect((await L.receiveLeadWebhook("nao-existe", raw, sim.sign(raw))).status).toBe(404);
    expect((await L.receiveLeadWebhook(page.webhookKey, "{", sim.sign("{"))).status).toBe(400);
    const other = raw.replaceAll(sim.config.pageId, "555");
    expect(await L.receiveLeadWebhook(page.webhookKey, other, sim.sign(other))).toMatchObject({ status: 200, ids: [] });
    expect((await L.verifyLeadWebhook(page.webhookKey, new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "x" }))).status).toBe(403);
    expect(await count("wa_leads")).toBe(n);
  });

  it("com número: abre a conversa no topo, com as respostas, e dispara a automação uma vez só", async () => {
    const { sealSecret } = await import("@/server/auth/totp");
    await D.db.insert(s.waAccounts).values({ affiliateId: a1, phoneNumberId: "1", wabaId: "2", graphVersion: "v26.0", accessToken: sealSecret("x"), appSecret: sealSecret("y"), verifyToken: "v", webhookKey: "k", status: "CONNECTED" });
    const [auto] = await D.db.insert(s.waAutomations).values({ affiliateId: a1, name: "Lead", active: true, trigger: { type: "FORM_LEAD" }, steps: [{ id: "1", type: "ADD_NOTE", text: "Ligar para {{primeiro_nome}}" }] }).returning();
    const l = await sim.submit({ phone: "+5521998765432", name: "João Pereira", answers: { "quantas_pessoas_vao_viajar?": "3_ou_mais" } });
    const row = await lead(l.id);
    expect(row).toMatchObject({ status: "DONE", effects: null });
    const [conv] = await D.db.select().from(s.waConversations).where(orm.eq(s.waConversations.id, row.conversationId!));
    expect(conv).toMatchObject({ status: "OPEN", awaitingReply: true, unreadCount: 1 });
    const notes = await D.db.select().from(s.waMessages).where(orm.and(orm.eq(s.waMessages.conversationId, conv.id), orm.eq(s.waMessages.direction, "NOTE"))).orderBy(s.waMessages.createdAt);
    expect(notes[0].body).toContain("Para qual destino você quer ir? Paris");
    expect(notes[0].body).toContain("Anúncio: A | Paris 1 | Oferta");
    expect(notes[1].body).toBe("Ligar para João");
    const c = await contact("5521998765432");
    expect(c.custom.viajantes).toBeUndefined();
    expect(Object.values(c.custom)).toContain("3 ou mais");
    // a Meta reenvia o mesmo aviso, inclusive em paralelo
    const raw = sim.payload(l);
    const again = await Promise.all([1, 2, 3].map(() => L.receiveLeadWebhook(page.webhookKey, raw, sim.sign(raw))));
    expect(again.every((r) => r.status === 200 && !r.ids.length)).toBe(true);
    await tick();
    expect(await D.db.select().from(s.waAutomationRuns).where(orm.eq(s.waAutomationRuns.automationId, auto.id))).toHaveLength(1);
  });

  it("cliente que já existe (sem o 9): não duplica, não perde nome nem etapa", async () => {
    const [st] = await D.db.select().from(s.waStages).where(orm.and(orm.eq(s.waStages.affiliateId, a1), orm.eq(s.waStages.name, "Negociando")));
    await D.db.insert(s.waContacts).values({ affiliateId: a1, waId: "553188887777", name: "Carla VIP", email: "carla@antiga.com", stageId: st.id, custom: { destino: "Roma" } });
    const n = await count("wa_contacts");
    await sim.submit({ phone: "+5531988887777", name: "carla m", email: "nova@example.com" });
    expect(await count("wa_contacts")).toBe(n);
    expect(await contact("553188887777")).toMatchObject({ name: "Carla VIP", email: "carla@antiga.com", stageId: st.id, custom: expect.objectContaining({ destino: "Paris" }) });
  });

  it("dois leads novos do mesmo número ao mesmo tempo viram um contato", async () => {
    process_ = false;
    const [x, y] = [await sim.submit({ phone: "+5511911112222" }), await sim.submit({ phone: "+5511911112222" })];
    const ids = [(await lead(x.id)).id, (await lead(y.id)).id];
    expect(await Promise.all([...ids, ...ids].map((i) => L.processLead(i)))).toEqual(expect.arrayContaining(["DONE", null]));
    expect((await D.db.select().from(s.waContacts).where(orm.eq(s.waContacts.waId, "5511911112222"))).length).toBe(1);
    expect((await lead(x.id)).contactId).toBe((await lead(y.id)).contactId);
  });

  it("servidor caiu depois do aviso: o agendador termina o serviço", async () => {
    process_ = false;
    const l = await sim.submit({ phone: "+5511922223333" });
    expect((await lead(l.id)).status).toBe("PENDING");
    await tick();
    expect((await lead(l.id)).status).toBe("DONE");
    // caiu entre gravar o contato e disparar a automação
    await D.db.update(s.waLeads).set({ effects: {}, nextAttemptAt: new Date(Date.now() - 1000) }).where(orm.eq(s.waLeads.leadgenId, l.id));
    const runs = await count("wa_automation_runs");
    await D.db.execute(orm.sql`delete from wa_automation_runs where contact_id = (select contact_id from wa_leads where leadgen_id = ${l.id})`);
    await tick();
    expect((await lead(l.id)).effects).toBeNull();
    expect(await count("wa_automation_runs")).toBe(runs);
  });

  it("Meta fora do ar e token vencido: fica na fila, avisa e recupera", async () => {
    sim.config.down = true;
    const l = await sim.submit({ phone: "+5511933334444" });
    expect(await lead(l.id)).toMatchObject({ status: "PENDING", attempts: 1 });
    expect((await reload()).status).toBe("CONNECTED");
    sim.config.down = false;
    sim.config.invalidToken = true;
    await due();
    await tick();
    expect((await lead(l.id)).lastError).toMatch(/vencido/);
    expect((await reload()).status).toBe("ERROR");
    sim.config.invalidToken = false;
    page = await connect(a1);
    await tick();
    expect(await lead(l.id)).toMatchObject({ status: "DONE", lastError: null });
    expect(await reload()).toMatchObject({ status: "CONNECTED", tagId, stageId });
  });

  it("aviso perdido: a conferência busca, com paginação, e não repete", async () => {
    sim.config.pageSize = 2;
    const before = await count("wa_leads");
    for (let i = 0; i < 5; i++) await sim.submit({ phone: `+55119555500${i}0`, notify: false });
    expect(await L.syncLeadPage(await reload())).toEqual({ found: 5 });
    await tick();
    expect(await L.syncLeadPage(await reload())).toEqual({ found: 0 });
    expect(await count("wa_leads")).toBe(before + 5);
    expect(await contact("5511955550040")).toBeTruthy();
    // falhou no meio: não anda a data, para a próxima recuperar tudo
    const until = (await reload()).syncedUntil.getTime();
    sim.config.down = true;
    await expect(L.syncLeadPage(page)).rejects.toThrow();
    expect((await reload()).syncedUntil.getTime()).toBe(until);
    expect(page.status).toBe("CONNECTED");
  });

  it("sem permissão de anúncios, o lead entra do mesmo jeito", async () => {
    sim.config.denyAds = true;
    const l = await sim.submit({ phone: "+5511944445555" });
    expect(await lead(l.id)).toMatchObject({ status: "DONE", adName: null, adId: "120000000000001" });
    expect((await contact("5511944445555")).originName).toBe("2.1 Passagens 2027 | Qualificado");
  });

  it("lead de teste: sem número só confirma; com número vira contato", async () => {
    const n = await count("wa_contacts");
    await L.sendTestLead(a1, page.id, sim.forms[0].id, null);
    expect(await count("wa_contacts")).toBe(n);
    expect((await L.leadsOverview(a1, BASE)).leads.filter((l) => l.status === "TEST")).toHaveLength(1);
    await L.sendTestLead(a1, page.id, sim.forms[0].id, "11 97777-6666");
    expect(await contact("5511977776666")).toMatchObject({ name: "Lead de Teste" });
    await expect(L.sendTestLead(a1, page.id, sim.forms[0].id, "123")).rejects.toThrow(/Telefone/);
    await expect(L.sendTestLead(a2, page.id, sim.forms[0].id, null)).rejects.toThrow(/não encontrada/);
  });

  it("telefone inválido fica visível e contato excluído não volta", async () => {
    const l = await sim.submit({ phone: "123", email: "x@example.com" });
    expect(await lead(l.id)).toMatchObject({ status: "NO_PHONE", email: "x@example.com" });
    const c = await contact("5511944445555");
    await crm.deleteContact(a1, c.id);
    await L.syncLeadPage(await reload());
    await tick();
    expect(await contact("5511944445555")).toBeUndefined();
    const [gone] = await D.db.select().from(s.waLeads).where(orm.eq(s.waLeads.status, "DELETED"));
    expect(gone).toMatchObject({ raw: null, name: null, phone: null, answers: [] });
  });

  it("nada vaza para a outra agência, e o relatório conta por anúncio", async () => {
    expect(await L.leadsOverview(a2, BASE)).toEqual({ pages: [], leads: [], pending: 0 });
    await expect(L.leadPageOf(a2, page.id)).rejects.toThrow();
    await expect(L.saveLeadSettings(a2, page.id, {})).rejects.toThrow();
    await expect(L.saveLeadSettings(a1, page.id, { tagId: (await D.db.select().from(s.waTags).where(orm.eq(s.waTags.affiliateId, a2)))[0].id })).rejects.toThrow(/Etiqueta/);
    expect(JSON.stringify(await L.leadsOverview(a1, BASE))).not.toMatch(/v1\.|SIMPAGE/);
    const r = await q.originReport(a1, new Date(Date.now() - 86_400_000), new Date(Date.now() + 60_000));
    expect(r.rows.find((x) => x.kind === "FORM" && x.name === "A | Paris 1 | Oferta")!.n).toBeGreaterThan(5);
  });

  it("histórico: escolhendo trazer, entra quieto; sem escolher, não entra", async () => {
    await L.disconnectLeadPage(a1, page.id);
    expect(sim.pageFields).toEqual(["feed"]);
    expect(await contact("5511987654321")).toBeTruthy();
    const old = await sim.submit({ phone: "+5511966667777", at: new Date(Date.now() - 20 * 86_400_000), notify: false, formId: sim.forms[1].id });
    const quiet = await connect(a2);
    await tick();
    expect(await contact("5511966667777", a2)).toBeUndefined();
    await L.disconnectLeadPage(a2, quiet.id);
    const { sealSecret } = await import("@/server/auth/totp");
    await D.db.insert(s.waAccounts).values({ affiliateId: a2, phoneNumberId: "3", wabaId: "4", graphVersion: "v26.0", accessToken: sealSecret("x"), appSecret: sealSecret("y"), verifyToken: "v2", webhookKey: "k2", status: "CONNECTED" });
    await connect(a2, { includePast: true });
    await tick();
    expect(await contact("5511966667777", a2)).toMatchObject({ source: "FORM" });
    // com número conectado, o antigo continua sem conversa e sem automação pendente
    const [row] = await D.db.select().from(s.waLeads).where(orm.and(orm.eq(s.waLeads.leadgenId, old.id), orm.eq(s.waLeads.affiliateId, a2)));
    expect(row).toMatchObject({ status: "DONE", conversationId: null, effects: null });
  });
});
