"use client";

import { forwardRef, Fragment, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { AlarmClock, ArrowDown, ArrowLeft, Bot, CheckCircle2, Clock, LayoutTemplate, Loader2, PanelRight, Paperclip, Phone, PhoneForwarded, RotateCcw, UserPlus, UserRound, UserX } from "lucide-react";
import type { Bootstrap, ConversationDetail, MessageRow } from "@/lib/whatsapp-types";
import { useCalls } from "../calls";
import { badge, btn, cx, iconBtn } from "../styles";
import { Avatar, Dialog, MenuItem, MenuLabel, Popover, useSearchShortcut, useToast } from "../ui";
import { convAction } from "./api";
import { Composer, type ComposerHandle } from "./composer";
import { CloseDialog, Lightbox, SnoozeMenu, TemplateSendDialog } from "./dialogs";
import { MessageBubble } from "./message";
import { accountName, dayLabel, displayName, duration, isWindowOpen, listTime, untilLabel, windowLeftMs } from "./util";

export type ChatHandle = {
  composer: () => ComposerHandle | null;
  openClose: () => void;
  openSnooze: () => void;
  openTemplate: () => void;
  jumpTo: (id: string) => boolean;
};

type Props = {
  boot: Bootstrap;
  detail: ConversationDetail;
  messages: MessageRow[];
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onRefresh: () => void;
  onBack: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onAfterClose: () => void;
  onStartChat?: (phone: string, name: string) => void;
};

export const ChatPane = forwardRef<ChatHandle, Props>(function ChatPane({ boot, detail, messages, hasOlder, loadingOlder, onLoadOlder, onRefresh, onBack, panelOpen, onTogglePanel, onAfterClose, onStartChat }, ref) {
  const conv = detail.conversation;
  const c = detail.contact;
  const toast = useToast();
  const calls = useCalls();
  const [permOpen, setPermOpen] = useState(false);
  const [permBusy, setPermBusy] = useState(false);
  const composerRef = useRef<ComposerHandle>(null);
  const scRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const prev = useRef<{ conv: string | null; first: string | null; last: string | null; height: number }>({ conv: null, first: null, last: null, height: 0 });
  const [newBelow, setNewBelow] = useState(0);
  const [showDown, setShowDown] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [image, setImage] = useState<{ src: string; caption: string | null } | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const snoozeRef = useRef<HTMLButtonElement>(null);
  const assignRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setReplyTo(null);
    setNewBelow(0);
    setImage(null);
  }, [conv.id]);

  const windowOpen = isWindowOpen(conv.lastInboundAt, now);
  const left = windowLeftMs(conv.lastInboundAt, now);
  const name = displayName({ name: c.name, profileName: c.profileName, phone: c.phone });
  const assignee = boot.users.find((u) => u.id === conv.assigneeId);
  const disabledReason = c.blocked ? "Este contato está bloqueado. Desbloqueie no painel do contato para responder." : null;

  // ───── rolagem ─────
  /** Por um instante depois de mandar ou receber no fim, fotos que terminam de carregar não tiram do fim. */
  const stickUntil = useRef(0);
  const scrollBottom = useCallback((smooth = false) => {
    const sc = scRef.current;
    if (!sc) return;
    stickUntil.current = Date.now() + 2500;
    atBottom.current = true;
    sc.scrollTo({ top: sc.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setNewBelow(0);
  }, []);

  useLayoutEffect(() => {
    const sc = scRef.current;
    if (!sc) return;
    const first = messages[0]?.id ?? null;
    const last = messages.at(-1)?.id ?? null;
    const p = prev.current;
    if (p.conv !== conv.id) {
      sc.scrollTop = sc.scrollHeight;
      atBottom.current = true;
      stickUntil.current = Date.now() + 2500;
    } else if (first !== p.first && last === p.last && p.height) {
      sc.scrollTop += sc.scrollHeight - p.height; // carregou mais antigas: mantém a posição
    } else if (last !== p.last) {
      const lastMsg = messages.at(-1);
      const mine = lastMsg && (lastMsg.direction === "OUT" || lastMsg.direction === "NOTE") && (lastMsg.authorId === boot.me.id || lastMsg.id.startsWith("tmp-"));
      if (atBottom.current || mine) requestAnimationFrame(() => scrollBottom(!mine));
      else if (lastMsg?.direction === "IN") setNewBelow((n) => n + 1);
    }
    prev.current = { conv: conv.id, first, last, height: sc.scrollHeight };
  }, [messages, conv.id, boot.me.id, scrollBottom]);

  // fotos carregando depois: se estava no fim, continua no fim
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current || Date.now() < stickUntil.current) scRef.current && (scRef.current.scrollTop = scRef.current.scrollHeight);
      if (scRef.current) prev.current.height = scRef.current.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onScroll() {
    const sc = scRef.current;
    if (!sc) return;
    const dist = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
    // durante a rolagem automática, a posição intermediária não conta como "saiu do fim"
    if (Date.now() >= stickUntil.current || dist < 120) atBottom.current = dist < 120;
    setShowDown(dist > 400);
    if (atBottom.current && newBelow) setNewBelow(0);
    if (sc.scrollTop < 240 && hasOlder && !loadingOlder) onLoadOlder();
  }

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(`m-${id}`);
    if (!el) return false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setHighlight(id);
    setTimeout(() => setHighlight((h) => (h === id ? null : h)), 2200);
    return true;
  }, []);

  useImperativeHandle(ref, () => ({
    composer: () => composerRef.current,
    openClose: () => conv.status !== "CLOSED" && setCloseOpen(true),
    openSnooze: () => setSnoozeOpen(true),
    openTemplate: () => setTplOpen(true),
    jumpTo,
  }));

  // ───── ações ─────
  async function act(body: Record<string, unknown>, ok?: string) {
    try {
      await convAction(conv.id, body);
      if (ok) toast({ tone: "ok", text: ok });
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível" });
    } finally {
      onRefresh();
    }
  }

  const onReply = useCallback((m: MessageRow) => {
    setReplyTo(m);
    composerRef.current?.focus("reply");
  }, []);
  const onReact = useCallback(
    (m: MessageRow, emoji: string) => {
      convAction(conv.id, { action: "react", messageId: m.id, emoji })
        .catch((e) => toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível reagir" }))
        .finally(onRefresh);
    },
    [conv.id, onRefresh, toast],
  );
  const onRetry = useCallback(
    (m: MessageRow) => {
      convAction<{ ok: boolean; error?: string | null }>(conv.id, { action: "retry", messageId: m.id })
        .then((r) => !r.ok && toast({ tone: "error", text: r.error || "Ainda não foi" }))
        .catch((e) => toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível reenviar" }))
        .finally(onRefresh);
    },
    [conv.id, onRefresh, toast],
  );
  const onImage = useCallback((src: string, m: MessageRow) => setImage({ src, caption: m.body }), []);
  const mentionNames = boot.users.map((u) => u.name);

  // ───── arrastar arquivos ─────
  const dragDepth = useRef(0);

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        dragDepth.current++;
        setDrag(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDrag(false);
      }}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDrag(false);
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length) composerRef.current?.addFiles(files);
      }}
    >
      <Dialog
        open={permOpen}
        onClose={() => setPermOpen(false)}
        size="sm"
        title="Pedir permissão para ligar"
        footer={
          <>
            <button type="button" className={btn("secondary")} onClick={() => setPermOpen(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className={btn("primary")}
              disabled={permBusy}
              onClick={async () => {
                setPermBusy(true);
                const ok = await calls.askPermission(conv.id);
                setPermBusy(false);
                if (ok) setPermOpen(false);
              }}
            >
              {permBusy ? "Enviando…" : "Enviar pedido"}
            </button>
          </>
        }
      >
        <p className="text-[14px] text-wa-muted">
          O cliente recebe uma mensagem com os botões Permitir e Não permitir. Se ele permitir, você pode ligar pelos próximos 7 dias.
          {detail.conversation.calling?.askedAt && <> Último pedido em {new Date(detail.conversation.calling.askedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</>}
        </p>
        <p className="mt-2 text-[13px] text-wa-faint">A Meta deixa pedir no máximo 1 vez por dia e 2 por semana para o mesmo cliente.</p>
      </Dialog>
      {/* cabeçalho */}
      <header className="flex h-[60px] shrink-0 items-center gap-1.5 border-b border-wa-line bg-wa-panel px-2 md:px-4">
        <button type="button" onClick={onBack} className={cx(iconBtn, "md:hidden")} aria-label="Voltar para a lista">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button type="button" onClick={onTogglePanel} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pr-1 text-left hover:bg-wa-hover md:gap-3 md:pr-2 wa-lg:flex-none wa-lg:max-w-[50%]" aria-label="Ver dados do contato">
          <Avatar name={name} size={38} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate text-[15px] font-semibold">{name}</span>
            </span>
            <span className="flex items-center gap-1.5 truncate text-xs text-wa-muted">
              <span className="truncate">{c.phone}</span>
              {boot.accounts.length > 1 && <span className="hidden truncate sm:inline">· {accountName(boot, conv.accountId)}</span>}
            </span>
          </span>
        </button>
        <span className="hidden shrink-0 wa-lg:block">
        <span
          className={badge(windowOpen ? (left < 3 * 3_600_000 ? "warn" : "ok") : "danger")}
          title={windowOpen ? "Tempo que falta para a janela de 24 h fechar. Depois disso, só com modelo aprovado." : "Passaram 24 h desde a última mensagem do cliente"}
        >
          <Clock className="h-3 w-3" />
          {windowOpen ? `Janela: ${duration(left)}` : "Janela fechada"}
        </span>
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-0.5 md:gap-1">
          <button ref={assignRef} type="button" onClick={() => setAssignOpen((v) => !v)} className={cx(btn("ghost", "sm"), "px-2")} aria-label="Atribuir conversa" title="Atribuir (A atribui a você)">
            {assignee ? <Avatar name={assignee.name} size={22} /> : <UserPlus className="h-4 w-4" />}
            <span className="hidden max-w-[110px] truncate wa-xl:inline">{assignee ? assignee.name.split(" ")[0] : "Atribuir"}</span>
          </button>
          {detail.conversation.ai && !detail.conversation.ai.active && conv.status === "OPEN" && (
            <button type="button" onClick={() => act({ action: "ai", active: true }, `Conversa devolvida para ${detail.conversation.ai?.name}`)} className={iconBtn} aria-label="Devolver para a IA" title={`Devolver para ${detail.conversation.ai.name}`}>
              <Bot className="h-[18px] w-[18px]" />
            </button>
          )}
          {detail.conversation.calling &&
            (detail.conversation.calling.permissionUntil ? (
              <button type="button" onClick={() => calls.start(conv.id, name)} disabled={calls.inCall} className={iconBtn} aria-label="Ligar pelo WhatsApp" title="Ligar pelo WhatsApp">
                <Phone className="h-[18px] w-[18px]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPermOpen(true)}
                disabled={!windowOpen}
                className={iconBtn}
                aria-label="Pedir permissão para ligar"
                title={windowOpen ? "Pedir permissão para ligar" : "Para pedir permissão de ligar, a janela de 24 h precisa estar aberta"}
              >
                <PhoneForwarded className="h-[18px] w-[18px]" />
              </button>
            ))}
          {conv.status !== "CLOSED" && (
            <button ref={snoozeRef} type="button" onClick={() => setSnoozeOpen((v) => !v)} className={iconBtn} aria-label="Adiar conversa" title="Adiar (S)">
              <AlarmClock className="h-[18px] w-[18px]" />
            </button>
          )}
          {conv.status === "CLOSED" ? (
            <button type="button" onClick={() => act({ action: "reopen" }, "Conversa reaberta")} className={btn("secondary", "sm")} title="Reabrir (O)" aria-label="Reabrir conversa">
              <RotateCcw className="h-4 w-4" /> <span className="hidden sm:inline md:hidden wa-lg:inline">Reabrir</span>
            </button>
          ) : (
            <button type="button" onClick={() => setCloseOpen(true)} className={btn("primary", "sm")} title="Encerrar (E)" aria-label="Encerrar conversa">
              <CheckCircle2 className="h-4 w-4" /> <span className="hidden sm:inline md:hidden wa-lg:inline">Encerrar</span>
            </button>
          )}
          <button type="button" onClick={onTogglePanel} className={cx(iconBtn, "max-md:hidden", panelOpen && "bg-wa-accent-soft text-wa-accent")} aria-label="Painel do contato" aria-pressed={panelOpen} title="Painel do contato (I)">
            <PanelRight className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      {detail.conversation.ai?.active && conv.status === "OPEN" && (
        <div className="flex shrink-0 items-center gap-2 border-b border-wa-line bg-[color-mix(in_oklab,var(--wa-accent)_8%,var(--wa-panel))] px-4 py-2 text-[13px]">
          <Bot className="h-4 w-4 shrink-0 text-wa-accent" />
          <span className="min-w-0 truncate">
            <b>{detail.conversation.ai.name}</b> está atendendo
            <span className="hidden text-wa-muted sm:inline"> · {detail.conversation.ai.replies} de {detail.conversation.ai.max} respostas</span>
          </span>
          <button type="button" onClick={() => act({ action: "ai", active: false }, "Você assumiu a conversa")} className="ml-auto shrink-0 font-semibold text-wa-accent hover:underline">
            Assumir
          </button>
        </div>
      )}

      {conv.status === "SNOOZED" && conv.snoozedUntil && (
        <div className="flex shrink-0 items-center gap-2 border-b border-wa-line bg-[color-mix(in_oklab,var(--wa-read)_8%,var(--wa-panel))] px-4 py-2 text-[13px]">
          <AlarmClock className="h-4 w-4 text-wa-read" /> Adiada até {untilLabel(conv.snoozedUntil)}. Volta sozinha para Abertas nessa hora.
          <button type="button" onClick={() => act({ action: "reopen" })} className="ml-auto font-semibold text-wa-accent hover:underline">
            Trazer de volta agora
          </button>
        </div>
      )}

      {/* mensagens */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scRef} onScroll={onScroll} onWheel={(e) => e.deltaY < 0 && (stickUntil.current = 0)} onTouchMove={() => (stickUntil.current = 0)} className="wa-chat-bg wa-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label="Mensagens" role="log" aria-live="polite">
        <div ref={contentRef} className="mx-auto flex min-h-full max-w-[980px] flex-col justify-end pb-3 pt-2">
          {hasOlder ? (
            <div className="flex justify-center py-3">
              {loadingOlder ? (
                <Loader2 className="h-5 w-5 animate-spin text-wa-faint" />
              ) : (
                <button type="button" onClick={onLoadOlder} className="rounded-full bg-wa-panel px-3 py-1 text-xs font-semibold text-wa-muted ring-1 ring-wa-line hover:text-wa-text">
                  Carregar mensagens anteriores
                </button>
              )}
            </div>
          ) : (
            <p className="mx-auto my-3 max-w-sm rounded-lg bg-wa-panel/80 px-3 py-2 text-center text-[11.5px] text-wa-muted ring-1 ring-wa-line">{boot.accounts.find((a) => a.id === conv.accountId)?.channel === "INSTAGRAM" ? "Conversa do Direct do Instagram, pela API oficial da Meta." : "As mensagens passam pela API oficial do WhatsApp (Meta)."} Notas internas não chegam ao cliente.</p>
          )}
          {messages.map((m, i) => {
            const p = messages[i - 1];
            const day = !p || new Date(p.at).toDateString() !== new Date(m.at).toDateString();
            const grouped = !day && !!p && p.direction === m.direction && m.direction !== "EVENT" && (p.authorId ?? p.source) === (m.authorId ?? m.source) && new Date(m.at).getTime() - new Date(p.at).getTime() < 5 * 60_000;
            return (
              <Fragment key={m.id}>
                {day && (
                  <div className="sticky top-2 z-10 my-2 flex justify-center">
                    <span className="rounded-lg bg-wa-panel px-3 py-1 text-[12px] font-semibold text-wa-muted shadow-sm ring-1 ring-wa-line">{dayLabel(m.at)}</span>
                  </div>
                )}
                <MessageBubble
                  m={m}
                  contactName={name}
                  meId={boot.me.id}
                  mentionNames={mentionNames}
                  grouped={grouped}
                  highlight={highlight === m.id}
                  onReply={onReply}
                  onReact={onReact}
                  onRetry={onRetry}
                  onJump={jumpTo}
                  onImage={onImage}
                  onStartChat={onStartChat}
                  windowOpen={windowOpen}
                />
              </Fragment>
            );
          })}
        </div>
      </div>

        {(showDown || newBelow > 0) && (
          <button type="button" onClick={() => scrollBottom(true)} className="wa-shadow absolute bottom-3 right-4 z-20 flex h-10 items-center gap-1.5 rounded-full bg-wa-elev px-3 text-[13px] font-semibold ring-1 ring-wa-line" aria-label="Ir para a última mensagem">
            {newBelow > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-wa-green px-1 text-[11px] text-white">{newBelow}</span>}
            <ArrowDown className="h-4 w-4" />
          </button>
        )}
      </div>

      {conv.status === "CLOSED" && (
        <div className="shrink-0 border-t border-wa-line bg-wa-sunken px-4 py-1.5 text-center text-[12px] text-wa-muted">Conversa encerrada. Mandar mensagem reabre a conversa.</div>
      )}

      <Composer ref={composerRef} boot={boot} detail={detail} windowOpen={windowOpen} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSent={onRefresh} onTemplate={() => setTplOpen(true)} disabledReason={disabledReason} />

      {drag && (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-wa-panel/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-wa-accent px-10 py-8 text-wa-accent">
            <Paperclip className="h-8 w-8" />
            <p className="text-sm font-semibold">Solte para anexar à mensagem</p>
          </div>
        </div>
      )}

      {image && <Lightbox src={image.src} caption={image.caption} onClose={() => setImage(null)} />}

      <CloseDialog
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        boot={boot}
        onConfirm={async (category, note) => {
          await act({ action: "close", category, note }, "Conversa encerrada");
          setCloseOpen(false);
          onAfterClose();
        }}
      />

      <Popover open={snoozeOpen} onClose={() => setSnoozeOpen(false)} anchor={snoozeRef} align="end" width={290}>
        <SnoozeMenu
          onPick={(d) => {
            setSnoozeOpen(false);
            if (Number.isNaN(d.getTime()) || d.getTime() < Date.now() + 60_000) return toast({ tone: "error", text: "Escolha um horário no futuro" });
            act({ action: "snooze", until: d.toISOString() }, `Adiada até ${untilLabel(d)}`).then(onAfterClose);
          }}
        />
      </Popover>

      <Popover open={assignOpen} onClose={() => setAssignOpen(false)} anchor={assignRef} align="end" width={250}>
        {conv.assigneeId !== boot.me.id && (
          <MenuItem
            icon={<UserRound />}
            onClick={() => {
              setAssignOpen(false);
              act({ action: "assign", userId: boot.me.id }, "Conversa com você");
            }}
            hint="A"
          >
            Atribuir a mim
          </MenuItem>
        )}
        {conv.assigneeId && (
          <MenuItem
            icon={<UserX />}
            onClick={() => {
              setAssignOpen(false);
              act({ action: "assign", userId: null });
            }}
          >
            Tirar atendente
          </MenuItem>
        )}
        <MenuLabel>Equipe</MenuLabel>
        {boot.users.map((u) => (
          <MenuItem
            key={u.id}
            active={u.id === conv.assigneeId}
            icon={<Avatar name={u.name} size={20} online={u.online} />}
            onClick={() => {
              setAssignOpen(false);
              if (u.id !== conv.assigneeId) act({ action: "assign", userId: u.id }, `Atribuída a ${u.name}`);
            }}
          >
            {u.name}
            {u.id === boot.me.id ? " (você)" : ""}
          </MenuItem>
        ))}
      </Popover>

      <TemplateSendDialog open={tplOpen} onClose={() => setTplOpen(false)} boot={boot} detail={detail} onSent={onRefresh} />
    </div>
  );
});

export function ChatEmpty({ hasAccounts, isAdmin, onNew }: { hasAccounts: boolean; isAdmin: boolean; onNew: () => void }) {
  const searchKey = useSearchShortcut();
  return (
    <div className="wa-chat-bg flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="grid h-16 w-16 place-items-center rounded-3xl bg-wa-panel text-wa-green shadow-sm ring-1 ring-wa-line">
        <LayoutTemplate className="h-7 w-7" />
      </div>
      {hasAccounts ? (
        <>
          <p className="mt-4 text-lg font-semibold">Escolha uma conversa</p>
          <p className="mt-1 max-w-sm text-[13px] text-wa-muted">As mensagens chegam aqui em tempo real. Use {searchKey} para buscar qualquer contato ou mensagem, e ? para ver os atalhos.</p>
          <button type="button" onClick={onNew} className={cx(btn("secondary", "sm"), "mt-4")}>
            Começar conversa nova
          </button>
        </>
      ) : (
        <>
          <p className="mt-4 text-lg font-semibold">Conecte o WhatsApp da agência</p>
          <p className="mt-1 max-w-sm text-[13px] text-wa-muted">
            {isAdmin ? "Cole as credenciais da API oficial da Meta em Configurações. Leva uns 10 minutos, com o passo a passo na tela." : "Peça para um administrador da agência conectar o número em Configurações."}
          </p>
          {isAdmin && (
            <a href="/afiliado/whatsapp/configuracoes" className={cx(btn("primary", "sm"), "mt-4")}>
              Conectar número
            </a>
          )}
        </>
      )}
    </div>
  );
}
