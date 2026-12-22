/** Orçamentos: regras puras (sem banco) e o fluxo completo agência → cliente → pagamento (TEST_DATABASE_URL). */
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insuranceRegion, resolveAirport } from "@/lib/airports";
import { airportCity, airportCode, buildItinerary, buildManualItem, callName, doubledChoices, landsAfterCheckin, manualItemSchema, parseMoney, resolveSelection, suggestMessage, type ManualItemInput } from "@/lib/quote";
import { flightGuestsError, travelerPlan } from "@/lib/travelers";
import { addDays, todayLocal } from "@/lib/tz";

const today = todayLocal();
const day = (n: number) => addDays(today, n);

const manual = (over: Partial<ManualItemInput> & { category: ManualItemInput["category"] }): ManualItemInput =>
  manualItemSchema.parse({ adults: 2, children: 0, price: { mode: "TOTAL", currency: "BRL", total: "1.000,00" }, ...over });

const flight = (over: Partial<ManualItemInput> = {}) =>
  manual({
    category: "FLIGHT",
    segments: [
      { leg: "IDA", airline: "LATAM", flight: "LA8180", from: "São Paulo (GRU)", to: "Orlando (MCO)", date: day(60), departs: "22:10", arrivalDate: day(61), arrives: "05:40", stops: "" },
      { leg: "VOLTA", airline: "LATAM", flight: "LA8181", from: "Orlando (MCO)", to: "São Paulo (GRU)", date: day(70), departs: "09:00", arrivalDate: "", arrives: "19:30", stops: "" },
    ],
    price: { mode: "PERSON", currency: "BRL", adult: "3.200,50", child: "", fees: "480", total: "", public: "" },
    ...over,
  });

