import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brVariants, evalCondition, formatPhone, hhmmToMinutes, isWithinHours, matchesKeyword, mediaKindFor, nextOpening, normalizeWaId, previewOf, renderVars, windowOpen, windowRemaining, withoutAlbumMarkers } from "@/server/whatsapp/rules";
import { signBody, verifySignature } from "@/server/whatsapp/signature";
import { parseWebhook } from "@/server/whatsapp/parse";
import { buildTemplate, placeholders, TemplateParamError, templateName, templateShape } from "@/server/whatsapp/template-build";
import { oggCrc, oggDuration, opusPacketSamples, parseWebmOpus, webmToOgg } from "@/server/whatsapp/opus";
import { draftComponents } from "@/server/whatsapp/accounts";
import type { WaTemplateComponent } from "@/server/db/whatsapp-schema";

describe("assinatura do webhook (X-Hub-Signature-256)", () => {
  const secret = "0123456789abcdef0123456789abcdef";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  it("aceita a assinatura certa e recusa adulterada", () => {
    const sig = signBody(body, secret);
    expect(verifySignature(body, sig, secret)).toBe(true);
    expect(verifySignature(body + " ", sig, secret)).toBe(false);
    expect(verifySignature(body, sig.replace(/.$/, (c) => (c === "0" ? "1" : "0")), secret)).toBe(false);
    expect(verifySignature(body, null, secret)).toBe(false);
    expect(verifySignature(body, "sha1=abc", secret)).toBe(false);
    expect(verifySignature(body, sig, "outro")).toBe(false);
  });
});

describe("números", () => {
  it("normaliza para o formato do WhatsApp", () => {
    expect(normalizeWaId("(11) 98765-4321")).toBe("5511987654321");
    expect(normalizeWaId("+55 11 98765-4321")).toBe("5511987654321");
    expect(normalizeWaId("+1 415 555 1234")).toBe("14155551234");
    expect(normalizeWaId("0055 21 3333-4444")).toBe("552133334444");
    expect(normalizeWaId("(011) 98765-4321")).toBe("5511987654321");
    expect(normalizeWaId("98765-4321")).toBeNull();
    expect(normalizeWaId("5511987654321")).toBe("5511987654321");
    expect(normalizeWaId("123")).toBeNull();
    expect(normalizeWaId("")).toBeNull();
  });
  it("trata o 9º dígito do celular brasileiro", () => {
    expect(brVariants("5511987654321")).toEqual(["5511987654321", "551187654321"]);
    expect(brVariants("551187654321")).toEqual(["551187654321", "5511987654321"]);
    expect(brVariants("551133334444")).toEqual(["551133334444"]);
    expect(brVariants("14155551234")).toEqual(["14155551234"]);
  });
  it("formata para exibir", () => {
    expect(formatPhone("5511987654321")).toBe("+55 11 98765-4321");
    expect(formatPhone("14155551234")).toBe("+14155551234");
  });
});

describe("janela de 24 horas", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  it("abre com a última mensagem do cliente e fecha após 24 h", () => {
    expect(windowOpen(new Date("2026-12-20T12:00:01Z"), now)).toBe(true);
    expect(windowOpen(new Date("2026-12-20T12:00:00Z"), now)).toBe(false);
    expect(windowOpen(null, now)).toBe(false);
    expect(windowRemaining(new Date("2026-12-21T11:00:00Z"), now)).toBe(23 * 3600_000);
  });
});

describe("horário de atendimento", () => {
  const hours = { "1": [{ from: 540, to: 1080 }], "6": [{ from: 540, to: 720 }] }; // seg 9-18, sáb 9-12
  const tz = "America/Sao_Paulo";
  it("respeita o fuso", () => {
    // segunda 21/12/2026 10:00 em SP = 13:00 UTC
    expect(isWithinHours(hours, tz, new Date("2026-12-21T13:00:00Z"))).toBe(true);
    expect(isWithinHours(hours, tz, new Date("2026-12-21T21:30:00Z"))).toBe(false); // 18:30
    expect(isWithinHours(hours, tz, new Date("2026-12-22T13:00:00Z"))).toBe(false); // terça fechado
  });
  it("calcula a próxima abertura", () => {
    const n = nextOpening(hours, tz, new Date("2026-12-21T21:30:00Z"));
    expect(n?.toISOString()).toBe("2026-12-26T12:00:00.000Z"); // sábado 9:00 SP
    expect(nextOpening({}, tz)).toBeNull();
  });
  it("lê HH:MM", () => {
    expect(hhmmToMinutes("09:30")).toBe(570);
    expect(hhmmToMinutes("24:00")).toBe(1440);
    expect(hhmmToMinutes("25:00")).toBeNull();
  });
});

