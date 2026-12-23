/**
 * Prepara um banco novo e vazio para uso real: tabelas, configuração básica e o primeiro acesso
 * do Painel Subrinho. Não cria lojas, clientes nem senhas de demonstração (isso é o scripts/seed.ts).
 *
 *   npx tsx scripts/instalar.ts
 *
 * Pergunta o endereço do banco e a senha sem mostrar na tela e sem gravar em arquivo.
 */
import { askDatabaseUrl, askNewPassword, askUntil, closePrompts, fail, printError } from "./perguntas";

let closeDb: (() => Promise<void>) | undefined;
try {
  const url = await askDatabaseUrl();
  process.env.DATABASE_URL = url;
  process.env.FX_PROVIDER ||= "awesomeapi";

  const { sql } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const server = await import("../src/server/db");
  const { holidays, settings, subrinhoUsers, suppliers } = await import("../src/server/db/schema");
  const { createSubrinhoUser } = await import("../src/server/admin/affiliates");
  const { upsertMarginRule } = await import("../src/server/admin/margins");
  const { recordFxRate, refreshFxFromProvider } = await import("../src/server/fx");
  const { DEFAULT_SETTINGS } = await import("../src/server/settings");
  const { SUPPLIERS } = await import("../src/server/suppliers/registry");
  closeDb = server.closeDb;
  const db = server.getDb();

  await db.execute(sql`select 1`);
  const has = await db.execute<{ t: string | null }>(sql`select to_regclass('public.subrinho_users')::text as t`);
  if (has.rows[0]?.t && ((await db.select({ id: subrinhoUsers.id }).from(subrinhoUsers).limit(1)).length || (await db.select().from(suppliers).limit(1)).length))
    fail("Este banco já tem dados. Nada foi alterado.");
  console.log("✔ Banco conectado e vazio");

  const name = await askUntil("Seu nome", (v) => (!v ? "Digite seu nome." : v.includes("://") || v.length > 80 ? "Isso não parece um nome." : null));
  const email = await askUntil("Seu e-mail (login do Painel Subrinho)", (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Digite um e-mail válido."));
  const password = await askNewPassword();

  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("✔ Tabelas criadas");

  await db.transaction(async (tx) => {
    await tx.insert(suppliers).values(SUPPLIERS.map(({ ref: _ref, ...s }) => s));
    await tx.insert(settings).values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value: value as never })));
    await tx.insert(holidays).values([
      { date: "2027-01-25", name: "Aniversário de São Paulo" },
      { date: "2027-07-09", name: "Revolução Constitucionalista (SP)" },
    ]);
    const owner = await createSubrinhoUser(tx, { name, email, password, role: "OWNER" });
    for (const r of [
      { scope: "DEFAULT" as const, marginPct: "4.5", label: "Padrão Subrinho" },
      { scope: "CATEGORY" as const, category: "LODGING" as const, marginPct: "5", label: "Hospedagem" },
      { scope: "CATEGORY" as const, category: "INSURANCE" as const, marginPct: "12", label: "Seguro Viagem" },
      { scope: "CATEGORY" as const, category: "CHIP" as const, marginPct: "15", label: "Chip" },
      { scope: "SUPPLIER" as const, supplierCode: "HOTELBEDS", marginPct: "5.5", label: "Hotelbeds" },
    ]) await upsertMarginRule(tx, { owner: "SUBRINHO", ...r }, owner.id);
  });
  console.log("✔ Configuração básica e seu acesso criados");

  try {
    const r = await refreshFxFromProvider(db);
    if (!r.updated) throw new Error("sem cotação");
    console.log("✔ Câmbio do dia gravado");
  } catch {
    console.log("Não consegui buscar o câmbio. Informe a cotação de hoje:");
    for (const currency of ["USD", "EUR"] as const) {
      const rate = await askUntil(`${currency} em reais (ex.: 5.40)`, (v) => (Number(v.replace(",", ".")) > 0 ? null : "Digite um número, como 5.40."));
      await recordFxRate(db, { currency, rate: rate.replace(",", "."), source: "manual" });
    }
  }
  console.log("\nPronto. O banco está preparado.");
} catch (e) {
  printError(e);
} finally {
  closePrompts();
  await closeDb?.();
}
