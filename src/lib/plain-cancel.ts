/** Regra de cancelamento em palavras do dia a dia (o texto do fornecedor continua igual no pedido). */
export const plainCancel = (t: string) =>
  t
    .replace(/^Não reembolsável/, "Sem reembolso se cancelar")
    .replace(/^Reembolsável \(consulte a política\)/, "Dá para cancelar (veja a regra)")
    .replace(/; depois, não reembolsável/, "; depois, sem reembolso");
