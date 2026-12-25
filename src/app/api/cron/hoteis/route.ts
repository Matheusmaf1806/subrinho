import { addDays } from "@/lib/tz";
import { db } from "@/server/db";
import { activeSupplierCodes } from "@/server/catalog";
import { recordError } from "@/server/monitoring";
import { adaptersFor } from "@/server/suppliers/registry";
import { parseSearch, supplierParams } from "@/app/loja/[slug]/_components/search-params";
import { cronAuthorized } from "../auth";

export const maxDuration = 300;

/** Os destinos em destaque na página de hotéis e no início, do mais ao menos procurado. */
const CITIES = [
  ["orlando", "Orlando"],
  ["paris", "Paris"],
  ["roma", "Roma"],
  ["lisboa", "Lisboa"],
  ["nova-york", "Nova York"],
  ["miami", "Miami"],
  ["cancun", "Cancún"],
  ["dubai", "Dubai"],
  ["barcelona", "Barcelona"],
  ["madri", "Madri"],
  ["florenca", "Florença"],
  ["veneza", "Veneza"],
] as const;
const AT_ONCE = 3;
const LIMIT_MS = 240_000;

/**
 * Deixa prontas as buscas de hotel que mais gente abre: destinos em destaque com as datas sugeridas de
 * hoje e de amanhã (a sugestão muda à meia-noite). A lista guardada abre a página na hora e o preço é
 * atualizado em seguida (searchCatalogLive). Uma vez por dia, em vercel.json.
 */
async function handle(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const until = Date.now() + LIMIT_MS;
  const adapters = adaptersFor("LODGING", await activeSupplierCodes(db)).filter((a) => a.live && a.quickSearch);
  const base = parseSearch({}).d;
  const jobs = [0, 1].flatMap((day) =>
    CITIES.flatMap(([id, name]) => adapters.map((a) => ({ a, id, params: supplierParams({ ...base, destino: name, dest: `p:${id}`, checkin: addDays(base.checkin, day), checkout: addDays(base.checkout, day) }, "lodging") }))),
  );
  const total = jobs.length;
  let ok = 0;
  const failed: string[] = [];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let j = jobs.shift(); j && Date.now() < until; j = jobs.shift()) {
        try {
          await j.a.search(j.params);
          ok++;
        } catch {
          failed.push(j.id);
        }
      }
    }),
  );
  if (failed.length > total / 2) await recordError(db, { source: "cron", key: "hoteis", message: `Buscas de hotel preparadas: ${ok} de ${total}` });
  return Response.json({ total, ok, failed });
}

export const GET = handle;
export const POST = handle;
