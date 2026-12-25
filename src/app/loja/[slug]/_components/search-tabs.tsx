"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/components/ui";

type Tab = { key: string; label: string; icon: ReactNode; content: ReactNode };

/** Abas de busca por produto, com ícone e nome sobre a foto do topo. */
export function SearchTabs({ tabs, aside }: { tabs: Tab[]; aside?: string }) {
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  return (
    <div>
      <div className="mb-3 flex items-end justify-between gap-8">
      <div className="no-scrollbar flex max-w-full gap-5 overflow-x-auto sm:gap-8" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            id={`aba-${t.key}`}
            type="button"
            role="tab"
            aria-selected={active === t.key}
            aria-controls={`painel-${t.key}`}
            onClick={() => setActive(t.key)}
            className={cn("inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap max-sm:h-14 max-sm:flex-1 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:text-[15px] border-b-2 text-[16px] font-semibold transition", active === t.key ? "border-white text-white" : "border-transparent text-white/80 hover:text-white")}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>
        {aside && <p className="whitespace-pre pb-2 text-[15px] font-medium text-white/90 max-lg:hidden">{aside}</p>}
      </div>
      {tabs.map((t) => (
        <div key={t.key} hidden={t.key !== active} role="tabpanel" id={`painel-${t.key}`} aria-labelledby={`aba-${t.key}`}>
          {t.content}
        </div>
      ))}
    </div>
  );
}
