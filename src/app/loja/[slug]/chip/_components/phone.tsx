/** Moldura de celular desenhada em CSS (sem imagem), com barra de status. O tamanho vem da largura. */
import type { ReactNode } from "react";
import { cn } from "@/components/ui";

export function Bars({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 12" className={cn("h-[11px] w-[17px]", className)} fill="currentColor" aria-hidden>
      {[3, 5.5, 8.5, 12].map((h, i) => (
        <rect key={h} x={i * 4.8} y={12 - h} width="3.4" height={h} rx="1" className="phone-bar" style={{ animationDelay: `${i * 130}ms` }} />
      ))}
    </svg>
  );
}

export function Phone({ time, children, className, light }: { time?: string; children: ReactNode; className?: string; light?: boolean }) {
  return (
    <div className={cn("aspect-[9/18.6] rounded-[2.9rem] bg-[#08090b] p-[9px] shadow-[inset_0_0_0_1.5px_rgba(255,255,255,.22),0_50px_90px_-30px_rgba(0,0,0,.75)]", className)} aria-hidden>
      <div className={cn("relative h-full overflow-hidden rounded-[2.35rem] [container-type:inline-size]", light ? "bg-[#f3f3f5] text-[#0a0a0b]" : "bg-[#15161a] text-white")}>
        {children}
        <div className="absolute inset-x-0 top-0 z-20 flex h-11 items-center justify-between px-[8cqw] pt-1 text-[clamp(10px,5.2cqw,14px)] font-semibold tabular">
          <span suppressHydrationWarning>{time}</span>
          <span className="flex items-center gap-1.5">
            <Bars />
            <span className="block h-[11px] w-[21px] rounded-[3.5px] border border-current p-[1.5px]">
              <span className="block h-full w-4/5 rounded-[1.5px] bg-current" />
            </span>
          </span>
        </div>
        <div className="absolute left-1/2 top-2.5 z-20 h-[9.5cqw] w-[31cqw] -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}
