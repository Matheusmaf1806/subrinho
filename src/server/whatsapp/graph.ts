/**
 * Cliente da WhatsApp Business Cloud API (Graph API da Meta). Só roda no servidor: o token nunca sai daqui.
 *
 * WHATSAPP_GRAPH_BASE troca o endereço da Meta (ex.: http://localhost:4010 no simulador local).
 */

export const DEFAULT_GRAPH_VERSION = "v26.0";

export function graphBase(): string {
  return (process.env.WHATSAPP_GRAPH_BASE || "https://graph.facebook.com").replace(/\/+$/, "");
}

export type GraphCreds = { token: string; version?: string | null; phoneNumberId: string; wabaId: string };

/** Erro da Graph API com o código da Meta (ver developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes). */
export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly subcode: number | null = null,
    readonly details: string | null = null,
    readonly fbtraceId: string | null = null,
  ) {
    super(message);
    this.name = "GraphError";
  }
  /** Vale tentar de novo mais tarde (limite de taxa, instabilidade da Meta, rede). */
  get retryable(): boolean {
    if (this.status === 0 || this.status >= 500) return true;
    return [4, 80007, 130429, 131016, 131048, 131056, 133016].includes(this.code ?? -1);
  }
  /** Fora da janela de 24 h: só modelo aprovado. */
  get outsideWindow(): boolean {
    return this.code === 131047 || this.code === 470;
  }
  get tokenInvalid(): boolean {
    return this.code === 190 || this.status === 401;
  }
}

/** Mensagem curta em português para os códigos mais comuns da Meta. */
export function friendlyGraphError(code: number | string | null | undefined, fallback?: string | null): string {
  const c = Number(code);
  const map: Record<number, string> = {
    0: "Falha de autenticação na Meta. Confira o token.",
    4: "Muitas chamadas para a Meta. Tentando de novo em instantes.",
    10: "O token não tem permissão para este número (whatsapp_business_messaging).",
    100: "Parâmetro inválido enviado para a Meta.",
    190: "Token da Meta expirado ou inválido. Gere um novo token de usuário do sistema.",
    368: "A Meta bloqueou temporariamente este número por violação de política.",
    470: "Fora da janela de 24 horas: envie um modelo aprovado.",
    131000: "Erro desconhecido na Meta. Tente de novo.",
    138000: "As chamadas não estão ligadas neste número.",
    138001: "O cliente não pode receber ligações pelo WhatsApp agora.",
    138002: "Limite de ligações atingido para este cliente. Tente mais tarde.",
    138003: "Já existe uma ligação em andamento com este cliente.",
    138005: "Limite de pedidos de permissão atingido (1 por dia, 2 por semana).",
    138006: "O cliente ainda não autorizou ligações. Peça a permissão primeiro.",
    138007: "A ligação não foi conectada a tempo.",
    131005: "Acesso negado pela Meta para esta ação.",
    131008: "Falta um parâmetro obrigatório.",
    131009: "Valor de parâmetro inválido.",
    131016: "Serviço da Meta indisponível no momento.",
    131021: "Remetente e destinatário são o mesmo número.",
    131026: "Não foi possível entregar: o número pode não ter WhatsApp ou não aceitou os termos atuais.",
    131031: "Conta da empresa bloqueada pela Meta.",
    131042: "Problema de pagamento na conta do WhatsApp Business.",
    131045: "Número não registrado na Cloud API.",
    131047: "Fora da janela de 24 horas: envie um modelo aprovado.",
    131048: "Limite de envio por spam atingido. Reduza o volume.",
    131049: "A Meta segurou esta mensagem de marketing para preservar a experiência do cliente. Tente outro dia.",
    131050: "O cliente pediu para não receber mensagens de marketing.",
    131051: "Tipo de mensagem não suportado.",
    131052: "Não foi possível baixar a mídia do cliente.",
    131053: "Não foi possível enviar a mídia (formato ou tamanho não aceito).",
    131056: "Muitas mensagens para o mesmo contato em pouco tempo.",
    132000: "Número de variáveis diferente do que o modelo pede.",
    132001: "Modelo não existe ou não foi aprovado neste idioma.",
    132005: "Texto do modelo ficou longo demais com as variáveis.",
    132007: "O conteúdo viola a política de modelos.",
    132012: "Formato de variável inválido para o modelo.",
    132015: "Modelo pausado pela Meta por baixa qualidade.",
    132016: "Modelo desativado pela Meta.",
    133010: "Número não registrado na Cloud API.",
    135000: "Erro genérico do usuário na Meta.",
  };
  return map[c] ?? fallback ?? "Erro na Meta";
}

type Json = Record<string, unknown>;

