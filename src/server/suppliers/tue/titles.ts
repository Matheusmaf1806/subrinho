/** Título do passeio em português (ver titles.pt.ts) e o que o parceiro marcou como fora de operação. */
import { TITLES_PT } from "./titles.pt";

export const titleKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u00ad]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export const ticketTitlePt = (raw: string): string => TITLES_PT[titleKey(raw)] ?? raw;

/** "(No opera) …": o parceiro deixou o passeio no catálogo, mas ele não funciona mais. */
export const notOperating = (raw: string | null | undefined) => /^\s*\(\s*no opera\s*\)/i.test(raw ?? "");
