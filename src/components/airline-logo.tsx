"use client";

/** Logo da companhia aérea pelo código IATA; sem imagem, mostra o código num selo. */
import { useState } from "react";
import { airlineLogoUrl } from "@/lib/flight-price";
import { cn } from "./ui";

export function AirlineLogo({ code, name, size = 28, className }: { code: string; name?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (failed)
    return (
      <span style={box} className={cn("grid shrink-0 place-items-center rounded-lg bg-white text-[11px] font-bold tracking-tight text-ink ring-1 ring-line", className)} title={name}>
        {code}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={airlineLogoUrl(code)} alt={name ?? code} title={name} width={size} height={size} loading="lazy" onError={() => setFailed(true)} style={box} className={cn("shrink-0 rounded-lg bg-white object-contain", className)} />
  );
}

/** Uma ou mais companhias (voo com conexão em outra empresa); sem código, não mostra nada. */
export function AirlineLogos({ codes, names = [], size = 28, className }: { codes: string[]; names?: string[]; size?: number; className?: string }) {
  if (!codes.length) return null;
  return (
    <span className={cn("flex shrink-0 -space-x-2", className)}>
      {codes.slice(0, 2).map((c, i) => (
        <AirlineLogo key={c} code={c} name={names[i]} size={size} className={i ? "ring-2 ring-white" : undefined} />
      ))}
    </span>
  );
}