describe("orçamento: valores e itens digitados", () => {
  it("lê valores do jeito que a agência digita", () => {
    expect([parseMoney("1.234,56"), parseMoney("1234.5"), parseMoney("1.500"), parseMoney("R$ 2.000"), parseMoney("1.234.567")]).toEqual(["1234.56", "1234.50", "1500.00", "2000.00", "1234567.00"]);
    expect([parseMoney(""), parseMoney("abc"), parseMoney("-5"), parseMoney("1,234.56")]).toEqual([null, null, null, null]);
  });
  it("aeroportos com cidade e sigla", () => {
    expect([airportCode("São Paulo (GRU)"), airportCode("gru"), airportCode("Roma")]).toEqual(["GRU", "GRU", "Roma"]);
    expect([airportCity("São Paulo (GRU)"), airportCity("GRU")]).toEqual(["São Paulo", ""]);
  });
  it("cidade digitada vira aeroporto com sigla", () => {
    expect(["Orlando", "orlando, EUA", "mco", "Sao Paulo", "Orlando (MCO)", "Gramado", ""].map(resolveAirport)).toEqual(["Orlando (MCO)", "Orlando (MCO)", "Orlando (MCO)", "São Paulo (GRU)", "Orlando (MCO)", "Gramado", ""]);
  });
  it("percebe hospedagens e voos que somam em dobro", () => {
    const it = (id: string, category: "LODGING" | "HOUSES" | "FLIGHT", a: number, b: number, selection: "INCLUDED" | "ALTERNATIVE" = "INCLUDED") => ({ id, category, selection, serviceDate: day(a), serviceEndDate: day(b) });
    expect(doubledChoices([it("a", "LODGING", 10, 15), it("b", "HOUSES", 12, 15)]).map((g) => g.items.map((i) => i.id))).toEqual([["a", "b"]]);
    // hotéis em sequência, opções já marcadas e voos em dias diferentes não avisam
    expect(doubledChoices([it("a", "LODGING", 10, 15), it("b", "LODGING", 15, 18)])).toEqual([]);
    expect(doubledChoices([it("a", "LODGING", 10, 15, "ALTERNATIVE"), it("b", "LODGING", 10, 15, "ALTERNATIVE")])).toEqual([]);
    expect(doubledChoices([it("a", "FLIGHT", 10, 15), it("b", "FLIGHT", 15, 20)])).toEqual([]);
    expect(doubledChoices([it("a", "FLIGHT", 10, 15), it("b", "FLIGHT", 10, 16)])).toHaveLength(1);
  });
  it("sugere a região do seguro pelo destino, e na dúvida não chuta", () => {
    expect(["Orlando", "Lisboa, Portugal", "mco", "Itália", "Buenos Aires", "Gramado", "Dubai", ""].map(insuranceRegion)).toEqual(["América do Norte", "Europa", "América do Norte", "Europa", "América do Sul", null, null, ""].map((x) => x || null));
  });
  it("chama o cliente do jeito certo", () => {
    expect(["Maria Lima", "Família Souza", "Dr. Paulo Reis", "Sra Ana", "Família", " João "].map(callName)).toEqual(["Maria", "Família Souza", "Dr. Paulo", "Sra Ana", "Família", "João"]);
  });
  it("recado pronto com os dados da viagem", () => {
    const q = { clientName: "Maria Souza", destination: "Orlando", startDate: "2027-07-10", endDate: "2027-07-20", people: 4 };
    expect(suggestMessage(q)).toContain("Maria, montei esta viagem para Orlando, de 10 a 20 de julho, pensando em vocês.");
    expect(suggestMessage({ ...q, startDate: "2027-12-28", endDate: "2028-01-05", people: 1 })).toContain("de 28 de dezembro a 5 de janeiro, pensando em você.");
    expect(suggestMessage({ ...q, destination: "", startDate: "", endDate: "" })).toContain("Maria, montei esta viagem, pensando");
  });
  it("avisa quando a hospedagem começa antes de o voo chegar", () => {
    const segs = buildManualItem(flight(), today).details.segments!;
    const stay = (n: number, category: "LODGING" | "CAR_RENTAL" = "LODGING") => ({ category, serviceDate: day(n) });
    expect(landsAfterCheckin(stay(60), segs)).toBe(day(61));
    expect(landsAfterCheckin(stay(61), segs)).toBeNull();
    expect(landsAfterCheckin(stay(60, "CAR_RENTAL"), segs)).toBeNull();
  });
  it("monta o voo: título, datas e linhas de custo", () => {
    const i = buildManualItem(flight(), today);
    expect(i).toMatchObject({ title: "São Paulo → Orlando", subtitle: "LATAM · ida e volta", serviceDate: day(60), serviceEndDate: day(70), location: "Orlando" });
    expect(i.lines.map((l) => [l.type, l.unitCost, l.quantity])).toEqual([["ADULT", "3200.50", 2], ["UNIT", "480.00", 1]]);
  });
  it("voo noturno sem dia de chegada: assume o dia seguinte", () => {
    const seg = (over: object) => buildManualItem(flight({ segments: [{ leg: "IDA", airline: "", flight: "", from: "GRU", to: "MCO", date: day(60), departs: "22:10", arrivalDate: "", arrives: "05:40", stops: "", ...over }] }), today).details.segments![0].arrivalDate;
    expect([seg({}), seg({ arrives: "23:50" }), seg({ arrivalDate: day(60) })]).toEqual([day(61), "", day(60)]);
  });
  it("recusa dados que virariam problema na emissão", () => {
    expect(() => buildManualItem(flight({ children: 1 }), today)).toThrow("Valor por criança");
    expect(() => buildManualItem(flight({ segments: [] }), today)).toThrow("pelo menos um trecho");
    expect(() => buildManualItem(manual({ category: "LODGING", title: "Hotel", startDate: day(10), endDate: day(10) }), today)).toThrow("check-out");
    expect(() => buildManualItem(manual({ category: "TICKETS", title: "Show", startDate: today }), today)).toThrow("a partir de amanhã");
    expect(() => buildManualItem(manual({ category: "CAR_RENTAL", title: "SUV", startDate: day(5), endDate: day(6) }), today)).toThrow("retira");
    expect(() => buildManualItem(manual({ category: "TICKETS", title: "Show", startDate: day(3), price: { mode: "TOTAL", currency: "BRL", total: "0", adult: "", child: "", fees: "", public: "" } }), today)).toThrow("valor");
  });
  it("escolhas: incluídos, opcionais marcados e uma alternativa por categoria", () => {
    const items = [
      { id: "voo", category: "FLIGHT", selection: "INCLUDED" },
      { id: "h1", category: "LODGING", selection: "ALTERNATIVE" },
      { id: "casa", category: "HOUSES", selection: "ALTERNATIVE" },
      { id: "show", category: "TICKETS", selection: "OPTIONAL" },
      { id: "carro", category: "CAR_RENTAL", selection: "ALTERNATIVE" },
    ] as const;
    const ids = (c: string[]) => resolveSelection([...items], c).map((i) => i.id);
    expect(ids([])).toEqual(["voo", "h1", "carro"]);
    expect(ids(["casa", "show"])).toEqual(["voo", "casa", "show", "carro"]);
    expect(ids(["h1", "casa"])).toEqual(["voo", "h1", "carro"]);
  });
  it("check-out sem horário vem antes do voo da manhã", () => {
    const f = { id: "f", category: "FLIGHT" as const, ...buildManualItem(flight(), today) };
    const h = { id: "h", category: "LODGING" as const, ...buildManualItem(manual({ category: "LODGING", title: "Hotel A", startDate: day(61), endDate: day(70) }), today) };
    expect(buildItinerary([f, h]).at(-1)!.events.map((e) => e.title)).toEqual(["Check-out: Hotel A", "Voo MCO → GRU"]);
  });
  it("dia a dia em ordem de data e horário", () => {
    const f = { id: "f", category: "FLIGHT" as const, ...buildManualItem(flight(), today) };
    const car = { id: "c", category: "CAR_RENTAL" as const, ...buildManualItem(manual({ category: "CAR_RENTAL", title: "SUV", pickup: "Aeroporto MCO", startDate: day(61), endDate: day(70), startTime: "08:00", endTime: "06:00" }), today) };
    const days = buildItinerary([f, car]);
    expect(days.map((d) => d.date)).toEqual([day(60), day(61), day(70)]);
    expect(days[2].events.map((e) => e.title)).toEqual(["Devolução do carro", "Voo MCO → GRU"]);
    expect(days[0].events[0].detail).toContain("chega às 5h40 de");
  });
});

