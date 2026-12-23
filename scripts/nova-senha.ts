/**
 * Troca a senha de alguém da equipe Subrinho direto no banco (para quando o e-mail de
 * "esqueci minha senha" ainda não está configurado) e encerra as sessões abertas dessa pessoa.
 *
 *   npx tsx scripts/nova-senha.ts
 */
import { askDatabaseUrl, askNewPassword, askUntil, closePrompts, fail, printError } from "./perguntas";

let closeDb: (() => Promise<void>) | undefined;
try {
  process.env.DATABASE_URL = await askDatabaseUrl();
  const { and, eq, sql } = await import("drizzle-orm");
  const server = await import("../src/server/db");
  const { sessions, subrinhoUsers } = await import("../src/server/db/schema");
  const { hashPassword } = await import("../src/server/auth/password");
  closeDb = server.closeDb;
  const db = server.getDb();
  await db.execute(sql`select 1`);
  console.log("✔ Banco conectado");

  const email = (await askUntil("E-mail do acesso", (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Digite um e-mail válido."))).toLowerCase();
  const [user] = await db.select({ id: subrinhoUsers.id }).from(subrinhoUsers).where(eq(subrinhoUsers.email, email));
  if (!user) fail("Não há ninguém da equipe Subrinho com este e-mail. Nada foi alterado.");
  const passwordHash = await hashPassword(await askNewPassword());
  await db.transaction(async (tx) => {
    await tx.update(subrinhoUsers).set({ passwordHash }).where(eq(subrinhoUsers.id, user.id));
    await tx.delete(sessions).where(and(eq(sessions.userType, "SUBRINHO"), eq(sessions.userId, user.id)));
  });
  console.log("\nPronto. A senha foi trocada.");
} catch (e) {
  printError(e);
} finally {
  closePrompts();
  await closeDb?.();
}
