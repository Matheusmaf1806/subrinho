/**
 * WhatsApp de ponta a ponta com banco real e o simulador da Meta (scripts/meta-sim/simulator.ts):
 * webhook assinado → caixa de entrada → envio pela "Graph API" → status → automações → disparos.
 * Usa um banco próprio (<TEST_DATABASE_URL>_wa) para não brigar com tests/integration.test.ts.
 *   TEST_DATABASE_URL=postgres://subrinho:subrinho@localhost:5432/subrinho_test npm test
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { createMetaSimulator } from "../scripts/meta-sim/simulator";

const base = process.env.TEST_DATABASE_URL;
const waUrl = base
  ? base.replace(
      /\/([^/?]+)(\?.*)?$/,
      (_m, name: string, q = "") => `/${name}_wa${q}`,
    )
  : null;

const sim = createMetaSimulator({ statusDelayMs: 0 });

describe.skipIf(!waUrl)("WhatsApp de ponta a ponta (simulador da Meta)", () => {
  // módulos carregados depois de apontar o DATABASE_URL para o banco de teste
  let M: {
    db: typeof import("@/server/db");
    s: typeof import("@/server/db/whatsapp-schema");
    base: typeof import("@/server/db/schema");
    acc: typeof import("@/server/whatsapp/accounts");
    inbox: typeof import("@/server/whatsapp/inbox");
    crm: typeof import("@/server/whatsapp/crm");
    auto: typeof import("@/server/whatsapp/automations");
    bc: typeof import("@/server/whatsapp/broadcasts");
    sched: typeof import("@/server/whatsapp/scheduler");
    q: typeof import("@/server/whatsapp/queries");
    rep: typeof import("@/server/whatsapp/reports");
    store: typeof import("@/server/whatsapp/store");
    opus: typeof import("@/server/whatsapp/opus");
    orm: typeof import("drizzle-orm");
    tools: typeof import("@/server/whatsapp/contact-tools");
    calls: typeof import("@/server/whatsapp/calls");
    coex: typeof import("@/server/whatsapp/coexistence");
    ai: typeof import("@/server/whatsapp/ai");
    bulk: typeof import("@/server/whatsapp/bulk");
    links: typeof import("@/server/whatsapp/entry-links");
  };
  let affiliateId: string;
  let otherAffiliateId: string;
  let ana: { id: string; name: string };
  let bruno: { id: string; name: string };
  let account: import("@/server/db/whatsapp-schema").WaAccount;
  const realFetch = globalThis.fetch;

  // a Meta manda o nome do perfil em toda mensagem: cada número mantém o seu
  const names = new Map<string, string>();
  const customer = (
    from: string,
    message: Record<string, unknown>,
    name?: string,
  ) => {
    if (name) names.set(from, name);
    return sim.customerSends(from, names.get(from) ?? "Maria Souza", message);
  };
  const text = (from: string, body: string, name?: string) =>
    customer(from, { type: "text", text: { body } }, name);

  async function convOf(waId: string) {
    const { eq, and } = M.orm;
    const [c] = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(
        and(
          eq(M.s.waContacts.waId, waId),
          eq(M.s.waContacts.affiliateId, affiliateId),
        ),
      );
    const [conv] = await M.db.db
      .select()
      .from(M.s.waConversations)
      .where(eq(M.s.waConversations.contactId, c.id));
    return { contact: c, conv };
  }
  async function messages(conversationId: string) {
    const { eq, asc } = M.orm;
    return M.db.db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.conversationId, conversationId))
      .orderBy(asc(M.s.waMessages.createdAt));
  }
  const lastSent = () => sim.sent[sim.sent.length - 1];
  type AiDecisionStub =
    | {
        action: "reply" | "handoff";
        message: string;
        reason: string | null;
        summary: string | null;
      }
    | "erro";
  const aiReply: AiDecisionStub[] = [];
  const aiCalls: {
    system?: unknown;
    messages?: { role: string; content: unknown }[];
    model?: string;
  }[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  beforeAll(async () => {
    // banco próprio, zerado
    const admin = new pg.Client({ connectionString: base });
    await admin.connect();
    const name = new URL(waUrl!).pathname.slice(1);
    const exists = await admin.query(
      "select 1 from pg_database where datname = $1",
      [name],
    );
    if (!exists.rowCount) await admin.query(`create database "${name}"`);
    await admin.end();
    process.env.DATABASE_URL = waUrl!;
    process.env.WHATSAPP_GRAPH_BASE = "http://meta.sim";
    process.env.CRON_SECRET ??= "test-cron-secret"; // chave que cifra os tokens da Meta
    // agente de IA sem chave: a "API da Anthropic" é respondida aqui mesmo (ver aiReply)
    process.env.WHATSAPP_AI_BASE_URL = "http://localhost:4599";
    process.env.WHATSAPP_AI_DEBOUNCE_MS = "0";

    M = {
      db: await import("@/server/db"),
      s: await import("@/server/db/whatsapp-schema"),
      base: await import("@/server/db/schema"),
      acc: await import("@/server/whatsapp/accounts"),
      inbox: await import("@/server/whatsapp/inbox"),
      crm: await import("@/server/whatsapp/crm"),
      auto: await import("@/server/whatsapp/automations"),
      bc: await import("@/server/whatsapp/broadcasts"),
      sched: await import("@/server/whatsapp/scheduler"),
      q: await import("@/server/whatsapp/queries"),
      rep: await import("@/server/whatsapp/reports"),
      store: await import("@/server/whatsapp/store"),
      opus: await import("@/server/whatsapp/opus"),
      orm: await import("drizzle-orm"),
      tools: await import("@/server/whatsapp/contact-tools"),
      calls: await import("@/server/whatsapp/calls"),
      coex: await import("@/server/whatsapp/coexistence"),
      ai: await import("@/server/whatsapp/ai"),
      bulk: await import("@/server/whatsapp/bulk"),
      links: await import("@/server/whatsapp/entry-links"),
    };
    const { sql } = M.orm;
    const db = M.db.db;
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`create schema public`);
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(db, { migrationsFolder: "./drizzle" });

    const [aff] = await db
      .insert(M.base.affiliates)
      .values({ name: "Viagens da Ana", slug: "viagens-da-ana" })
      .returning();
    const [aff2] = await db
      .insert(M.base.affiliates)
      .values({ name: "Outra Agência", slug: "outra" })
      .returning();
    affiliateId = aff.id;
    otherAffiliateId = aff2.id;
    const users = await db
      .insert(M.base.affiliateUsers)
      .values([
        {
          affiliateId,
          name: "Ana",
          email: "ana@t.com",
          passwordHash: "x",
          role: "ADMIN",
        },
        {
          affiliateId,
          name: "Bruno",
          email: "bruno@t.com",
          passwordHash: "x",
          role: "AGENT",
        },
      ])
      .returning();
    ana = { id: users[0].id, name: "Ana" };
    bruno = { id: users[1].id, name: "Bruno" };
    await M.crm.ensureDefaults(affiliateId);

    // a "Meta" é o simulador
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url.startsWith("http://meta.sim"))
        return sim.handle(new Request(url, init));
      if (url.startsWith("http://localhost:4599/v1/messages")) {
        aiCalls.push(JSON.parse(String(init?.body ?? "{}")));
        const d = aiReply.shift() ?? {
          action: "reply",
          message: "Posso ajudar com mais alguma coisa?",
          reason: null,
          summary: null,
        };
        if (d === "erro")
          return new Response(
            JSON.stringify({
              type: "error",
              error: { type: "api_error", message: "falha simulada" },
            }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        return Response.json({
          id: "msg_sim",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-6",
          content: [{ type: "text", text: JSON.stringify(d) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 10 },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    account = await M.acc.saveAccount(affiliateId, {
      label: "Principal",
      phoneNumberId: sim.config.phoneNumberId,
      wabaId: sim.config.wabaId,
      accessToken: sim.config.token,
      appSecret: sim.config.appSecret,
    });
    sim.setWebhookHandler(async (raw, signature) => {
      const r = await M.acc.receiveWebhook(account.webhookKey, raw, signature);
      await M.acc.runEffects(r.effects);
      return r.status;
    });
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await M?.db.closeDb();
  });

  beforeEach(() => sim.reset());

  it("conecta o número: consulta a Meta, guarda token cifrado e sincroniza modelos", async () => {
    expect(account.accessToken).not.toContain(sim.config.token);
    expect(account.appSecret).not.toContain(sim.config.appSecret);
    account = await M.acc.checkAccount(account);
    expect(account).toMatchObject({
      status: "CONNECTED",
      verifiedName: "Agência Simulada",
      qualityRating: "GREEN",
      messagingLimit: "TIER_1K",
    });
    const r = await M.acc.syncTemplates(account);
    expect(r.total).toBe(4);
    await expect(
      M.acc.saveAccount(otherAffiliateId, {
        phoneNumberId: sim.config.phoneNumberId,
        wabaId: "1234567",
        accessToken: "x".repeat(40),
        appSecret: "0".repeat(32),
      }),
    ).rejects.toThrow(/outra agência/);
  });

  it("verifica o webhook e recusa assinatura errada", async () => {
    const ok = await M.acc.verifyWebhook(
      account.webhookKey,
      new URLSearchParams({
        "hub.mode": "subscribe",
        "hub.verify_token": account.verifyToken,
        "hub.challenge": "123",
      }),
    );
    expect(ok).toEqual({ status: 200, body: "123" });
    const bad = await M.acc.verifyWebhook(
      account.webhookKey,
      new URLSearchParams({
        "hub.mode": "subscribe",
        "hub.verify_token": "errado",
        "hub.challenge": "1",
      }),
    );
    expect(bad.status).toBe(403);
    const raw = JSON.stringify(sim.envelope({ messages: [] }));
    expect(
      (
        await M.acc.receiveWebhook(
          account.webhookKey,
          raw,
          "sha256=" + "0".repeat(64),
        )
      ).status,
    ).toBe(401);
    expect(
      (await M.acc.receiveWebhook("chave-que-nao-existe", raw, null)).status,
    ).toBe(404);
  });

  it("álbum: o aviso da Meta some quando as mídias chegam e não conta como mensagem", async () => {
    const marker = { type: "unsupported", unsupported: { type: "album", raw_type: "album" }, errors: [{ code: 131051, title: "Message type unknown" }] };
    const from = "5511900001111";
    await customer(from, marker, "Álbum");
    let { conv } = await convOf(from);
    expect(conv).toMatchObject({ unreadCount: 1, lastMessagePreview: "📷 Álbum" });
    const shown = async () => (await M.q.messagesOf(conv.id)).rows.filter((m) => m.direction === "IN").map((m) => m.type);
    expect(await shown()).toEqual([]);
    await customer(from, { type: "image", image: { id: "alb1", mime_type: "image/jpeg" } });
    await customer(from, { type: "video", video: { id: "alb2", mime_type: "video/mp4" } });
    ({ conv } = await convOf(from));
    expect(conv).toMatchObject({ unreadCount: 2, lastMessagePreview: "🎥 Vídeo" });
    expect(await shown()).toEqual(["image", "video"]);

    // fora de ordem: a foto antes do aviso
    const other = "5511900002222";
    await customer(other, { type: "image", image: { id: "alb3", mime_type: "image/jpeg" } }, "Fora de ordem");
    await customer(other, marker);
    ({ conv } = await convOf(other));
    expect(conv).toMatchObject({ unreadCount: 1, lastMessagePreview: "📷 Foto" });
    expect(await shown()).toEqual(["image"]);
  });

  it("recebe texto de contato novo: cria contato, abre conversa e conta não lidas (sem duplicar)", async () => {
    const { id } = await text(
      "5511987654321",
      "Oi! Quero um pacote para Gramado",
    );
    const { contact, conv } = await convOf("5511987654321");
    expect(contact).toMatchObject({
      profileName: "Maria Souza",
      source: "INBOUND",
    });
    expect(contact.stageId).toBeTruthy(); // etapa padrão do funil
    expect(conv).toMatchObject({
      status: "OPEN",
      unreadCount: 1,
      awaitingReply: true,
      lastMessagePreview: "Oi! Quero um pacote para Gramado",
    });
    const ms = await messages(conv.id);
    expect(ms.filter((m) => m.direction === "IN")).toHaveLength(1);
    expect(
      ms.some((m) => m.direction === "EVENT" && m.body === "Conversa aberta"),
    ).toBe(true);
    // mesmo webhook de novo (a Meta reenvia): ignorado
    await sim.deliver(sim.webhooks[0]);
    expect(
      (await messages(conv.id)).filter((m) => m.waMessageId === id),
    ).toHaveLength(1);
  });

  it("reconhece o mesmo cliente com e sem o 9º dígito", async () => {
    await text("551187654321", "Sou eu de novo");
    const { eq, and } = M.orm;
    const all = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(and(eq(M.s.waContacts.affiliateId, affiliateId)));
    expect(all.filter((c) => c.waId.endsWith("87654321"))).toHaveLength(1);
    expect(all.find((c) => c.waId.endsWith("87654321"))!.waId).toBe(
      "551187654321",
    ); // fica o que a Meta informou
  });

  it("recebe foto, áudio, documento, figurinha, localização, contato, botão e tipo não suportado", async () => {
    const from = "551187654321";
    const img = sim.addMedia(Buffer.from("JPEGDATA"), "image/jpeg");
    const aud = sim.addMedia(Buffer.from("OGGDATA"), "audio/ogg; codecs=opus");
    const doc = sim.addMedia(Buffer.from("%PDF-1.4"), "application/pdf");
    const stk = sim.addMedia(Buffer.from("RIFFWEBP"), "image/webp");
    await customer(from, {
      type: "image",
      image: { id: img, mime_type: "image/jpeg", caption: "olha essa praia" },
    });
    await customer(from, {
      type: "audio",
      audio: { id: aud, mime_type: "audio/ogg; codecs=opus", voice: true },
    });
    await customer(from, {
      type: "document",
      document: {
        id: doc,
        mime_type: "application/pdf",
        filename: "passaporte.pdf",
      },
    });
    await customer(from, {
      type: "sticker",
      sticker: { id: stk, mime_type: "image/webp", animated: false },
    });
    await customer(from, {
      type: "location",
      location: {
        latitude: -29.37,
        longitude: -50.87,
        name: "Gramado",
        address: "RS",
      },
    });
    await customer(from, {
      type: "contacts",
      contacts: [
        {
          name: { formatted_name: "João Lima" },
          phones: [{ phone: "+55 11 91234-5678", wa_id: "5511912345678" }],
        },
      ],
    });
    await customer(from, {
      type: "interactive",
      interactive: {
        type: "button_reply",
        button_reply: { id: "s", title: "Sim, vamos" },
      },
    });
    await customer(from, {
      type: "unsupported",
      errors: [{ code: 131051, title: "Message type unknown" }],
    });
    const { conv } = await convOf("551187654321");
    const ms = (await messages(conv.id)).filter((m) => m.direction === "IN");
    const by = (t: string) => ms.find((m) => m.type === t)!;
    for (const t of ["image", "audio", "document", "sticker"])
      expect(by(t).media).toMatchObject({ state: "READY" });
    expect(by("image").body).toBe("olha essa praia");
    expect(by("audio").media?.voice).toBe(true);
    expect(by("document").media?.filename).toBe("passaporte.pdf");
    const f = await M.store.fileOf(affiliateId, by("image").media!.fileId!);
    expect(f?.data.toString()).toBe("JPEGDATA");
    expect(
      await M.store.fileOf(otherAffiliateId, by("image").media!.fileId!),
    ).toBeNull(); // outra agência não abre
    expect(by("location").payload).toMatchObject({
      latitude: -29.37,
      name: "Gramado",
    });
    expect(by("contacts").body).toBe("João Lima");
    expect(by("interactive").body).toBe("Sim, vamos");
    expect(by("unsupported").payload).toMatchObject({
      error: { code: 131051 },
    });
  });

  it("responde com texto citando a mensagem: Graph recebe context e os status avançam até lida", async () => {
    const { conv } = await convOf("551187654321");
    const ms = await messages(conv.id);
    const quoted = ms.find((m) => m.type === "image")!;
    const r = await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "Linda! Vou montar opções 🏖️" },
      replyToMessageId: quoted.id,
      actor: ana,
    });
    expect(r.ok).toBe(true);
    expect(lastSent().body).toMatchObject({
      type: "text",
      to: "551187654321",
      text: { body: "Linda! Vou montar opções 🏖️" },
      context: { message_id: quoted.waMessageId },
    });
    expect(r.message.status).toBe("SENT");
    await sim.flush();
    const { eq } = M.orm;
    const [after] = await M.db.db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.id, r.message.id));
    expect(after.status).toBe("READ");
    expect(after.deliveredAt && after.readAt).toBeTruthy();
    // status atrasado não volta para trás
    await sim.deliver(
      sim.statusPayload(after.waMessageId!, "551187654321", "delivered"),
    );
    const [still] = await M.db.db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.id, r.message.id));
    expect(still.status).toBe("READ");
    const fresh = (await convOf("551187654321")).conv;
    expect(fresh.awaitingReply).toBe(false);
    const [cycle] = await M.db.db
      .select()
      .from(M.s.waCycles)
      .where(eq(M.s.waCycles.id, fresh.cycleId!));
    expect(cycle.firstResponseAt).toBeTruthy();
    expect(cycle.firstResponderId).toBe(ana.id);
  });

  it("envia foto, documento, localização, contato, reação e áudio gravado (voz)", async () => {
    const { conv } = await convOf("551187654321");
    const db = M.db.db;
    const jpg = await db.transaction((tx) =>
      M.store.saveFile(tx, affiliateId, {
        data: Buffer.from("FOTO"),
        mime: "image/jpeg",
        filename: "hotel.jpg",
      }),
    );
    expect(
      (
        await M.inbox.sendMessage({
          conversationId: conv.id,
          content: { type: "image", fileId: jpg, caption: "Hotel em Gramado" },
          actor: ana,
        })
      ).ok,
    ).toBe(true);
    expect(lastSent().body).toMatchObject({
      type: "image",
      image: { caption: "Hotel em Gramado" },
    });
    expect(
      sim.media.has(String((lastSent().body.image as { id: string }).id)),
    ).toBe(true);

    const pdf = await db.transaction((tx) =>
      M.store.saveFile(tx, affiliateId, {
        data: Buffer.from("%PDF"),
        mime: "application/pdf",
        filename: "roteiro.pdf",
      }),
    );
    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "document", fileId: pdf, caption: "Roteiro" },
      actor: ana,
    });
    expect(lastSent().body).toMatchObject({
      type: "document",
      document: { filename: "roteiro.pdf", caption: "Roteiro" },
    });

    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: {
        type: "location",
        latitude: -29.37,
        longitude: -50.87,
        name: "Hotel Serra",
        address: "Gramado",
      },
      actor: ana,
    });
    expect(lastSent().body).toMatchObject({
      type: "location",
      location: { latitude: -29.37, name: "Hotel Serra" },
    });

    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: {
        type: "contacts",
        contacts: [{ name: "Guia Pedro Alves", phone: "+55 54 99999-1111" }],
      },
      actor: ana,
    });
    expect(lastSent().body).toMatchObject({
      type: "contacts",
      contacts: [
        {
          name: { formatted_name: "Guia Pedro Alves", first_name: "Guia" },
          phones: [{ wa_id: "5554999991111" }],
        },
      ],
    });

    // áudio gravado no Chrome → OGG → voz
    const ogg = M.opus.webmToOgg(
      readFileSync("tests/fixtures/voice-chrome.webm"),
    );
    const voice = await db.transaction((tx) =>
      M.store.saveFile(tx, affiliateId, {
        data: ogg,
        mime: "audio/ogg",
        filename: "audio.ogg",
      }),
    );
    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "audio", fileId: voice, voice: true },
      actor: ana,
    });
    expect(lastSent().body).toMatchObject({
      type: "audio",
      audio: { voice: true },
    });
    expect(
      (lastSent().body.audio as Record<string, unknown>).caption,
    ).toBeUndefined();

    // reação do atendente e do cliente
    const inbound = (await messages(conv.id)).find(
      (m) => m.type === "location" && m.direction === "IN",
    )!;
    await M.inbox.react(inbound.id, "👍", ana, conv.id);
    expect(lastSent().body).toMatchObject({
      type: "reaction",
      reaction: { message_id: inbound.waMessageId, emoji: "👍" },
    });
    const out = (await messages(conv.id)).find(
      (m) => m.direction === "OUT" && m.type === "image",
    )!;
    await customer("551187654321", {
      type: "reaction",
      reaction: { message_id: out.waMessageId, emoji: "❤️" },
    });
    const { eq } = M.orm;
    const [withReaction] = await db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.id, out.id));
    expect(withReaction.reactions).toMatchObject([
      { by: "contact", emoji: "❤️" },
    ]);
    await customer("551187654321", {
      type: "reaction",
      reaction: { message_id: out.waMessageId, emoji: "" },
    });
    const [removed] = await db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.id, out.id));
    expect(removed.reactions).toEqual([]);
  });

  it("marca como lida na Meta ao abrir a conversa", async () => {
    await text("551187654321", "Mais uma dúvida");
    const { conv } = await convOf("551187654321");
    expect(conv.unreadCount).toBeGreaterThan(0);
    const wa = await M.inbox.markConversationRead(conv.id);
    expect(sim.reads).toContain(wa);
    expect((await convOf("551187654321")).conv.unreadCount).toBe(0);
  });

  it("janela de 24 h: fora dela só modelo, com variáveis e cabeçalho de mídia", async () => {
    await text("5521977776666", "Oi", "Carlos Lima");
    const { conv, contact } = await convOf("5521977776666");
    const { eq, and } = M.orm;
    await M.db.db
      .update(M.s.waConversations)
      .set({ lastInboundAt: new Date(Date.now() - 25 * 3600_000) })
      .where(eq(M.s.waConversations.id, conv.id));
    await expect(
      M.inbox.sendMessage({
        conversationId: conv.id,
        content: { type: "text", body: "oi?" },
        actor: ana,
      }),
    ).rejects.toThrow(/24 horas/);
    const [tpl] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(
        and(
          eq(M.s.waTemplates.accountId, account.id),
          eq(M.s.waTemplates.name, "retomar_atendimento"),
        ),
      );
    await expect(
      M.inbox.sendMessage({
        conversationId: conv.id,
        content: {
          type: "template",
          templateId: tpl.id,
          params: { body: [{ kind: "field", field: "first_name" }] },
        },
        actor: ana,
      }),
    ).rejects.toThrow(/variável/);
    const r = await M.inbox.sendMessage({
      conversationId: conv.id,
      content: {
        type: "template",
        templateId: tpl.id,
        params: {
          body: [
            { kind: "field", field: "first_name" },
            { kind: "field", field: "agency" },
          ],
        },
      },
      actor: ana,
    });
    expect(r.ok).toBe(true);
    expect(r.message.body).toContain("Olá, Carlos! Aqui é da Viagens da Ana.");
    expect(lastSent().body).toMatchObject({
      type: "template",
      template: {
        name: "retomar_atendimento",
        language: { code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [{ text: "Carlos" }, { text: "Viagens da Ana" }],
          },
        ],
      },
    });
    // modelo com imagem no cabeçalho, variáveis nomeadas e botão de URL
    const [promo] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(
        and(
          eq(M.s.waTemplates.accountId, account.id),
          eq(M.s.waTemplates.name, "promo_ferias"),
        ),
      );
    const img = await M.db.db.transaction((tx) =>
      M.store.saveFile(tx, affiliateId, {
        data: Buffer.from("IMG"),
        mime: "image/jpeg",
        filename: "promo.jpg",
      }),
    );
    const r2 = await M.inbox.sendMessage({
      conversationId: conv.id,
      content: {
        type: "template",
        templateId: promo.id,
        headerFileId: img,
        params: {
          body: [
            { kind: "field", field: "first_name" },
            { kind: "text", value: "Gramado" },
          ],
          buttons: { "0": { kind: "text", value: "gramado" } },
        },
      },
      actor: ana,
    });
    expect(r2.ok).toBe(true);
    const comps = (
      lastSent().body.template as {
        components: { type: string; parameters: Record<string, unknown>[] }[];
      }
    ).components;
    expect(comps[0]).toMatchObject({
      type: "header",
      parameters: [{ type: "image" }],
    });
    expect(
      sim.media.has(
        String((comps[0].parameters[0].image as { id: string }).id),
      ),
    ).toBe(true);
    expect(comps[1].parameters[0]).toMatchObject({
      parameter_name: "nome",
      text: "Carlos",
    });
    // modelo reprovado não sai
    const [rej] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(eq(M.s.waTemplates.name, "pagamento_pendente"));
    await expect(
      M.inbox.sendMessage({
        conversationId: conv.id,
        content: { type: "template", templateId: rej.id, params: {} },
        actor: ana,
      }),
    ).rejects.toThrow(/não está aprovado/);
    expect(contact.optedOut).toBe(false);
  });

  it("falha de entrega vira erro legível e pode ser reenviada", async () => {
    await text("5531900000000", "oi", "Sem WhatsApp");
    const { conv } = await convOf("5531900000000");
    const r = await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "Olá!" },
      actor: ana,
    });
    expect(r.ok).toBe(true);
    await sim.flush();
    const { eq } = M.orm;
    const [m] = await M.db.db
      .select()
      .from(M.s.waMessages)
      .where(eq(M.s.waMessages.id, r.message.id));
    expect(m).toMatchObject({ status: "FAILED", errorCode: "131026" });
    expect(m.errorTitle).toMatch(/Não foi possível entregar/);
    // erro na hora (Graph recusa)
    const bad = await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "#erro" },
      actor: ana,
    });
    expect(bad).toMatchObject({ ok: false });
    expect(bad.message.status).toBe("FAILED");
    expect(bad.error).toMatch(/inválido/);
    await expect(
      M.inbox.retryMessage(r.message.id, ana, conv.id),
    ).resolves.toMatchObject({ ok: true });
  });

  it("descadastro com SAIR e volta com VOLTAR", async () => {
    await text("5541955554444", "Oi", "Paula");
    await text("5541955554444", "SAIR");
    let { contact, conv } = await convOf("5541955554444");
    expect(contact.optedOut).toBe(true);
    expect(lastSent().body).toMatchObject({
      type: "text",
      text: { body: expect.stringContaining("não vai mais receber") },
    });
    await text("5541955554444", "quero sair do hotel cedo");
    expect((await convOf("5541955554444")).contact.optedOut).toBe(true);
    await text("5541955554444", "voltar");
    ({ contact, conv } = await convOf("5541955554444"));
    expect(contact.optedOut).toBe(false);
    expect(
      (await messages(conv.id)).some(
        (m) => m.direction === "EVENT" && /voltou a receber/.test(m.body ?? ""),
      ),
    ).toBe(true);
  });

  it("boas-vindas no horário e ausência fora dele (sem repetir)", async () => {
    const { eq } = M.orm;
    const allDay = Object.fromEntries(
      [0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [{ from: 0, to: 1440 }]]),
    );
    await M.db.db
      .update(M.s.waAccounts)
      .set({
        businessHours: allDay,
        welcomeEnabled: true,
        welcomeText: "Olá {{first_name}}, bem-vindo à Viagens da Ana!",
        awayEnabled: true,
        awayText: "Estamos fora do horário. Voltamos {{abre}}.",
      })
      .where(eq(M.s.waAccounts.id, account.id));
    await text("5551911112222", "Bom dia", "Rita Prado");
    expect(
      sim.sent.some(
        (m) =>
          (m.body.text as { body: string })?.body ===
          "Olá Rita, bem-vindo à Viagens da Ana!",
      ),
    ).toBe(true);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ businessHours: { "1": [{ from: 0, to: 1 }] } })
      .where(eq(M.s.waAccounts.id, account.id));
    sim.reset();
    await text("5551911112222", "alguém aí?");
    await text("5551911112222", "??");
    const away = sim.sent.filter((m) =>
      /fora do horário/.test((m.body.text as { body: string })?.body ?? ""),
    );
    expect(away).toHaveLength(1);
    expect((away[0].body.text as { body: string }).body).toMatch(
      /Voltamos (hoje|amanhã|[a-zç]+-feira|sábado|domingo|\d{2}\/\d{2}) às \d{2}:\d{2}/,
    );
    await M.db.db
      .update(M.s.waAccounts)
      .set({ welcomeEnabled: false, awayEnabled: false, businessHours: allDay })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("atribui, adia, fecha, reabre e o agendador tira do adiamento", async () => {
    const { conv } = await convOf("5521977776666");
    const { eq } = M.orm;
    await M.inbox.assign(conv.id, bruno.id, ana);
    await M.inbox.snooze(conv.id, new Date(Date.now() + 5 * 60_000), ana);
    expect((await convOf("5521977776666")).conv.status).toBe("SNOOZED");
    await M.db.db
      .update(M.s.waConversations)
      .set({ snoozedUntil: new Date(Date.now() - 1000) })
      .where(eq(M.s.waConversations.id, conv.id));
    const t = await M.sched.runTick(10_000);
    expect(t.woke).toBeGreaterThanOrEqual(1);
    expect((await convOf("5521977776666")).conv.status).toBe("OPEN");
    await M.inbox.closeConversation(conv.id, bruno, {
      category: "Orçamento enviado",
      note: "Mandei 3 opções",
    });
    const closed = (await convOf("5521977776666")).conv;
    expect(closed.status).toBe("CLOSED");
    const ms = await messages(conv.id);
    expect(ms.map((m) => m.body)).toEqual(
      expect.arrayContaining([
        "Ana atribuiu a conversa a Bruno",
        expect.stringMatching(
          /Bruno fechou a conversa\. Motivo: Orçamento enviado/,
        ),
      ]),
    );
    // cliente responde: reabre em ciclo novo com o mesmo responsável
    await text("5521977776666", "Gostei da segunda opção");
    const reopened = (await convOf("5521977776666")).conv;
    expect(reopened.status).toBe("OPEN");
    expect(reopened.cycleId).not.toBe(closed.cycleId);
    expect(reopened.assigneeId).toBe(bruno.id);
  });

  it("fecha sozinha conversas paradas quando configurado", async () => {
    const { eq } = M.orm;
    await M.db.db
      .update(M.s.waAccounts)
      .set({ autoCloseHours: 1 })
      .where(eq(M.s.waAccounts.id, account.id));
    const { conv } = await convOf("5551911112222");
    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "Algo mais?" },
      actor: ana,
    });
    // última mensagem foi da agência, há 2 h, e o cliente não respondeu
    await M.db.db
      .update(M.s.waConversations)
      .set({
        lastInboundAt: new Date(Date.now() - 3 * 3600_000),
        lastOutboundAt: new Date(Date.now() - 2 * 3600_000),
        awaitingReply: false,
      })
      .where(eq(M.s.waConversations.id, conv.id));
    await M.sched.runTick(10_000);
    expect((await convOf("5551911112222")).conv.status).toBe("CLOSED");
    await M.db.db
      .update(M.s.waAccounts)
      .set({ autoCloseHours: 0 })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("automação por palavra-chave: mensagem, etiqueta, espera, condição e etapa", async () => {
    const { eq, and } = M.orm;
    const [vip] = await M.db.db
      .select()
      .from(M.s.waTags)
      .where(
        and(
          eq(M.s.waTags.affiliateId, affiliateId),
          eq(M.s.waTags.name, "VIP"),
        ),
      );
    const stages = await M.db.db
      .select()
      .from(M.s.waStages)
      .where(eq(M.s.waStages.affiliateId, affiliateId));
    const interessado = stages.find((s) => s.name === "Interessado")!;
    const negociando = stages.find((s) => s.name === "Negociando")!;
    const steps = [
      {
        id: "a",
        type: "SEND_TEXT",
        text: "Oi {{first_name}}! Já separo os pacotes. Qual o mês da viagem?",
      },
      { id: "b", type: "ADD_TAG", tagId: vip.id },
      { id: "c", type: "SET_STAGE", stageId: interessado.id },
      { id: "d", type: "WAIT", amount: 10, unit: "minutes" },
      {
        id: "e",
        type: "CONDITION",
        all: [{ field: "replied", op: "yes" }],
        then: "g",
        else: "next",
      },
      { id: "f", type: "SEND_TEXT", text: "Conseguiu ver? Posso ajudar?" },
      { id: "g", type: "SET_STAGE", stageId: negociando.id },
    ] as import("@/server/db/whatsapp-schema").WaStep[];
    M.auto.assertSteps(steps);
    const [a] = await M.db.db
      .insert(M.s.waAutomations)
      .values({
        affiliateId,
        name: "Pacotes",
        active: true,
        trigger: {
          type: "KEYWORD",
          keywords: ["pacote", "pacotes"],
          match: "contains",
        },
        steps,
      })
      .returning();
    await text("5561933332222", "Tem pacote pra Bariloche?", "Lucas Reis");
    let { contact } = await convOf("5561933332222");
    expect(
      sim.sent.some(
        (m) =>
          (m.body.text as { body: string })?.body ===
          "Oi Lucas! Já separo os pacotes. Qual o mês da viagem?",
      ),
    ).toBe(true);
    const [run] = await M.db.db
      .select()
      .from(M.s.waAutomationRuns)
      .where(eq(M.s.waAutomationRuns.automationId, a.id));
    expect(run).toMatchObject({ status: "WAITING", stepIndex: 4 });
    expect(contact.stageId).toBe(interessado.id);
    expect(
      await M.db.db
        .select()
        .from(M.s.waContactTags)
        .where(
          and(
            eq(M.s.waContactTags.contactId, contact.id),
            eq(M.s.waContactTags.tagId, vip.id),
          ),
        ),
    ).toHaveLength(1);
    // não dispara de novo para o mesmo contato (uma vez por contato)
    await text("5561933332222", "e pacote pra Santiago?");
    expect(
      await M.db.db
        .select()
        .from(M.s.waAutomationRuns)
        .where(eq(M.s.waAutomationRuns.automationId, a.id)),
    ).toHaveLength(1);
    // cliente respondeu: a condição pula o lembrete
    await M.db.db
      .update(M.s.waAutomationRuns)
      .set({ nextRunAt: new Date(Date.now() - 1000) })
      .where(eq(M.s.waAutomationRuns.id, run.id));
    sim.reset();
    await M.auto.processDueRuns();
    const [done] = await M.db.db
      .select()
      .from(M.s.waAutomationRuns)
      .where(eq(M.s.waAutomationRuns.id, run.id));
    expect(done.status).toBe("DONE");
    expect(
      sim.sent.some(
        (m) =>
          (m.body.text as { body: string })?.body ===
          "Conseguiu ver? Posso ajudar?",
      ),
    ).toBe(false);
    ({ contact } = await convOf("5561933332222"));
    expect(contact.stageId).toBe(negociando.id);
  });

  it("sequência para quando o cliente responde e etiqueta dispara outra automação", async () => {
    const { eq, and } = M.orm;
    const [lua] = await M.db.db
      .select()
      .from(M.s.waTags)
      .where(
        and(
          eq(M.s.waTags.affiliateId, affiliateId),
          eq(M.s.waTags.name, "Lua de mel"),
        ),
      );
    const [seq] = await M.db.db
      .insert(M.s.waAutomations)
      .values({
        affiliateId,
        name: "Lua de mel: follow-up",
        kind: "SEQUENCE",
        active: true,
        stopOnReply: true,
        trigger: { type: "TAG_ADDED", tagId: lua.id },
        steps: [
          {
            id: "1",
            type: "SEND_TEXT",
            text: "Parabéns pelo casamento, {{first_name}}! 💍",
          },
          { id: "2", type: "WAIT", amount: 1, unit: "days" },
          {
            id: "3",
            type: "SEND_TEXT",
            text: "Separei roteiros românticos, quer ver?",
          },
        ],
      })
      .returning();
    const { contact } = await convOf("5551911112222");
    await M.inbox.reopenConversation(
      (await convOf("5551911112222")).conv.id,
      ana,
    );
    await M.db.db
      .update(M.s.waConversations)
      .set({ lastInboundAt: new Date() })
      .where(eq(M.s.waConversations.contactId, contact.id));
    await M.crm.addTag(affiliateId, contact.id, lua.id, ana);
    let [run] = await M.db.db
      .select()
      .from(M.s.waAutomationRuns)
      .where(eq(M.s.waAutomationRuns.automationId, seq.id));
    expect(
      sim.sent.some((m) =>
        /Parabéns pelo casamento, Rita/.test(
          (m.body.text as { body: string })?.body ?? "",
        ),
      ),
    ).toBe(true);
    expect(run.status).toBe("WAITING");
    await text("5551911112222", "Obrigada!!");
    [run] = await M.db.db
      .select()
      .from(M.s.waAutomationRuns)
      .where(eq(M.s.waAutomationRuns.automationId, seq.id));
    expect(run).toMatchObject({
      status: "STOPPED",
      lastError: "O contato respondeu",
    });
  });

  it("disparo em massa: público por etiqueta, descadastro fora, limite da Meta, status e respostas", async () => {
    const { eq, and } = M.orm;
    const [fam] = await M.db.db
      .select()
      .from(M.s.waTags)
      .where(
        and(
          eq(M.s.waTags.affiliateId, affiliateId),
          eq(M.s.waTags.name, "Família"),
        ),
      );
    const phones = ["5511911110001", "5511911110002", "5511911110003"];
    for (const p of phones) {
      const r = await M.inbox.startConversation(
        affiliateId,
        account.id,
        p,
        `Cliente ${p.slice(-1)}`,
        ana,
      );
      await M.crm.addTag(affiliateId, r.contactId, fam.id, ana);
    }
    const third = (await convOf(phones[2])).contact;
    await M.crm.setOptOut(affiliateId, third.id, true, ana);
    expect(
      (await M.bc.countAudience(affiliateId, { tagIds: [fam.id] })).total,
    ).toBe(2);
    // etiqueta OU etapa: quem só está na etapa também entra
    const stage = (await M.db.db.select().from(M.s.waStages).where(eq(M.s.waStages.affiliateId, affiliateId))).find((x) => x.name === "Perdido")!;
    const extra = await M.inbox.startConversation(affiliateId, account.id, "5511911110009", "Cliente etapa", ana);
    await M.crm.setStage(affiliateId, extra.contactId, stage.id, ana);
    expect((await M.bc.countAudience(affiliateId, { tagIds: [fam.id], stageIds: [stage.id] })).total).toBe(3);
    await M.crm.setStage(affiliateId, extra.contactId, null, ana);
    await M.crm.setOptOut(affiliateId, extra.contactId, true, ana);
    const [tpl] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(
        and(
          eq(M.s.waTemplates.accountId, account.id),
          eq(M.s.waTemplates.name, "retomar_atendimento"),
        ),
      );
    const [b] = await M.db.db
      .insert(M.s.waBroadcasts)
      .values({
        affiliateId,
        accountId: account.id,
        name: "Férias em família",
        templateId: tpl.id,
        audience: { tagIds: [fam.id] },
        params: {
          body: [
            { kind: "field", field: "first_name", fallback: "cliente" },
            { kind: "field", field: "agency" },
          ],
        },
      })
      .returning();
    // limite diário da Meta esgotado: o disparo começa mesmo assim, não manda nada e avisa quando continua
    await M.db.db
      .update(M.s.waAccounts)
      .set({ messagingLimit: "TIER_50" })
      .where(eq(M.s.waAccounts.id, account.id));
    // 50 contatos já chamados por modelo nas últimas 24 h: a cota do dia acabou
    const { sql } = M.orm;
    const filler = (await convOf(phones[0])).conv;
    await M.db.db.execute(sql`
      with c as (
        insert into wa_contacts (affiliate_id, wa_id)
        select ${affiliateId}, '55119777' || lpad(g::text, 5, '0') from generate_series(1, 50) g returning id)
      insert into wa_messages (affiliate_id, conversation_id, contact_id, account_id, direction, type, status)
      select ${affiliateId}, ${filler.id}, c.id, ${account.id}, 'OUT', 'template', 'DELIVERED' from c`);
    expect(await M.bc.businessInitiatedLast24h(account.id)).toBeGreaterThanOrEqual(50);
    await expect(M.bc.startBroadcast(affiliateId, b.id)).resolves.toEqual({
      total: 2,
    });
    sim.reset();
    {
      expect(await M.bc.processBroadcast(b.id)).toBe(0);
      const [waiting] = await M.db.db
        .select()
        .from(M.s.waBroadcasts)
        .where(eq(M.s.waBroadcasts.id, b.id));
      expect(waiting.status).toBe("SENDING");
      expect(waiting.lastError).toMatch(/Limite diário da Meta atingido\. Continua sozinho/);
    }
    // a Meta subiu a faixa (ou passaram 24 h): continua sozinho e o aviso some
    await M.db.db.execute(sql`delete from wa_messages where contact_id in (select id from wa_contacts where affiliate_id = ${affiliateId} and wa_id like '55119777%')`);
    await M.db.db.execute(sql`delete from wa_contacts where affiliate_id = ${affiliateId} and wa_id like '55119777%'`);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ messagingLimit: "TIER_1K" })
      .where(eq(M.s.waAccounts.id, account.id));
    const sent = await M.bc.processBroadcast(b.id);
    expect(sent).toBe(2);
    expect(sim.sent.map((m) => m.to).sort()).toEqual(phones.slice(0, 2));
    await sim.flush();
    await M.bc.processBroadcast(b.id);
    const [final] = await M.db.db
      .select()
      .from(M.s.waBroadcasts)
      .where(eq(M.s.waBroadcasts.id, b.id));
    expect(final.status).toBe("DONE");
    expect(final.lastError).toBeNull();
    // disparo não abre conversa
    expect((await convOf(phones[0])).conv.status).toBe("CLOSED");
    await text(phones[0], "Sim, vamos!");
    const stats = await M.bc.broadcastStats(b.id);
    expect(stats).toMatchObject({
      READ: 2,
      replied: 1,
      sentTotal: 2,
      deliveredTotal: 2,
    });
    expect((await convOf(phones[0])).conv.status).toBe("OPEN");
  });

  it("ritmo por minuto: disparo respeita o limite e devolve à fila em 130429", async () => {
    const { eq, and } = M.orm;
    const [tpl] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(
        and(
          eq(M.s.waTemplates.accountId, account.id),
          eq(M.s.waTemplates.name, "hello_world"),
        ),
      );
    const [t] = await M.db.db
      .insert(M.s.waTags)
      .values({ affiliateId, name: "Lote" })
      .returning();
    for (const p of ["5511922221313", "5511922220002", "5511922220003"]) {
      const r = await M.inbox.startConversation(
        affiliateId,
        account.id,
        p,
        null,
        ana,
      );
      await M.crm.addTag(affiliateId, r.contactId, t.id, ana);
    }
    const [b] = await M.db.db
      .insert(M.s.waBroadcasts)
      .values({
        affiliateId,
        accountId: account.id,
        name: "Lote",
        templateId: tpl.id,
        audience: { tagIds: [t.id] },
        ratePerMinute: 1000,
      })
      .returning();
    await M.bc.startBroadcast(affiliateId, b.id);
    await M.bc.processBroadcast(b.id, Date.now() + 2000);
    let stats = await M.bc.broadcastStats(b.id);
    expect(stats.PENDING).toBeGreaterThanOrEqual(1); // 130429 devolveu para a fila
    await M.bc.processBroadcast(b.id, Date.now() + 2000);
    await M.bc.processBroadcast(b.id, Date.now() + 2000);
    stats = await M.bc.broadcastStats(b.id);
    expect(stats.PENDING).toBe(0);
    expect(stats.FAILED).toBe(0);
  });

  it("modelo novo é aprovado pelo webhook e pode ser apagado", async () => {
    const t = await M.acc.createTemplate(account, {
      name: "Confirmação de Reserva",
      language: "pt_BR",
      category: "UTILITY",
      body: "Olá {{1}}, sua reserva {{2}} está confirmada.",
      bodyExamples: ["Maria", "ABC123"],
      buttons: [{ type: "QUICK_REPLY", text: "Obrigado" }],
    });
    expect(t).toMatchObject({
      name: "confirmacao_de_reserva",
      status: "PENDING",
    });
    await new Promise((r) => setTimeout(r, 120));
    const { eq } = M.orm;
    const [after] = await M.db.db
      .select()
      .from(M.s.waTemplates)
      .where(eq(M.s.waTemplates.id, t.id));
    expect(after.status).toBe("APPROVED");
    await M.acc.deleteTemplate(account, t.id);
    expect(
      await M.db.db
        .select()
        .from(M.s.waTemplates)
        .where(eq(M.s.waTemplates.id, t.id)),
    ).toHaveLength(0);
  });

  it("notas internas com menção, lista, contadores, busca e visibilidade do atendente", async () => {
    const { conv } = await convOf("5561933332222");
    await M.inbox.addNote(
      conv.id,
      "@Bruno pode assumir? Cliente quer Bariloche em julho",
      [bruno.id],
      ana,
    );
    const ctxBruno = {
      userId: bruno.id,
      userName: "Bruno",
      affiliateId,
      affiliateName: "Viagens da Ana",
      isAdmin: false,
      teamIds: [],
      restrictedAccounts: [] as string[],
    };
    const c = await M.q.counts(ctxBruno);
    expect(c.mentions).toBe(1);
    const mentions = await M.q.listConversations(ctxBruno, {
      view: "mentions",
    });
    expect(mentions.rows.map((r) => r.id)).toEqual([conv.id]);
    const found = await M.q.search(ctxBruno, "Bariloche");
    expect(found.messages.length).toBeGreaterThan(0);
    expect(found.contacts.length).toBe(0);
    expect(
      (await M.q.search(ctxBruno, "Lucas")).contacts[0].conversationId,
    ).toBe(conv.id);
    // número com "agentes veem só as suas": Bruno não vê a conversa atribuída à Ana
    await M.inbox.assign(conv.id, ana.id, ana);
    const restricted = { ...ctxBruno, restrictedAccounts: [account.id] };
    const list = await M.q.listConversations(restricted, {
      view: "all",
      status: "ALL",
    });
    expect(list.rows.some((r) => r.id === conv.id)).toBe(false);
    const all = await M.q.listConversations(
      { ...ctxBruno },
      { view: "all", status: "ALL" },
    );
    expect(all.rows.some((r) => r.id === conv.id)).toBe(true);
    const detail = await M.q.conversationDetail({ ...ctxBruno }, conv.id);
    expect(
      detail?.messages.some(
        (m) => m.direction === "NOTE" && m.mentions.includes(bruno.id),
      ),
    ).toBe(true);
    expect(
      await M.q.conversationDetail(
        { ...ctxBruno, affiliateId: otherAffiliateId },
        conv.id,
      ),
    ).toBeNull();
  });

  it("distribuição automática: rodízio só entre quem está online", async () => {
    const { eq, sql } = M.orm;
    await M.db.db.execute(sql`delete from wa_user_state`);
    expect(await M.auto.pickAgent(affiliateId, "ROUND_ROBIN", null)).toBeNull();
    await M.db.db.insert(M.s.waUserState).values([
      { userId: ana.id, affiliateId, lastSeenAt: new Date() },
      {
        userId: bruno.id,
        affiliateId,
        lastSeenAt: new Date(),
        lastAssignedAt: new Date(),
      },
    ]);
    expect(await M.auto.pickAgent(affiliateId, "ROUND_ROBIN", null)).toBe(
      ana.id,
    );
    await M.db.db
      .update(M.s.waUserState)
      .set({ away: true })
      .where(eq(M.s.waUserState.userId, ana.id));
    expect(await M.auto.pickAgent(affiliateId, "ROUND_ROBIN", null)).toBe(
      bruno.id,
    );
    await M.db.db
      .update(M.s.waAccounts)
      .set({ autoAssign: "ROUND_ROBIN" })
      .where(eq(M.s.waAccounts.id, account.id));
    await text("5571988887777", "Olá, preciso de ajuda", "Nova Cliente");
    expect((await convOf("5571988887777")).conv.assigneeId).toBe(bruno.id);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ autoAssign: "NONE" })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("relatórios: volume, primeira resposta, atendentes, funil e visão da plataforma", async () => {
    const r = await M.rep.whatsappReport(affiliateId, {
      from: new Date(Date.now() - 86400_000),
      to: new Date(Date.now() + 60_000),
    });
    expect(r.summary.inbound).toBeGreaterThan(10);
    expect(r.summary.outbound).toBeGreaterThan(5);
    expect(r.summary.opened).toBeGreaterThan(3);
    expect(r.summary.frtAvg).not.toBeNull();
    expect(r.agents.find((a) => a.id === ana.id)!.messages).toBeGreaterThan(3);
    expect(
      r.categories.find((c) => c.category === "Orçamento enviado")?.n,
    ).toBe(1);
    expect(r.funnel.length).toBe(6);
    expect(r.daily.length).toBeGreaterThanOrEqual(1);
    const p = await M.rep.platformOverview();
    expect(p[0]).toMatchObject({
      affiliate_name: "Viagens da Ana",
      status: "CONNECTED",
    });
    expect(Object.keys(p[0])).not.toContain("body");
  });

  it("qualidade e conta: webhooks da Meta atualizam o número", async () => {
    await sim.deliver({
      object: "whatsapp_business_account",
      entry: [
        {
          id: sim.config.wabaId,
          changes: [
            {
              field: "phone_number_quality_update",
              value: {
                display_phone_number: "551140000000",
                event: "FLAGGED",
                current_limit: "TIER_250",
              },
            },
          ],
        },
      ],
    });
    const { eq } = M.orm;
    const [a] = await M.db.db
      .select()
      .from(M.s.waAccounts)
      .where(eq(M.s.waAccounts.id, account.id));
    expect(a).toMatchObject({
      qualityRating: "RED",
      messagingLimit: "TIER_250",
    });
  });

  it("importa planilha: cria, completa sem sobrescrever, aplica etiquetas e etapa, rejeita número inválido", async () => {
    const { eq, and } = M.orm;
    await text("5531988880001", "Oi", "Cliente Antigo");
    const r = await M.tools.importContacts(affiliateId, ana, {
      rows: [
        {
          phone: "(31) 98888-0001",
          name: "Cliente Antigo da Planilha",
          email: "antigo@t.com",
        },
        {
          phone: "31 98888-0002",
          name: "Beatriz Lima",
          tags: "Lua de mel; Planilha",
          stage: "Qualificado",
          custom: {},
        },
        { phone: "123", name: "Errado" },
      ],
      existing: "FILL",
      consent: true,
    });
    expect(r.created).toBe(1);
    expect(r.updated).toBe(1);
    expect(r.invalid).toHaveLength(1);
    expect(r.tagsCreated).toContain("Planilha");
    const [antigo] = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(
        and(
          eq(M.s.waContacts.affiliateId, affiliateId),
          eq(M.s.waContacts.waId, "5531988880001"),
        ),
      );
    // FILL: o nome que já existia (perfil) não some, só completa o que estava vazio
    expect(antigo.email).toBe("antigo@t.com");
    await expect(
      M.tools.importContacts(affiliateId, ana, {
        rows: [{ phone: "31988880003" }],
        existing: "FILL",
        consent: false,
      }),
    ).rejects.toThrow(/aceitaram/);
  });

  it("acha contatos repetidos (com e sem o 9) e junta conversas, etiquetas e dados no principal", async () => {
    const { eq, and } = M.orm;
    // mesmo cliente salvo duas vezes (planilhas antigas): sem o 9 e com o 9
    const [semNove] = await M.db.db
      .insert(M.s.waContacts)
      .values({
        affiliateId,
        waId: "553188880005",
        name: "Paulo (planilha)",
        email: "paulo@t.com",
        source: "IMPORT",
      })
      .returning();
    const [comNove] = await M.db.db
      .insert(M.s.waContacts)
      .values({
        affiliateId,
        waId: "5531988880005",
        profileName: "Paulo",
        source: "IMPORT",
      })
      .returning();
    const tag = (
      await M.db.db
        .select()
        .from(M.s.waTags)
        .where(eq(M.s.waTags.affiliateId, affiliateId))
    )[0];
    await M.db.db
      .insert(M.s.waContactTags)
      .values({ contactId: semNove.id, tagId: tag.id });
    const groups = await M.tools.findDuplicates(affiliateId);
    const g = groups.find((x) => x.contacts.some((c) => c.id === semNove.id));
    expect(g?.contacts.map((c) => c.id).sort()).toEqual(
      [semNove.id, comNove.id].sort(),
    );
    const withMsgs = { id: comNove.id };
    const other = { id: semNove.id };
    await M.tools.mergeContacts(affiliateId, ana, {
      primaryId: withMsgs.id,
      otherIds: [other.id],
      pick: { name: other.id, email: other.id },
    });
    const left = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(
        and(
          eq(M.s.waContacts.affiliateId, affiliateId),
          eq(M.s.waContacts.id, other.id),
        ),
      );
    expect(left).toHaveLength(0);
    const [kept] = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(eq(M.s.waContacts.id, withMsgs.id));
    expect(kept).toMatchObject({
      name: "Paulo (planilha)",
      email: "paulo@t.com",
      waId: "5531988880005",
    });
    // etiqueta veio junto e a mensagem seguinte cai no contato que ficou
    expect(
      await M.db.db
        .select()
        .from(M.s.waContactTags)
        .where(eq(M.s.waContactTags.contactId, withMsgs.id)),
    ).toHaveLength(1);
    await text("5531988880005", "Oi, sou o Paulo", "Paulo");
    expect((await convOf("5531988880005")).contact.id).toBe(withMsgs.id);
    expect(
      (await M.tools.findDuplicates(affiliateId)).some((x) =>
        x.contacts.some((c) => c.id === withMsgs.id),
      ),
    ).toBe(false);
  });

  it("pesquisa de satisfação: nota pela lista, comentário, agradecimento e sem reabrir a conversa", async () => {
    const { eq } = M.orm;
    await M.db.db
      .update(M.s.waAccounts)
      .set({
        csatEnabled: true,
        csatAskComment: true,
        welcomeEnabled: false,
        awayEnabled: false,
      })
      .where(eq(M.s.waAccounts.id, account.id));
    await text("5531988880010", "Quero um orçamento", "Helena");
    const { conv } = await convOf("5531988880010");
    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "Claro, Helena!" },
      actor: ana,
      source: "AGENT",
    });
    await M.inbox.closeConversation(conv.id, ana, {
      category: "Orçamento enviado",
    });
    await M.auto.afterClose(conv.id);
    const ask = lastSent();
    expect(ask.type).toBe("interactive");
    expect((ask.body.interactive as { type: string }).type).toBe("list");
    await customer("5531988880010", {
      type: "interactive",
      interactive: {
        type: "list_reply",
        list_reply: { id: "csat_4", title: "⭐⭐⭐⭐ Bom" },
      },
    });
    expect(String((lastSent().body.text as { body: string }).body)).toMatch(
      /Quer contar o que podemos melhorar/,
    );
    await text(
      "5531988880010",
      "Atendimento rápido, só faltou mandar por e-mail",
    );
    expect(String((lastSent().body.text as { body: string }).body)).toMatch(
      /Obrigado pela avaliação/,
    );
    const after = (await convOf("5531988880010")).conv;
    expect(after.status).toBe("CLOSED");
    expect(after.csatStage).toBeNull();
    const [cycle] = await M.db.db
      .select()
      .from(M.s.waCycles)
      .where(eq(M.s.waCycles.id, after.csatCycleId!));
    expect(cycle).toMatchObject({
      csatScore: 4,
      csatComment: "Atendimento rápido, só faltou mandar por e-mail",
    });
    const rep = await M.rep.whatsappReport(affiliateId, {
      from: new Date(Date.now() - 86400_000),
      to: new Date(Date.now() + 60_000),
    });
    expect(rep.csat.responses).toBeGreaterThanOrEqual(1);
    expect(rep.agents.find((a) => a.id === ana.id)?.csatAvg).toBe(4);
    // mensagem depois do comentário é conversa nova (reabre)
    await text("5531988880010", "Outra coisa: tem Bariloche?");
    expect((await convOf("5531988880010")).conv.status).toBe("OPEN");
    await M.db.db
      .update(M.s.waAccounts)
      .set({ csatEnabled: false })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("agente de IA: responde sozinho, passa para a equipe com resumo e para quando alguém assume", async () => {
    const { eq } = M.orm;
    await M.db.db
      .update(M.s.waAccounts)
      .set({
        aiEnabled: true,
        aiName: "Lia",
        aiMode: "ALWAYS",
        aiInstructions: "Somos a Viagens da Ana.",
        aiKnowledge: "Gramado: R$ 2.890 por pessoa.",
        aiMaxReplies: 5,
        autoAssign: "NONE",
        welcomeEnabled: false,
        awayEnabled: false,
      })
      .where(eq(M.s.waAccounts.id, account.id));
    M.ai.resetAiClient();
    aiCalls.length = 0;
    aiReply.push({
      action: "reply",
      message:
        "Oi! Gramado sai a partir de R$ 2.890 por pessoa. Para quantas pessoas?",
      reason: null,
      summary: null,
    });
    await text("5531988880020", "Quanto fica Gramado em julho?", "Otávio");
    const { conv } = await convOf("5531988880020");
    expect(conv.aiActive).toBe(true);
    expect(conv.aiReplies).toBe(1);
    expect((lastSent().body.text as { body: string }).body).toMatch(
      /R\$ 2\.890/,
    );
    const ms = await messages(conv.id);
    expect(ms.find((m) => m.source === "AI")?.authorName).toBe("Lia");
    // o que a agência escreveu vai no prompt; a conversa vai como turnos
    expect(JSON.stringify(aiCalls[0].system)).toContain("Gramado: R$ 2.890");
    expect(aiCalls[0].model).toBe("claude-opus-5-6");

    // a IA decide passar para a equipe
    aiReply.push({
      action: "handoff",
      message: "Vou chamar um consultor para fechar com você!",
      reason: "Cliente quer fechar",
      summary: "Otávio quer Gramado em julho para 2 pessoas.",
    });
    await text("5531988880020", "Quero fechar para 2 pessoas");
    const h = (await convOf("5531988880020")).conv;
    expect(h.aiActive).toBe(false);
    expect(h.awaitingReply).toBe(true);
    const ms2 = await messages(conv.id);
    expect(
      ms2.some(
        (m) =>
          m.direction === "NOTE" &&
          /Resumo da IA: Otávio quer Gramado/.test(m.body ?? ""),
      ),
    ).toBe(true);
    expect(
      ms2.some(
        (m) =>
          m.direction === "EVENT" &&
          /Lia passou a conversa para a equipe\. Motivo: Cliente quer fechar/.test(
            m.body ?? "",
          ),
      ),
    ).toBe(true);

    // devolvida para a IA e alguém da equipe responde: a IA para
    await M.ai.setAiActive(conv.id, true, ana);
    await M.inbox.sendMessage({
      conversationId: conv.id,
      content: { type: "text", body: "Oi Otávio, aqui é a Ana!" },
      actor: ana,
      source: "AGENT",
    });
    expect((await convOf("5531988880020")).conv.aiActive).toBe(false);

    // palavra de passagem dispensa a API; falha da API vira passagem para a equipe sem travar
    await text("5531988880021", "Oi", "Rita");
    const before = aiCalls.length;
    await text("5531988880021", "Quero falar com um atendente");
    expect(aiCalls.length).toBe(before);
    expect((await convOf("5531988880021")).conv.aiActive).toBe(false);
    aiReply.push("erro");
    await text("5531988880022", "Oi", "Sílvio");
    const s3 = (await convOf("5531988880022")).conv;
    expect(s3.aiActive).toBe(false);
    expect(
      (await messages(s3.id)).some(
        (m) => m.direction === "EVENT" && /IA/.test(m.body ?? ""),
      ),
    ).toBe(true);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ aiEnabled: false })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("ligação do cliente: toca, atendente atende com a mesma SDP, desligar grava a duração", async () => {
    const { eq } = M.orm;
    const { call } = await sim.customerCalls(
      "5531988880030",
      "Igor",
      "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\ns=-\r\n",
    );
    const [row] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.waCallId, call.id));
    expect(row).toMatchObject({ direction: "IN", status: "RINGING" });
    // a Meta repete o connect: não duplica
    await sim.deliver(
      sim.envelope(
        {
          calls: [
            {
              id: call.id,
              from: "5531988880030",
              to: "551140000000",
              event: "connect",
              direction: "USER_INITIATED",
              timestamp: "1",
              session: { sdp_type: "offer", sdp: "v=0\r\n" },
            },
          ],
        },
        "calls",
      ),
    );
    expect(
      await M.db.db
        .select()
        .from(M.s.waCalls)
        .where(eq(M.s.waCalls.waCallId, call.id)),
    ).toHaveLength(1);
    expect(
      (await M.calls.liveCalls(affiliateId)).some((c) => c.id === row.id),
    ).toBe(true);
    await M.calls.answerCall(affiliateId, row.id, ana, "v=0\r\nresposta\r\n");
    expect(sim.calls.get(call.id)).toMatchObject({
      status: "ACCEPTED",
      answer: "v=0\r\nresposta\r\n",
      preAccepted: "v=0\r\nresposta\r\n",
    });
    // outra pessoa tenta atender a mesma ligação
    await expect(
      M.calls.answerCall(affiliateId, row.id, bruno, "v=0\r\nx\r\n"),
    ).rejects.toThrow(/Outra pessoa/);
    await wait(5);
    await sim.customerHangsUp(call.id);
    const [ended] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.id, row.id));
    expect(ended.status).toBe("ENDED");
    expect(ended.duration).toBeGreaterThanOrEqual(1);
    const { conv } = await convOf("5531988880030");
    expect(conv.status).toBe("OPEN");
    expect(conv.assigneeId).toBe(ana.id);
    const evs = (await messages(conv.id))
      .filter((m) => m.direction === "EVENT")
      .map((m) => m.body);
    expect(evs).toEqual(
      expect.arrayContaining([
        "O cliente está ligando pelo WhatsApp",
        "Ana atendeu a ligação",
        expect.stringMatching(/^Ligação recebida: \d+ s$/),
      ]),
    );
    // ninguém atende: ligação perdida e conversa esperando resposta
    const lost = await sim.customerCalls("5531988880031", "Joana", "v=0\r\n");
    await sim.customerHangsUp(lost.call.id);
    const l = await convOf("5531988880031");
    expect(l.conv.awaitingReply).toBe(true);
    expect(
      (await messages(l.conv.id)).some(
        (m) => m.body === "Ligação perdida: ninguém atendeu",
      ),
    ).toBe(true);
    // liga de novo antes do terminate da primeira: a primeira vira perdida uma vez só
    const a1 = await sim.customerCalls("5531988880032", "Kátia", "v=0\r\n");
    const a2 = await sim.customerCalls("5531988880032", "Kátia", "v=0\r\n");
    const [first] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.waCallId, a1.call.id));
    expect(first.status).toBe("MISSED");
    expect(
      (await M.calls.liveCalls(affiliateId)).filter(
        (c) => c.phone.endsWith("988880032") || c.contactName === "Kátia",
      ),
    ).toHaveLength(1);
    await sim.customerHangsUp(a1.call.id);
    await sim.customerHangsUp(a2.call.id);
    const k = await convOf("5531988880032");
    expect(
      (await messages(k.conv.id)).filter(
        (m) => m.body === "Ligação perdida: ninguém atendeu",
      ),
    ).toHaveLength(2);
  });

  it("agência liga: precisa ligar as chamadas, pedir permissão e o cliente aceitar", async () => {
    const { eq } = M.orm;
    await text("5531988880040", "Pode me ligar?", "Lara");
    const { conv } = await convOf("5531988880040");
    await expect(
      M.calls.requestCallPermission(affiliateId, conv.id, ana),
    ).rejects.toThrow(/ligações não estão ligadas/);
    await M.calls.setCalling(affiliateId, account.id, true, true);
    expect(sim.settings.calling).toMatchObject({
      status: "ENABLED",
      call_icon_visibility: "DEFAULT",
    });
    await expect(
      M.calls.startCall(affiliateId, conv.id, ana, "v=0\r\n"),
    ).rejects.toThrow(/ainda não autorizou/);
    await M.calls.requestCallPermission(affiliateId, conv.id, ana);
    const req = lastSent();
    expect(req.body.interactive).toMatchObject({
      type: "call_permission_request",
    });
    await expect(
      M.calls.requestCallPermission(affiliateId, conv.id, ana),
    ).rejects.toThrow(/últimas 24 horas/);
    await customer("5531988880040", {
      type: "interactive",
      interactive: {
        type: "call_permission_reply",
        call_permission_reply: {
          response: "accept",
          is_permanent: false,
          expiration_timestamp: Math.floor(Date.now() / 1000) + 7 * 86400,
        },
      },
    });
    const [k] = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(eq(M.s.waContacts.id, conv.contactId));
    expect(k.callPermissionUntil!.getTime()).toBeGreaterThan(
      Date.now() + 6 * 86400_000,
    );
    const { callId } = await M.calls.startCall(
      affiliateId,
      conv.id,
      ana,
      "v=0\r\noferta\r\n",
    );
    const [out] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.id, callId));
    expect(out).toMatchObject({ direction: "OUT", status: "RINGING" });
    await sim.customerAnswers(out.waCallId!, "v=0\r\nresposta-do-cliente\r\n");
    const [acc] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.id, callId));
    expect(acc).toMatchObject({
      status: "ACCEPTED",
      answerSdp: "v=0\r\nresposta-do-cliente\r\n",
    });
    await wait(5);
    await M.calls.endCall(affiliateId, callId);
    await wait(80);
    const [done] = await M.db.db
      .select()
      .from(M.s.waCalls)
      .where(eq(M.s.waCalls.id, callId));
    expect(done.status).toBe("ENDED");
    expect(
      (await messages(conv.id)).some((m) =>
        /^Ligação feita: \d+ s$/.test(m.body ?? ""),
      ),
    ).toBe(true);
    // coexistência desliga as ligações (a Meta não permite as duas coisas)
    await expect(
      M.calls.setCalling(affiliateId, account.id, true, true).then(async () => {
        await M.db.db
          .update(M.s.waAccounts)
          .set({ coexistence: true })
          .where(eq(M.s.waAccounts.id, account.id));
        return M.calls.setCalling(affiliateId, account.id, true, true);
      }),
    ).rejects.toThrow(/coexistência/);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ coexistence: false, callingEnabled: false })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("coexistência: contatos e histórico do app chegam sem abrir conversa nem disparar automação", async () => {
    const { eq, and } = M.orm;
    await expect(
      M.coex.requestAppSync(affiliateId, account.id),
    ).rejects.toThrow(/Marque antes/);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ coexistence: true })
      .where(eq(M.s.waAccounts.id, account.id));
    await M.coex.requestAppSync(affiliateId, account.id);
    expect(sim.syncRequests).toEqual(["smb_app_state_sync", "history"]);
    await wait(250);
    const [rafa] = await M.db.db
      .select()
      .from(M.s.waContacts)
      .where(
        and(
          eq(M.s.waContacts.affiliateId, affiliateId),
          eq(M.s.waContacts.waId, "5541992223333"),
        ),
      );
    expect(rafa).toMatchObject({ name: "Rafaela Costa", source: "APP" });
    const { conv } = await convOf("5541992223333");
    expect(conv.status).toBe("CLOSED");
    expect(conv.unreadCount).toBe(0);
    const ms = await messages(conv.id);
    expect(ms.map((m) => [m.direction, m.body])).toEqual([
      [
        "IN",
        "Oi! Vi o anúncio do pacote para Bonito, ainda tem vaga em setembro?",
      ],
      ["OUT", "Oi, Rafaela! Tem sim, saída dia 12. Te mando os detalhes?"],
      ["IN", "Manda sim, por favor"],
    ]);
    expect(ms[1]).toMatchObject({
      status: "READ",
      authorName: "App do WhatsApp",
    });
    // reenvio do mesmo lote não duplica
    await M.coex.importHistory(
      {
        kind: "history",
        phoneNumberId: sim.config.phoneNumberId,
        phase: 0,
        progress: 50,
        error: null,
        threads: [
          {
            phone: "5541992223333",
            messages: [
              {
                kind: "message",
                phoneNumberId: sim.config.phoneNumberId,
                from: "5541992223333",
                profileName: null,
                waMessageId: "wamid.HISTA1",
                timestamp: new Date(),
                type: "text",
                body: "Oi!",
                media: null,
                payload: null,
                replyToWaId: null,
                forwarded: false,
                reaction: null,
                referral: null,
              },
            ],
          },
        ],
      },
      { ...account, coexistence: true },
    );
    expect(await messages(conv.id)).toHaveLength(3);
    const [a] = await M.db.db
      .select()
      .from(M.s.waAccounts)
      .where(eq(M.s.waAccounts.id, account.id));
    expect(a.historyProgress).toBe(50);
    await M.db.db
      .update(M.s.waAccounts)
      .set({ coexistence: false })
      .where(eq(M.s.waAccounts.id, account.id));
  });

  it("ações em massa: atribuir, etiqueta, etapa, adiar, encerrar, reabrir e lidas em várias conversas", async () => {
    const { eq, and, inArray } = M.orm;
    const phones = ["5511933330001", "5511933330002", "5511933330003"];
    for (const ph of phones) await text(ph, "Quero orçamento", "Lead Massa");
    const convs = await Promise.all(phones.map((ph) => convOf(ph)));
    const ids = convs.map((c) => c.conv.id);
    const ctxAna = { userId: ana.id, userName: ana.name, affiliateId, affiliateName: "Viagens da Ana", isAdmin: true, teamIds: [], restrictedAccounts: [] as string[] };
    const state = async () => M.db.db.select().from(M.s.waConversations).where(inArray(M.s.waConversations.id, ids));

    // atribuir: um id de fora (outra agência ou inexistente) não passa e não derruba os outros
    const fake = "00000000-0000-4000-8000-000000000000";
    let r = await M.bulk.bulkConversations(ctxAna, [...ids, fake], { action: "assign", userId: bruno.id });
    expect(r).toMatchObject({ done: 3, failed: 1 });
    expect((await state()).every((c) => c.assigneeId === bruno.id)).toBe(true);

    const [tag] = await M.db.db.select().from(M.s.waTags).where(and(eq(M.s.waTags.affiliateId, affiliateId), eq(M.s.waTags.name, "VIP")));
    r = await M.bulk.bulkConversations(ctxAna, ids, { action: "tag", tagId: tag.id });
    expect(r.done).toBe(3);
    const tagged = await M.db.db.select().from(M.s.waContactTags).where(and(eq(M.s.waContactTags.tagId, tag.id), inArray(M.s.waContactTags.contactId, convs.map((c) => c.contact.id))));
    expect(tagged).toHaveLength(3);

    const [stage] = await M.db.db.select().from(M.s.waStages).where(eq(M.s.waStages.affiliateId, affiliateId)).limit(1);
    await M.bulk.bulkConversations(ctxAna, ids, { action: "stage", stageId: stage.id });
    const contacts = await M.db.db.select().from(M.s.waContacts).where(inArray(M.s.waContacts.id, convs.map((c) => c.contact.id)));
    expect(contacts.every((c) => c.stageId === stage.id)).toBe(true);

    await M.bulk.bulkConversations(ctxAna, ids, { action: "read" });
    expect((await state()).every((c) => c.unreadCount === 0)).toBe(true);

    await expect(M.bulk.bulkConversations(ctxAna, ids, { action: "snooze", until: new Date(Date.now() - 1000).toISOString() })).rejects.toThrow(/futuro/);
    await M.bulk.bulkConversations(ctxAna, ids.slice(0, 2), { action: "snooze", until: new Date(Date.now() + 3_600_000).toISOString() });
    expect((await state()).filter((c) => c.status === "SNOOZED")).toHaveLength(2);

    r = await M.bulk.bulkConversations(ctxAna, ids, { action: "close", category: "Sem resposta do cliente" });
    expect(r.closedIds.sort()).toEqual([...ids].sort());
    expect((await state()).every((c) => c.status === "CLOSED")).toBe(true);
    // encerrar de novo não repete nada
    expect((await M.bulk.bulkConversations(ctxAna, ids, { action: "close" })).closedIds).toEqual([]);

    await M.bulk.bulkConversations(ctxAna, ids, { action: "reopen" });
    expect((await state()).every((c) => c.status === "OPEN")).toBe(true);

    // atendente que só vê as suas: as da colega não entram
    await M.bulk.bulkConversations(ctxAna, [ids[0]], { action: "assign", userId: ana.id });
    const restricted = { ...ctxAna, userId: bruno.id, userName: "Bruno", isAdmin: false, restrictedAccounts: [account.id] };
    r = await M.bulk.bulkConversations(restricted, ids, { action: "assign", userId: null });
    expect(r).toMatchObject({ done: 2, failed: 1 });
    expect((await state()).find((c) => c.id === ids[0])?.assigneeId).toBe(ana.id);

    // todas que batem com o filtro
    const all = await M.q.listConversationIds(ctxAna, { view: "all", status: "OPEN", q: "Lead Massa" });
    expect(all.total).toBe(3);
    expect(all.ids.sort()).toEqual([...ids].sort());

    await expect(M.bulk.bulkConversations(ctxAna, [], { action: "read" })).rejects.toThrow(/Nenhuma/);
  });

  it("captação: link com código, texto sem código, anúncio da Meta, etiqueta e etapa, clique e relatório por origem", async () => {
    const { eq, and } = M.orm;
    const [tag] = await M.db.db.select().from(M.s.waTags).where(and(eq(M.s.waTags.affiliateId, affiliateId), eq(M.s.waTags.name, "VIP")));
    const stages = await M.db.db.select().from(M.s.waStages).where(eq(M.s.waStages.affiliateId, affiliateId));
    const stage = stages[stages.length - 1];
    await expect(M.links.saveLink(affiliateId, { name: " ", message: "Oi" })).rejects.toThrow(/nome/);
    const link = await M.links.saveLink(affiliateId, { name: "Instagram", message: "Olá! Vi vocês no Instagram e quero um orçamento.", tagId: tag.id, stageId: stage.id });
    expect(link.code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    await expect(M.links.saveLink(affiliateId, { name: "instagram", message: "Outro" })).rejects.toThrow(/Já existe/);

    // clique: conta e leva ao WhatsApp com a mensagem e o código
    const url = await M.links.openLink(link.code.toLowerCase());
    expect(url).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(url!.split("text=")[1])).toBe(`Olá! Vi vocês no Instagram e quero um orçamento. (cód. ${link.code})`);
    expect(await M.links.openLink("ZZZZZ")).toBeNull();

    // pelo código, mesmo com texto mexido
    await text("5511944440001", `oi! quero orçamento pra Cancún (cod ${link.code})`, "Lead Insta");
    // sem o código, mas com o texto igual
    await text("5511944440002", "Olá! Vi vocês no Instagram e quero um orçamento", "Lead Insta 2");
    // anúncio de clique para WhatsApp
    await customer("5511944440003", { type: "text", text: { body: "Quero saber mais" }, referral: { source_type: "ad", source_id: "AD-77", headline: "Cancún 7 noites", source_url: "https://fb.me/x" } }, "Lead Ad");
    await text("5511944440004", "Bom dia", "Lead Direto");

    const a = await convOf("5511944440001");
    const b = await convOf("5511944440002");
    const c = await convOf("5511944440003");
    const d = await convOf("5511944440004");
    expect(a.contact).toMatchObject({ originKind: "LINK", originName: "Instagram", originRef: link.id, stageId: stage.id });
    expect(b.contact).toMatchObject({ originKind: "LINK", originRef: link.id });
    expect(c.contact).toMatchObject({ originKind: "AD", originName: "Cancún 7 noites", originRef: "AD-77" });
    expect(d.contact.originKind).toBeNull();
    const tagged = await M.db.db.select().from(M.s.waContactTags).where(eq(M.s.waContactTags.tagId, tag.id));
    expect(tagged.map((t) => t.contactId)).toEqual(expect.arrayContaining([a.contact.id, b.contact.id]));
    expect(tagged.map((t) => t.contactId)).not.toContain(c.contact.id);
    const events = await M.db.db.select().from(M.s.waMessages).where(and(eq(M.s.waMessages.conversationId, a.conv.id), eq(M.s.waMessages.direction, "EVENT")));
    expect(events.some((e) => e.body === "Chegou pelo link Instagram")).toBe(true);

    // a primeira origem vale: o mesmo cliente voltando por outro anúncio não troca
    await customer("5511944440001", { type: "text", text: { body: "De novo" }, referral: { source_type: "ad", source_id: "AD-99", headline: "Outro" } });
    expect((await convOf("5511944440001")).contact.originRef).toBe(link.id);

    // números do link e do relatório
    const rows = await M.links.listLinks(affiliateId);
    expect(rows.find((r) => r.id === link.id)).toMatchObject({ clicks: 1, leads: 2, leads30: 2 });
    const rep = await M.links.originReport(affiliateId, new Date(Date.now() - 86_400_000), new Date(Date.now() + 60_000));
    expect(rep.rows.find((r) => r.key === `LINK:${link.id}`)?.n).toBe(2);
    expect(rep.rows.find((r) => r.key === "AD:AD-77")).toMatchObject({ kind: "AD", name: "Cancún 7 noites", n: 1 });
    expect(rep.rows.find((r) => r.kind === "DIRECT")?.n).toBeGreaterThanOrEqual(1);

    // renomear atualiza a origem mostrada; pausar desliga o link curto
    await M.links.saveLink(affiliateId, { id: link.id, name: "Instagram bio", message: "Olá! Vi vocês no Instagram e quero um orçamento.", active: false });
    expect((await convOf("5511944440002")).contact.originName).toBe("Instagram bio");
    expect(await M.links.openLink(link.code)).toBeNull();
    await M.links.deleteLink(affiliateId, link.id);
    expect((await convOf("5511944440002")).contact.originKind).toBe("LINK");
  });
});
