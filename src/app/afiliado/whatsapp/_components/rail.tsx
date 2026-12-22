"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowLeft, BarChart3, Bot, Contact, FileText, Inbox, Keyboard, Magnet, Maximize2, Megaphone, Minimize2, Moon, Settings, Sun, X } from "lucide-react";
import { setWhatsappFullscreen } from "../actions";
import { AppMenuSection } from "./pwa";
import { cx } from "./styles";
import { applySavedTheme, Avatar, cycleTheme, MenuItem, MenuLabel, Popover, Switch, ThemeSwitcher, useToast } from "./ui";

type Item = { href: string; label: string; icon: ReactNode; exact?: boolean; admin?: boolean };

const ITEMS: Item[] = [
  { href: "/afiliado/whatsapp", label: "Caixa de entrada", icon: <Inbox />, exact: true },
  { href: "/afiliado/whatsapp/contatos", label: "Contatos", icon: <Contact /> },
  { href: "/afiliado/whatsapp/captacao", label: "Captação", icon: <Magnet />, admin: true },
  { href: "/afiliado/whatsapp/automacoes", label: "Automações", icon: <Bot />, admin: true },
  { href: "/afiliado/whatsapp/disparos", label: "Disparos", icon: <Megaphone />, admin: true },
  { href: "/afiliado/whatsapp/modelos", label: "Modelos", icon: <FileText />, admin: true },
  { href: "/afiliado/whatsapp/relatorios", label: "Relatórios", icon: <BarChart3 />, admin: true },
  { href: "/afiliado/whatsapp/configuracoes", label: "Configurações", icon: <Settings /> },
];

