/**
 * Partes novas do WhatsApp sem banco: planilha CSV, pesquisa de satisfação, regras da IA,
 * leitura dos webhooks de ligação e coexistência, e a criptografia das notificações push.
 */
import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeCsv, detectDelimiter, guessColumn, parseCsv } from "@/lib/csv";
import {
  parseWebhook,
  type CallEvent,
  type ContactSyncEvent,
  type HistoryEvent,
  type InboundMessage,
} from "@/server/whatsapp/parse";
import {
  aiModeAllows,
  aiTranscriptLine,
  csatInteractive,
  mentionsKeyword,
  plainPreview,
  readCsatReply,
  stripWaFormatting,
} from "@/server/whatsapp/rules";
import { buildTurns, systemPrompt } from "@/server/whatsapp/ai";
import {
  encryptPayload,
  generateVapidKeys,
  vapidAuthorization,
} from "@/server/whatsapp/webpush";
import { createMetaSimulator } from "../scripts/meta-sim/simulator";

describe("planilha CSV", () => {
  it("descobre o separador e lê aspas, quebras de linha e campos vazios", () => {
    const t =
      'nome;telefone;obs\n"Silva; João";11 98765-4321;"linha 1\nlinha 2"\nMaria;;\n';
    expect(detectDelimiter(t)).toBe(";");
    expect(parseCsv(t)).toEqual([
      ["nome", "telefone", "obs"],
      ["Silva; João", "11 98765-4321", "linha 1\nlinha 2"],
      ["Maria", "", ""],
    ]);
    expect(parseCsv('a,b\n"diz ""oi""",2')).toEqual([
      ["a", "b"],
      ['diz "oi"', "2"],
    ]);
  });

  it("aceita planilha do Excel em Latin-1 e com BOM", () => {
    const latin1 = Uint8Array.from([
      0x6e, 0x6f, 0x6d, 0x65, 0x0a, 0x4a, 0x6f, 0xe3, 0x6f,
    ]); // "nome\nJoão"
    expect(decodeCsv(latin1)).toBe("nome\nJoão");
    const bom = new TextEncoder().encode("\uFEFFnome,fone");
    expect(decodeCsv(bom)).toBe("nome,fone");
  });

  it("sugere a coluna pelo cabeçalho", () => {
    const fields = [{ key: "destino", label: "Destino" }];
    expect(guessColumn("Celular", fields)).toBe("phone");
    expect(guessColumn("WhatsApp", fields)).toBe("phone");
    expect(guessColumn("Nome completo", fields)).toBe("name");
    expect(guessColumn("E-mail", fields)).toBe("email");
    expect(guessColumn("destino", fields)).toBe("custom:destino");
    expect(guessColumn("qualquer coisa", fields)).toBe("");
  });
});

describe("texto sem a marcação do WhatsApp", () => {
  it("tira asteriscos e afins só quando são formatação", () => {
    expect(stripWaFormatting("Pacotes para *Gramado* e _Canela_")).toBe(
      "Pacotes para Gramado e Canela",
    );
    expect(stripWaFormatting("2*3*4 = 24")).toBe("2*3*4 = 24");
    expect(plainPreview("image", "*Promo* de julho")).toBe("📷 Promo de julho");
  });
});

describe("pesquisa de satisfação (CSAT)", () => {
  it("monta a lista de notas de 5 a 1", () => {
    const i = csatInteractive("Como foi?") as {
      type: string;
      body: { text: string };
      action: {
        button: string;
        sections: { rows: { id: string; title: string }[] }[];
      };
    };
    expect(i.type).toBe("list");
    expect(i.body.text).toBe("Como foi?");
    expect(i.action.sections[0].rows.map((r) => r.id)).toEqual([
      "csat_5",
      "csat_4",
      "csat_3",
      "csat_2",
      "csat_1",
    ]);
    expect(i.action.button.length).toBeLessThanOrEqual(20);
  });

  it("entende a nota pela lista, por número ou por estrelas, e o comentário depois", () => {
    expect(
      readCsatReply("ASKED", {
        type: "interactive",
        body: "⭐⭐⭐⭐ Bom",
        payload: { id: "csat_4" },
      }),
    ).toEqual({ score: 4 });
    expect(
      readCsatReply("ASKED", { type: "text", body: "5", payload: null }),
    ).toEqual({ score: 5 });
    expect(
      readCsatReply("ASKED", { type: "text", body: "⭐⭐", payload: null }),
    ).toEqual({ score: 2 });
    expect(
      readCsatReply("ASKED", {
        type: "text",
        body: "quero outro pacote",
        payload: null,
      }),
    ).toBeNull();
    expect(
      readCsatReply("COMMENT", {
        type: "text",
        body: "Faltou mandar por e-mail",
        payload: null,
      }),
    ).toEqual({ comment: "Faltou mandar por e-mail" });
    expect(
      readCsatReply("COMMENT", { type: "image", body: null, payload: null }),
    ).toBeNull();
    // pedido novo logo depois da nota não vira comentário: a conversa reabre
    for (const body of ["Oi, quero cotar Gramado em março", "Vocês têm pacote para Natal?", "Bom dia! Preciso remarcar"])
      expect(readCsatReply("COMMENT", { type: "text", body, payload: null })).toBeNull();
    expect(
      readCsatReply(null, { type: "text", body: "5", payload: null }),
    ).toBeNull();
  });
});

