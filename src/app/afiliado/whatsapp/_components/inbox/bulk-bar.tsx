"use client";

import { useEffect, useRef, useState } from "react";
import { AlarmClock, CheckCheck, CircleCheckBig, Flag, Loader2, MoreHorizontal, RotateCcw, Tag, UserRound, UserX, X } from "lucide-react";
import type { Bootstrap } from "@/lib/whatsapp-types";
import { cx } from "../styles";
import { Avatar, MenuItem, MenuLabel, Popover, useToast } from "../ui";
import { api } from "./api";
import { CloseDialog, SnoozeMenu } from "./dialogs";
import type { Filters } from "./list";

type Menu = "assign" | "tag" | "stage" | "snooze" | "more" | null;

/**
 * Barra de ações em massa da caixa de entrada: aparece quando há conversas marcadas.
 * "Todas as N" usa o filtro da lista no servidor, então vale também para as que ainda não foram carregadas.
 */
export function BulkBar({
  boot,
  filters,
  picked,
  loadedIds,
  hasMore,
  allMatching,
  setAllMatching,
  setPicked,
  onDone,
}: {
  boot: Bootstrap;
  filters: Filters;
  picked: Set<string>;
  loadedIds: string[];
  hasMore: boolean;
  allMatching: boolean;
  setAllMatching: (v: boolean) => void;
  setPicked: (s: Set<string>) => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [menu, setMenu] = useState<Menu>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [matchIds, setMatchIds] = useState<string[]>([]);
  const refs = { assign: useRef<HTMLButtonElement>(null), tag: useRef<HTMLButtonElement>(null), stage: useRef<HTMLButtonElement>(null), snooze: useRef<HTMLButtonElement>(null), more: useRef<HTMLButtonElement>(null) };

  const filterKey = JSON.stringify({ view: filters.view, status: filters.status, q: filters.q, account: filters.accountId, tag: filters.tagId, stage: filters.stageId, unreplied: filters.unreplied });
  const allLoadedPicked = loadedIds.length > 0 && loadedIds.every((id) => picked.has(id));

  // quantas batem com o filtro (para oferecer "todas as N" quando a lista tem mais do que está na tela)
  useEffect(() => {
    setTotal(null);
    setMatchIds([]);
    if (!allLoadedPicked || !hasMore) return;
    let alive = true;
    api<{ total: number; ids: string[] }>("/api/afiliado/whatsapp/conversations/bulk", { method: "POST", json: { filter: JSON.parse(filterKey), count: true } })
      .then((r) => {
        if (!alive) return;
        setTotal(r.total);
        setMatchIds(r.ids);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [allLoadedPicked, hasMore, filterKey]);

  const count = allMatching && matchIds.length ? matchIds.length : picked.size;
  const n = (x: number) => x.toLocaleString("pt-BR");
  const plural = (x: number) => (x === 1 ? "conversa" : "conversas");

  async function run(body: Record<string, unknown>, label: string) {
    setMenu(null);
    const ids = allMatching && matchIds.length ? matchIds : [...picked];
    // em partes: cada chamada termina rápido e a tela mostra o andamento
    const CHUNK = 250;
    let done = 0;
    let failed = 0;
    let error: string | null = null;
    try {
      for (let i = 0; i < ids.length; i += CHUNK) {
        setBusy(ids.length > CHUNK ? `${label}: ${n(i)} de ${n(ids.length)}` : label);
        const r = await api<{ done: number; failed: number; error: string | null }>("/api/afiliado/whatsapp/conversations/bulk", { method: "POST", json: { ...body, ids: ids.slice(i, i + CHUNK) } });
        done += r.done;
        failed += r.failed;
        error ??= r.error;
      }
      if (failed) toast({ tone: done ? "info" : "error", text: `${label}: ${n(done)} feitas, ${n(failed)} não deram certo${error ? ` (${error})` : ""}` });
      else toast({ tone: "ok", text: `${label}: ${n(done)} ${plural(done)}` });
      setPicked(new Set());
      setAllMatching(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Não foi possível";
      toast({ tone: "error", text: done ? `${label}: parou em ${n(done)} de ${n(ids.length)}. ${msg}` : msg });
    } finally {
      setBusy(null);
      onDone();
    }
  }

  const action = (key: Exclude<Menu, null | "more">, icon: React.ReactNode, label: string) => (
    <button
      ref={refs[key]}
      type="button"
      disabled={!!busy}
      onClick={() => setMenu(menu === key ? null : key)}
      aria-haspopup="menu"
      aria-expanded={menu === key}
      className={cx("inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold ring-1 transition disabled:opacity-50", menu === key ? "bg-wa-accent-soft text-wa-accent ring-wa-accent" : "ring-wa-line hover:bg-wa-hover")}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="space-y-2" role="toolbar" aria-label="Ações nas conversas marcadas">
      <div className="flex h-9 items-center gap-2">
        <button type="button" onClick={() => (setPicked(new Set()), setAllMatching(false))} className="grid h-8 w-8 place-items-center rounded-lg text-wa-muted hover:bg-wa-hover hover:text-wa-text" aria-label="Desmarcar todas" title="Desmarcar (Esc)">
          <X className="h-4 w-4" />
        </button>
        <p className="min-w-0 flex-1 truncate text-[14px] font-semibold" aria-live="polite">
          {busy ? (
            <span className="inline-flex items-center gap-2 text-wa-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> {busy}…
            </span>
          ) : (
            <>
              {n(count)} {count === 1 ? "marcada" : "marcadas"}
            </>
          )}
        </p>
        {!allLoadedPicked && loadedIds.length > 1 && (
          <button type="button" className="shrink-0 text-[12.5px] font-semibold text-wa-accent hover:underline" onClick={() => setPicked(new Set(loadedIds))}>
            Marcar as {n(loadedIds.length)}
          </button>
        )}
      </div>

      {allLoadedPicked && hasMore && total != null && total > loadedIds.length && (
        <p className="rounded-lg bg-wa-accent-soft px-2.5 py-1.5 text-[12.5px]">
          {allMatching ? (
            <>
              Todas as {n(matchIds.length)} desta lista estão marcadas.{" "}
              <button type="button" className="font-semibold text-wa-accent hover:underline" onClick={() => setAllMatching(false)}>
                Só as {n(loadedIds.length)} da tela
              </button>
              {total > matchIds.length && <span className="block text-wa-muted">Uma ação vale para até {n(matchIds.length)} por vez.</span>}
            </>
          ) : (
            <>
              As {n(loadedIds.length)} da tela estão marcadas.{" "}
              <button type="button" className="font-semibold text-wa-accent hover:underline" onClick={() => setAllMatching(true)} disabled={!matchIds.length}>
                Marcar todas as {n(total)}
              </button>
            </>
          )}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {action("assign", <UserRound className="h-3.5 w-3.5" />, "Atribuir")}
        {action("tag", <Tag className="h-3.5 w-3.5" />, "Etiqueta")}
        {action("stage", <Flag className="h-3.5 w-3.5" />, "Etapa")}
        {filters.status !== "CLOSED" && action("snooze", <AlarmClock className="h-3.5 w-3.5" />, "Adiar")}
        {filters.status !== "CLOSED" && (
          <button type="button" disabled={!!busy} onClick={() => setCloseOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold ring-1 ring-wa-line transition hover:bg-wa-hover disabled:opacity-50">
            <CircleCheckBig className="h-3.5 w-3.5" /> Encerrar
          </button>
        )}
        <button ref={refs.more} type="button" disabled={!!busy} onClick={() => setMenu(menu === "more" ? null : "more")} className="grid h-8 w-8 place-items-center rounded-lg ring-1 ring-wa-line transition hover:bg-wa-hover disabled:opacity-50" aria-label="Mais ações" aria-haspopup="menu" aria-expanded={menu === "more"}>
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>

      <Popover open={menu === "assign"} onClose={() => setMenu(null)} anchor={refs.assign} width={250}>
        <MenuItem icon={<UserRound />} onClick={() => run({ action: "assign", userId: boot.me.id }, "Atribuídas a você")}>
          Atribuir a mim
        </MenuItem>
        <MenuItem icon={<UserX />} onClick={() => run({ action: "assign", userId: null }, "Sem atendente")}>
          Tirar atendente
        </MenuItem>
        <MenuLabel>Equipe</MenuLabel>
        {boot.users.map((u) => (
          <MenuItem key={u.id} icon={<Avatar name={u.name} size={20} online={u.online} />} onClick={() => run({ action: "assign", userId: u.id }, `Atribuídas a ${u.name.split(" ")[0]}`)}>
            {u.name}
            {u.id === boot.me.id ? " (você)" : ""}
          </MenuItem>
        ))}
      </Popover>

      <Popover open={menu === "tag"} onClose={() => setMenu(null)} anchor={refs.tag} width={240}>
        <MenuLabel>Pôr a etiqueta</MenuLabel>
        {boot.tags.length === 0 && <p className="px-2.5 pb-2 text-[12.5px] text-wa-muted">Nenhuma etiqueta ainda. Crie em Configurações.</p>}
        {boot.tags.map((t) => (
          <MenuItem key={t.id} icon={<span className="block h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />} onClick={() => run({ action: "tag", tagId: t.id }, `Etiqueta ${t.name}`)}>
            {t.name}
          </MenuItem>
        ))}
      </Popover>

      <Popover open={menu === "stage"} onClose={() => setMenu(null)} anchor={refs.stage} width={240}>
        <MenuLabel>Mover para a etapa</MenuLabel>
        {boot.stages.map((s) => (
          <MenuItem key={s.id} icon={<span className="block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />} onClick={() => run({ action: "stage", stageId: s.id }, `Etapa ${s.name}`)}>
            {s.name}
          </MenuItem>
        ))}
      </Popover>

      <Popover open={menu === "snooze"} onClose={() => setMenu(null)} anchor={refs.snooze} width={280}>
        <SnoozeMenu onPick={(d) => run({ action: "snooze", until: d.toISOString() }, "Adiadas")} />
      </Popover>

      <Popover open={menu === "more"} onClose={() => setMenu(null)} anchor={refs.more} align="end" width={230}>
        <MenuItem icon={<CheckCheck />} onClick={() => run({ action: "read" }, "Marcadas como lidas")}>
          Marcar como lidas
        </MenuItem>
        {filters.status !== "OPEN" && (
          <MenuItem icon={<RotateCcw />} onClick={() => run({ action: "reopen" }, "Reabertas")}>
            Reabrir
          </MenuItem>
        )}
      </Popover>

      <CloseDialog
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        boot={boot}
        title={`Encerrar ${n(count)} ${plural(count)}`}
        onConfirm={async (category) => {
          setCloseOpen(false);
          await run({ action: "close", category }, "Encerradas");
        }}
      />
    </div>
  );
}
