"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BarChart3, Bot, Contact, FileText, Keyboard, Loader2, Megaphone, MessageSquare, MessageSquarePlus, Moon, Search, Settings, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { cx } from "../styles";
import { cycleTheme, Dialog, isMac, Kbd } from "../ui";
import { api } from "./api";
import { listTime } from "./util";

type SearchResult = {
  contacts: { conversationId: string; name: string; phone: string; status: string }[];
  messages: { id: string; conversationId: string; body: string; direction: string; createdAt: string; name: string }[];
};

type Item = { key: string; icon: ReactNode; title: ReactNode; sub?: ReactNode; hint?: ReactNode; run: () => void; group: string };

export function CommandPalette({ open, onClose, onOpenConversation, onNew, onHelp, isAdmin }: { open: boolean; onClose: () => void; onOpenConversation: (id: string, messageId?: string) => void; onNew: () => void; onHelp: () => void; isAdmin: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [idx, setIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setRes(null);
      setIdx(0);
    }
  }, [open]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRes(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<SearchResult>(`/api/afiliado/whatsapp/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => setRes(r))
        .catch(() => null)
        // a busca cancelada não apaga o indicador da busca que a substituiu
        .finally(() => !ctrl.signal.aborted && setLoading(false));
    }, 220);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const commands: Item[] = useMemo(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };
    const all: (Item & { admin?: boolean })[] = [
      { key: "new", group: "Ações", icon: <MessageSquarePlus />, title: "Nova conversa", run: () => (onClose(), onNew()) },
      { key: "theme", group: "Ações", icon: <Moon />, title: "Alternar tema claro/escuro", run: () => (onClose(), cycleTheme()) },
      { key: "help", group: "Ações", icon: <Keyboard />, title: "Atalhos de teclado", hint: <Kbd>?</Kbd>, run: () => (onClose(), onHelp()) },
      { key: "contacts", group: "Ir para", icon: <Contact />, title: "Contatos", run: go("/afiliado/whatsapp/contatos") },
      { key: "auto", group: "Ir para", icon: <Bot />, title: "Automações", run: go("/afiliado/whatsapp/automacoes"), admin: true },
      { key: "bc", group: "Ir para", icon: <Megaphone />, title: "Disparos", run: go("/afiliado/whatsapp/disparos"), admin: true },
      { key: "tpl", group: "Ir para", icon: <FileText />, title: "Modelos", run: go("/afiliado/whatsapp/modelos"), admin: true },
      { key: "rep", group: "Ir para", icon: <BarChart3 />, title: "Relatórios", run: go("/afiliado/whatsapp/relatorios"), admin: true },
      { key: "cfg", group: "Ir para", icon: <Settings />, title: "Configurações", run: go("/afiliado/whatsapp/configuracoes") },
    ];
    return all.filter((c) => !c.admin || isAdmin);
  }, [isAdmin, onClose, onNew, onHelp, router]);

  const items: Item[] = useMemo(() => {
    const term = q.trim().toLowerCase();
    const out: Item[] = [];
    if (res) {
      for (const c of res.contacts)
        out.push({ key: `c${c.conversationId}`, group: "Contatos", icon: <User />, title: c.name, sub: c.phone, hint: c.status === "CLOSED" ? "Encerrada" : c.status === "SNOOZED" ? "Adiada" : undefined, run: () => (onClose(), onOpenConversation(c.conversationId)) });
      for (const m of res.messages)
        out.push({
          key: `m${m.id}`,
          group: "Mensagens",
          icon: <MessageSquare />,
          title: m.name,
          sub: <Highlight text={m.body} term={q.trim()} />,
          hint: listTime(m.createdAt),
          run: () => (onClose(), onOpenConversation(m.conversationId, m.id)),
        });
    }
    out.push(...commands.filter((c) => !term || String(c.title).toLowerCase().includes(term)));
    return out;
  }, [res, commands, q, onClose, onOpenConversation]);

  useEffect(() => setIdx(0), [items.length]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${idx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  let lastGroup = "";
  return (
    <Dialog open={open} onClose={onClose} title="Buscar e comandos" size="md" bare>
      <div className="-mx-5 -mt-4">
        <div data-wa-palette className="flex items-center gap-2 border-b border-wa-line px-4">
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-wa-faint" /> : <Search className="h-4 w-4 text-wa-faint" />}
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                items[idx]?.run();
              }
            }}
            placeholder="Buscar contatos, mensagens ou comandos…"
            aria-label="Buscar"
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-wa-text outline-none placeholder:text-wa-faint"
          />
          <button type="button" onClick={onClose} className="rounded-md" aria-label="Fechar (Esc)">
            <Kbd>Esc</Kbd>
          </button>
        </div>
        <div ref={listRef} className="wa-scroll max-h-[min(60dvh,460px)] overflow-y-auto p-2" role="listbox">
          {q.trim().length >= 2 && res && !res.contacts.length && !res.messages.length && <p className="px-3 py-3 text-[13px] text-wa-muted">Nenhum contato ou mensagem com “{q.trim()}”.</p>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <div key={it.key}>
                {head && <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-wa-faint">{head}</p>}
                <button
                  type="button"
                  data-idx={i}
                  role="option"
                  aria-selected={i === idx}
                  onMouseMove={() => setIdx(i)}
                  onClick={it.run}
                  className={cx("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 [&>svg]:text-wa-muted", i === idx && "bg-wa-accent-soft")}
                >
                  {it.icon}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold">{it.title}</span>
                    {it.sub && <span className="block truncate text-[12px] text-wa-muted">{it.sub}</span>}
                  </span>
                  {it.hint && <span className="shrink-0 text-[11px] text-wa-faint">{it.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}

function Highlight({ text, term }: { text: string; term: string }) {
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0 || !term) return <>{text}</>;
  const start = Math.max(0, i - 30);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, i)}
      <mark className="rounded bg-[color-mix(in_oklab,var(--wa-warn)_30%,transparent)] px-0.5 text-inherit">{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length, i + term.length + 80)}
    </>
  );
}

export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mod = isMac() ? "⌘" : "Ctrl";
  const groups: { title: string; items: [ReactNode, string][] }[] = [
    {
      title: "Geral",
      items: [
        [<><Kbd>{mod}</Kbd> <Kbd>K</Kbd></>, "Buscar contatos, mensagens e comandos"],
        [<Kbd key="s">/</Kbd>, "Buscar na lista de conversas"],
        [<Kbd key="q">?</Kbd>, "Mostrar estes atalhos"],
        [<Kbd key="e">Esc</Kbd>, "Fechar janela ou sair do campo"],
      ],
    },
    {
      title: "Navegar",
      items: [
        [<><Kbd>J</Kbd> <Kbd>K</Kbd></>, "Próxima / anterior conversa"],
        [<><Kbd>Alt</Kbd> <Kbd>↓</Kbd> <Kbd>↑</Kbd></>, "Próxima / anterior (mesmo escrevendo)"],
        [<Kbd key="i">I</Kbd>, "Mostrar ou esconder o painel do contato"],
      ],
    },
    {
      title: "Conversa",
      items: [
        [<Kbd key="r">R</Kbd>, "Responder"],
        [<Kbd key="n">N</Kbd>, "Escrever nota interna"],
        [<Kbd key="a">A</Kbd>, "Atribuir a mim"],
        [<Kbd key="e2">E</Kbd>, "Encerrar conversa"],
        [<Kbd key="o">O</Kbd>, "Reabrir conversa"],
        [<Kbd key="z">S</Kbd>, "Adiar"],
        [<Kbd key="t">T</Kbd>, "Enviar modelo aprovado"],
      ],
    },
    {
      title: "Várias de uma vez",
      items: [
        [<Kbd key="x">X</Kbd>, "Marcar ou desmarcar a conversa aberta"],
        [<><Kbd>Shift</Kbd> clique</>, "Marcar um intervalo da lista"],
        [<Kbd key="esc">Esc</Kbd>, "Desmarcar todas"],
      ],
    },
    {
      title: "Escrevendo",
      items: [
        [<Kbd key="en">Enter</Kbd>, "Enviar"],
        [<><Kbd>Shift</Kbd> <Kbd>Enter</Kbd></>, "Nova linha"],
        [<><Kbd>{mod}</Kbd> <Kbd>Enter</Kbd></>, "Enviar (também no celular)"],
        [<Kbd key="sl">/</Kbd>, "Respostas rápidas"],
        [<Kbd key="at">@</Kbd>, "Chamar alguém da equipe (na nota)"],
        [<span key="fmt" className="font-mono text-[12px]">*negrito* _itálico_ ~riscado~</span>, "Formatação do WhatsApp"],
      ],
    },
  ];
  return (
    <Dialog open={open} onClose={onClose} title="Atalhos de teclado" size="lg">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-wa-faint">{g.title}</h3>
            <dl className="space-y-1.5">
              {g.items.map(([k, d], i) => (
                <div key={i} className="flex items-center justify-between gap-3 text-[13px]">
                  <dt className="text-wa-muted">{d}</dt>
                  <dd className="flex shrink-0 items-center gap-1">{k}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