describe("agente de IA", () => {
  it("modo de atendimento", () => {
    expect(aiModeAllows("ALWAYS", { withinHours: true, assigneeId: "x" })).toBe(
      true,
    );
    expect(
      aiModeAllows("OUT_OF_HOURS", { withinHours: true, assigneeId: null }),
    ).toBe(false);
    expect(
      aiModeAllows("OUT_OF_HOURS", { withinHours: false, assigneeId: null }),
    ).toBe(true);
    expect(
      aiModeAllows("UNASSIGNED", { withinHours: true, assigneeId: "x" }),
    ).toBe(false);
  });

  it("palavra de passagem só vale inteira (pessoas não chama atendente)", () => {
    const csv = "atendente, humano, falar com uma pessoa";
    expect(mentionsKeyword("Quero falar com um ATENDENTE!", csv)).toBe(true);
    expect(mentionsKeyword("posso falar com uma pessoa?", csv)).toBe(true);
    expect(mentionsKeyword("pacote para 4 pessoas", csv)).toBe(false);
    expect(mentionsKeyword("desumano esse preço", csv)).toBe(false);
  });

  it("conversa vira turnos alternados que começam pelo cliente, com mídia descrita", () => {
    const turns = buildTurns([
      { direction: "OUT", type: "text", body: "Olá! Como posso ajudar?" },
      { direction: "IN", type: "text", body: "Oi" },
      { direction: "IN", type: "image", body: null },
      { direction: "IN", type: "audio", body: null },
      { direction: "OUT", type: "text", body: "Recebi a foto" },
      { direction: "IN", type: "document", body: null, filename: "rg.pdf" },
    ]);
    expect(turns[0].role).toBe("user");
    for (let i = 1; i < turns.length; i++)
      expect(turns[i].role).not.toBe(turns[i - 1].role);
    expect(turns[turns.length - 1].role).toBe("user");
    const all = JSON.stringify(turns);
    expect(all).toContain("[foto]");
    expect(all).toContain("rg.pdf");
    expect(aiTranscriptLine("audio", null)).toMatch(/áudio/);
  });

  it("instruções da agência entram no prompt sem mudar as regras de passagem", () => {
    const p = systemPrompt({
      aiName: "Lia",
      agencyName: "Viagens da Ana",
      instructions: "Pergunte as datas.",
      knowledge: "Gramado R$ 2.890",
    });
    expect(p).toContain("Lia");
    expect(p).toContain("Viagens da Ana");
    expect(p).toContain("Pergunte as datas.");
    expect(p).toContain("Gramado R$ 2.890");
    expect(p).toMatch(/handoff/);
  });
});