describe("descadastro e variáveis", () => {
  it("só descadastra quando a mensagem é a palavra", () => {
    const k = "SAIR, PARAR, STOP";
    expect(matchesKeyword("sair", k)).toBe(true);
    expect(matchesKeyword("  Sair! ", k)).toBe(true);
    expect(matchesKeyword("PÁRAR", "parar")).toBe(true);
    expect(matchesKeyword("quero sair do hotel mais cedo", k)).toBe(false);
  });
  it("troca as variáveis", () => {
    const t = renderVars("Oi {{first_name}}! Destino: {{custom.destino}}. {{agent}} da {{agency}} {{desconhecida}}", { name: "Maria Souza", custom: { destino: "Gramado" }, agentName: "Ana", agencyName: "Viagens" });
    expect(t).toBe("Oi Maria! Destino: Gramado. Ana da Viagens ");
  });
  it("aceita variáveis em português e campos pelo nome", () => {
    const t = renderVars("{{primeiro_nome}} ({{nome}}), {{telefone}}: {{destino}} com {{atendente}} da {{agencia}}. Volta {{abre}}", { name: "Maria Souza", waId: "5511987654321", custom: { destino: "Gramado" }, agentName: "Ana", agencyName: "Viagens" });
    expect(t).toBe("Maria (Maria Souza), +55 11 98765-4321: Gramado com Ana da Viagens. Volta {{abre}}");
  });
  it("avalia condições", () => {
    const ctx = { tagIds: ["t1"], stageId: "s1", repliedSinceStart: false, windowOpen: true, withinHours: false, assigned: true, custom: { destino: "Gramado RS" } };
    expect(evalCondition({ field: "tag", op: "has", tagId: "t1" }, ctx)).toBe(true);
    expect(evalCondition({ field: "tag", op: "not_has", tagId: "t1" }, ctx)).toBe(false);
    expect(evalCondition({ field: "replied", op: "no" }, ctx)).toBe(true);
    expect(evalCondition({ field: "custom", key: "destino", op: "contains", value: "gramado" }, ctx)).toBe(true);
    expect(evalCondition({ field: "custom", key: "orcamento", op: "empty" }, ctx)).toBe(true);
    expect(evalCondition({ field: "hours", op: "open" }, ctx)).toBe(false);
  });
});

describe("mídia", () => {
  it("escolhe o tipo certo para o WhatsApp", () => {
    expect(mediaKindFor("image/jpeg", 1000).kind).toBe("image");
    expect(mediaKindFor("image/png", 6 * 1024 * 1024).kind).toBe("document"); // foto grande vai como arquivo
    expect(mediaKindFor("image/webp", 100 * 1024).kind).toBe("sticker");
    expect(mediaKindFor("image/heic", 100).kind).toBe("document");
    expect(mediaKindFor("audio/ogg; codecs=opus", 1000).kind).toBe("audio");
    expect(mediaKindFor("video/mp4", 1000).kind).toBe("video");
    expect(mediaKindFor("application/pdf", 1000).kind).toBe("document");
    expect(mediaKindFor("application/pdf", 101 * 1024 * 1024).error).toBeTruthy();
  });
  it("monta prévias da lista", () => {
    expect(previewOf("audio", null)).toBe("🎤 Áudio");
    expect(previewOf("document", null, { filename: "voucher.pdf" })).toBe("📄 voucher.pdf");
    expect(previewOf("image", "Olha a praia")).toBe("📷 Olha a praia");
  });
});

