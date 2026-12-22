"use client";

/** A rota de verdade do cliente num globo: rolar a página faz o avião andar. Sem voo, o globo para no destino. */
import { useEffect, useMemo, useRef } from "react";
import { formatClock } from "@/lib/clock";
import { formatDateBr } from "@/components/date-picker";
import { along, distanceKm, landDots, toVec, type Geo } from "@/lib/globe";
import type { TripRoute } from "@/lib/quote-view";
import { jumpTo, START } from "./jump";
import { useStageProgress } from "./use-stage";

const km = (n: number) => n.toLocaleString("pt-BR");
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const PLANE = "M22 12c0-1-.9-1.7-2-1.7h-5.2L9.6 2H7.4l2.6 8.3H5L3.2 8H1.6l1.1 4-1.1 4h1.6L5 13.7h5L7.4 22h2.2l5.2-8.3H20c1.1 0 2-.7 2-1.7z";

export function RouteGlobe({ route }: { route: TripRoute }) {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLSpanElement>(null);
  const at = useRef(0);
  const paint = useRef<(p: number) => void>(() => {});
  const { stops } = route;
  const from = stops[0];
  const to = stops.at(-1)!;
  const flies = stops.length > 1;
  // cada perna ocupa a sua parte do caminho
  const legs = useMemo(() => {
    const size = stops.slice(1).map((s, i) => distanceKm(stops[i], s));
    const sum = size.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return size.map((d, i) => ({ a: stops[i], b: stops[i + 1], from: acc / sum, to: (acc += d) / sum }));
  }, [stops]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const dots = landDots(1.3);
    const accent = visibleAccent(cv);
    const plane = new Path2D(PLANE);
    let [w, h] = [0, 0];
    const place = (t: number): Geo => {
      const leg = legs.find((l) => t <= l.to) ?? legs.at(-1);
      return leg ? along(leg.a, leg.b, clamp((t - leg.from) / Math.max(1e-6, leg.to - leg.from))) : to;
    };
    const draw = (p: number) => {
      if (!w) return;
      const t = flies ? ease(clamp((p - 0.1) / 0.72)) : 1;
      // a câmera vai um pouco à frente do avião e chega de longe quando não há voo
      const eye = flies ? place(clamp(t * 0.9 + 0.05)) : { lat: to.lat * ease(clamp(p * 1.6)), lon: to.lon - 110 * (1 - ease(clamp(p * 1.6))) };
      const span = flies ? Math.min(1, route.km / 9000) : 0.4;
      const base = Math.min(w * 0.62, h * 0.52) * (1.75 - span * 0.75);
      const R = base * (1 + 0.32 * ease(clamp((p - 0.7) / 0.3)));
      // no computador o globo vai para a direita e deixa o título respirar
      const [cx, cy] = w >= 1024 ? [w * 0.62, h * 0.53] : [w / 2, h * 0.5];
      const [la, lo] = [(eye.lat * Math.PI) / 180, (eye.lon * Math.PI) / 180];
      const [sa, ca, so, co] = [Math.sin(la), Math.cos(la), Math.sin(lo), Math.cos(lo)];
      const proj = (x: number, y: number, z: number, lift = 1) => {
        const e = -x * so + y * co;
        const q = x * co + y * so;
        return { x: cx + e * R * lift, y: cy - (z * ca - q * sa) * R * lift, d: q * ca + z * sa };
      };
      const geo = (g: Geo, lift = 1) => proj(...toVec(g), lift);
      ctx.clearRect(0, 0, w, h);
      // esfera com a luz vindo de cima
      const ball = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.5, R * 0.1, cx, cy, R);
      ball.addColorStop(0, "#23262e");
      ball.addColorStop(1, "#0d0f13");
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 7);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.16)";
      ctx.lineWidth = 1;
      ctx.stroke();
      // terra: mais perto do observador, mais claro
      const size = Math.max(1.5, R * 0.0062);
      for (let band = 0; band < 4; band++) {
        ctx.fillStyle = `rgba(255,255,255,${0.16 + band * 0.17})`;
        ctx.beginPath();
        for (let i = 0; i < dots.length; i += 3) {
          const q = proj(dots[i], dots[i + 1], dots[i + 2]);
          if (q.d <= 0.02 || Math.min(3, Math.floor(q.d * 4)) !== band || q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
          ctx.moveTo(q.x + size, q.y);
          ctx.arc(q.x, q.y, size, 0, 7);
        }
        ctx.fill();
      }
      const high = (u: number) => {
        const leg = legs.find((l) => u <= l.to) ?? legs.at(-1)!;
        const f = clamp((u - leg.from) / Math.max(1e-6, leg.to - leg.from));
        return 1 + Math.sin(Math.PI * f) * 0.16 * span * (leg.to - leg.from + 0.25);
      };
      if (flies) {
        const trace = (a: number, b: number) => {
          ctx.beginPath();
          const n = Math.max(2, Math.ceil((b - a) * 90));
          for (let i = 0; i <= n; i++) {
            const u = a + ((b - a) * i) / n;
            const q = geo(place(u), high(u));
            if (i) ctx.lineTo(q.x, q.y);
            else ctx.moveTo(q.x, q.y);
          }
          ctx.stroke();
        };
        ctx.lineCap = "round";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(255,255,255,.35)";
        ctx.setLineDash([1, 9]);
        trace(t, 1);
        ctx.setLineDash([]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = accent;
        if (t > 0) trace(0, t);
      }
      const done = flies ? t : ease(clamp(p * 1.6));
      stops.forEach((s, i) => {
        const q = geo(s);
        if (q.d < 0) return;
        const here = i === 0 && flies ? 1 : clamp((done - (legs[i - 1]?.to ?? 1) + 0.06) / 0.06);
        if (here > 0 && s === to) {
          ctx.globalAlpha = 0.25 * here;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 8 + 22 * here, 0, 7);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(q.x, q.y, 6, 0, 7);
        ctx.fill();
        const size = w < 640 ? 17 : 22;
        ctx.font = `600 ${size}px ${getComputedStyle(cv).fontFamily}`;
        ctx.textAlign = "left";
        ctx.lineWidth = 6;
        ctx.strokeStyle = "rgba(13,15,19,.85)";
        ctx.lineJoin = "round";
        ctx.globalAlpha = s === to || i === 0 ? 1 : 0.85;
        const label = s.city || s.code;
        const gap = flies && s === to ? 16 + 20 * clamp((t - 0.9) / 0.1) : 16;
        const flip = q.x + gap + ctx.measureText(label).width > w - 12;
        if (flip) ctx.textAlign = "right";
        ctx.strokeText(label, q.x + (flip ? -gap : gap), q.y + size * 0.35);
        ctx.fillText(label, q.x + (flip ? -gap : gap), q.y + size * 0.35);
        ctx.globalAlpha = 1;
      });
      if (flies) {
        const [a, b] = [clamp(t - 0.004), clamp(t + 0.004)];
        const [pa, pb, q] = [geo(place(a), high(a)), geo(place(b), high(b)), geo(place(t), high(t))];
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(Math.atan2(pb.y - pa.y, pb.x - pa.x));
        const k = w < 640 ? 1.7 : 2.2;
        ctx.scale(k, k);
        ctx.translate(-12, -12);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#0d0f13";
        ctx.stroke(plane);
        ctx.fillStyle = "#fff";
        ctx.fill(plane);
        ctx.restore();
      }
      if (left.current) left.current.textContent = km(Math.max(0, Math.round(route.km * (1 - t))));
      root.current?.toggleAttribute("data-arrived", flies ? t > 0.985 : done > 0.98);
    };
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      [w, h] = [cv.clientWidth, cv.clientHeight];
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(at.current);
    };
    // com menos movimento, a cena nasce pronta: rota inteira e destino marcado
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) at.current = 1;
    paint.current = draw;
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [flies, legs, route.km, stops, to]);

  useStageProgress(root, (p) => {
    at.current = p;
    paint.current(p);
  });

  const city = to.city || to.code;
  return (
    <section ref={root} aria-label="Rota da viagem" className="globe relative">
      <div className="globe-stage relative overflow-hidden bg-[#0d0f13] text-white">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
        <div className="absolute inset-0 bg-[radial-gradient(70%_46%_at_0%_0%,#0d0f13_35%,transparent)] max-sm:bg-[linear-gradient(#0d0f13_16%,transparent_34%,transparent_58%,#0d0f13_80%)]" aria-hidden />
        <div className="relative mx-auto flex h-full max-w-[110rem] flex-col justify-between px-5 pb-28 pt-8 sm:px-12 sm:pb-12 sm:pt-12">
          <h2 className="display relative h-[2.1em] text-[clamp(2.4rem,7vw,6rem)]">
            <span className="sr-only">{flies ? `${km(route.km)} km de ${from.city || from.code} até ${city}` : city}</span>
            {flies && (
              <span className="globe-going absolute inset-0" aria-hidden>
                <span ref={left} className="tabular">{km(route.km)}</span> km
                <span className="block text-white/60">até {city}</span>
              </span>
            )}
            <span className="globe-there absolute inset-0" aria-hidden>
              {flies ? "Chegamos." : "É aqui."}
              <span className="block text-white/60">{city}</span>
            </span>
          </h2>
          <button type="button" onClick={() => jumpTo(START)} className="absolute right-5 top-8 inline-flex h-11 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-ink hover:bg-white/90 max-sm:bg-white/10 max-sm:text-white max-sm:left-5 max-sm:right-auto max-sm:top-[8.5rem] sm:right-12 sm:top-14">
            Ver o que está incluído
          </button>
          {flies && (
            <dl className="flex items-end justify-between gap-6 text-[15px]">
              <End code={from.code} line={["Saída", route.date && formatDateBr(route.date, { year: false }), route.departs && formatClock(route.departs)]} />
              <End right code={to.code} line={["Chegada", route.arrives && formatClock(route.arrives), route.arrivesNextDay && "do dia seguinte"]} />
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}

function End({ code, line, right }: { code: string; line: (string | null | false)[]; right?: boolean }) {
  return (
    <div className={right ? "text-right" : undefined}>
      <dt className="text-[clamp(2.2rem,5vw,4rem)] font-semibold leading-none tracking-[-0.06em]">{code}</dt>
      <dd className="mt-2 text-white/70">
        <span className="block">{line[0]}</span>
        <span className="font-semibold text-white tabular">{line.slice(1).filter(Boolean).join(line[0] === "Saída" ? ", " : " ")}</span>
      </dd>
    </div>
  );
}

/** Cor da agência no fundo escuro; se for escura demais para aparecer, usa branco. */
function visibleAccent(el: Element): string {
  const color = getComputedStyle(el).getPropertyValue("--color-accent").trim() || "#fff";
  const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  if (!c) return "#fff";
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 48 ? "#fff" : `rgb(${r} ${g} ${b})`;
}
