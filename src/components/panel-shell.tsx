"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "./ui";
import { MeshBackground, PlainBackground } from "./mesh-background";

export type NavItem = { href: string; label: string; icon?: ReactNode; exact?: boolean; /** Título do grupo no menu (itens seguidos com o mesmo grupo ficam juntos). */ group?: string; /** Aparece na barra de atalhos do celular. */ tab?: boolean };

const activeItem = (pathname: string, i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"));

/** Menu com itens agrupados por assunto (painel do afiliado). */
function GroupedNav({ nav, isActive, onNavigate }: { nav: NavItem[]; isActive: (i: NavItem) => boolean; onNavigate?: () => void }) {
  const groups: { title?: string; items: NavItem[] }[] = [];
  for (const i of nav) {
    const last = groups[groups.length - 1];
    if (last && last.title === i.group) last.items.push(i);
    else groups.push({ title: i.group, items: [i] });
  }
  return (
    <nav aria-label="Menu do painel" className="flex flex-col gap-4 [@media(max-height:820px)]:gap-2.5">
      {groups.map((g, n) => (
        <div key={g.title ?? n}>
          {g.title && <p className="mb-1 px-3 text-[11px] font-semibold text-ink/45">{g.title}</p>}
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const on = isActive(i);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-3 rounded-xl px-3 text-[14px] transition-colors [&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:shrink-0 [@media(max-height:820px)]:h-8",
                      on ? "bg-brand font-semibold text-brand-fg" : "font-medium text-ink/70 hover:bg-ink/[0.05] hover:text-ink",
                    )}
                  >
                    {i.icon}
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Atalhos fixos na base da tela (celular): os itens marcados com `tab` e o menu completo. */
function TabBar({ nav, open, onMenu }: { nav: NavItem[]; open: boolean; onMenu: () => void }) {
  const pathname = usePathname();
  const item = "flex h-14 flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold [&>svg]:h-5 [&>svg]:w-5";
  return (
    <nav aria-label="Atalhos" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-white px-2 pb-[max(env(safe-area-inset-bottom),4px)] pt-1 lg:hidden">
      {nav
        .filter((i) => i.tab)
        .map((i) => {
          const on = !open && activeItem(pathname, i);
          return (
            <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={cn(item, on ? "text-brand-ink" : "text-ink/55")}>
              {i.icon}
              {i.label}
            </Link>
          );
        })}
      <button type="button" onClick={onMenu} aria-expanded={open} className={cn(item, open ? "text-brand-ink" : "text-ink/55")}>
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
        {open ? "Fechar" : "Menu"}
      </button>
    </nav>
  );
}

/** Lista de links do menu lateral (vidro). */
export function PanelNav({ nav, onNavigate }: { nav: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive = (i: NavItem) => activeItem(pathname, i);
  if (nav.some((i) => i.group)) return <GroupedNav nav={nav} isActive={isActive} onNavigate={onNavigate} />;
  return (
    <nav className="flex flex-col gap-0.5">
      {nav.map((i) => {
        const on = isActive(i);
        return (
          <Link
            key={i.href}
            href={i.href}
            onClick={onNavigate}
            aria-current={on ? "page" : undefined}
            className={cn(
              "group relative flex h-10 shrink-0 items-center gap-3 rounded-2xl px-3.5 text-[14px] font-medium transition-all duration-200 [@media(max-height:760px)]:h-9",
              on
                ? "bg-white/90 font-semibold text-ink shadow-[0_8px_24px_-12px_rgba(20,20,40,0.35),inset_0_1px_0_rgba(255,255,255,1)]"
                : "text-ink/60 hover:bg-white/45 hover:text-ink",
            )}
          >
            <span
              className={cn(
                "grid h-8 w-8 place-items-center rounded-xl transition [&>svg]:h-[17px] [&>svg]:w-[17px]",
                on ? "bg-brand text-brand-fg shadow-[0_6px_14px_-6px_var(--color-brand)]" : "bg-white/40 text-ink/60 group-hover:bg-white/70 group-hover:text-ink",
              )}
            >
              {i.icon}
            </span>
            {i.label}
            {on && <span className="absolute right-3 h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Menu lateral flutuante em vidro (computador). Também usado ao lado do WhatsApp. */
export function PanelAside({ brand, badge, search, nav, user, footer, className }: { search?: ReactNode; brand: ReactNode; badge?: ReactNode; nav: NavItem[]; user: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <aside className={cn("glass glass-edge z-20 flex-col rounded-[30px] px-3 py-5 text-ink", className)}>
      <div className="mb-2 px-3">{brand}</div>
      {badge && <div className={cn("px-3", search ? "mb-3" : "mb-5")}>{badge}</div>}
      {search && <div className="mb-3">{search}</div>}
      <div className="no-scrollbar -mx-1 flex-1 overflow-y-auto px-1">
        <PanelNav nav={nav} />
      </div>
      <div className="mt-4 rounded-[22px] bg-white/55 p-3.5 text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-white/60">{user}</div>
      {footer}
    </aside>
  );
}

/**
 * Estrutura dos painéis (Subrinho e Afiliado) em vidro ("liquid glass"): fundo com gradiente vivo
 * nas cores da marca, menu lateral flutuante translúcido e conteúdo em cartões de vidro (os
 * componentes do kit viram vidro dentro de `.glass-ui` — ver globals.css).
 */
export function PanelShell({
  brand,
  badge,
  nav,
  user,
  children,
  footer,
  backdrop,
  plain,
  search,
  searchCompact,
}: {
  /** Botão de busca no menu lateral e a versão só com ícone para o topo do celular. */
  search?: ReactNode;
  searchCompact?: ReactNode;
  /** Foto do fundo (fica bem desfocada). */
  backdrop?: string | null;
  /** Fundo liso e neutro, sem foto nem sombras coloridas (painel do afiliado). */
  plain?: boolean;
  brand: ReactNode;
  badge?: ReactNode;
  nav: NavItem[];
  user: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const tabs = nav.some((i) => i.tab);

  return (
    <div className={cn(plain && "glass-plain", "glass-ui relative min-h-screen text-ink lg:grid lg:grid-cols-[288px_1fr]")}>
      {plain ? <PlainBackground /> : <MeshBackground image={backdrop} />}

      {/* Menu lateral (desktop): vidro flutuante */}
      <PanelAside brand={brand} badge={badge} search={search} nav={nav} user={user} footer={footer} className="sticky top-3 m-3 hidden h-[calc(100vh-1.5rem)] lg:flex" />

      {/* Topo (mobile): vidro */}
      <header className="glass sticky top-0 z-30 flex h-16 items-center justify-between px-4 lg:hidden">
        <div className="min-w-0">{brand}</div>
        {searchCompact}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(tabs ? "hidden" : "inline-flex", "h-10 items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-semibold text-white shadow-[0_8px_20px_-10px_rgba(0,0,0,0.6)]")}
          aria-expanded={open}
        >
          {open ? <X className="h-4 w-4" aria-hidden /> : <Menu className="h-4 w-4" aria-hidden />}
          {open ? "Fechar" : "Menu"}
        </button>
      </header>
      {open && (
        <div className={cn("fixed inset-x-3 top-[4.5rem] z-30 overflow-y-auto rounded-[28px] lg:hidden", tabs ? "max-h-[calc(100dvh-9.25rem)]" : "max-h-[calc(100vh-5.5rem)]", plain ? "bg-white shadow-[0_30px_80px_-20px_rgba(20,20,40,0.5)] ring-1 ring-black/[0.06]" : "p-3")}>
          <div className={cn("rounded-[28px] p-3", !plain && "glass glass-edge")}>
            {badge && <div className={plain ? "mb-2 px-3" : "mb-4 px-3 pt-2"}>{badge}</div>}
            <PanelNav nav={nav} onNavigate={() => setOpen(false)} />
            <div className={cn("text-sm", plain ? "mt-3 border-t border-line px-2 pb-1 pt-3" : "mt-4 rounded-[22px] bg-white/55 p-3.5 ring-1 ring-white/60")}>{user}</div>
          </div>
        </div>
      )}

      {tabs && <TabBar nav={nav} open={open} onMenu={() => setOpen((v) => !v)} />}

      <main className={cn("min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-9", tabs && "max-lg:pb-28")}>
        <div className="mx-auto max-w-[1240px]">{children}</div>
      </main>
    </div>
  );
}
