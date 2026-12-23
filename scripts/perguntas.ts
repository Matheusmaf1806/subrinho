/** Perguntas no terminal: respostas secretas não aparecem na tela nem ficam em arquivo. */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

// Só mostra o que é digitado durante uma pergunta visível: colar enquanto o banco responde não expõe a senha.
let muted = true;
const out = new Writable({ write: (chunk, _enc, cb) => { if (!muted) process.stdout.write(chunk); cb(); } });
const rl = createInterface({ input: process.stdin, output: out, terminal: !!process.stdin.isTTY, prompt: "" });
const lines = rl[Symbol.asyncIterator]();
export async function ask(label: string, hidden = false): Promise<string> {
  process.stdout.write(`${label}: `);
  muted = hidden;
  const { value, done } = await lines.next();
  muted = true;
  if (hidden) process.stdout.write("\n");
  if (done) throw new Error("Cancelado");
  return String(value).trim();
}
/** Pergunta de novo até a resposta servir; Enter em branco ou erro de digitação não derruba a instalação. */
export async function askUntil(label: string, check: (v: string) => string | null, hidden = false): Promise<string> {
  for (;;) {
    const v = await ask(label, hidden);
    const problem = check(v);
    if (!problem) return v;
    console.log(`  ${problem}`);
  }
}
export const fail = (msg: string): never => { throw new Error(msg); };

/** Endereço do banco colado do Neon (aceita o trecho inteiro, com "psql '...'"). */
export async function askDatabaseUrl(): Promise<string> {
  const urlOf = (v: string) => v.match(/postgres(?:ql)?:\/\/[^\s'"]+/)?.[0];
  const raw = await askUntil(
    "Endereço do banco (cole a URL do Neon uma vez e aperte Enter; ela não aparece na tela)",
    (v) => {
      const u = urlOf(v);
      if (!u || !URL.canParse(u)) return "Isso não parece um endereço de banco (ele começa com postgresql). Copie de novo e cole.";
      return new URL(u).password.includes("*") ? "A senha veio escondida (com asteriscos). No Neon, clique em Show password e copie de novo." : null;
    },
    true,
  );
  // verify-full é o que o driver já faz com sslmode=require; explícito, ele não imprime o aviso no meio das perguntas.
  return urlOf(raw)!.replace("sslmode=require", "sslmode=verify-full");
}

export async function askNewPassword(): Promise<string> {
  for (;;) {
    const password = await askUntil("Crie uma senha (mínimo 8 caracteres; não aparece na tela)", (v) => (v.length < 8 ? "A senha precisa ter ao menos 8 caracteres." : null), true);
    if ((await ask("Repita a senha", true)) === password) return password;
    console.log("  As senhas não são iguais. Tente de novo.");
  }
}

export const closePrompts = () => rl.close();

/** Erro sem expor o endereço do banco. */
export function printError(e: unknown) {
  let err = e as { message?: string; cause?: unknown };
  while (err?.cause) err = err.cause as typeof err;
  console.error(`\n✖ ${String(err?.message ?? e).replace(/postgres(ql)?:\/\/\S+/gi, "[url oculta]")}`);
  process.exitCode = 1;
}