describe("viajantes do checkout", () => {
  const people = (n: number, k = 0) => [
    ...Array.from({ length: n }, (_, i) => ({ type: "ADULT" as const, name: `Ana Lima ${i}`, document: "52998224725", birthDate: "1990-01-01" })),
    ...Array.from({ length: k }, (_, i) => ({ type: "CHILD" as const, name: `Bia Lima ${i}`, document: "52998224725", birthDate: "2018-01-01" })),
  ];
  it("não pede a mesma criança duas vezes quando há hotel e ingresso", () => {
    const pax = { adults: 2, children: 2, childrenAges: [5, 8] };
    expect(travelerPlan([{ category: "LODGING", pax }, { category: "TICKETS", pax }])).toMatchObject({ adults: 2, childAges: [5, 8], hotel: true, flight: null });
    expect(travelerPlan([{ category: "LODGING", pax: { ...pax, children: 1, childrenAges: [5] } }, { category: "TICKETS", pax }])).toMatchObject({ adults: 3, childAges: [5] });
    expect(travelerPlan([{ category: "TICKETS", pax }])).toMatchObject({ adults: 4, childAges: [], hotel: false });
    expect(travelerPlan([{ category: "FLIGHT", pax: { adults: 1, children: 1 } }])).toMatchObject({ adults: 1, childAges: [null], flight: { adults: 1, children: 1 } });
  });
  it("seguro por pessoa já inclui a criança listada pelo hotel ou pelo voo", () => {
    const flight = { category: "FLIGHT", pax: { adults: 2, children: 1, childrenAges: [7] } };
    const insurance = (adults: number) => ({ category: "INSURANCE", pax: { adults, children: 0 } });
    expect(travelerPlan([flight, insurance(3)])).toMatchObject({ adults: 2, childAges: [7] });
    expect(travelerPlan([flight, insurance(4)])).toMatchObject({ adults: 3, childAges: [7] });
    expect(travelerPlan([insurance(3)])).toMatchObject({ adults: 3, childAges: [] });
  });
  it("voo exige nome completo, documento e nascimento de cada passageiro", () => {
    const items = [{ category: "FLIGHT", pax: { adults: 2, children: 1 } }];
    const check = (t: ReturnType<typeof people>) => flightGuestsError(items, t, today);
    expect(check(people(2, 1))).toBeNull();
    expect(check(people(2))).toContain("todos os passageiros");
    expect(check(people(2, 1).map((t, i) => (i === 1 ? { ...t, document: "" } : t)))).toContain("CPF ou passaporte");
    expect(check(people(2, 1).map((t, i) => (i === 2 ? { ...t, birthDate: "" } : t)))).toContain("nascimento");
    expect(check(people(2, 1).map((t, i) => (i === 0 ? { ...t, name: "Ana" } : t)))).toContain("sobrenome");
    expect(flightGuestsError([{ category: "TICKETS", pax: { adults: 2, children: 0 } }], [], today)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("orçamento: da agência ao pagamento", () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof import("@/server/db/schema")>;
  let store: { id: string };
  let admin: { id: string; affiliateId: string; role: string };
  const s = () => import("@/server/quotes/service");
  const schemaP = () => import("@/server/db/schema");

  beforeAll(async () => {
    const schema = await schemaP();
    const { SUPPLIERS } = await import("@/server/suppliers/registry");
    const { createAffiliate } = await import("@/server/admin/affiliates");
    const { recordFxRate } = await import("@/server/fx");
    // banco próprio: os testes de integração apagam o schema público em paralelo
    const name = "quotes_test_db";
    const adminPool = new pg.Pool({ connectionString: url });
    await adminPool.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await adminPool.query(`CREATE DATABASE ${name}`);
    await adminPool.end();
    const u = new URL(url!);
    u.pathname = `/${name}`;
    pool = new pg.Pool({ connectionString: u.toString() });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.insert(schema.suppliers).values(SUPPLIERS.map(({ ref: _r, ...x }) => x));
    await recordFxRate(db, { currency: "USD", rate: "5.00", source: "poolvo" });
    await recordFxRate(db, { currency: "EUR", rate: "6.00", source: "poolvo" });
    store = await createAffiliate(db, { name: "Agência Teste", slug: "agencia-teste" }, { name: "Ana", email: "ana@teste.com", password: "segredo123" });
    [admin] = await db.select().from(schema.affiliateUsers).where(eq(schema.affiliateUsers.affiliateId, store.id));
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
  });

  const base = () => ({ title: "Orlando em família", clientName: "Maria Souza", clientEmail: null, clientPhone: null, destination: "Orlando", startDate: day(60), endDate: day(70), pax: { adults: 2, children: 0 }, coverUrl: null, message: null, conditions: null, validUntil: day(5), showItemPrices: true });

  async function proposal() {
    const { createQuote, saveManualItem, publishQuote, getQuote } = await s();
    const q = await createQuote(db, store.id, admin.id, base());
    const f = await saveManualItem(db, q, flight());
    const show = await saveManualItem(db, q, manual({ category: "TICKETS", title: "Show", startDate: day(63), internalNote: "comprar no site X" }));
    await publishQuote(db, q);
    return { q: (await getQuote(db, store.id, { id: q.id }))!, f, show };
  }
  async function totals(q: { id: string }, selected: string[]) {
    const { listQuoteItems, priceQuoteItems, pixTotal, getQuote } = await s();
    const { loadPricingContext } = await import("@/server/pricing/context");
    const items = resolveSelection(await listQuoteItems(db, q.id), selected);
    const fresh = (await getQuote(db, store.id, { id: q.id }))!;
    return { selected, expectedPix: pixTotal(priceQuoteItems(await loadPricingContext(db, store.id), items), items), version: fresh.updatedAt.getTime() };
  }
  const buyer = { name: "Maria Souza", email: "maria@teste.com", phone: "11999990000", document: "52998224725" };

  it("paga pelo mesmo motor da loja e fecha o orçamento", async () => {
    const { checkoutQuote, setItemSelection, getQuote } = await s();
    const { findOrCreateCustomer, placeOrder, markOrderPaid } = await import("@/server/checkout/service");
    const { loadCartView } = await import("@/server/cart/service");
    const schema = await schemaP();
    const { q, show } = await proposal();
    await setItemSelection(db, q, show.id, "OPTIONAL");
    const fresh = (await getQuote(db, store.id, { id: q.id }))!;

    // sem o opcional: 1 item; clicar de novo com o opcional usa o MESMO carrinho
    const a = await checkoutQuote(db, fresh, await totals(q, []));
    const b = await checkoutQuote(db, fresh, await totals(q, [show.id]));
    if (!("cart" in a) || !("cart" in b)) throw new Error("deveria abrir o carrinho");
    expect(b.cart.id).toBe(a.cart.id);
    const view = (await loadCartView(db, b.cart.token, store.id))!;
    expect(view.items).toHaveLength(2);
    expect(view.priced.totals.pix.toFixed(2)).toBe((await totals(q, [show.id])).expectedPix);
    expect(JSON.stringify(view.items.map((i) => i.details))).not.toContain("priceInput");

    const { customer } = await findOrCreateCustomer(db, store.id, buyer);
    const { order } = await db.transaction((tx) => placeOrder(tx, { cart: b.cart, customer, payer: buyer, travelers: [{ name: "Maria Souza" }], paymentMethod: "PIX", installments: 1 }));
    await db.transaction((tx) => markOrderPaid(tx, order.id, { paidAt: new Date() }));
    const paid = (await getQuote(db, store.id, { id: q.id }))!;
    expect(paid).toMatchObject({ status: "PAID", paidOrderId: order.id });
    const its = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
    expect(its.map((i) => i.supplierStatus)).toEqual(["AWAITING_ISSUE", "AWAITING_ISSUE"]);
    expect(its.find((i) => i.category === "TICKETS")!.details).toMatchObject({ internalNote: "comprar no site X" });
    // depois de pago, a agência e o cliente veem o que foi comprado (com o opcional), não a escolha padrão
    const { boughtItems } = await import("@/server/quotes/paid");
    const bought = await boughtItems(db, [paid]);
    expect(bought.size).toBe(2);
    expect(bought.has(show.id)).toBe(true);
    const row = (await (await s()).listQuotes(db, store.id)).find((r) => r.quote.id === q.id)!;
    expect(row).toMatchObject({ items: 2, pix: (await totals(q, [show.id])).expectedPix });
    await expect(checkoutQuote(db, paid, await totals(q, []))).rejects.toThrow("já foi pago");

    const { registerManualBooking } = await import("@/server/bookings/service");
    const { agencyIssueQueue, getOrderForAffiliate, listOrdersForAffiliate } = await import("@/server/orders/queries");
    // quem emite item digitado é a agência dona do pedido, sem passar pela Subrinho
    const mine = { id: admin.id, name: "Ana", affiliateId: store.id };
    expect((await agencyIssueQueue(db, store.id)).map((i) => i.itemId).sort()).toEqual(its.map((i) => i.id).sort());
    await expect(registerManualBooking(its[0].id, { ...mine, affiliateId: q.id }, { bookingRef: "ABC123" }, db)).rejects.toThrow("não encontrado");
    await registerManualBooking(its[0].id, mine, { bookingRef: "ABC123" }, db);
    await expect(registerManualBooking(its[0].id, mine, { bookingRef: "OUTRO1" }, db)).rejects.toThrow("já tem reserva");
    await registerManualBooking(its[0].id, mine, { bookingRef: "ABC124", correct: true }, db);
    const [done] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.id, its[0].id));
    expect(done).toMatchObject({ supplierStatus: "CONFIRMED", supplierBookingRef: "ABC124" });
    expect((await listOrdersForAffiliate(db, store.id, {})).find((o) => o.id === order.id)!.toIssue).toBe(1);

    // o custo do que ela comprou volta no repasse, separado da comissão
    const { affiliateFinancials, closeFortnight } = await import("@/server/payouts/service");
    const { fortnightOf } = await import("@/server/payouts/calendar");
    const cost = its.reduce((t, i) => t + Number(i.costBrl), 0);
    const [saved] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    expect(Number(saved.agencyCostBrl)).toBeCloseTo(cost, 2);
    const due = Number(saved.affiliateCommission) + cost;
    expect((await affiliateFinancials(db, store.id)).toReceive.toNumber()).toBeCloseTo(due, 2);
    const { payouts, summary } = await closeFortnight(db, fortnightOf(today), { type: "SUBRINHO" });
    expect(Number(payouts[0].amount)).toBeCloseTo(due, 2);
    expect(Number(payouts[0].agencyCost)).toBeCloseTo(cost, 2);
    expect(summary.totals).toMatchObject({ affiliateCommission: saved.affiliateCommission, agencyCost: saved.agencyCostBrl });
    // a conta fecha: o que o cliente pagou = repasse + o que fica com a Subrinho
    expect(Number(saved.totalPix)).toBeCloseTo(due + Number(saved.subrinhoRevenue), 2);
    const shown = (await getOrderForAffiliate(db, store.id, order.id))!;
    expect(shown.items.every((i) => i.agency !== null)).toBe(true);
  });

  it("agência mudou o preço: o cliente revisa antes, e o checkout aberto não cobra o valor antigo", async () => {
    const { checkoutQuote, saveManualItem, getQuote } = await s();
    const { findOrCreateCustomer, placeOrder } = await import("@/server/checkout/service");
    const { q, f } = await proposal();
    const before = await totals(q, []);
    const opened = await checkoutQuote(db, q, before);
    if (!("cart" in opened)) throw new Error("deveria abrir o carrinho");
    // o cliente soma um chip pela loja e volta ao orçamento: o chip continua no carrinho
    const { addQuoteToCart, changeItemPax, loadCartView } = await import("@/server/cart/service");
    const view = (await loadCartView(db, opened.cart.token, store.id))!;
    await expect(changeItemPax(db, opened.cart, view.items[0].id, { adults: 9, children: 0 })).rejects.toThrow("orçamento");
    const base = view.items[0];
    await addQuoteToCart(db, opened.cart, { ...base, title: "Chip", currency: "BRL", details: {}, paxRules: [], quoteRef: "X", expiresAt: null } as never);
    await checkoutQuote(db, q, before);
    expect((await loadCartView(db, opened.cart.token, store.id))!.items.map((i) => i.title).sort()).toEqual(["Chip", "Show", "São Paulo → Orlando"]);
    await saveManualItem(db, q, { ...flight({ price: { mode: "PERSON", currency: "BRL", adult: "4.000", child: "", fees: "", total: "", public: "" } }), id: f.id });
    const now = (await getQuote(db, store.id, { id: q.id }))!;
    expect(await checkoutQuote(db, now, before)).toHaveProperty("review");
    const { customer } = await findOrCreateCustomer(db, store.id, buyer);
    await expect(db.transaction((tx) => placeOrder(tx, { cart: opened.cart, customer, payer: buyer, travelers: [], paymentMethod: "PIX", installments: 1 }))).rejects.toThrow("atualizou preço");
  });

  it("vencido, arquivado e rascunho não vendem; prazo do preço também trava", async () => {
    const { checkoutQuote, getQuote, archiveQuote, createQuote, saveManualItem } = await s();
    const schema = await schemaP();
    const { q, f } = await proposal();
    const t = await totals(q, []);
    await db.update(schema.quotes).set({ validUntil: day(-1) }).where(eq(schema.quotes.id, q.id));
    await expect(checkoutQuote(db, (await getQuote(db, store.id, { id: q.id }))!, t)).rejects.toThrow("venceu");
    await db.update(schema.quotes).set({ validUntil: null }).where(eq(schema.quotes.id, q.id));
    await db.update(schema.quoteItems).set({ priceValidUntil: new Date(Date.now() - 1000) }).where(eq(schema.quoteItems.id, f.id));
    const r = await checkoutQuote(db, (await getQuote(db, store.id, { id: q.id }))!, t);
    expect(r).toMatchObject({ review: expect.stringContaining("prazo deste preço terminou") });
    await archiveQuote(db, q, true);
    const arch = (await getQuote(db, store.id, { id: q.id }))!;
    await expect(checkoutQuote(db, arch, t)).rejects.toThrow("não está mais disponível");
    await expect(saveManualItem(db, arch, flight())).rejects.toThrow("arquivado");
    const draft = await createQuote(db, store.id, admin.id, base());
    await expect(checkoutQuote(db, draft, t)).rejects.toThrow("não está mais disponível");
  });

  it("item do catálogo é recotado; margem só o ADMIN muda e respeita o teto; cópia é independente", async () => {
    const { addCatalogItem, checkoutQuote, createQuote, publishQuote, getQuote, setItemMargin, duplicateQuote, listQuoteItems, removeQuoteItem } = await s();
    const { getAdapter, allAdapters } = await import("@/server/suppliers/registry");
    const schema = await schemaP();
    expect(allAdapters().some((a) => a.code.startsWith("MANUAL_"))).toBe(false);
    const q = await createQuote(db, store.id, admin.id, base());
    const hotel = await getAdapter("RATEHAWK").quote({ productId: "ratehawk-orl-lakeside", optionId: (await getAdapter("RATEHAWK").getProduct("ratehawk-orl-lakeside", { checkIn: day(60), checkOut: day(65), pax: { adults: 2, children: 0, rooms: 1 } }))!.options[0].optionId, checkIn: day(60), checkOut: day(65), pax: { adults: 2, children: 0, rooms: 1 } });
    const it1 = await addCatalogItem(db, q, hotel);
    await publishQuote(db, q);
    // preço gravado ficou velho: atualiza e pede revisão; na segunda vez abre o carrinho
    await db.update(schema.quoteItems).set({ lines: [{ type: "NIGHT", label: "velho", unitCost: "1.00", quantity: 1 }] }).where(eq(schema.quoteItems.id, it1.id));
    const cur = (await getQuote(db, store.id, { id: q.id }))!;
    expect(await checkoutQuote(db, cur, await totals(q, []))).toMatchObject({ review: expect.stringContaining("preço mudou") });
    expect(await checkoutQuote(db, cur, await totals(q, []))).toHaveProperty("cart");

    await expect(setItemMargin(db, q, it1.id, "10", { ...admin, role: "AGENT" })).rejects.toThrow("ADMIN");
    await expect(setItemMargin(db, q, it1.id, "99", admin)).rejects.toThrow("máxima");
    const p0 = (await totals(q, [])).expectedPix;
    const { loadPricingContext } = await import("@/server/pricing/context");
    const { priceQuoteItems, saveManualItem } = await s();
    const net = async () => {
      const list = await listQuoteItems(db, q.id);
      const f = priceQuoteItems(await loadPricingContext(db, store.id), list).get(it1.id)!.final;
      return [f.costBrl.toFixed(2), f.netSubrinho.toFixed(2)];
    };
    // preço da Subrinho travado: a agência zera a parte dela e o NET Subrinho não se mexe
    const net0 = await net();
    await setItemMargin(db, q, it1.id, "0", admin);
    expect(Number((await totals(q, [])).expectedPix)).toBeLessThan(Number(p0));
    expect(await net()).toEqual(net0);
    await expect(setItemMargin(db, q, it1.id, "-1", admin)).rejects.toThrow("menor que 0%");
    await expect(saveManualItem(db, q, { ...manual({ category: "LODGING", title: "Mais barato", startDate: day(60), endDate: day(65) }), id: it1.id })).rejects.toThrow("vem do catálogo");
    // e a emissão do item da loja é da Subrinho: a agência não registra localizador nele
    const sold = await checkoutQuote(db, (await getQuote(db, store.id, { id: q.id }))!, await totals(q, []));
    if (!("cart" in sold)) throw new Error("deveria abrir o carrinho");
    const { findOrCreateCustomer, placeOrder } = await import("@/server/checkout/service");
    const { registerManualBooking } = await import("@/server/bookings/service");
    const { customer } = await findOrCreateCustomer(db, store.id, buyer);
    const { order } = await db.transaction((tx) => placeOrder(tx, { cart: sold.cart, customer, payer: buyer, travelers: [], paymentMethod: "PIX", installments: 1 }));
    expect(order.agencyCostBrl).toBe("0.00");
    const [hotelItem] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
    await expect(registerManualBooking(hotelItem.id, { id: admin.id, affiliateId: store.id }, { bookingRef: "X1" }, db)).rejects.toThrow("emitido pela Subrinho");

    const copy = await duplicateQuote(db, cur, admin.id);
    expect(copy).toMatchObject({ status: "DRAFT", validUntil: null });
    const [ci] = await listQuoteItems(db, copy.id);
    await removeQuoteItem(db, copy, ci.id);
    expect(await listQuoteItems(db, q.id)).toHaveLength(1);
    await expect(removeQuoteItem(db, copy, it1.id)).rejects.toThrow("não encontrado");
    expect(await db.select().from(schema.carts).where(and(eq(schema.carts.quoteId, q.id)))).toHaveLength(1);
  });

  it("cópia para outro cliente: troca o nome, limpa o contato e leva a viagem para a nova data", async () => {
    const { createQuote, saveManualItem, duplicateQuote, listQuoteItems } = await s();
    const q = await createQuote(db, store.id, admin.id, { ...base(), clientName: "Mariana Prado", clientPhone: "11900001111", title: "Viagem de Mariana", message: "Mariana, montei pensando em vocês. Marianas não muda.", startDate: day(60), endDate: day(70) });
    await saveManualItem(db, q, flight());
    const to = { clientName: "João Dias", clientPhone: null, clientEmail: null, startDate: day(67), validUntil: day(5) };
    const copy = await duplicateQuote(db, q, admin.id, to);
    expect(copy).toMatchObject({ clientName: "João Dias", clientPhone: null, title: "Viagem de João", message: "João, montei pensando em vocês. Marianas não muda.", startDate: day(67), endDate: day(77), validUntil: day(5), status: "DRAFT" });
    const [i] = await listQuoteItems(db, copy.id);
    expect(i).toMatchObject({ serviceDate: day(67), serviceEndDate: day(77) });
    expect((i.details as { segments: { date: string; arrivalDate: string }[] }).segments.map((x) => [x.date, x.arrivalDate])).toEqual([[day(67), day(68)], [day(77), ""]]);
    await expect(duplicateQuote(db, q, admin.id, { ...to, startDate: day(0) })).rejects.toThrow("a partir de amanhã");
    await expect(duplicateQuote(db, q, admin.id, { ...to, clientName: "" })).rejects.toThrow("nome do cliente");
  });

  it("lista: busca sem acento, por telefone e número, filtros, páginas e só desta loja", async () => {
    const { createQuote, listQuotes, countQuotes, knownClients, publishQuote, recordQuoteView, saveManualItem, getQuote } = await s();
    const schema = await schemaP();
    const made: Awaited<ReturnType<typeof createQuote>>[] = [];
    for (const n of [1, 2, 3]) made.push(await createQuote(db, store.id, admin.id, { ...base(), clientName: `Ângela Conceição ${n}`, clientPhone: `(21) 95555-000${n}`, title: "Férias 100% Zanzibar", destination: "Zanzibar" }));
    const names = async (search: string, o = {}) => (await listQuotes(db, store.id, { search, ...o })).map((r) => r.quote.clientName);
    expect(await names("angela CONCEICAO")).toHaveLength(3);
    expect(await names("ANGELA zanzibar 2")).toContain("Ângela Conceição 2");
    expect(await names("95555-0002")).toEqual(["Ângela Conceição 2"]);
    expect((await listQuotes(db, store.id, { search: String(made[0].number) })).some((r) => r.quote.id === made[0].id)).toBe(true);
    expect(await names("100%")).toHaveLength(3);
    expect(await names("10_%")).toHaveLength(0);
    const p1 = await names("angela", { limit: 2 });
    const p2 = await names("angela", { limit: 2, offset: 2 });
    expect([...p1, ...p2].sort()).toEqual(["Ângela Conceição 1", "Ângela Conceição 2", "Ângela Conceição 3"]);
    // abriu e não pagou
    await saveManualItem(db, made[1], flight());
    await publishQuote(db, made[1]);
    await recordQuoteView(db, (await getQuote(db, store.id, { id: made[1].id }))!);
    expect(await names("angela", { filter: "WARM" })).toEqual(["Ângela Conceição 2"]);
    expect(await countQuotes(db, store.id, "angela")).toEqual({ OPEN: 3, WARM: 1, PAID: 0, ARCHIVED: 0 });
    expect((await knownClients(db, store.id)).filter((k) => k.name.startsWith("Ângela"))).toHaveLength(3);
    const [other] = (await db.select().from(schema.affiliates)).filter((a) => a.id !== store.id);
    if (other) expect(await countQuotes(db, other.id, "angela")).toMatchObject({ OPEN: 0 });
  });

  it("usar de novo: itens digitados sem repetir, sem voo, sem data nem preço, e só desta agência", async () => {
    const { createQuote, saveManualItem, typedItems, lastConditions } = await s();
    const { toSavedItems } = await import("@/app/loja/[slug]/_components/quote-vm");
    const { createAffiliate } = await import("@/server/admin/affiliates");
    const other = await createAffiliate(db, { name: "Outra Agência", slug: "outra-agencia" }, { name: "Bia", email: "bia@teste.com", password: "segredo123" });
    const q = await createQuote(db, store.id, admin.id, { ...base(), conditions: "Sem reembolso." });
    const hotel = (total: string, room: string) => manual({ category: "LODGING", title: "Hotel Sol", location: "Gramado", room, startDate: day(60), endDate: day(65), startTime: "15:00", price: { mode: "TOTAL", currency: "BRL", total, adult: "", child: "", fees: "", public: "" } });
    await saveManualItem(db, q, hotel("4.000,00", "Duplo"));
    await saveManualItem(db, q, flight());
    await new Promise((r) => setTimeout(r, 5));
    await saveManualItem(db, q, hotel("5.000,00", "Luxo"));
    const saved = toSavedItems(await typedItems(db, store.id)).filter((x) => x.form.title === "Hotel Sol");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ last: "R$ 5.000,00 no total, para 2 pessoas", form: { id: null, room: "Luxo", startDate: "", endDate: "", startTime: "15:00", price: { total: "", mode: "TOTAL" } } });
    expect((await typedItems(db, store.id)).some((i) => i.category === "FLIGHT")).toBe(false);
    expect(await typedItems(db, other.id)).toEqual([]);
    expect(await lastConditions(db, store.id)).toBe("Sem reembolso.");
    expect(await lastConditions(db, store.id, q.id)).toBeNull();
    expect(await lastConditions(db, other.id)).toBeNull();
  });

  it("voo pelo preço da companhia: cliente paga a faixa, a comissão é o que sobra do custo", async () => {
    const { createQuote, saveManualItem, listQuoteItems, priceQuoteItems } = await s();
    const { loadPricingContext } = await import("@/server/pricing/context");
    const ctx = await loadPricingContext(db, store.id);
    const q = await createQuote(db, store.id, admin.id, base());
    const price = (total: string, pub: string) => ({ mode: "TOTAL" as const, currency: "BRL" as const, adult: "", child: "", fees: "", total, public: pub });
    const read = async (id: string) => {
      const [row] = (await listQuoteItems(db, q.id)).filter((i) => i.id === id);
      return { row, f: priceQuoteItems(await loadPricingContext(db, store.id), [row]).get(id)!.final };
    };
    // companhia R$ 10.000 → cliente R$ 9.750 (2,5%); a agência paga R$ 8.500
    const it1 = await saveManualItem(db, q, flight({ price: price("8.500", "10.000") }), { ctx, userId: admin.id });
    let { row, f } = await read(it1.id);
    expect(f.finalPix.toFixed(2)).toBe("9750.00");
    expect(f.costBrl.toFixed(2)).toBe("8500.00");
    expect(Number(f.affiliateCommission)).toBeGreaterThan(0);
    expect(f.finalPix.minus(f.subrinhoRevenue).minus(f.affiliateCommission).toFixed(2)).toBe("8500.00");
    expect(row.details).toMatchObject({ priceRule: { public: "10000.00", pct: 2.5, target: "9750.00" } });
    // custo alto demais: a comissão fica em zero e o preço passa da regra (a tela avisa)
    await saveManualItem(db, q, { ...flight({ price: price("9.700", "10.000") }), id: it1.id }, { ctx, userId: admin.id });
    ({ row, f } = await read(it1.id));
    expect(row.affiliateMarginOverridePct).toBe("0.0000");
    expect(Number(f.finalPix)).toBeGreaterThan(9750);
    // sem o preço da companhia: volta para a margem da loja
    await saveManualItem(db, q, { ...flight({ price: price("8.500", "") }), id: it1.id }, { ctx, userId: admin.id });
    ({ row } = await read(it1.id));
    expect(row.affiliateMarginOverridePct).toBeNull();
    expect(row.details).not.toHaveProperty("priceRule");
    // preço da companhia é em real
    await expect(saveManualItem(db, q, flight({ price: { ...price("1.000", "10.000"), currency: "USD" } }), { ctx, userId: admin.id })).rejects.toThrow("em reais");
  });
});
