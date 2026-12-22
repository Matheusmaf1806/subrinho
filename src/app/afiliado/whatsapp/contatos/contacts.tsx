"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, GitMerge, MessageCircle, MessageCirclePlus, Search, Tag, Upload, Users } from "lucide-react";
import { DuplicatesDialog, ImportDialog } from "./tools";
import type { Bootstrap } from "@/lib/whatsapp-types";
import { PageBody, PageHeader } from "../_components/page";
import { badge, btn, cx, input, select } from "../_components/styles";
import { Avatar, Empty, Popover, MenuItem, MenuLabel, Spinner, useToast } from "../_components/ui";
import { contactAction } from "../_components/inbox/api";
import { ago } from "../_components/inbox/util";

type Row = {
  id: string;
  name: string;
  profileName: string | null;
  phone: string;
  email: string | null;
  stageId: string | null;
  optedOut: boolean;
  blocked: boolean;
  lastInboundAt: string | null;
  createdAt: string;
  tagIds: string[];
  conversation: { id: string; status: string; assigneeId: string | null; lastMessageAt: Date | null } | null;
};

export function Contacts({ rows, total, page, pageSize, filter, boot }: { rows: Row[]; total: number; page: number; pageSize: number; filter: { q: string; tag: string; stage: string; status: string }; boot: Bootstrap }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const toast = useToast();
  const [tool, setTool] = useState<"import" | "dups" | null>(null);
  const [pending, start] = useTransition();
  const [q, setQ] = useState(filter.q);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  useEffect(() => setSel(new Set()), [rows]);

  const go = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    if (!("p" in patch)) p.delete("p");
    start(() => router.replace(`${path}${p.size ? `?${p}` : ""}`, { scroll: false }));
  };
  // busca com espera curta enquanto digita
  useEffect(() => {
    if (q === filter.q) return;
    const t = setTimeout(() => go({ q: q.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const stage = (id: string | null) => boot.stages.find((s) => s.id === id);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const exportUrl = `/api/afiliado/whatsapp/contacts/export?${new URLSearchParams(Object.entries({ q: filter.q, tag: filter.tag, stage: filter.stage, status: filter.status }).filter(([, v]) => v && v !== "all"))}`;
  const allOnPage = rows.length > 0 && rows.every((r) => sel.has(r.id));

  async function bulk(body: Record<string, unknown>, done: string) {
    setWorking(true);
    let ok = 0;
    for (const id of sel) {
      try {
        await contactAction(id, body);
        ok++;
      } catch {
        // segue com os outros
      }
    }
    setWorking(false);
    toast({ tone: ok === sel.size ? "ok" : "error", text: ok === sel.size ? `${done} em ${ok} contato${ok > 1 ? "s" : ""}` : `Feito em ${ok} de ${sel.size}` });
    router.refresh();
  }

  return (
    <>
      <PageHeader
        title="Contatos"
        description="Todos que já falaram com a agência pelo WhatsApp, com etapa do funil e etiquetas."
        actions={
          boot.me.isAdmin && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn("ghost", "sm")} onClick={() => setTool("dups")}>
                <GitMerge className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Repetidos</span>
              </button>
              <button type="button" className={btn("secondary", "sm")} onClick={() => setTool("import")}>
                <Upload className="h-3.5 w-3.5" /> Importar
              </button>
              <a className={btn("secondary", "sm")} href={exportUrl} download aria-label="Exportar CSV">
                <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Exportar</span>
              </a>
            </div>
          )
        }
      />
      <PageBody>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-wa-faint" />
            <input className={cx(input, "pl-9")} placeholder="Nome, telefone ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar contato" />
          </div>
          <select className={cx(select, "min-w-0 flex-1 basis-[140px] sm:max-w-[180px] sm:flex-none sm:basis-auto")} value={filter.stage} onChange={(e) => go({ stage: e.target.value })} aria-label="Etapa">
            <option value="">Todas as etapas</option>
            {boot.stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select className={cx(select, "min-w-0 flex-1 basis-[140px] sm:max-w-[180px] sm:flex-none sm:basis-auto")} value={filter.tag} onChange={(e) => go({ tag: e.target.value })} aria-label="Etiqueta">
            <option value="">Todas as etiquetas</option>
            {boot.tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select className={cx(select, "min-w-0 flex-1 basis-[140px] sm:max-w-[180px] sm:flex-none sm:basis-auto")} value={filter.status} onChange={(e) => go({ status: e.target.value === "all" ? "" : e.target.value })} aria-label="Situação">
            <option value="all">Todos</option>
            <option value="optedOut">Descadastrados</option>
            <option value="blocked">Bloqueados</option>
            <option value="noStage">Sem etapa</option>
          </select>
          <span className="ml-auto flex items-center gap-2 text-[13px] text-wa-muted tabular-nums">
            {pending && <Spinner />}
            {total.toLocaleString("pt-BR")} contato{total === 1 ? "" : "s"}
          </span>
        </div>

        {sel.size > 0 && (
          <div className="wa-pop sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-wa-elev px-3 py-2 ring-1 ring-wa-line">
            <span className="text-[13px] font-semibold">{sel.size} selecionado{sel.size > 1 ? "s" : ""}</span>
            <BulkMenu label="Etiqueta" icon={<Tag className="h-3.5 w-3.5" />} title="Adicionar etiqueta" disabled={working} items={boot.tags} onPick={(t) => bulk({ action: "tag_add", tagId: t.id }, `Etiqueta ${t.name} adicionada`)} />
            <BulkMenu label="Mover de etapa" title="Mover para" disabled={working} items={boot.stages} onPick={(st) => bulk({ action: "stage", stageId: st.id }, `Movidos para ${st.name}`)} />
            {working && <Spinner />}
            <button type="button" className={btn("ghost", "xs", "ml-auto")} onClick={() => setSel(new Set())}>
              Limpar seleção
            </button>
          </div>
        )}

        {!rows.length ? (
          <Empty icon={<Users className="h-6 w-6" />} title={total || filter.q || filter.tag || filter.stage ? "Ninguém com esse filtro" : "Nenhum contato ainda"} className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line">
            {(filter.q || filter.tag || filter.stage || filter.status !== "all") && (
              <button
                type="button"
                className={btn("secondary", "sm", "mt-1")}
                onClick={() => {
                  setQ("");
                  go({ q: "", tag: "", stage: "", status: "" });
                }}
              >
                Limpar filtros
              </button>
            )}
            {!filter.q && !filter.tag && !filter.stage && filter.status === "all" && (
              <>
                Os contatos aparecem aqui assim que alguém manda mensagem para o número da agência.
                <br />
                Já tem uma lista de clientes? Traga de uma vez em <button type="button" className="font-semibold text-wa-accent hover:underline" onClick={() => setTool("import")}>Importar planilha</button>.
              </>
            )}
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-2xl bg-wa-panel ring-1 ring-wa-line">
            <table className="w-full text-left text-[13.5px]">
              <thead className="border-b border-wa-line bg-wa-sunken/60 text-[12px] text-wa-muted">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--wa-accent)]" aria-label="Selecionar todos desta página" checked={allOnPage} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />
                  </th>
                  <th className="px-2 py-2.5 font-semibold">Contato</th>
                  <th className="hidden px-2 py-2.5 font-semibold md:table-cell">Etapa</th>
                  <th className="hidden px-2 py-2.5 font-semibold lg:table-cell">Etiquetas</th>
                  <th className="hidden px-2 py-2.5 font-semibold sm:table-cell">Última mensagem</th>
                  <th className="w-12 px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-wa-line">
                {rows.map((r) => {
                  const st = stage(r.stageId);
                  return (
                    <tr key={r.id} className={cx("transition-colors hover:bg-wa-hover/60", sel.has(r.id) && "bg-wa-accent-soft/40")}>
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--wa-accent)]"
                          aria-label={`Selecionar ${r.name}`}
                          checked={sel.has(r.id)}
                          onChange={(e) =>
                            setSel((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(r.id);
                              else n.delete(r.id);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar name={r.name} size={36} />
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {r.name} {r.optedOut && <span className={badge("warn", "ml-1")}>Descadastrado</span>} {r.blocked && <span className={badge("danger", "ml-1")}>Bloqueado</span>}
                            </p>
                            <p className="truncate text-[12px] text-wa-muted">
                              {r.phone}
                              {r.email ? ` · ${r.email}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-2 py-2.5 md:table-cell">
                        {st ? (
                          <span className="inline-flex items-center gap-1.5 text-[13px]">
                            <span className="h-2 w-2 rounded-full" style={{ background: st.color }} />
                            {st.name}
                          </span>
                        ) : (
                          <span className="text-wa-faint">Sem etapa</span>
                        )}
                      </td>
                      <td className="hidden px-2 py-2.5 lg:table-cell">
                        <div className="flex flex-wrap gap-1">
                          {r.tagIds.map((id) => {
                            const t = boot.tags.find((x) => x.id === id);
                            return t ? (
                              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-wa-sunken px-2 py-0.5 text-[11.5px] ring-1 ring-wa-line">
                                <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.color }} />
                                {t.name}
                              </span>
                            ) : null;
                          })}
                        </div>
                      </td>
                      <td className="hidden px-2 py-2.5 text-wa-muted sm:table-cell">{r.lastInboundAt ? ago(r.lastInboundAt) : "Nunca respondeu"}</td>
                      <td className="px-3 py-2.5 text-right">
                        {r.conversation ? (
                          <Link href={`/afiliado/whatsapp?c=${r.conversation.id}`} className={btn("ghost", "xs")} aria-label={`Abrir conversa com ${r.name}`} title="Abrir conversa">
                            <MessageCircle className="h-4 w-4" />
                          </Link>
                        ) : (
                          <Link
                            href={`/afiliado/whatsapp?${new URLSearchParams({ novo: r.phone, nome: r.name })}`}
                            className={btn("ghost", "xs")}
                            aria-label={`Começar conversa com ${r.name}`}
                            title="Começar conversa (com um modelo aprovado)"
                          >
                            <MessageCirclePlus className="h-4 w-4" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <nav className="mt-4 flex items-center justify-center gap-2" aria-label="Páginas">
            <button type="button" className={btn("secondary", "sm")} disabled={page <= 1} onClick={() => go({ p: String(page - 1) })}>
              <ChevronLeft className="h-4 w-4" /> Anterior
            </button>
            <span className="text-[13px] text-wa-muted tabular-nums">
              Página {page} de {pages}
            </span>
            <button type="button" className={btn("secondary", "sm")} disabled={page >= pages} onClick={() => go({ p: String(page + 1) })}>
              Próxima <ChevronRight className="h-4 w-4" />
            </button>
          </nav>
        )}
      </PageBody>
      <ImportDialog open={tool === "import"} onClose={() => setTool(null)} boot={boot} />
      <DuplicatesDialog open={tool === "dups"} onClose={() => setTool(null)} />
    </>
  );
}

function BulkMenu({ label, icon, title, items, disabled, onPick }: { label: string; icon?: ReactNode; title: string; items: { id: string; name: string; color: string }[]; disabled?: boolean; onPick: (i: { id: string; name: string; color: string }) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" className={btn("secondary", "xs")} disabled={disabled || !items.length} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {icon} {label}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={220}>
        <MenuLabel>{title}</MenuLabel>
        {items.map((i) => (
          <MenuItem
            key={i.id}
            icon={<span className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} />}
            onClick={() => {
              setOpen(false);
              onPick(i);
            }}
          >
            {i.name}
          </MenuItem>
        ))}
      </Popover>
    </>
  );
}
