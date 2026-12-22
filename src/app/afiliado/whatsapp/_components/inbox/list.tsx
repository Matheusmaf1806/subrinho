"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlarmClock, AtSign, Check, ChevronDown, Filter, Inbox, ListChecks, Loader2, MessageSquarePlus, Search, User, UserX, Users, X } from "lucide-react";
import type { Bootstrap, ConversationRow, Counts } from "@/lib/whatsapp-types";
import { badge, cx, iconBtn, select as selectCls } from "../styles";
import { Avatar, Empty, Kbd, MenuItem, MenuLabel, MobileMenuButton, Popover, useSearchShortcut } from "../ui";
import { BulkBar } from "./bulk-bar";
import { StatusTick } from "./message";
import { accountName, ago, listTime, rowPreview, untilShort, userName } from "./util";

export type Filters = {
  view: string;
  status: "OPEN" | "SNOOZED" | "CLOSED";
  q: string;
  accountId: string;
  tagId: string;
  stageId: string;
  unreplied: boolean;
  sort: "newest" | "oldest" | "waiting";
};

export const DEFAULT_FILTERS: Filters = { view: "all", status: "OPEN", q: "", accountId: "", tagId: "", stageId: "", unreplied: false, sort: "newest" };

export function viewLabel(boot: Bootstrap, view: string): string {
  if (view === "mine") return "Minhas";
  if (view === "unassigned") return "Sem dono";
  if (view === "mentions") return "Menções";
  if (view.startsWith("team:")) return boot.teams.find((t) => `team:${t.id}` === view)?.name ?? "Equipe";
  return "Todas";
}

function viewCount(c: Counts | null, view: string): number | null {
  if (!c) return null;
  if (view === "mine") return c.mine;
  if (view === "unassigned") return c.unassigned;
  if (view === "mentions") return c.mentions;
  if (view === "all") return c.all;
  if (view.startsWith("team:")) return c.teams[view.slice(5)] ?? 0;
  return null;
}

