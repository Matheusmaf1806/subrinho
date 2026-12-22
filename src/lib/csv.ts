/**
 * Leitura de planilhas CSV como o Excel e o Google Planilhas salvam: separador vírgula, ponto e vírgula ou
 * tab (detectado), aspas com aspas dobradas, quebras de linha dentro de aspas, BOM e arquivos em
 * Windows-1252 (o "CSV" do Excel em português).
 */

/** Decodifica os bytes: UTF-8 quando válido, senão Windows-1252. */
export function decodeCsv(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(u8).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(u8);
  }
}

export function detectDelimiter(text: string): string {
  const head = text.split(/\r?\n/).slice(0, 5).join("\n");
  const count = (d: string) => {
    let n = 0;
    let q = false;
    for (const ch of head) {
      if (ch === '"') q = !q;
      else if (!q && ch === d) n++;
    }
    return n;
  };
  return [";", ",", "\t"].sort((a, b) => count(b) - count(a))[0];
}

/** Linhas da planilha (sem linhas vazias). */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") q = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Adivinha o que é cada coluna pelo cabeçalho. Devolve "phone", "name", "email", "tags", "stage", "optOut", "custom:<chave>" ou "". */
export function guessColumn(header: string, fields: { key: string; label: string }[]): string {
  const h = norm(header);
  if (/^(telefone|celular|whatsapp|whats|fone|phone|numero|n mero|tel|contato telefone|mobile)( .*)?$/.test(h) || /\b(telefone|celular|whatsapp)\b/.test(h)) return "phone";
  if (/\b(e ?mail|email)\b/.test(h)) return "email";
  if (/^(etiquetas?|tags?|marcadores?|grupos?)$/.test(h)) return "tags";
  if (/^(etapa|funil|estagio|fase|stage|status do funil)$/.test(h)) return "stage";
  if (/^(descadastrado|opt ?out|nao enviar|bloquear envios)$/.test(h)) return "optOut";
  const f = fields.find((x) => norm(x.label) === h || norm(x.key) === h);
  if (f) return `custom:${f.key}`;
  if (/^(nome|nome completo|name|cliente|contato|full name|primeiro nome)$/.test(h)) return "name";
  return "";
}
