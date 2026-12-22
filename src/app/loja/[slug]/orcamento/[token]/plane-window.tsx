/**
 * Parede do avião com a janela aberta para o destino. O desenho é um só (1600 × 1000, janela no centro) e
 * serve à abertura, ao fechamento e, na mesma proporção, à prévia do link.
 */
import { useId } from "react";
import { WINDOW, windowPath } from "@/lib/plane-window";

/** Só a parede: o que estiver atrás aparece pelos vãos. `shade` = as persianas sobem (classe em quote.css). */
export function CabinWall({ sides = true, closed }: { sides?: boolean; closed?: boolean }) {
  const id = useId();
  const holes = sides ? [WINDOW.x, WINDOW.x - WINDOW.gap, WINDOW.x + WINDOW.gap] : [WINDOW.x];
  return (
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <linearGradient id={`${id}cabin`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7f7f8" />
          <stop offset=".5" stopColor="#ececef" />
          <stop offset="1" stopColor="#d9d9de" />
        </linearGradient>
        <linearGradient id={`${id}bezel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bdbdc4" />
          <stop offset=".35" stopColor="#e4e4e8" />
          <stop offset="1" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id={`${id}rim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8f8f98" />
          <stop offset="1" stopColor="#d3d3d9" />
        </linearGradient>
        <linearGradient id={`${id}shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d5d5da" />
          <stop offset="1" stopColor="#efeff2" />
        </linearGradient>
        {holes.map((x) => (
          <clipPath key={x} id={`${id}pane${x}`}>
            <path d={windowPath(x)} />
          </clipPath>
        ))}
      </defs>
      {holes.map((x, i) => (
        <g key={x} clipPath={`url(#${id}pane${x})`}>
          {/* sombra do batente sobre a paisagem: dá a espessura do vidro */}
          <path d={windowPath(x)} fill="none" stroke="#000" strokeOpacity=".28" strokeWidth="22" />
          <g className={closed === undefined ? undefined : "shade"} data-side={i ? "" : undefined} data-closed={closed && !i ? "" : undefined}>
            {closed !== undefined && (
              <>
                <rect x={x - WINDOW.w / 2 - 4} y={WINDOW.y - WINDOW.h / 2 - 60} width={WINDOW.w + 8} height={WINDOW.h + 50} fill={`url(#${id}shade)`} />
                <rect x={x - WINDOW.w / 2 - 4} y={WINDOW.y + WINDOW.h / 2 - 48} width={WINDOW.w + 8} height="38" fill="#c9c9cf" />
                <rect x={x - 46} y={WINDOW.y + WINDOW.h / 2 - 36} width="92" height="12" rx="6" fill="#a9a9b1" />
              </>
            )}
          </g>
        </g>
      ))}
      {/* a parede, com os vãos recortados */}
      <path fillRule="evenodd" fill={`url(#${id}cabin)`} d={`M-800-600H2400V1600H-800Z${holes.map((x) => windowPath(x)).join("")}`} />
      <g className="cabin-seams" stroke="#c4c4cb" strokeWidth="2">
        {sides && [WINDOW.x - WINDOW.gap / 2, WINDOW.x + WINDOW.gap / 2].map((x) => <path key={x} d={`M${x}-600V1600`} />)}
      </g>
      {holes.map((x) => (
        <g key={x} fill="none">
          <path d={windowPath(x, 34)} stroke="#fff" strokeWidth="3" />
          <path d={windowPath(x, 17)} stroke={`url(#${id}bezel)`} strokeWidth="32" />
          <path d={windowPath(x, 2)} stroke={`url(#${id}rim)`} strokeWidth="5" />
        </g>
      ))}
    </svg>
  );
}
