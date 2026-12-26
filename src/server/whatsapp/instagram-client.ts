/**
 * Cliente do Direct do Instagram (API de mensagens pela página, com o token da página). Só roda no servidor.
 * WHATSAPP_GRAPH_BASE troca o endereço da Meta, como no cliente do WhatsApp (simulador local).
 */
import { createHmac } from "node:crypto";
import { DEFAULT_GRAPH_VERSION, GraphError, graphBase } from "./graph";
import { igAttachmentType } from "./instagram-rules";

type Json = Record<string, unknown>;

/** Mensagem curta em português para os erros do Direct. */
export function instagramErrorMessage(code: number | null, subcode: number | null, fallback: string | null): string {
  if (code === 10 && (subcode === 2534022 || subcode === 2018278)) return "Fora da janela de 24 horas: no Instagram só dá para responder até 24 h depois da última mensagem do cliente.";
  if (code === 10 && subcode === 2018300) return "Outro app está cuidando desta conversa no Instagram.";
  if (code === 200 && subcode === 2534041) return "A conta desligou o acesso de apps ao Direct. No Instagram, ligue em Configurações › Mensagens › Ferramentas conectadas.";
  if (code === 200 && subcode === 2018028) return "Enquanto a Meta não aprovar o app, ele só manda mensagem para quem tem função no app.";
  if (code === 100 && subcode === 2534013) return "A página não está ligada a uma conta profissional do Instagram.";
  if (code === 100 && subcode === 2534014) return "Contato não encontrado no Instagram.";
  if (code === 100 && subcode === 2534015) return "A Meta recusou o conteúdo da mensagem.";
  if (code === 100 && subcode === 2534029) return "A Meta bloqueou o envio de mensagens por esta conta do Instagram.";
  if (code === 551) return "Esta pessoa não está disponível no Instagram agora.";
  if (code === 613 || code === 4) return "Muitas mensagens em pouco tempo. Tente de novo em instantes.";
  if (code === 190) return "O acesso da página venceu. Em Captação, entre com o Facebook de novo.";
  if (code === 10 || code === 200 || code === 230) return "O app não tem permissão para o Direct desta conta (instagram_manage_messages).";
  return fallback || "Erro na Meta";
}

export class InstagramClient {
  constructor(
    private readonly token: string,
    private readonly secret: string | null,
    private readonly pageId: string,
    private readonly version: string | null = DEFAULT_GRAPH_VERSION,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private url(path: string) {
    const q = this.secret ? `${path.includes("?") ? "&" : "?"}appsecret_proof=${createHmac("sha256", this.secret).update(this.token).digest("hex")}` : "";
    return `${graphBase()}/${this.version || DEFAULT_GRAPH_VERSION}/${path.replace(/^\/+/, "")}${q}`;
  }

  private async request<T = Json>(method: "GET" | "POST", path: string, body?: Json | FormData, timeoutMs = 20_000): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    let res: Response;
    try {
      res = await this.fetcher(this.url(path), { method, headers, body: payload, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    } catch (e) {
      throw new GraphError(`Sem resposta da Meta: ${e instanceof Error ? e.message : String(e)}`, 0, null);
    }
    const text = await res.text();
    let data: Json = {};
    try {
      // ids grandes sem aspas perderiam os últimos dígitos
      data = text ? (JSON.parse(text.replace(/("(?:id|recipient_id|attachment_id)"\s*:\s*)(\d+)/g, '$1"$2"')) as Json) : {};
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    if (!res.ok || data.error) {
      const err = (data.error ?? {}) as { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string; error_user_msg?: string };
      const code = typeof err.code === "number" ? err.code : null;
      const sub = err.error_subcode ?? null;
      throw new GraphError(instagramErrorMessage(code, sub, err.error_user_msg || err.message || `HTTP ${res.status}`), res.status, code, sub, err.message ?? null, err.fbtrace_id ?? null);
    }
    return data as T;
  }

  private async send(recipient: string, message: Json): Promise<string> {
    const r = await this.request<{ message_id?: string }>("POST", `${this.pageId}/messages`, { recipient: { id: recipient }, messaging_type: "RESPONSE", message });
    if (!r.message_id) throw new GraphError("A Meta não devolveu o identificador da mensagem", 200, null);
    return r.message_id;
  }

  /** Texto. Devolve o id da mensagem (mid). */
  sendText(recipient: string, text: string): Promise<string> {
    return this.send(recipient, { text });
  }

  /** Sobe o arquivo para a Meta e devolve o attachment_id (vale para mandar a quem quiser). */
  async uploadAttachment(data: Buffer, mime: string, filename: string, type: string): Promise<string> {
    const fd = new FormData();
    fd.set("platform", "instagram");
    fd.set("message", JSON.stringify({ attachment: { type: igAttachmentType(type), payload: { is_reusable: true } } }));
    // a Meta recusa nome de arquivo com acento
    const safe = filename.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/[^\w.\- ]+/g, "_").trim() || "arquivo";
    fd.set("filedata", new Blob([new Uint8Array(data)], { type: mime }), safe);
    const r = await this.request<{ attachment_id?: string }>("POST", `${this.pageId}/message_attachments`, fd, 120_000);
    if (!r.attachment_id) throw new GraphError("A Meta não devolveu o identificador do anexo", 200, null);
    return r.attachment_id;
  }

  sendAttachment(recipient: string, type: string, attachmentId: string): Promise<string> {
    return this.send(recipient, { attachment: { type: igAttachmentType(type), payload: { attachment_id: attachmentId } } });
  }

  /** Reação do atendente (o Direct só tem o coração). Vazio tira a reação. */
  async react(recipient: string, messageId: string, on: boolean): Promise<void> {
    await this.request("POST", `${this.pageId}/messages`, { recipient: { id: recipient }, sender_action: on ? "react" : "unreact", payload: { message_id: messageId, ...(on ? { reaction: "love" } : {}) } });
  }

  /** Nome e @ de quem escreveu (só depois que a pessoa mandou mensagem para a conta). */
  async profile(igsid: string): Promise<{ name: string | null; username: string | null }> {
    const r = await this.request<{ name?: string; username?: string }>("GET", `${igsid}?fields=name,username`);
    return { name: r.name?.trim() || null, username: r.username?.trim() || null };
  }

  /** Baixa o anexo recebido (o endereço da Meta já vem assinado e vence em alguns dias). */
  async download(url: string, maxBytes: number): Promise<{ data: Buffer; mime: string | null }> {
    let res: Response;
    try {
      res = await this.fetcher(url, { signal: AbortSignal.timeout(120_000), cache: "no-store" });
    } catch (e) {
      throw new GraphError(`Falha ao baixar o anexo: ${e instanceof Error ? e.message : String(e)}`, 0, null);
    }
    if (!res.ok) throw new GraphError(`Falha ao baixar o anexo (HTTP ${res.status})`, res.status, null);
    const len = Number(res.headers.get("content-length") || 0);
    if (len && len > maxBytes) throw new GraphError("Arquivo grande demais para guardar", 413, null);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new GraphError("Arquivo grande demais para guardar", 413, null);
    return { data: buf, mime: res.headers.get("content-type") };
  }
}