export class GraphClient {
  constructor(
    private readonly creds: GraphCreds,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private url(path: string) {
    return `${graphBase()}/${this.creds.version || DEFAULT_GRAPH_VERSION}/${path.replace(/^\/+/, "")}`;
  }

  private async request<T = Json>(method: string, path: string, body?: Json | FormData, timeoutMs = 20_000): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.creds.token}` };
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
      data = text ? (JSON.parse(text) as Json) : {};
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    if (!res.ok || data.error) {
      const err = (data.error ?? {}) as { message?: string; code?: number; error_subcode?: number; error_data?: { details?: string }; fbtrace_id?: string; error_user_msg?: string };
      const code = typeof err.code === "number" ? err.code : null;
      throw new GraphError(
        friendlyGraphError(code, err.error_user_msg || err.message || `HTTP ${res.status}`),
        res.status,
        code,
        err.error_subcode ?? null,
        err.error_data?.details ?? err.message ?? null,
        err.fbtrace_id ?? null,
      );
    }
    return data as T;
  }

  /** Envia mensagem. Devolve o wamid. */
  async sendMessage(to: string, message: Json): Promise<string> {
    const r = await this.request<{ messages?: { id: string }[] }>("POST", `${this.creds.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      ...message,
    });
    const id = r.messages?.[0]?.id;
    if (!id) throw new GraphError("A Meta não devolveu o identificador da mensagem", 200, null);
    return id;
  }

  /** Marca como lida (os dois ✓ azuis no celular do cliente) e, opcional, mostra "digitando…". */
  async markRead(waMessageId: string, typing = false): Promise<void> {
    await this.request("POST", `${this.creds.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      status: "read",
      message_id: waMessageId,
      ...(typing ? { typing_indicator: { type: "text" } } : {}),
    });
  }

  /** Chamadas de voz (Calling API): pre_accept, accept, reject, terminate e connect (ligar para o cliente). */
  async callAction(body: Json): Promise<{ calls?: { id: string }[]; success?: boolean }> {
    return this.request("POST", `${this.creds.phoneNumberId}/calls`, { messaging_product: "whatsapp", ...body });
  }

  /** Configurações do número (ex.: ligar as chamadas). */
  async updateSettings(body: Json): Promise<{ success?: boolean }> {
    return this.request("POST", `${this.creds.phoneNumberId}/settings`, body);
  }

  /** Coexistência: pede à Meta os contatos ou o histórico do app do WhatsApp Business (uma vez, até 24 h depois de conectar). */
  async requestAppData(syncType: "smb_app_state_sync" | "history"): Promise<{ request_id?: string }> {
    return this.request("POST", `${this.creds.phoneNumberId}/smb_app_data`, { messaging_product: "whatsapp", sync_type: syncType });
  }

  async uploadMedia(data: Buffer, mime: string, filename: string): Promise<string> {
    const fd = new FormData();
    fd.set("messaging_product", "whatsapp");
    fd.set("type", mime);
    fd.set("file", new Blob([new Uint8Array(data)], { type: mime }), filename);
    const r = await this.request<{ id?: string }>("POST", `${this.creds.phoneNumberId}/media`, fd, 120_000);
    if (!r.id) throw new GraphError("A Meta não devolveu o identificador da mídia", 200, null);
    return r.id;
  }

  async mediaInfo(mediaId: string): Promise<{ url: string; mime_type: string; sha256?: string; file_size?: number }> {
    return this.request("GET", `${mediaId}?phone_number_id=${encodeURIComponent(this.creds.phoneNumberId)}`);
  }

  /** Baixa o arquivo da URL temporária da Meta (exige o mesmo token). */
  async download(url: string, maxBytes: number): Promise<Buffer> {
    let res: Response;
    try {
      res = await this.fetcher(url, { headers: { Authorization: `Bearer ${this.creds.token}` }, signal: AbortSignal.timeout(120_000), cache: "no-store" });
    } catch (e) {
      throw new GraphError(`Falha ao baixar mídia: ${e instanceof Error ? e.message : String(e)}`, 0, null);
    }
    if (!res.ok) throw new GraphError(`Falha ao baixar mídia (HTTP ${res.status})`, res.status, null);
    const len = Number(res.headers.get("content-length") || 0);
    if (len && len > maxBytes) throw new GraphError("Arquivo grande demais para guardar", 413, null);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new GraphError("Arquivo grande demais para guardar", 413, null);
    return buf;
  }

  async phoneNumber(): Promise<{ id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string; messaging_limit_tier?: string; name_status?: string; code_verification_status?: string; throughput?: { level?: string } }> {
    return this.request("GET", `${this.creds.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,messaging_limit_tier,name_status,code_verification_status,throughput`);
  }

  /** Inscreve o app no WABA (sem isso o webhook não recebe as mensagens). */
  async subscribeApp(): Promise<void> {
    await this.request("POST", `${this.creds.wabaId}/subscribed_apps`);
  }

  async listTemplates(): Promise<{ id: string; name: string; language: string; status: string; category: string; components: unknown[]; rejected_reason?: string }[]> {
    const out: { id: string; name: string; language: string; status: string; category: string; components: unknown[]; rejected_reason?: string }[] = [];
    let path: string | null = `${this.creds.wabaId}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=100`;
    for (let page = 0; path && page < 20; page++) {
      const r: { data?: typeof out; paging?: { next?: string; cursors?: { after?: string } } } = await this.request("GET", path);
      out.push(...(r.data ?? []));
      const after = r.paging?.next ? r.paging.cursors?.after : null;
      path = after ? `${this.creds.wabaId}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=100&after=${encodeURIComponent(after)}` : null;
    }
    return out;
  }

  async createTemplate(t: { name: string; language: string; category: string; components: unknown[] }): Promise<{ id: string; status: string; category?: string }> {
    return this.request("POST", `${this.creds.wabaId}/message_templates`, { ...t, allow_category_change: true });
  }

  async deleteTemplate(name: string, metaId?: string | null): Promise<void> {
    const q = `name=${encodeURIComponent(name)}${metaId ? `&hsm_id=${encodeURIComponent(metaId)}` : ""}`;
    await this.request("DELETE", `${this.creds.wabaId}/message_templates?${q}`);
  }
}
