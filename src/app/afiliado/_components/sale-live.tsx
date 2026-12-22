"use client";

/**
 * Venda nova: a página se atualiza sozinha e, quando entra um pedido pago que esta pessoa ainda não viu
 * neste navegador, mostra um aviso com confete. Na primeira visita só guarda o ponto de partida.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PartyPopper, X } from "lucide-react";
import { money } from "@/components/charts/shared";

type Sale = { id: string; paidAt: number; customer: string; commission: number };

function confetti(canvas: HTMLCanvasElement, color: string) {
  const g = canvas.getContext("2d");
  if (!g) return () => {};
  const w = (canvas.width = innerWidth);
  const h = (canvas.height = innerHeight);
  const colors = [color, color, "#0a0a0b", "#c9c9cf"];
  const bits = Array.from({ length: 150 }, (_, i) => ({
    x: i % 2 ? w : 0,
    y: h * 0.75,
    vx: (i % 2 ? -1 : 1) * (4 + Math.random() * (w / 95)),
    vy: -(9 + Math.random() * 13),
    s: 5 + Math.random() * 6,
    a: Math.random() * 6,
    c: colors[i % 4],
  }));
  let raf = 0;
  let n = 0;
  const tick = () => {
    g.clearRect(0, 0, w, h);
    if (n++ > 200) return;
    for (const b of bits) {
      b.x += b.vx *= 0.985;
      b.y += b.vy += 0.33;
      b.a += 0.12;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.a);
      g.fillStyle = b.c;
      g.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      g.restore();
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => cancelAnimationFrame(raf);
}

export function SaleLive({ agency, sales, color }: { agency: string; sales: Sale[]; color: string }) {
  const router = useRouter();
  const [fresh, setFresh] = useState<Sale[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [router]);

  const newest = Math.max(0, ...sales.map((s) => s.paidAt));
  useEffect(() => {
    const key = `painel:ultima-venda:${agency}`;
    try {
      const last = localStorage.getItem(key);
      localStorage.setItem(key, String(Math.max(newest, Number(last ?? 0))));
      if (last === null) return;
      const news = sales.filter((s) => s.paidAt > Number(last));
      if (news.length) setFresh(news);
    } catch {
      // navegador sem armazenamento: fica sem o aviso
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, agency]);

  useEffect(() => {
    if (!fresh.length || !canvas.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return confetti(canvas.current, color);
  }, [fresh, color]);

  const total = fresh.reduce((a, s) => a + s.commission, 0);
  return (
    <div role="status">
      {fresh.length > 0 && (
        <>
          <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-50 h-full w-full" />
          <div className="sale-toast fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-center gap-4 rounded-3xl bg-white p-4 text-ink shadow-[0_30px_80px_-20px_rgba(0,0,0,0.5)] ring-1 ring-black/[0.06] lg:bottom-8">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand text-brand-fg" aria-hidden>
              <PartyPopper className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{fresh.length === 1 ? `Venda nova para ${fresh[0].customer}!` : `${fresh.length} vendas novas!`}</p>
              <p className="text-sm text-muted">
                Você ganhou <strong className="text-ink">{money(total)}</strong> de comissão.
              </p>
            </div>
            <button type="button" onClick={() => setFresh([])} aria-label="Fechar aviso" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface hover:bg-surface-2">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
