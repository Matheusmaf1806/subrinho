"use client";

/**
 * Todo clique que troca de página responde na hora: a barra no topo aparece no mesmo instante. Se a troca
 * não acontecer em alguns segundos (rede oscilou, resposta presa), abre o endereço do jeito tradicional,
 * para nenhum clique morrer.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { navTarget, patience } from "@/lib/nav-click";

export function NavFeedback() {
  const path = usePathname();
  const query = useSearchParams().toString();
  const [state, setState] = useState<"idle" | "going" | "done">("idle");
  const plan = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clear = () => {
      if (plan.current) clearTimeout(plan.current);
      plan.current = null;
    };
    // window: roda depois dos cliques dos componentes, já sabendo se alguém tratou o evento
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const from = window.location.href;
      const to = navTarget({ button: e.button, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey }, { href: a.href, target: a.target, download: a.hasAttribute("download") }, from);
      if (!to) return;
      clear();
      setState("going");
      if (e.defaultPrevented)
        plan.current = setTimeout(() => {
          if (window.location.href === from) window.location.assign(to.href);
        }, patience(to, from));
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      // busca (GET): leva a outra página; os outros formulários têm o próprio aviso
      if (f.method === "get" && !f.target) setState("going");
    };
    const onShow = () => {
      clear();
      setState("idle");
    };
    window.addEventListener("click", onClick);
    window.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onShow);
    return () => {
      clear();
      window.removeEventListener("click", onClick);
      window.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  // chegou: a barra completa e some
  useEffect(() => {
    if (plan.current) clearTimeout(plan.current);
    plan.current = null;
    setState((s) => (s === "going" ? "done" : s));
    const t = setTimeout(() => setState((s) => (s === "done" ? "idle" : s)), 450);
    return () => clearTimeout(t);
  }, [path, query]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[95] h-[3px] print:hidden">
      <div key={state === "idle" ? "idle" : "run"} data-state={state} className="nav-bar h-full bg-accent" />
    </div>
  );
}