describe("webhooks de ligação e coexistência", () => {
  const sim = createMetaSimulator({ statusDelayMs: 0 });
  const meta = {
    display_phone_number: "551140000000",
    phone_number_id: sim.config.phoneNumberId,
  };
  const env = (field: string, value: Record<string, unknown>) => ({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1",
        changes: [
          {
            field,
            value: { messaging_product: "whatsapp", metadata: meta, ...value },
          },
        ],
      },
    ],
  });

  it("ligação do cliente: connect com oferta SDP e terminate com duração", () => {
    const [c] = parseWebhook(
      env("calls", {
        contacts: [{ profile: { name: "Maria" }, wa_id: "5511987654321" }],
        calls: [
          {
            id: "wacid.1",
            from: "5511987654321",
            to: "551140000000",
            event: "connect",
            direction: "USER_INITIATED",
            timestamp: "1766000000",
            session: { sdp_type: "offer", sdp: "v=0\r\n" },
          },
        ],
      }),
    ) as CallEvent[];
    expect(c).toMatchObject({
      kind: "call",
      callId: "wacid.1",
      event: "connect",
      direction: "USER_INITIATED",
      from: "5511987654321",
      profileName: "Maria",
      sdp: "v=0\r\n",
      sdpType: "offer",
    });
    const [t] = parseWebhook(
      env("calls", {
        calls: [
          {
            id: "wacid.1",
            from: "5511987654321",
            event: "terminate",
            direction: "USER_INITIATED",
            status: "COMPLETED",
            duration: 42,
            start_time: "1766000000",
            end_time: "1766000042",
            timestamp: "1766000042",
          },
        ],
      }),
    ) as CallEvent[];
    expect(t).toMatchObject({
      event: "terminate",
      status: "COMPLETED",
      duration: 42,
    });
  });

  it("ligação da agência: status RINGING, ACCEPTED e REJECTED vêm em statuses do tipo call", () => {
    const evs = parseWebhook(
      env("calls", {
        statuses: [
          {
            id: "wacid.2",
            type: "call",
            status: "RINGING",
            timestamp: "1766000000",
            recipient_id: "5511987654321",
          },
        ],
      }),
    ) as CallEvent[];
    expect(evs[0]).toMatchObject({
      kind: "call",
      event: "status",
      status: "RINGING",
      to: "5511987654321",
    });
    // status de mensagem comum continua sendo status de mensagem
    const msg = parseWebhook(
      env("messages", {
        statuses: [
          {
            id: "wamid.X",
            status: "read",
            timestamp: "1766000000",
            recipient_id: "5511987654321",
          },
        ],
      }),
    );
    expect(msg[0].kind).toBe("status");
  });

  it("resposta ao pedido de permissão para ligar", () => {
    const [m] = parseWebhook(
      env("messages", {
        contacts: [{ profile: { name: "Maria" }, wa_id: "5511987654321" }],
        messages: [
          {
            from: "5511987654321",
            id: "wamid.P",
            timestamp: "1766000000",
            type: "interactive",
            interactive: {
              type: "call_permission_reply",
              call_permission_reply: {
                response: "accept",
                is_permanent: false,
                expiration_timestamp: 1766604800,
                response_source: "user_action",
              },
            },
          },
        ],
      }),
    ) as InboundMessage[];
    expect(m.body).toBe("Permitiu ligações por 7 dias");
    expect(m.payload).toMatchObject({
      interactiveType: "call_permission_reply",
      response: "accept",
      permanent: false,
    });
  });

  it("contatos do app e histórico em lotes (mensagens do próprio número entram como saída)", () => {
    const [c] = parseWebhook(
      env("smb_app_state_sync", {
        state_sync: [
          {
            type: "contact",
            contact: {
              full_name: "Rafaela Costa",
              first_name: "Rafaela",
              phone_number: "5541992223333",
            },
            action: "add",
          },
        ],
      }),
    ) as ContactSyncEvent[];
    expect(c).toMatchObject({
      kind: "contactSync",
      action: "add",
      phone: "5541992223333",
      fullName: "Rafaela Costa",
    });
    const [h] = parseWebhook(
      env("history", {
        history: [
          {
            metadata: { phase: 0, chunk_order: 1, progress: 40 },
            threads: [
              {
                id: "5541992223333",
                messages: [
                  {
                    from: "5541992223333",
                    id: "wamid.H1",
                    timestamp: "1766000000",
                    type: "text",
                    text: { body: "Oi" },
                  },
                  {
                    from: "551140000000",
                    id: "wamid.H2",
                    timestamp: "1766000100",
                    type: "text",
                    text: { body: "Olá!" },
                    history_context: { status: "READ" },
                  },
                ],
              },
            ],
          },
        ],
      }),
    ) as HistoryEvent[];
    expect(h).toMatchObject({ kind: "history", progress: 40, phase: 0 });
    expect(
      h.threads[0].messages.map((m) => [m.from, !!m.echo, m.body]),
    ).toEqual([
      ["5541992223333", false, "Oi"],
      ["5541992223333", true, "Olá!"],
    ]);
    expect(h.threads[0].messages[1].historyStatus).toBe("READ");
  });
});

