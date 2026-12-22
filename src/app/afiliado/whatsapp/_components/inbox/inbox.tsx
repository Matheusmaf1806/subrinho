"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bootstrap, ConversationDetail, ConversationRow, Counts, MessageRow } from "@/lib/whatsapp-types";
import { subscribeFeed, type FeedItem } from "../feed";
import { usePwa } from "../pwa";
import { cx } from "../styles";
import { useToast } from "../ui";
import { api, convAction, convUrl } from "./api";
import { ChatEmpty, ChatPane, type ChatHandle } from "./chat";
import { ContactPanel } from "./contact-panel";
import { NewConversationDialog } from "./dialogs";
import { ConversationList, DEFAULT_FILTERS, type Filters } from "./list";
import { CommandPalette, ShortcutsHelp } from "./palette";
import { ding, isTyping, plainText, sortMessages } from "./util";

const FILTER_KEY = "wa-filters";

export function Inbox({ initial }: { initial: Bootstrap }) {
  const toast = useToast();
  const [boot, setBoot] = useState(initial);
  const [filters, setFiltersState] = useState<Filters>(() => ({ ...DEFAULT_FILTERS, view: initial.me.isAdmin ? "all" : "mine" }));
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  /** conversas marcadas para ação em massa */
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const [newOpen, setNewOpen] = useState(false);
  const [newInit, setNewInit] = useState<{ phone: string; name: string; accountId?: string } | null>(null);
  const [wide, setWide] = useState(false);
  const chatRef = useRef<ChatHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listReq = useRef(0);
  const detailReq = useRef(0);
  const selectedRef = useRef<string | null>(null);
  const rowsRef = useRef<ConversationRow[]>([]);
  const filtersRef = useRef(filters);
  const pendingJump = useRef<string | null>(null);
  const detailConv = useRef<string | null>(null);
  const { push } = usePwa();
  /** Com push ligado neste aparelho, quem avisa é o service worker (mesma etiqueta wa-<conversa>). */
  const pushOnRef = useRef(false);
  selectedRef.current = selectedId;
  rowsRef.current = rows;
  filtersRef.current = filters;
  pushOnRef.current = push === "on";

  // ───── preferências salvas ─────
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null") as Partial<Filters> | null;
      // a aba (Abertas, Adiadas, Encerradas) não fica salva: toda visita começa em Abertas
      if (saved) setFiltersState((f) => ({ ...f, ...saved, status: "OPEN", q: "" }));
    } catch {
      // ignora
    }
    // ao lado do menu do painel sobra menos espaço: o painel do contato só fica fixo com tela bem larga
    const docked = !!document.getElementById("wa-root")?.hasAttribute("data-docked");
    const mq = matchMedia(docked ? "(min-width: 1604px)" : "(min-width: 1280px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const pref = localStorage.getItem("wa-panel");
    // sem espaço o painel vira sobreposição: começa fechado (abre pelo nome do contato ou pela tecla I)
    setPanelOpen(mq.matches && (pref ? pref === "1" : true));
    const sp = new URL(location.href).searchParams;
    const fromUrl = sp.get("c");
    if (fromUrl) setSelectedId(fromUrl);
    // vindo de Contatos ("Conversar"): abre a conversa nova com o número já preenchido
    const novo = sp.get("novo");
    if (novo) {
      setNewInit({ phone: novo, name: sp.get("nome") ?? "" });
      setNewOpen(true);
      history.replaceState(null, "", location.pathname);
    }
    return () => mq.removeEventListener("change", sync);
  }, []);

  const setFilters = useCallback((patch: Partial<Filters>) => {
    setPicked((p) => (p.size ? new Set() : p));
    setFiltersState((f) => {
      const next = { ...f, ...patch };
      const { q: _q, status: _s, ...persist } = next;
      void _q;
      void _s;
      localStorage.setItem(FILTER_KEY, JSON.stringify(persist));
      return next;
    });
  }, []);

  // ───── lista ─────
  const listQuery = (f: Filters, offset: number) => {
    // a busca procura em todas as conversas (abertas, adiadas e encerradas)
    const p = new URLSearchParams({ view: f.view, status: f.q.trim() ? "ALL" : f.status, sort: f.sort, offset: String(offset), counts: offset ? "0" : "1" });
    if (f.q.trim()) p.set("q", f.q.trim());
    if (f.accountId) p.set("account", f.accountId);
    if (f.tagId) p.set("tag", f.tagId);
    if (f.stageId) p.set("stage", f.stageId);
    if (f.unreplied) p.set("unreplied", "1");
    return `/api/afiliado/whatsapp/conversations?${p}`;
  };

  const loadList = useCallback(async (opts: { quiet?: boolean } = {}) => {
    const id = ++listReq.current;
    if (!opts.quiet) setLoadingList(true);
    try {
      const f = filtersRef.current;
      const keep = Math.max(40, rowsRef.current.length);
      const r = await api<{ rows: ConversationRow[]; hasMore: boolean; counts?: Counts }>(listQuery(f, 0));
      // atualização silenciosa: mantém as páginas já carregadas
      let list = r.rows;
      let more = r.hasMore;
      // busca as páginas seguintes até cobrir o que já estava na tela (sem isso a lista encolhe e pula)
      for (let page = 0; opts.quiet && more && list.length < keep && page < 10; page++) {
        const extra = await api<{ rows: ConversationRow[]; hasMore: boolean }>(listQuery(f, list.length));
        if (id !== listReq.current) return;
        const fresh = extra.rows.filter((x) => !list.some((y) => y.id === x.id));
        list = [...list, ...fresh];
        more = extra.hasMore && fresh.length > 0;
      }
      if (id !== listReq.current) return;
      notifyNew(rowsRef.current, list);
      setRows(list);
      setHasMore(more);
      if (r.counts) setCounts(r.counts);
    } catch (e) {
      if (id === listReq.current && !opts.quiet) toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível carregar as conversas" });
    } finally {
      if (id === listReq.current) setLoadingList(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingList) return;
    const f = filtersRef.current;
    setLoadingList(true);
    try {
      const r = await api<{ rows: ConversationRow[]; hasMore: boolean }>(listQuery(f, rowsRef.current.length));
      // filtro mudou enquanto carregava: essa página é de outra lista
      if (filtersRef.current !== f) return;
      setRows((cur) => [...cur, ...r.rows.filter((x) => !cur.some((y) => y.id === x.id))]);
      setHasMore(r.hasMore);
    } catch {
      // tenta de novo ao rolar
    } finally {
      if (filtersRef.current === f) setLoadingList(false);
    }
  }, [loadingList]);

  useEffect(() => {
    void loadList();
  }, [filters.view, filters.status, filters.q, filters.accountId, filters.tagId, filters.stageId, filters.unreplied, filters.sort, loadList]);

  // ───── aviso de mensagem nova ─────
  const notifyNew = (before: ConversationRow[], after: ConversationRow[]) => {
    if (!before.length) return;
    const prevAt = new Map(before.map((r) => [r.id, r.lastMessageAt ?? ""]));
    const fresh = after.filter((r) => r.lastMessageDirection === "IN" && r.unreadCount > 0 && (r.lastMessageAt ?? "") > (prevAt.get(r.id) ?? ""));
    const relevant = fresh.filter((r) => r.id !== selectedRef.current || document.hidden);
    if (!relevant.length) return;
    if (localStorage.getItem("wa-sound") !== "0") ding();
    if (document.hidden && !pushOnRef.current && "Notification" in window && Notification.permission === "granted") {
      const r = relevant[0];
      try {
        // mesma etiqueta do push do servidor (wa-<conversa>): um aviso substitui o outro
        const n = new Notification(r.contact.name, { body: plainText(r.lastMessagePreview ?? "") || "Nova mensagem", tag: `wa-${r.id}`, silent: true });
        n.onclick = () => {
          window.focus();
          select(r.id);
          n.close();
        };
      } catch {
        // alguns navegadores só notificam por service worker
      }
    }
  };

  // título da aba com não lidas
  useEffect(() => {
    const unread = rows.reduce((a, r) => a + (r.unreadCount > 0 ? 1 : 0), 0);
    document.title = unread ? `(${unread}) WhatsApp · ${boot.agency.name}` : `WhatsApp · ${boot.agency.name}`;
    // número no ícone do app instalado
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (unread) void nav.setAppBadge?.(unread).catch(() => undefined);
    else void nav.clearAppBadge?.().catch(() => undefined);
  }, [rows, boot.agency.name]);

  // ───── conversa aberta ─────
  const loadDetail = useCallback(
    async (id: string, opts: { quiet?: boolean } = {}) => {
      const req = ++detailReq.current;
      if (!opts.quiet) setLoadingDetail(true);
      try {
        const read = !document.hidden ? "1" : "0";
        const d = await api<ConversationDetail>(`${convUrl(id)}?read=${read}`);
        if (req !== detailReq.current || selectedRef.current !== id) return;
        const same = detailConv.current === id;
        detailConv.current = id;
        setDetail(d);
        setMessages((cur) => {
          // mantém as antigas já carregadas e troca a página mais recente pela versão nova
          const map = new Map((same ? cur : []).filter((m) => !m.id.startsWith("tmp-")).map((m) => [m.id, m]));
          for (const m of d.messages) map.set(m.id, m);
          return sortMessages([...map.values()]);
        });
        setHasOlder((h) => (opts.quiet ? h : d.hasMore));
        if (read === "1") setRows((cur) => cur.map((r) => (r.id === id && r.unreadCount ? { ...r, unreadCount: 0 } : r)));
      } catch (e) {
        if (req !== detailReq.current) return;
        if (e instanceof Error && "status" in e && (e as { status: number }).status === 404) {
          toast({ tone: "error", text: "Conversa não encontrada ou sem acesso" });
          select(null);
        } else if (!opts.quiet) toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível abrir a conversa" });
      } finally {
        if (req === detailReq.current) setLoadingDetail(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toast],
  );
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setMessages([]);
      detailConv.current = null;
      return;
    }
    if (detailConv.current !== selectedId) {
      detailConv.current = null;
      setMessages([]);
      setDetail((d) => (d?.conversation.id === selectedId ? d : null));
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // pula para a mensagem buscada (carrega mais antigas se precisar)
  useEffect(() => {
    const target = pendingJump.current;
    if (!target || !detail || detail.conversation.id !== selectedId) return;
    const t = setTimeout(() => {
      if (chatRef.current?.jumpTo(target)) pendingJump.current = null;
      else if (hasOlder && !loadingOlder) void loadOlder();
      else pendingJump.current = null;
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, detail, selectedId]);

  const loadOlder = useCallback(async () => {
    const id = selectedRef.current;
    const first = messages.find((m) => !m.id.startsWith("tmp-"));
    if (!id || !first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = await api<{ rows: MessageRow[]; hasMore: boolean }>(`${convUrl(id)}/messages?before=${encodeURIComponent(first.id)}`);
      if (selectedRef.current !== id) return;
      setMessages((cur) => {
        const map = new Map(cur.map((m) => [m.id, m]));
        for (const m of r.rows) map.set(m.id, m);
        return sortMessages([...map.values()]);
      });
      setHasOlder(r.hasMore);
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível carregar" });
    } finally {
      setLoadingOlder(false);
    }
  }, [messages, loadingOlder, toast]);

  const refreshDetail = useCallback(() => {
    if (selectedRef.current) void loadDetail(selectedRef.current, { quiet: true });
    void loadList({ quiet: true });
  }, [loadDetail, loadList]);

  // ───── seleção e URL ─────
  const select = useCallback((id: string | null, opts: { push?: boolean } = {}) => {
    setSelectedId(id);
    const url = new URL(location.href);
    if (id) url.searchParams.set("c", id);
    else url.searchParams.delete("c");
    const narrow = !matchMedia("(min-width: 768px)").matches;
    if ((opts.push ?? true) && narrow && id && !selectedRef.current) history.pushState({ wa: id }, "", url);
    else history.replaceState(history.state, "", url);
  }, []);

  useEffect(() => {
    const pop = () => setSelectedId(new URL(location.href).searchParams.get("c"));
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  const back = useCallback(() => {
    if (history.state?.wa) history.back();
    else select(null);
  }, [select]);

  const openConversation = useCallback(
    (id: string, messageId?: string) => {
      pendingJump.current = messageId ?? null;
      if (id === selectedRef.current) {
        if (messageId) chatRef.current?.jumpTo(messageId);
        return;
      }
      select(id);
    },
    [select],
  );

  const step = useCallback(
    (dir: 1 | -1) => {
      const list = rowsRef.current;
      if (!list.length) return;
      const i = list.findIndex((r) => r.id === selectedRef.current);
      const next = list[Math.max(0, Math.min(list.length - 1, i < 0 ? 0 : i + dir))];
      if (next && next.id !== selectedRef.current) {
        select(next.id, { push: false });
        document.querySelector(`[data-conv="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
      }
    },
    [select],
  );

  /** Depois de encerrar ou adiar, abre a próxima da lista (fluxo de "zerar a caixa"). */
  const afterClose = useCallback(() => {
    const list = rowsRef.current;
    const i = list.findIndex((r) => r.id === selectedRef.current);
    const next = list[i + 1] ?? list[i - 1];
    if (filtersRef.current.status === "OPEN" && next) select(next.id, { push: false });
    void loadList({ quiet: true });
  }, [select, loadList]);

  // ───── tempo real ─────
  const timers = useRef<{ list?: ReturnType<typeof setTimeout>; detail?: ReturnType<typeof setTimeout>; boot?: ReturnType<typeof setTimeout> }>({});
  const handleFeed = useCallback(
    (items: FeedItem[]) => {
      if (!items.length) return;
      const t = timers.current;
      if (items.some((i) => i.k === "account")) {
        clearTimeout(t.boot);
        t.boot = setTimeout(() => {
          api<Bootstrap>("/api/afiliado/whatsapp/bootstrap")
            .then(setBoot)
            .catch(() => null);
        }, 400);
      }
      const sel = selectedRef.current;
      if (sel && items.some((i) => i.c === sel)) {
        clearTimeout(t.detail);
        t.detail = setTimeout(() => sel === selectedRef.current && loadDetail(sel, { quiet: true }), 150);
      }
      if (items.some((i) => i.k !== "account" && i.k !== "broadcast")) {
        clearTimeout(t.list);
        t.list = setTimeout(() => loadList({ quiet: true }), 350);
      }
    },
    [loadDetail, loadList],
  );

  useEffect(() => {
    // conexão única da aba (ver ../feed.ts): reconecta sozinha e cai para consulta periódica se precisar
    const off = subscribeFeed(handleFeed, initial.head);
    // ao voltar para a aba, sincroniza na hora
    const vis = () => {
      if (!document.hidden) {
        void loadList({ quiet: true });
        if (selectedRef.current) void loadDetail(selectedRef.current, { quiet: true });
      }
    };
    document.addEventListener("visibilitychange", vis);
    const online = () => vis();
    window.addEventListener("online", online);
    // clique numa notificação do service worker com a caixa já aberta: abre a conversa sem recarregar
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) select(id);
    };
    window.addEventListener("wa:open", open);
    return () => {
      off();
      window.removeEventListener("wa:open", open);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("online", online);
    };
  }, [initial.head, handleFeed, loadList, loadDetail, select]);

  // ───── atalhos ─────
  useEffect(() => {
    const help = () => setHelp(true);
    window.addEventListener("wa:help", help);
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      // janela aberta (diálogo ou foto ampliada): atalhos da caixa ficam parados
      const modal = document.querySelector("dialog[open], [data-wa-modal]");
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const paletteOpen = !!document.querySelector("dialog[open] [data-wa-palette]");
        setPalette(paletteOpen ? false : !modal);
        return;
      }
      if (modal) return;
      if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        // no <select> Alt+↓ abre a lista de opções
        if ((e.target as HTMLElement | null)?.tagName === "SELECT") return;
        e.preventDefault();
        step(e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (isTyping(e.target) || mod || e.altKey) return;
      const k = e.key;
      const chat = chatRef.current;
      const sel = selectedRef.current;
      switch (k) {
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case "?":
          e.preventDefault();
          setHelp(true);
          break;
        case "j":
        case "J":
          step(1);
          break;
        case "x":
        case "X":
          // marca a conversa aberta para ação em massa
          if (sel) {
            const next = new Set(pickedRef.current);
            if (next.has(sel)) next.delete(sel);
            else next.add(sel);
            setPicked(next);
          }
          break;
        case "k":
        case "K":
          step(-1);
          break;
        case "r":
        case "R":
          if (chat) {
            e.preventDefault();
            chat.composer()?.focus("reply");
          }
          break;
        case "n":
        case "N":
          if (chat) {
            e.preventDefault();
            chat.composer()?.focus("note");
          }
          break;
        case "e":
        case "E":
          if (chat) chat.openClose();
          break;
        case "s":
        case "S":
          if (chat) chat.openSnooze();
          break;
        case "t":
        case "T":
          if (chat) chat.openTemplate();
          break;
        case "i":
        case "I":
          if (sel) togglePanel();
          break;
        case "a":
        case "A":
          if (sel)
            convAction(sel, { action: "assign", userId: boot.me.id })
              .then(() => {
                toast({ tone: "ok", text: "Conversa com você" });
                refreshDetail();
              })
              .catch((err) => toast({ tone: "error", text: err instanceof Error ? err.message : "Não foi possível" }));
          break;
        case "o":
        case "O":
          if (sel && detail?.conversation.status !== "OPEN")
            convAction(sel, { action: "reopen" })
              .then(() => {
                toast({ tone: "ok", text: "Conversa reaberta" });
                refreshDetail();
              })
              .catch(() => null);
          break;
        case "Escape":
          if (pickedRef.current.size) setPicked(new Set());
          else if (panelOpen && !wide) setPanelOpen(false);
          else if (sel && !matchMedia("(min-width: 768px)").matches) back();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wa:help", help);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, boot.me.id, detail?.conversation.status, panelOpen, wide, back, refreshDetail]);

  function togglePanel() {
    setPanelOpen((v) => {
      if (wide) localStorage.setItem("wa-panel", v ? "0" : "1");
      return !v;
    });
  }

  // pede permissão de notificação na primeira interação (não na carga da página)
  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    const ask = () => {
      Notification.requestPermission().catch(() => null);
      window.removeEventListener("pointerdown", ask);
    };
    window.addEventListener("pointerdown", ask, { once: true });
    return () => window.removeEventListener("pointerdown", ask);
  }, []);

  const showDetail = detail && detail.conversation.id === selectedId;
  const detailAccount = detail?.conversation.accountId;
  /** Cartão de contato recebido: abre "Nova conversa" já com o número (o servidor reaproveita a conversa se existir). */
  const startChat = useCallback(
    (phone: string, name: string) => {
      setNewInit({ phone, name, accountId: detailAccount });
      setNewOpen(true);
    },
    [detailAccount],
  );
  const panelAsOverlay = !wide;

  const chat = useMemo(() => {
    if (!selectedId) return <ChatEmpty hasAccounts={boot.accounts.length > 0} isAdmin={boot.me.isAdmin} onNew={() => setNewOpen(true)} />;
    if (!showDetail)
      return (
        <div className="wa-chat-bg flex h-full items-center justify-center">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-wa-line border-t-wa-accent" aria-label="Carregando conversa" />
        </div>
      );
    return (
      <ChatPane
        ref={chatRef}
        boot={boot}
        detail={detail}
        messages={messages}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={loadOlder}
        onRefresh={refreshDetail}
        onBack={back}
        panelOpen={panelOpen}
        onTogglePanel={togglePanel}
        onAfterClose={afterClose}
        onStartChat={startChat}
      />
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, showDetail, boot, detail, messages, hasOlder, loadingOlder, loadOlder, refreshDetail, back, panelOpen, afterClose, startChat]);

  return (
    <div className="flex h-full min-h-0">
      <aside className={cx("min-h-0 w-full shrink-0 border-r border-wa-line md:block md:w-[320px] wa-lg:w-[360px]", selectedId ? "hidden" : "block")}>
        <ConversationList
          boot={boot}
          rows={rows}
          counts={counts}
          hasMore={hasMore}
          loading={loadingList}
          filters={filters}
          setFilters={setFilters}
          selectedId={selectedId}
          onSelect={(id) => select(id)}
          onLoadMore={loadMore}
          onNew={() => setNewOpen(true)}
          searchRef={searchRef}
          picked={picked}
          setPicked={setPicked}
          onBulkDone={() => {
            void loadList({ quiet: true });
            if (selectedRef.current) refreshDetail();
          }}
        />
      </aside>
      <section className={cx("min-h-0 min-w-0 flex-1", selectedId ? "block" : "hidden md:block")} aria-busy={loadingDetail}>
        {chat}
      </section>
      {showDetail && panelOpen && (
        <>
          {panelAsOverlay && <button type="button" aria-label="Fechar painel do contato" className="fixed inset-0 z-40 bg-black/30" onClick={() => setPanelOpen(false)} />}
          <aside className={cx("min-h-0 shrink-0 border-l border-wa-line", panelAsOverlay ? "wa-pop wa-shadow fixed inset-y-0 right-0 z-50 w-[min(92vw,360px)]" : "w-[340px]")}>
            <ContactPanel boot={boot} detail={detail} onChanged={refreshDetail} onClose={() => (panelAsOverlay ? setPanelOpen(false) : togglePanel())} onOpenConversation={(id) => openConversation(id)} />
          </aside>
        </>
      )}

      <CommandPalette open={palette} onClose={() => setPalette(false)} onOpenConversation={openConversation} onNew={() => setNewOpen(true)} onHelp={() => setHelp(true)} isAdmin={boot.me.isAdmin} />
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
      <NewConversationDialog
        open={newOpen}
        initial={newInit}
        onClose={() => {
          setNewOpen(false);
          setNewInit(null);
        }}
        boot={boot}
        onCreated={(id) => (openConversation(id), loadList({ quiet: true }))}
      />
    </div>
  );
}
