/**
 * Em que idioma está um texto do parceiro: serve para marcar o trecho (leitor de tela pronuncia certo, o
 * navegador oferece tradução) e avisar quem lê. Conta palavras muito comuns de cada idioma.
 */
export type TextLang = "pt" | "en" | "es";
const WORDS: Record<TextLang, RegExp> = {
  en: /\b(the|and|of|with|you|your|from|for|this|is|are|in|on|by|at|will|features?|make)\b/gi,
  es: /\b(el|los|las|del|y|con|una|tu|su|por|desde|donde|esta|al|más|usted|podrás|incluye)\b/gi,
  pt: /\b(o|os|as|do|da|dos|das|e|com|uma|um|você|seu|sua|não|em|no|na|ao|são|é|até)\b/gi,
};
export function textLang(text: string | null | undefined): TextLang {
  const t = (text ?? "").slice(0, 1500);
  const n = (k: TextLang) => t.match(WORDS[k])?.length ?? 0;
  const [en, es, pt] = [n("en"), n("es"), n("pt")];
  if (en > pt && en >= es && en > 1) return "en";
  if (es > pt && es > 1) return "es";
  return "pt";
}
export const LANG_TAG: Record<TextLang, string> = { pt: "pt-BR", en: "en", es: "es" };
export const LANG_NAME: Record<TextLang, string> = { pt: "português", en: "inglês", es: "espanhol" };
