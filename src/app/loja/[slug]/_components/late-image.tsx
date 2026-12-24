"use client";

import { useEffect, useState, type ComponentProps } from "react";

/** Foto que só entra depois da página pronta: não disputa a internet com a que a pessoa já está vendo. */
export function LateImage(props: ComponentProps<"img">) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      t = setTimeout(() => setReady(true), 1200);
    };
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("load", go);
    };
  }, []);
  if (!ready) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} alt={props.alt ?? ""} />;
}