export function ConversationList({
  boot,
  rows,
  counts,
  hasMore,
  loading,
  filters,
  setFilters,
  selectedId,
  onSelect,
  onLoadMore,
  onNew,
  searchRef,
  picked,
  setPicked,
  onBulkDone,
}: {
  boot: Bootstrap;
  rows: ConversationRow[];
  counts: Counts | null;
  hasMore: boolean;
  loading: boolean;
  filters: Filters;
  setFilters: (f: Partial<Filters>) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLoadMore: () => void;
  onNew: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  /** conversas marcadas para ação em massa */
  picked: Set<string>;
  setPicked: (s: Set<string>) => void;
  onBulkDone: () => void;
}) {
  const [viewOpen, setViewOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const viewRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLButtonElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(filters.q);
  const searchKey = useSearchShortcut();
  const [allMatching, setAllMatching] = useState(false);
  const lastPick = useRef<string | null>(null);
  const picking = picked.size > 0;
  useEffect(() => {
    if (!picked.size) setAllMatching(false);
  }, [picked.size]);

  /** marca ou desmarca; com Shift marca o intervalo desde a última marcada */
  const onPick = useCallback(
    (id: string, range: boolean) => {
      const next = new Set(picked);
      const ids = rows.map((r) => r.id);
      if (range && lastPick.current && ids.includes(lastPick.current)) {
        const [a, b] = [ids.indexOf(lastPick.current), ids.indexOf(id)].sort((x, y) => x - y);
        for (const x of ids.slice(a, b + 1)) next.add(x);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      lastPick.current = id;
      setAllMatching(false);
      setPicked(next);
    },
    [picked, rows, setPicked],
  );

  useEffect(() => setQ(filters.q), [filters.q]);
  useEffect(() => {
    const t = setTimeout(() => q !== filters.q && setFilters({ q }), 280);
    return () => clearTimeout(t);
  }, [q, filters.q, setFilters]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && onLoadMore(), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, onLoadMore, rows.length]);

  const activeFilters = [filters.accountId, filters.tagId, filters.stageId, filters.unreplied ? "1" : ""].filter(Boolean).length + (filters.sort !== "newest" ? 1 : 0);
  const views: { v: string; icon: React.ReactNode; label: string }[] = [
    { v: "mine", icon: <User />, label: "Minhas" },
    { v: "unassigned", icon: <UserX />, label: "Sem dono" },
    { v: "all", icon: <Inbox />, label: "Todas" },
    { v: "mentions", icon: <AtSign />, label: "Menções" },
  ];
  const errored = boot.accounts.filter((a) => a.status === "ERROR");

  return (
    <div className="flex h-full min-h-0 flex-col bg-wa-panel">
      {/* topo */}
      <div className="shrink-0 space-y-2.5 border-b border-wa-line px-3 pb-3 pt-3">
        {picking ? (
          <BulkBar
            boot={boot}
            filters={filters}
            picked={picked}
            loadedIds={rows.map((r) => r.id)}
            hasMore={hasMore}
            allMatching={allMatching}
            setAllMatching={setAllMatching}
            setPicked={setPicked}
            onDone={onBulkDone}
          />
        ) : (
        <>
        <div className="flex items-center gap-1">
          <MobileMenuButton className="-ml-1" />
          <button
            ref={viewRef}
            type="button"
            onClick={() => setViewOpen((v) => !v)}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-lg font-semibold tracking-tight hover:bg-wa-hover"
            aria-haspopup="menu"
            aria-expanded={viewOpen}
          >
            <span className="truncate">{viewLabel(boot, filters.view)}</span>
            {viewCount(counts, filters.view) != null && <span className="text-sm font-semibold text-wa-faint">{viewCount(counts, filters.view)}</span>}
            <ChevronDown className="h-4 w-4 shrink-0 text-wa-muted" />
          </button>
          <div className="ml-auto flex items-center">
            {rows.length > 0 && (
              <button type="button" onClick={() => setPicked(new Set(rows.map((r) => r.id)))} className={iconBtn} aria-label="Marcar todas" title="Marcar todas para agir de uma vez. Para marcar uma, clique na foto (ou X na conversa aberta).">
                <ListChecks className="h-5 w-5" />
              </button>
            )}
            <button type="button" onClick={onNew} className={iconBtn} aria-label="Nova conversa" title="Nova conversa">
              <MessageSquarePlus className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-wa-faint" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  if (q) setQ("");
                  else (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="Buscar nome ou número"
              aria-label="Buscar conversas"
              className="h-9 w-full rounded-lg bg-wa-sunken pl-9 pr-8 text-sm text-wa-text outline-none ring-1 ring-transparent transition placeholder:text-wa-faint focus:bg-wa-panel focus:ring-wa-accent"
            />
            {q ? (
              <button type="button" onClick={() => setQ("")} className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-wa-faint hover:text-wa-text" aria-label="Limpar busca">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 md:block">
                <Kbd>/</Kbd>
              </span>
            )}
          </div>
          <button
            ref={filterRef}
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            className={cx("relative grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1 transition", activeFilters ? "bg-wa-accent-soft text-wa-accent ring-transparent" : "text-wa-muted ring-wa-line hover:bg-wa-hover")}
            aria-label="Filtros"
            aria-expanded={filterOpen}
          >
            <Filter className="h-4 w-4" />
            {activeFilters > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">{activeFilters}</span>}
          </button>
        </div>

        {filters.q.trim() ? (
          <p className="flex h-[33px] items-center px-1 text-[12.5px] text-wa-muted">Buscando em todas: abertas, adiadas e encerradas.</p>
        ) : (
        <div className="grid grid-cols-3 rounded-lg bg-wa-sunken p-0.5 text-[12.5px] font-semibold" role="tablist" aria-label="Situação">
          {(
            [
              ["OPEN", "Abertas"],
              ["SNOOZED", "Adiadas"],
              ["CLOSED", "Encerradas"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={filters.status === v}
              onClick={() => setFilters({ status: v })}
              className={cx("rounded-md py-1.5 transition", filters.status === v ? "bg-wa-panel text-wa-text shadow-sm ring-1 ring-wa-line" : "text-wa-muted hover:text-wa-text")}
            >
              {l}
              {v === "SNOOZED" && counts?.snoozed ? <span className="ml-1 text-wa-faint">{counts.snoozed}</span> : null}
            </button>
          ))}
        </div>
        )}
        </>
        )}
      </div>

      {errored.length > 0 && (
        <div className="shrink-0 border-b border-wa-line bg-[color-mix(in_oklab,var(--wa-danger)_10%,transparent)] px-3 py-2 text-[12.5px] text-wa-danger">
          Problema na conexão de {errored.map((a) => accountName(boot, a.id)).join(", ")} com a Meta. {boot.me.isAdmin ? "Confira em Configurações." : "Avise o administrador."}
        </div>
      )}

      {/* lista */}
      <div className="wa-scroll min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label="Conversas">
        {rows.length === 0 && !loading && (
          <Empty icon={<Inbox />} title={filters.q ? "Nada encontrado" : filters.status === "OPEN" ? "Nenhuma conversa aberta" : filters.status === "SNOOZED" ? "Nada adiado" : "Nenhuma conversa encerrada"} className="py-16">
            {filters.q
              ? `Tente outro nome ou número, ou use ${searchKey} para buscar dentro das mensagens.`
              : filters.status === "SNOOZED"
                ? "Use o relógio no topo da conversa para tirá-la da frente até a hora que escolher."
                : filters.status === "CLOSED"
                  ? "Conversas encerradas ficam guardadas aqui. Se o cliente escrever de novo, ela volta para Abertas."
                  : filters.view === "mine"
                    ? "Conversas atribuídas a você aparecem aqui."
                    : "Quando um cliente mandar mensagem, a conversa aparece aqui na hora."}
          </Empty>
        )}
        {rows.map((r) => (
          <Row key={r.id} r={r} boot={boot} selected={r.id === selectedId} onSelect={onSelect} showAccount={boot.accounts.length > 1} checked={picked.has(r.id)} picking={picking} onPick={onPick} />
        ))}
        <div ref={sentinel} />
        {loading && (
          <div className="flex justify-center py-4 text-wa-faint">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}
      </div>

      <Popover open={viewOpen} onClose={() => setViewOpen(false)} anchor={viewRef} width={250}>
        {views.map((x) => (
          <MenuItem
            key={x.v}
            icon={x.icon}
            active={filters.view === x.v}
            hint={viewCount(counts, x.v) ?? undefined}
            onClick={() => {
              setViewOpen(false);
              setFilters({ view: x.v });
            }}
          >
            {x.label}
          </MenuItem>
        ))}
        {boot.teams.length > 0 && <MenuLabel>Equipes</MenuLabel>}
        {boot.teams.map((t) => (
          <MenuItem
            key={t.id}
            icon={<Users />}
            active={filters.view === `team:${t.id}`}
            hint={counts?.teams[t.id] ?? undefined}
            onClick={() => {
              setViewOpen(false);
              setFilters({ view: `team:${t.id}` });
            }}
          >
            {t.name}
          </MenuItem>
        ))}
      </Popover>

      <Popover open={filterOpen} onClose={() => setFilterOpen(false)} anchor={filterRef} align="end" width={280}>
        <div className="space-y-3 p-2.5">
          {boot.accounts.length > 1 && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-wa-muted">Número</span>
              <select className={cx(selectCls, "h-9 text-[13px]")} value={filters.accountId} onChange={(e) => setFilters({ accountId: e.target.value })}>
                <option value="">Todos</option>
                {boot.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {accountName(boot, a.id)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-wa-muted">Etiqueta</span>
            <select className={cx(selectCls, "h-9 text-[13px]")} value={filters.tagId} onChange={(e) => setFilters({ tagId: e.target.value })}>
              <option value="">Qualquer</option>
              {boot.tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-wa-muted">Etapa do funil</span>
            <select className={cx(selectCls, "h-9 text-[13px]")} value={filters.stageId} onChange={(e) => setFilters({ stageId: e.target.value })}>
              <option value="">Qualquer</option>
              {boot.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-wa-muted">Ordenar</span>
            <select className={cx(selectCls, "h-9 text-[13px]")} value={filters.sort} onChange={(e) => setFilters({ sort: e.target.value as Filters["sort"] })}>
              <option value="newest">Mais recentes</option>
              <option value="oldest">Mais antigas</option>
              <option value="waiting">Esperando há mais tempo</option>
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={filters.unreplied} onChange={(e) => setFilters({ unreplied: e.target.checked })} className="h-4 w-4 accent-[var(--wa-accent)]" />
            Só as que esperam resposta
          </label>
          {activeFilters > 0 && (
            <button type="button" onClick={() => setFilters({ accountId: "", tagId: "", stageId: "", unreplied: false, sort: "newest" })} className="text-[13px] font-semibold text-wa-accent hover:underline">
              Limpar filtros
            </button>
          )}
        </div>
      </Popover>
    </div>
  );
}

const Row = memo(function Row({
  r,
  boot,
  selected,
  onSelect,
  showAccount,
  checked,
  picking,
  onPick,
}: {
  r: ConversationRow;
  boot: Bootstrap;
  selected: boolean;
  onSelect: (id: string) => void;
  showAccount: boolean;
  checked: boolean;
  /** há conversas marcadas: clicar na linha marca em vez de abrir */
  picking: boolean;
  onPick: (id: string, range: boolean) => void;
}) {
  const name = r.contact.name;
  const unread = r.unreadCount > 0;
  const assignee = userName(boot, r.assigneeId);
  const stage = boot.stages.find((s) => s.id === r.contact.stageId);
  const tags = r.tagIds.map((id) => boot.tags.find((t) => t.id === id)).filter(Boolean).slice(0, 3) as Bootstrap["tags"];
  const waitingLong = r.awaitingReply && r.lastInboundAt && Date.now() - new Date(r.lastInboundAt).getTime() > 15 * 60_000;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-checked={picking ? checked : undefined}
      data-conv={r.id}
      onClick={(e) => {
        // a foto vira caixinha de marcar; com algo marcado, a linha toda marca
        if (picking || (e.target as HTMLElement).closest("[data-pick]")) onPick(r.id, e.shiftKey);
        else onSelect(r.id);
      }}
      className={cx("group relative flex w-full gap-3 border-b border-wa-line/70 px-3 py-2.5 text-left transition", checked ? "bg-wa-accent-soft" : selected && !picking ? "bg-wa-accent-soft" : "hover:bg-wa-hover")}
    >
      {selected && !picking && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" />}
      <span data-pick className="relative h-11 w-11 shrink-0" title={picking ? undefined : "Marcar para ação em massa"}>
        <Avatar name={name} size={44} className={cx("transition", (checked || picking) && "opacity-0", !picking && "md:group-hover:opacity-0")} />
        <span
          aria-hidden
          className={cx(
            "absolute inset-0 grid place-items-center rounded-full ring-2 transition",
            checked ? "bg-wa-accent text-white ring-wa-accent" : "bg-wa-sunken text-wa-faint ring-wa-line",
            checked || picking ? "opacity-100" : "opacity-0 md:group-hover:opacity-100",
          )}
        >
          <Check className="h-5 w-5" strokeWidth={3} />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cx("min-w-0 flex-1 truncate text-[14.5px]", unread ? "font-bold" : "font-semibold")}>{name}</span>
          <span className={cx("shrink-0 text-[11.5px]", unread ? "font-semibold text-wa-green" : "text-wa-faint")}>{listTime(r.lastMessageAt)}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          {r.lastMessageDirection === "OUT" && r.lastMessageStatus && <StatusTick status={r.lastMessageStatus} className="text-wa-muted" />}
          <span className={cx("min-w-0 flex-1 truncate text-[13px]", unread ? "text-wa-text" : "text-wa-muted", r.lastMessageDirection === "NOTE" && "italic")}>{rowPreview(r)}</span>
          {unread && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-wa-green px-1.5 text-[11px] font-bold text-white">{r.unreadCount > 99 ? "99+" : r.unreadCount}</span>}
        </div>
        {(stage || tags.length || assignee || waitingLong || r.status !== "OPEN" || showAccount || r.contact.optedOut) && (
          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1">
            {r.status === "SNOOZED" && r.snoozedUntil && (
              <span className={badge("info")}>
                <AlarmClock className="h-3 w-3" /> {untilShort(r.snoozedUntil)}
              </span>
            )}
            {r.status === "CLOSED" && <span className={badge("neutral")}>Encerrada</span>}
            {waitingLong && r.status === "OPEN" && <span className={badge("warn")}>Esperando {ago(r.lastInboundAt).replace("há ", "")}</span>}
            {stage && (
              <span className="inline-flex max-w-[120px] items-center gap-1 truncate rounded-full px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in oklab, ${stage.color} 14%, transparent)`, color: stage.color }}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: stage.color }} />
                <span className="truncate">{stage.name}</span>
              </span>
            )}
            {tags.map((t) => (
              <span key={t.id} className="max-w-[90px] truncate rounded-full px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in oklab, ${t.color} 14%, transparent)`, color: t.color }}>
                {t.name}
              </span>
            ))}
            {r.contact.optedOut && <span className={badge("neutral")}>Descadastrado</span>}
            {showAccount && <span className="truncate text-[11px] text-wa-faint">{accountName(boot, r.accountId)}</span>}
            {assignee && (
              <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] text-wa-muted" title={`Atendente: ${assignee}`}>
                <Avatar name={assignee} size={16} />
                <span className="hidden max-w-[80px] truncate sm:inline">{assignee.split(" ")[0]}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
});
