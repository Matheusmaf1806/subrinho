/**
 * Tempo real da área do WhatsApp: uma única conexão (EventSource) por aba, dividida entre a caixa
 * de entrada, as ligações e as telas de gestão. Abrir uma por componente esgota o limite de 6
 * conexões por site do HTTP/1.1 com poucas abas abertas.
 *
 * Se o servidor responder com erro (sessão expirada, deploy, 5xx) o navegador desiste da conexão
 * para sempre; aqui isso vira consulta a cada 4 s e uma nova tentativa de tempo real a cada 30 s.
 */

export type FeedItem = { c: string | null; k: string };
type Listener = (items: FeedItem[]) => void;

const listeners = new Set<Listener>();
let es: EventSource | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let since = 0;
let fails = 0;
let onlineBound = false;

function emit(items: FeedItem[]) {
  if (!items.length) return;
  for (const l of [...listeners]) {
    try {
      l(items);
    } catch {
      // um ouvinte com erro não derruba os outros
    }
  }
}

function startPoll() {
  if (poll) return;
  poll = setInterval(async () => {
    try {
      const r = await fetch(`/api/afiliado/whatsapp/stream?poll=1${since ? `&since=${since}` : ""}`, { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { head: number; items: FeedItem[] };
      since = j.head || since;
      emit(j.items);
    } catch {
      // tenta de novo no próximo ciclo
    }
  }, 4000);
}

function stopPoll() {
  if (poll) clearInterval(poll);
  poll = null;
}

function giveUp() {
  es?.close();
  es = null;
  startPoll();
  if (retry) clearTimeout(retry);
  retry = setTimeout(() => {
    retry = null;
    if (listeners.size && !es) connect();
  }, 30_000);
}

function connect() {
  if (typeof EventSource === "undefined") return startPoll();
  if (es) return;
  const cur = new EventSource(`/api/afiliado/whatsapp/stream${since ? `?since=${since}` : ""}`);
  es = cur;
  cur.addEventListener("ready", (e) => {
    fails = 0;
    stopPoll();
    try {
      const head = Number((JSON.parse((e as MessageEvent).data) as { head?: number }).head);
      if (!since && head) since = head;
    } catch {
      // ignora
    }
  });
  cur.addEventListener("change", (e) => {
    const ev = e as MessageEvent;
    since = Number(ev.lastEventId) || since;
    try {
      emit(JSON.parse(ev.data) as FeedItem[]);
    } catch {
      // ignora pacote ruim
    }
  });
  cur.onerror = () => {
    if (es !== cur) return;
    // o servidor fecha a cada ~50 s e o navegador reconecta sozinho; CLOSED quer dizer que ele desistiu
    if (cur.readyState === EventSource.CLOSED || ++fails >= 4) giveUp();
  };
}

function stop() {
  es?.close();
  es = null;
  stopPoll();
  if (retry) clearTimeout(retry);
  retry = null;
  fails = 0;
}

/**
 * Recebe os avisos do servidor. `from` é o ponto de partida (head do bootstrap) quando esta é a
 * primeira assinatura; com a conexão já aberta, vale o ponto em que ela está.
 */
export function subscribeFeed(fn: Listener, from?: number): () => void {
  listeners.add(fn);
  if (!es && !poll && from && (!since || from < since)) since = from;
  if (!onlineBound && typeof window !== "undefined") {
    onlineBound = true;
    window.addEventListener("online", () => {
      if (!listeners.size || es) return;
      if (retry) clearTimeout(retry);
      retry = null;
      connect();
    });
  }
  if (!es && !retry) connect();
  else if (!es) startPoll();
  return () => {
    listeners.delete(fn);
    if (!listeners.size) stop();
  };
}