describe("álbum de fotos e vídeos", () => {
  const t0 = Date.parse("2026-12-23T12:00:00Z");
  const row = (id: string, type: string, sec: number, payload: unknown = null, direction = "IN") => ({ id, type, direction, payload, at: new Date(t0 + sec * 1000).toISOString() });
  const ids = (rows: { id: string; type: string; direction: string; payload: unknown; at: string }[], sec: number) => withoutAlbumMarkers(rows, t0 + sec * 1000).map((r) => r.id);
  const album = { unsupported: "album", error: { code: 131051 } };
  const old = { original: "unsupported", error: { code: 131051 } };
  it("some quando as mídias chegam, inclusive nos avisos antigos sem o tipo", () => {
    expect(ids([row("a", "unsupported", 0, album), row("f", "image", 1), row("v", "video", 2)], 600)).toEqual(["f", "v"]);
    expect(ids([row("a", "unsupported", 0, old), row("d", "document", 0), row("f", "image", 1)], 600)).toEqual(["d", "f"]);
    expect(ids([row("a", "unsupported", 0, { ...album, albumArrived: true })], 600)).toEqual([]);
  });
  it("espera um pouco e só avisa se as mídias não chegarem", () => {
    expect(ids([row("a", "unsupported", 0, album)], 10)).toEqual([]);
    expect(ids([row("a", "unsupported", 0, album), row("x", "text", 5), row("s", "image", 5, null, "OUT")], 600)).toEqual(["a", "x", "s"]);
    expect(ids([row("a", "unsupported", 0, album), row("f", "image", 500)], 600)).toEqual(["a", "f"]);
  });
  it("não esconde outros tipos sem suporte", () => {
    expect(ids([row("p", "unsupported", 0, { unsupported: "poll_creation", error: { code: 131051 } }), row("f", "image", 1)], 600)).toEqual(["p", "f"]);
    expect(ids([row("n", "unsupported", 0, { unsupported: null, error: { code: 131051 } }), row("f", "image", 1)], 600)).toEqual(["n", "f"]);
  });
});