export function Rail({ user, agency, logo, initialAway, fullscreen }: { user: { name: string; email: string; isAdmin: boolean }; agency: string; logo: string | null; initialAway: boolean; fullscreen: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [switching, startSwitch] = useTransition();
  const toggleFullscreen = () =>
    startSwitch(async () => {
      await setWhatsappFullscreen(!fullscreen);
      router.refresh();
    });
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [away, setAway] = useState(initialAway);
  const [dark, setDark] = useState(false);
  const meRef = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const items = ITEMS.filter((i) => !i.admin || user.isAdmin);
  const active = (i: Item) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"));

  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    const open = () => setDrawer(true);
    window.addEventListener("wa:menu", open);
    const sync = () => setDark(!!document.getElementById("wa-root")?.classList.contains("wa-dark"));
    // chegando do painel por navegação interna o script do layout não roda: aplica o tema salvo aqui
    applySavedTheme();
    sync();
    window.addEventListener("wa:theme", sync);
    return () => {
      window.removeEventListener("wa:menu", open);
      window.removeEventListener("wa:theme", sync);
    };
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [drawer]);

  async function toggleAway(v: boolean) {
    setAway(v);
    const r = await fetch("/api/afiliado/whatsapp/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ away: v }) }).catch(() => null);
    if (!r?.ok) {
      setAway(!v);
      toast({ tone: "error", text: "Não foi possível mudar sua disponibilidade" });
    } else toast({ tone: "info", text: v ? "Você está ausente: não recebe conversas novas" : "Você está disponível" });
  }

  const brand = logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt={agency} className="h-8 w-8 rounded-lg object-contain" />
  ) : (
    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#25D366] text-white shadow-[0_8px_18px_-10px_#25D366]">
      <WhatsGlyph className="h-5 w-5" />
    </span>
  );

  return (
    <>
      {/* Trilho (tablet e computador) */}
      <nav aria-label="WhatsApp" className="relative z-30 hidden w-[68px] shrink-0 flex-col items-center border-r border-wa-line bg-wa-panel py-3 md:flex">
        <Link href="/afiliado/whatsapp" className="mb-4" title={`WhatsApp · ${agency}`} aria-label="Caixa de entrada">
          {brand}
        </Link>
        <ul className="flex flex-1 flex-col items-center gap-1">
          {items.map((i) => (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-label={i.label}
                aria-current={active(i) ? "page" : undefined}
                className={cx(
                  "group relative grid h-11 w-11 place-items-center rounded-xl transition [&_svg]:h-[20px] [&_svg]:w-[20px]",
                  active(i) ? "bg-wa-accent-soft text-wa-accent" : "text-wa-muted hover:bg-wa-hover hover:text-wa-text",
                )}
              >
                {i.icon}
                <span className="wa-shadow pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-wa-elev px-2 py-1 text-xs font-semibold text-wa-text opacity-0 ring-1 ring-wa-line transition group-hover:opacity-100 group-focus-visible:opacity-100">
                  {i.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-center gap-1">
          {/* tela cheia só faz sentido no computador (no celular, no tablet e no app instalado já é tela cheia) */}
          <button
            type="button"
            onClick={toggleFullscreen}
            disabled={switching}
            className="group relative hidden h-10 w-10 place-items-center rounded-xl text-wa-muted transition hover:bg-wa-hover hover:text-wa-text disabled:opacity-50 xl:grid [@media(display-mode:standalone)]:hidden"
            aria-label={fullscreen ? "Mostrar o menu do painel" : "Tela cheia"}
            aria-pressed={fullscreen}
          >
            {fullscreen ? <Minimize2 className="h-[18px] w-[18px]" /> : <Maximize2 className="h-[18px] w-[18px]" />}
            <span className="wa-shadow pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-wa-elev px-2 py-1 text-xs font-semibold text-wa-text opacity-0 ring-1 ring-wa-line transition group-hover:opacity-100 group-focus-visible:opacity-100">
              {fullscreen ? "Mostrar o menu do painel" : "Tela cheia"}
            </span>
          </button>
          <button type="button" onClick={cycleTheme} className="grid h-10 w-10 place-items-center rounded-xl text-wa-muted transition hover:bg-wa-hover hover:text-wa-text" aria-label={dark ? "Usar tema claro" : "Usar tema escuro"} title={dark ? "Tema claro" : "Tema escuro"}>
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <button type="button" ref={meRef} onClick={() => setMenu((v) => !v)} className="mt-1 rounded-full" aria-label="Sua conta e disponibilidade" aria-expanded={menu}>
            <Avatar name={user.name} size={36} online={!away} />
          </button>
        </div>
      </nav>

      <Popover open={menu} onClose={() => setMenu(false)} anchor={meRef} side="top" width={260}>
        <AccountMenu user={user} agency={agency} away={away} onAway={toggleAway} />
      </Popover>

      {/* Gaveta (celular) */}
      {drawer && (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="Menu do WhatsApp">
          <button type="button" className="absolute inset-0 bg-black/45" aria-label="Fechar menu" onClick={() => setDrawer(false)} />
          <div className="wa-pop absolute inset-y-0 left-0 flex w-[min(86vw,320px)] flex-col bg-wa-panel shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-wa-line px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {brand}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">WhatsApp</p>
                  <p className="truncate text-xs text-wa-muted">{agency}</p>
                </div>
              </div>
              <button type="button" onClick={() => setDrawer(false)} className="grid h-9 w-9 place-items-center rounded-lg text-wa-muted hover:bg-wa-hover" aria-label="Fechar menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="wa-scroll flex-1 space-y-0.5 overflow-y-auto p-2">
              {items.map((i) => (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={active(i) ? "page" : undefined}
                    className={cx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition [&_svg]:h-5 [&_svg]:w-5", active(i) ? "bg-wa-accent-soft text-wa-accent" : "text-wa-text hover:bg-wa-hover")}
                  >
                    {i.icon}
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="border-t border-wa-line p-3">
              <AccountMenu user={user} agency={agency} away={away} onAway={toggleAway} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function AccountMenu({ user, agency, away, onAway }: { user: { name: string; email: string }; agency: string; away: boolean; onAway: (v: boolean) => void }) {
  return (
    <div>
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <Avatar name={user.name} size={34} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="truncate text-xs text-wa-muted">{user.email}</p>
        </div>
      </div>
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 hover:bg-wa-hover">
        <span className="text-[13px]">
          <span className="block font-semibold">{away ? "Ausente" : "Disponível"}</span>
          <span className="block text-xs text-wa-muted">{away ? "Não recebe conversas novas" : "Recebe conversas no rodízio"}</span>
        </span>
        <Switch checked={!away} onChange={(v) => onAway(!v)} label="Disponível para atender" />
      </label>
      <MenuLabel>Tema</MenuLabel>
      <div className="px-2.5 pb-2">
        <ThemeSwitcher />
      </div>
      <div className="my-1 border-t border-wa-line" />
      <AppMenuSection />
      <div className="my-1 border-t border-wa-line" />
      <MenuItem icon={<Keyboard />} onClick={() => window.dispatchEvent(new Event("wa:help"))} hint="?">
        Atalhos de teclado
      </MenuItem>
      <Link href="/afiliado" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-wa-hover [&_svg]:h-4 [&_svg]:w-4">
        <ArrowLeft /> Voltar ao painel de {agency}
      </Link>
    </div>
  );
}

export function WhatsGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.87 9.87 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.23 8.25-8.23a8.2 8.2 0 0 1 5.83 2.42 8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.22-8.24 8.22Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.5.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.6.19 1.14.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}
