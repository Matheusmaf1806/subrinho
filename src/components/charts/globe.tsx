"use client";

/**
 * Globo de pontos com os destinos vendidos: arcos saem do Brasil, o globo viaja até o destino em foco e
 * pode ser girado com o dedo ou o mouse. Desenhado em canvas; para quando está fora da tela.
 */
import { useEffect, useRef } from "react";
import { landDots, toVec, type Vec } from "@/lib/land";

export type GlobePoint = { name: string; lat: number; lon: number; weight: number };
const HOME = { lat: -23.55, lon: -46.63 };

const slerp = (a: Vec, b: Vec, t: number, lift = 0): Vec => {
  const w = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (w < 1e-4) return a;
  const s = Math.sin(w);
  const k1 = Math.sin((1 - t) * w) / s;
  const k2 = Math.sin(t * w) / s;
  const h = 1 + lift * w * Math.sin(Math.PI * t);
  return [(a[0] * k1 + b[0] * k2) * h, (a[1] * k1 + b[1] * k2) * h, (a[2] * k1 + b[2] * k2) * h];
};

let dotsCache: Float32Array | null = null;

export function Globe({ points, focus, className }: { points: GlobePoint[]; focus: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ points, focus });
  const poke = useRef<() => void>(() => {});
  useEffect(() => {
    live.current = { points, focus };
    poke.current();
  }, [points, focus]);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const dots = (dotsCache ??= landDots());
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const home = toVec(HOME.lat, HOME.lon);
    let size = 0;
    let raf = 0;
    let visible = true;
    let lon = -110;
    let lat = 12;
    let held = 0; // até quando a pessoa está no comando
    let drag: { x: number; y: number } | null = null;
    let shownFocus = -1;
    let focusAt = 0;
    const born = performance.now();

    const resize = () => {
      size = Math.min(el.clientWidth, el.clientHeight);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(size * dpr);
      el.height = Math.round(size * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      const { points: pts, focus: f } = live.current;
      const target = pts[f];
      if (f !== shownFocus) {
        shownFocus = f;
        focusAt = now;
      }
      if (!drag && now > held) {
        if (target) {
          // mira num ponto do arco: a origem e o destino ficam à vista
          const m = slerp(home, toVec(target.lat, target.lon), 0.68);
          const goLat = Math.max(-28, Math.min(38, (Math.asin(m[1]) * 180) / Math.PI));
          const diff = ((((Math.atan2(m[0], m[2]) * 180) / Math.PI - lon + 540) % 360) + 360) % 360 - 180;
          lon += diff * (still ? 1 : 0.045);
          lat += (goLat - lat) * (still ? 1 : 0.045);
        } else if (!still) lon += 0.12;
      }
      const cs = getComputedStyle(el);
      const glow = cs.color;
      const R = size * 0.45;
      const c = size / 2;
      const intro = still ? 1 : Math.min(1, (now - born) / 900);
      const L = (lon * Math.PI) / 180;
      const P = (lat * Math.PI) / 180;
      const [sl, cl, sp, cp] = [Math.sin(L), Math.cos(L), Math.sin(P), Math.cos(P)];
      const project = (v: ArrayLike<number>): Vec => {
        const z1 = v[0] * sl + v[2] * cl;
        return [c + R * (v[0] * cl - v[2] * sl), c - R * (v[1] * cp - z1 * sp), v[1] * sp + z1 * cp];
      };

      g.clearRect(0, 0, size, size);
      const body = g.createRadialGradient(c - R * 0.35, c - R * 0.45, R * 0.1, c, c, R);
      body.addColorStop(0, "#25252e");
      body.addColorStop(1, "#101015");
      g.fillStyle = body;
      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.14)";
      g.lineWidth = 1;
      g.stroke();

      // continentes: três níveis de brilho, do centro para a borda
      const d = Math.max(1.25, size / 270) * intro;
      const levels: number[][] = [[], [], []];
      for (let i = 0; i < dots.length; i += 3) {
        const x = dots[i];
        const y = dots[i + 1];
        const z = dots[i + 2];
        const z1 = x * sl + z * cl;
        const z2 = y * sp + z1 * cp;
        if (z2 < 0.03) continue;
        levels[z2 > 0.6 ? 2 : z2 > 0.28 ? 1 : 0].push(c + R * (x * cl - z * sl), c - R * (y * cp - z1 * sp));
      }
      levels.forEach((l, k) => {
        g.fillStyle = `rgba(255,255,255,${[0.2, 0.42, 0.7][k] * intro})`;
        for (let i = 0; i < l.length; i += 2) g.fillRect(l[i] - d / 2, l[i + 1] - d / 2, d, d);
      });

      const seen = (p: Vec) => p[2] > 0 || Math.hypot(p[0] - c, p[1] - c) > R;
      const max = Math.max(...pts.map((p) => p.weight), 1);
      pts.forEach((p, i) => {
        const to = toVec(p.lat, p.lon);
        const on = i === f;
        const grown = on && !still ? Math.min(1, (now - focusAt) / 1100) : 1;
        g.strokeStyle = glow;
        g.lineCap = "round";
        g.globalAlpha = on ? 1 : 0.4;
        g.lineWidth = on ? 2.2 : 1.2;
        g.beginPath();
        let pen = false;
        for (let s = 0; s <= 48 * grown; s++) {
          const q = project(slerp(home, to, s / 48, 0.2));
          if (seen(q)) {
            if (pen) g.lineTo(q[0], q[1]);
            else g.moveTo(q[0], q[1]);
          }
          pen = seen(q);
        }
        g.stroke();
        // o "voo" percorrendo o arco
        if (!still && grown === 1) {
          const q = project(slerp(home, to, (now / 2600 + i * 0.37) % 1, 0.2));
          if (seen(q)) {
            g.globalAlpha = on ? 1 : 0.6;
            g.fillStyle = "#fff";
            g.beginPath();
            g.arc(q[0], q[1], on ? 2.8 : 1.8, 0, 7);
            g.fill();
          }
        }
        const q = project(to);
        if (q[2] > 0) {
          const r = 2.5 + 3 * Math.sqrt(p.weight / max);
          g.fillStyle = glow;
          if (on && !still) {
            const k = (now / 1600) % 1;
            g.globalAlpha = 0.5 * (1 - k);
            g.beginPath();
            g.arc(q[0], q[1], r + 18 * k, 0, 7);
            g.fill();
          }
          g.globalAlpha = 1;
          g.beginPath();
          g.arc(q[0], q[1], r, 0, 7);
          g.fill();
          if (on && grown > 0.6) {
            g.font = `600 13px ${cs.fontFamily}`;
            const w = g.measureText(p.name).width + 20;
            const x = Math.min(size - w - 2, Math.max(2, q[0] - w / 2));
            g.globalAlpha = (grown - 0.6) / 0.4;
            g.fillStyle = "#fff";
            g.beginPath();
            g.roundRect(x, q[1] - r - 36, w, 26, 13);
            g.fill();
            g.fillStyle = "#0a0a0b";
            g.textBaseline = "middle";
            g.fillText(p.name, x + 10, q[1] - r - 22.5);
          }
        }
        g.globalAlpha = 1;
      });
      const h = project(home);
      if (h[2] > 0) {
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(h[0], h[1], 3.2, 0, 7);
        g.fill();
      }
    };

    const loop = (now: number) => {
      draw(now);
      raf = visible && !still ? requestAnimationFrame(loop) : 0;
    };
    const start = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };
    poke.current = start;

    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      lon -= ((e.clientX - drag.x) / size) * 130;
      // no toque, o movimento vertical é da rolagem da página
      if (e.pointerType === "mouse") lat = Math.max(-60, Math.min(60, lat + ((e.clientY - drag.y) / size) * 130));
      drag = { x: e.clientX, y: e.clientY };
      start();
    };
    const up = () => {
      drag = null;
      held = performance.now() + 3500;
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    const ro = new ResizeObserver(() => {
      resize();
      start();
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start();
    });
    io.observe(el);
    resize();
    start();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={`touch-pan-y cursor-grab text-[color:var(--glow)] active:cursor-grabbing ${className ?? ""}`} />;
}
