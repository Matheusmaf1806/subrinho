"use client";

import { ImagePlus, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/components/ui";

type Upload = (fd: FormData) => Promise<{ url?: string; error?: string }>;

/** Envia uma foto e devolve o endereço. Fotos grandes são reduzidas no navegador antes de subir. */
export function PhotoButton({ upload, onDone, label = "Enviar foto", className }: { upload: Upload; onDone: (url: string) => void; label?: string; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", await shrink(file));
      const r = await upload(fd);
      if (r.url) onDone(r.url);
      else setError(r.error ?? "Não foi possível enviar a foto");
    } catch {
      setError("Não foi possível enviar a foto. Tente outra.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <div>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className={cn("inline-flex h-11 items-center gap-2 rounded-full bg-surface px-4 text-[14px] font-semibold text-ink transition hover:bg-surface-2 disabled:opacity-60", className)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {busy ? "Enviando…" : label}
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label={label} onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
      {error && <p role="alert" className="mt-2 text-[13px] font-medium text-red-700">{error}</p>}
    </div>
  );
}

/** Até 1800 px no lado maior, JPEG: carrega rápido no celular do cliente. */
async function shrink(file: File): Promise<File> {
  if (file.size < 600 * 1024) return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.84));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
}
