/**
 * Liga a agência de demonstração ao simulador da Meta (só para desenvolvimento).
 *
 *   WHATSAPP_GRAPH_BASE=http://localhost:4545 DATABASE_URL=… npx tsx scripts/meta-sim/setup.ts [email-do-admin]
 *
 * Cria (ou atualiza) a conexão com as credenciais falsas do simulador, consulta o "número" e baixa
 * os modelos. O simulador precisa estar rodando (scripts/meta-sim/server.ts).
 */
import "../env";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../../src/server/db";
import { affiliates, affiliateUsers } from "../../src/server/db/schema";
import { waAccounts } from "../../src/server/db/whatsapp-schema";
import { checkAccount, saveAccount, syncTemplates } from "../../src/server/whatsapp/accounts";
import { ensureDefaults } from "../../src/server/whatsapp/crm";
import { createMetaSimulator } from "./simulator";

async function main() {
  if (!process.env.WHATSAPP_GRAPH_BASE?.startsWith("http://localhost")) {
    console.error("Defina WHATSAPP_GRAPH_BASE=http://localhost:4545 (este script só liga ao simulador local).");
    process.exit(1);
  }
  const email = process.argv[2] ?? "ana@viagensdaana.com.br";
  const db = getDb();
  const [u] = await db.select({ affiliateId: affiliateUsers.affiliateId, name: affiliates.name }).from(affiliateUsers).innerJoin(affiliates, eq(affiliates.id, affiliateUsers.affiliateId)).where(eq(affiliateUsers.email, email));
  if (!u) throw new Error(`Usuário ${email} não encontrado (rode npm run db:seed)`);
  const sim = createMetaSimulator().config;
  await ensureDefaults(u.affiliateId);
  const [existing] = await db.select().from(waAccounts).where(eq(waAccounts.phoneNumberId, sim.phoneNumberId));
  let acc = await saveAccount(u.affiliateId, { label: "Atendimento (simulado)", phoneNumberId: sim.phoneNumberId, wabaId: sim.wabaId, accessToken: sim.token, appSecret: sim.appSecret }, existing?.affiliateId === u.affiliateId ? existing.id : null);
  acc = await checkAccount(acc);
  const t = await syncTemplates(acc);
  const app = (process.env.APP_URL ?? "http://localhost:3100").replace(/\/$/, "");
  console.log(`Conexão pronta para ${u.name}: ${acc.status} · ${acc.verifiedName} · ${t.total} modelos`);
  console.log(`Webhook: ${app}/api/whatsapp/webhook/${acc.webhookKey}  (token de verificação: ${acc.verifyToken})`);
  await closeDb();
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => null);
  process.exit(1);
});