describe("simulador: Calling API", () => {
  const sim = createMetaSimulator({ statusDelayMs: 0 });
  const graph = (path: string, body: unknown) =>
    sim.handle(
      new Request(`http://meta.sim/v26.0/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sim.config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  const pn = sim.config.phoneNumberId;

  it("accept precisa da mesma SDP do pre_accept", async () => {
    sim.setWebhookHandler(async () => 200);
    const { call } = await sim.customerCalls(
      "5511987654321",
      "Maria",
      "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n",
    );
    expect(
      (
        await graph(`${pn}/calls`, {
          messaging_product: "whatsapp",
          call_id: call.id,
          action: "pre_accept",
          session: { sdp_type: "answer", sdp: "v=0\r\nA" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await graph(`${pn}/calls`, {
          messaging_product: "whatsapp",
          call_id: call.id,
          action: "accept",
          session: { sdp_type: "answer", sdp: "v=0\r\nB" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await graph(`${pn}/calls`, {
          messaging_product: "whatsapp",
          call_id: call.id,
          action: "accept",
          session: { sdp_type: "answer", sdp: "v=0\r\nA" },
        })
      ).status,
    ).toBe(200);
    expect(sim.calls.get(call.id)?.status).toBe("ACCEPTED");
  });

  it("ligar para o cliente exige chamadas ligadas e permissão (138000 e 138006)", async () => {
    const offer = {
      messaging_product: "whatsapp",
      to: "5511987654321",
      action: "connect",
      session: { sdp_type: "offer", sdp: "v=0\r\n" },
    };
    let r = await graph(`${pn}/calls`, offer);
    expect(((await r.json()) as { error: { code: number } }).error.code).toBe(
      138000,
    );
    await graph(`${pn}/settings`, { calling: { status: "ENABLED" } });
    r = await graph(`${pn}/calls`, offer);
    expect(((await r.json()) as { error: { code: number } }).error.code).toBe(
      138006,
    );
    sim.callPermissions.add("5511987654321");
    r = await graph(`${pn}/calls`, offer);
    expect(
      ((await r.json()) as { calls: { id: string }[] }).calls[0].id,
    ).toMatch(/^wacid\./);
  });
});

describe("notificações push (Web Push)", () => {
  it("cifra no formato aes128gcm que o navegador consegue abrir", () => {
    // lado do navegador: chaves da inscrição
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = randomBytes(16);
    const payload = Buffer.from(
      JSON.stringify({ title: "Maria", body: "Oi, tudo bem?" }),
    );
    const msg = encryptPayload(
      payload,
      ua.getPublicKey().toString("base64url"),
      auth.toString("base64url"),
    );

    // decifra como o navegador (RFC 8291)
    const salt = msg.subarray(0, 16);
    expect(msg.readUInt32BE(16)).toBe(4096);
    const idlen = msg[20];
    const asPublic = msg.subarray(21, 21 + idlen);
    const body = msg.subarray(21 + idlen);
    const shared = ua.computeSecret(asPublic);
    const ikm = Buffer.from(
      hkdfSync(
        "sha256",
        shared,
        auth,
        Buffer.concat([
          Buffer.from("WebPush: info\0"),
          ua.getPublicKey(),
          asPublic,
        ]),
        32,
      ),
    );
    const cek = Buffer.from(
      hkdfSync(
        "sha256",
        ikm,
        salt,
        Buffer.from("Content-Encoding: aes128gcm\0"),
        16,
      ),
    );
    const nonce = Buffer.from(
      hkdfSync(
        "sha256",
        ikm,
        salt,
        Buffer.from("Content-Encoding: nonce\0"),
        12,
      ),
    );
    const d = createDecipheriv("aes-128-gcm", cek, nonce);
    d.setAuthTag(body.subarray(body.length - 16));
    const plain = Buffer.concat([
      d.update(body.subarray(0, body.length - 16)),
      d.final(),
    ]);
    expect(plain[plain.length - 1]).toBe(2);
    expect(JSON.parse(plain.subarray(0, plain.length - 1).toString())).toEqual({
      title: "Maria",
      body: "Oi, tudo bem?",
    });
  });

  it("assina o VAPID com ES256 para a origem do serviço de push", () => {
    const k = generateVapidKeys();
    const h = vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      { ...k, subject: "mailto:teste@exemplo.com" },
      Date.UTC(2026, 0, 1),
    );
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h);
    expect(m).not.toBeNull();
    const [, head, claims, sig, key] = m!;
    expect(key).toBe(k.publicKey);
    expect(
      JSON.parse(Buffer.from(claims, "base64url").toString()),
    ).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "mailto:teste@exemplo.com",
      exp: Date.UTC(2026, 0, 1) / 1000 + 12 * 3600,
    });
    const pub = Buffer.from(k.publicKey, "base64url");
    const jwk = {
      kty: "EC",
      crv: "P-256",
      x: pub.subarray(1, 33).toString("base64url"),
      y: pub.subarray(33).toString("base64url"),
    };
    const ok = verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      {
        key: createPublicKey({ key: jwk, format: "jwk" }),
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(sig, "base64url"),
    );
    expect(ok).toBe(true);
  });
});

describe("horário de volta na mensagem de ausência", () => {
  it("escreve hoje, amanhã, dia da semana ou data", async () => {
    const { opensLabel } = await import("@/server/whatsapp/automations");
    const now = new Date("2026-12-21T23:30:00Z"); // segunda, 20:30 em São Paulo
    expect(opensLabel(new Date("2026-12-22T12:00:00Z"), "America/Sao_Paulo", now)).toBe("amanhã às 09:00");
    expect(opensLabel(new Date("2026-12-21T23:50:00Z"), "America/Sao_Paulo", now)).toBe("hoje às 20:50");
    expect(opensLabel(new Date("2026-12-25T12:00:00Z"), "America/Sao_Paulo", now)).toBe("sexta-feira às 09:00");
    expect(opensLabel(new Date("2027-01-04T12:00:00Z"), "America/Sao_Paulo", now)).toBe("04/01 às 09:00");
  });
});