describe("leitura do webhook", () => {
  const env = (value: Record<string, unknown>, field = "messages") => ({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field, value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PN" }, ...value } }] }] });
  it("lê todos os tipos de mensagem", () => {
    const ev = parseWebhook(
      env({
        contacts: [{ profile: { name: "Maria" }, wa_id: "5511987654321" }],
        messages: [
          { from: "5511987654321", id: "w1", timestamp: "1766318400", type: "text", text: { body: "Oi" } },
          { from: "5511987654321", id: "w2", timestamp: "1766318400", type: "image", image: { id: "m1", mime_type: "image/jpeg", sha256: "x", caption: "praia" } },
          { from: "5511987654321", id: "w3", timestamp: "1766318400", type: "audio", audio: { id: "m2", mime_type: "audio/ogg; codecs=opus", voice: true } },
          { from: "5511987654321", id: "w4", timestamp: "1766318400", type: "document", document: { id: "m3", mime_type: "application/pdf", filename: "passaporte.pdf" } },
          { from: "5511987654321", id: "w5", timestamp: "1766318400", type: "location", location: { latitude: -23.5, longitude: -46.6, name: "Hotel", address: "Av. Paulista" } },
          { from: "5511987654321", id: "w6", timestamp: "1766318400", type: "contacts", contacts: [{ name: { formatted_name: "João" }, phones: [{ phone: "+55 11 91234-5678", wa_id: "5511912345678" }] }] },
          { from: "5511987654321", id: "w7", timestamp: "1766318400", type: "reaction", reaction: { message_id: "wOUT", emoji: "❤️" } },
          { from: "5511987654321", id: "w8", timestamp: "1766318400", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Sim, vamos" } } },
          { from: "5511987654321", id: "w9", timestamp: "1766318400", type: "text", text: { body: "respondendo" }, context: { from: "PN", id: "wOUT" } },
          { from: "5511987654321", id: "w10", timestamp: "1766318400", type: "unsupported", unsupported: { type: "album", raw_type: "album" }, errors: [{ code: 131051, title: "Message type unknown" }] },
          { from: "5511987654321", id: "w11", timestamp: "1766318400", type: "sticker", sticker: { id: "m4", mime_type: "image/webp", animated: true } },
          { from: "5511987654321", id: "w12", timestamp: "1766318400", type: "button", button: { text: "Agora não", payload: "x" } },
        ],
      }),
    );
    const m = ev.filter((e) => e.kind === "message");
    expect(m).toHaveLength(12);
    const by = Object.fromEntries(m.map((x) => [x.kind === "message" ? x.waMessageId : "", x]));
    expect(by.w1).toMatchObject({ type: "text", body: "Oi", profileName: "Maria", from: "5511987654321" });
    expect(by.w2).toMatchObject({ type: "image", body: "praia", media: { id: "m1", mime: "image/jpeg" } });
    expect(by.w3).toMatchObject({ type: "audio", media: { voice: true } });
    expect(by.w4).toMatchObject({ type: "document", media: { filename: "passaporte.pdf" } });
    expect(by.w5).toMatchObject({ type: "location", body: "Hotel · Av. Paulista", payload: { latitude: -23.5 } });
    expect(by.w6).toMatchObject({ type: "contacts", body: "João" });
    expect(by.w7).toMatchObject({ type: "reaction", reaction: { messageId: "wOUT", emoji: "❤️" } });
    expect(by.w8).toMatchObject({ type: "interactive", body: "Sim, vamos" });
    expect(by.w9).toMatchObject({ replyToWaId: "wOUT" });
    expect(by.w10).toMatchObject({ type: "unsupported", payload: { unsupported: "album", error: { code: 131051 } } });
    expect(by.w11).toMatchObject({ type: "sticker", media: { animated: true } });
    expect(by.w12).toMatchObject({ type: "button", body: "Agora não" });
  });
  it("lê status, modelos e qualidade", () => {
    const ev = parseWebhook(env({ statuses: [{ id: "w", status: "failed", timestamp: "1766318400", recipient_id: "55", errors: [{ code: 131047, title: "Re-engagement message", error_data: { details: "mais de 24h" } }] }] }));
    expect(ev[0]).toMatchObject({ kind: "status", status: "failed", error: { code: "131047", detail: "mais de 24h" } });
    const t = parseWebhook(env({ event: "REJECTED", message_template_id: 12, message_template_name: "x", message_template_language: "pt_BR", reason: "INVALID_FORMAT" }, "message_template_status_update"));
    expect(t[0]).toMatchObject({ kind: "template", event: "REJECTED", reason: "INVALID_FORMAT", metaId: "12" });
    expect(parseWebhook({ object: "page" })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
  });
});

describe("modelos (templates)", () => {
  const positional: WaTemplateComponent[] = [
    { type: "HEADER", format: "TEXT", text: "Pedido {{1}}" },
    { type: "BODY", text: "Olá {{1}}, seu voo para {{2}} sai {{3}}." },
    { type: "FOOTER", text: "Subrinho" },
    { type: "BUTTONS", buttons: [{ type: "URL", text: "Ver", url: "https://x.com/p/{{1}}" }, { type: "QUICK_REPLY", text: "Ok" }] },
  ];
  it("descobre as variáveis", () => {
    expect(placeholders("a {{1}} b {{2}} {{1}}")).toEqual(["1", "2"]);
    expect(templateShape(positional)).toMatchObject({ headerVars: ["1"], bodyVars: ["1", "2", "3"], urlButtons: [0], named: false });
  });
  it("monta o envio com dados do contato", () => {
    const b = buildTemplate(
      { name: "voo", language: "pt_BR", components: positional },
      { header: [{ kind: "text", value: "123" }], body: [{ kind: "field", field: "first_name" }, { kind: "text", value: "Lisboa" }, { kind: "field", field: "custom:data", fallback: "em breve" }], buttons: { "0": { kind: "text", value: "abc" } } },
      { name: "Maria Silva", custom: {} },
    );
    expect(b.template).toEqual({
      name: "voo",
      language: { code: "pt_BR" },
      components: [
        { type: "header", parameters: [{ type: "text", text: "123" }] },
        { type: "body", parameters: [{ type: "text", text: "Maria" }, { type: "text", text: "Lisboa" }, { type: "text", text: "em breve" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "abc" }] },
      ],
    });
    expect(b.preview).toContain("Olá Maria, seu voo para Lisboa sai em breve.");
    expect(b.buttons[0].url).toBe("https://x.com/p/abc");
  });
  it("usa parameter_name nos modelos com variáveis nomeadas", () => {
    const b = buildTemplate({ name: "n", language: "pt_BR", components: [{ type: "BODY", text: "{{nome}} vai a {{destino}}" }] }, { body: [{ kind: "text", value: "Ana" }, { kind: "text", value: "Roma" }] }, {});
    expect((b.template.components as { parameters: unknown[] }[])[0].parameters).toEqual([{ type: "text", text: "Ana", parameter_name: "nome" }, { type: "text", text: "Roma", parameter_name: "destino" }]);
  });
  it("recusa variável vazia e exige a mídia do cabeçalho", () => {
    expect(() => buildTemplate({ name: "n", language: "pt_BR", components: [{ type: "BODY", text: "Oi {{1}}" }] }, { body: [{ kind: "field", field: "email" }] }, {})).toThrow(TemplateParamError);
    expect(() => buildTemplate({ name: "n", language: "pt_BR", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Oi" }] }, {}, {})).toThrow(/cabeçalho/);
  });
  it("prepara modelo novo para a Meta", () => {
    expect(templateName("Promoção de Férias 2027!")).toBe("promocao_de_ferias_2027");
    const c = draftComponents({ name: "x", language: "pt_BR", category: "MARKETING", body: "Olá {{1}}, temos {{2}}.", bodyExamples: ["Maria", "ofertas"], footer: "SAIR para sair", buttons: [{ type: "QUICK_REPLY", text: "Quero" }] });
    expect(c[0]).toMatchObject({ type: "BODY", example: { body_text: [["Maria", "ofertas"]] } });
    expect(() => draftComponents({ name: "x", language: "pt_BR", category: "UTILITY", body: "{{1}} começa com variável" , bodyExamples: ["a"] })).toThrow(/começo ou no fim/);
    expect(() => draftComponents({ name: "x", language: "pt_BR", category: "UTILITY", body: "Oi {{1}} tudo bem" })).toThrow(/exemplo/);
  });
});

describe("áudio gravado no navegador (WebM → OGG/Opus)", () => {
  const webm = readFileSync("tests/fixtures/voice-chrome.webm");
  it("lê os quadros Opus do WebM", () => {
    const r = parseWebmOpus(webm);
    expect(r.packets.length).toBeGreaterThan(40);
    expect(r.codecPrivate?.subarray(0, 8).toString("latin1")).toBe("OpusHead");
  });
  it("gera OGG válido (CRC e duração)", () => {
    const ogg = webmToOgg(webm);
    expect(ogg.subarray(0, 4).toString("latin1")).toBe("OggS");
    // confere o CRC de todas as páginas
    let pos = 0;
    let pages = 0;
    while (pos < ogg.length) {
      expect(ogg.subarray(pos, pos + 4).toString("latin1")).toBe("OggS");
      const segs = ogg[pos + 26];
      let len = 27 + segs;
      for (let i = 0; i < segs; i++) len += ogg[pos + 27 + i];
      const page = Buffer.from(ogg.subarray(pos, pos + len));
      const crc = page.readUInt32LE(22);
      page.writeUInt32LE(0, 22);
      expect(oggCrc(page)).toBe(crc);
      pos += len;
      pages++;
    }
    expect(pages).toBeGreaterThan(40);
    expect(oggDuration(ogg)).toBeGreaterThan(1.1);
    expect(oggDuration(ogg)).toBeLessThan(1.4);
  });
  it("conta amostras pelo TOC do Opus", () => {
    expect(opusPacketSamples(Buffer.from([0xfc]))).toBe(960); // CELT 20 ms, 1 quadro
    expect(opusPacketSamples(Buffer.from([0x19, 0]))).toBe(2880 * 2); // SILK 60 ms, 2 quadros (código 1)
    expect(opusPacketSamples(Buffer.from([0x1b, 0x03]))).toBe(3 * 2880); // código 3: 3 quadros de 60 ms
  });
  it("recusa arquivo sem Opus", () => {
    expect(() => webmToOgg(Buffer.from("isso não é webm"))).toThrow();
  });
});
