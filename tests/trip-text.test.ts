/** Leitura do pedido do cliente e do voo colado: o que está claro é preenchido, o que não está fica vazio. */
import { describe, expect, it } from "vitest";
import { parseFlightText } from "@/lib/flight-text";
import { parseTripText } from "@/lib/trip-text";

const T = "2026-12-22";
const p = (s: string) => parseTripText(s, T);

describe("pedido do cliente colado", () => {
  it("mensagem completa do WhatsApp", () => {
    const r = p("[10:32, 21/12/2026] Maria Souza: Oi! Queria um orçamento pra Disney\n[10:33, 21/12/2026] Maria Souza: de 10 a 20 de julho, eu, meu marido e 2 filhos de 5 e 8 anos, saindo de BH. Meu número é (31) 98888-7777 e maria@gmail.com");
    expect(r).toEqual({ others: [], clientName: "Maria Souza", clientPhone: "(31) 98888-7777", clientEmail: "maria@gmail.com", destination: "Orlando", origin: "Belo Horizonte", startDate: "2027-07-10", endDate: "2027-07-20", adults: 2, ages: [5, 8] });
  });
  it.each([
    ["10/07 a 20/07", "2027-07-10", "2027-07-20"],
    ["10 a 20/07", "2027-07-10", "2027-07-20"],
    ["do dia 10 ao dia 20 de julho", "2027-07-10", "2027-07-20"],
    ["de 28 de dezembro até 5 de janeiro", "2026-12-28", "2027-01-05"],
    ["28 a 5 de janeiro", "2026-12-28", "2027-01-05"],
    ["ida 10/07/2027 volta 20/07/2027", "2027-07-10", "2027-07-20"],
    ["10/07/27 a 20/07/27", "2027-07-10", "2027-07-20"],
    ["dia 15 de março, 7 noites", "2027-03-15", "2027-03-22"],
    ["em janeiro, dia 15 a 22", "2027-01-15", "2027-01-22"],
    ["11/01 às 14h ligar", undefined, undefined],
    ["15 mar - 22 mar", "2027-03-15", "2027-03-22"],
    ["nascimento 10/05/2018, viagem 03/02 a 09/02", "2027-02-03", "2027-02-09"],
    ["em julho, uns 10 dias", undefined, undefined],
    ["31/02 a 05/03", "2027-03-05", undefined],
    ["orçamento até R$ 10.000,00", undefined, undefined],
  ])("datas: %s", (s, a, b) => expect([p(s).startDate, p(s).endDate]).toEqual([a, b]));
  it.each<[string, number | undefined, (number | null)[] | undefined]>([
    ["2 adultos e 1 criança de 7 anos", 2, [7]],
    ["dois adultos e duas crianças (5 e 8)", 2, [5, 8]],
    ["2 adultos e 2 crianças, 10 a 20 de julho", 2, [null, null]],
    ["somos 4 pessoas", 4, undefined],
    ["somos 4, sendo 2 crianças de 3 e 6 anos", 2, [3, 6]],
    ["um casal", 2, undefined],
    ["lua de mel, comemorar 10 anos", 2, undefined],
    ["eu, minha esposa e nosso bebê de 8 meses", 2, [0]],
    ["eu e meu filho de 12 anos", 1, [12]],
    ["vou sozinha", 1, undefined],
    ["eu, meu marido e meus pais", 4, undefined],
    ["eu, meu marido e meu filho de 20 anos", 3, []],
    ["Adultos: 2\nCrianças: 1\nIdades: 6", 2, [6]],
    ["Adultos: 2\nCrianças: 0", 2, []],
    ["vamos em 2 casais", 4, undefined],
    ["eu e as crianças (8 e 11)", 1, [8, 11]],
    ["2 adultos sem crianças", 2, []],
    ["quero viajar", undefined, undefined],
  ])("pessoas: %s", (s, adults, ages) => expect([p(s).adults, p(s).ages]).toEqual([adults, ages]));
  it.each([
    ["quero ir para Paris e Roma", "Paris", ["Roma"], undefined],
    ["viagem de São Paulo para Lisboa", "Lisboa", [], "São Paulo"],
    ["passar o Natal em Gramado", "Gramado", [], undefined],
    ["pacote para Natal saindo de Curitiba", "Natal", [], "Curitiba"],
    ["Portugal: Lisboa e Porto", "Lisboa", ["Porto"], undefined],
    ["queria ver Porto de Galinhas", "Porto de Galinhas", [], undefined],
    ["Aqui é a Vitória, quero Maceió", "Maceió", [], undefined],
    ["minha mãe usa cadeira de rodas", undefined, [], undefined],
    ["um lugar bonito", undefined, [], undefined],
  ])("lugares: %s", (s, dest, others, origin) => expect([p(s).destination, p(s).others, p(s).origin]).toEqual([dest, others, origin]));
  it("nome: não confunde a agência com o cliente", () => {
    expect(p("Oi, meu nome é João Pedro da Silva e quero viajar").clientName).toBe("João Pedro da Silva");
    expect(p("Nome: Carla Lima\nDestino: Cancún")).toMatchObject({ clientName: "Carla Lima", destination: "Cancún" });
    expect(p("[10:00, 21/12/2026] Agência Sol: Oi, aqui é a Ana!\n[10:01, 21/12/2026] Bruno: quero Miami")).not.toHaveProperty("clientName");
    expect(p("[10:00, 21/12/2026] +55 31 98888-7777: quero Miami")).toMatchObject({ clientPhone: "+55 31 98888-7777", destination: "Miami" });
    expect(p("Sou de Campinas")).not.toHaveProperty("clientName");
  });
  it("texto sem nada útil e texto enorme não quebram", () => {
    expect(p("bom dia 😀")).toEqual({ others: [] });
    expect(p("a ".repeat(50_000))).toEqual({ others: [] });
  });
});

describe("voo colado", () => {
  const f = (s: string) => parseFlightText(s, T).map((x) => [x.leg, x.airline, x.flight, x.from, x.to, x.date, x.departs, x.arrivalDate, x.arrives, x.stops]);
  const OUT = ["IDA", "LATAM", "LA 8180", "São Paulo (GRU)", "Orlando (MCO)", "2027-03-10", "22:15", "2027-03-11", "06:30", ""];
  const BACK = ["VOLTA", "LATAM", "LA 8181", "Orlando (MCO)", "São Paulo (GRU)", "2027-03-20", "21:30", "2027-03-21", "07:55", ""];
  it.each([
    ["Amadeus", "  1  LA8180 Y 10MAR 3 GRUMCO HK2  2215 0630+1  *1A/E*\n  2  LA8181 Y 20MAR 6 MCOGRU HK2  2130 0755+1  *1A/E*"],
    ["Sabre", " 1 LA8180Y 10MAR W GRUMCO HK2 1015P 630A 11MAR R\n 2 LA8181Y 20MAR S MCOGRU HK2 930P 755A 21MAR S"],
    ["e-mail", "IDA - 10/03/2027\nLA 8180 GRU → MCO 22:15 - 06:30 (+1)\nVOLTA - 20/03/2027\nLA 8181 MCO → GRU 21:30 - 07:55 (+1)"],
    ["por extenso", "LATAM LA8180\n10 de março, São Paulo (GRU) 22h15 - Orlando (MCO) 06h30\nLATAM LA8181\n20 de março, Orlando (MCO) 21h30 - São Paulo (GRU) 07h55"],
  ])("%s", (_n, s) => expect(f(s)).toEqual([OUT, BACK]));
  it("conexão vira parada e a volta é reconhecida", () => {
    expect(f("1 CM 724 Y 10MAR GRUPTY HK2 0130 0635\n2 CM 446 Y 10MAR PTYMCO HK2 0910 1330\n3 CM 447 Y 20MAR MCOPTY HK2 1430 1650\n4 CM 757 Y 20MAR PTYGRU HK2 1820 0310+1")).toEqual([
      ["IDA", "Copa Airlines", "CM 724 · CM 446", "São Paulo (GRU)", "Orlando (MCO)", "2027-03-10", "01:30", "", "13:30", "1 parada em Cidade do Panamá (2h35)"],
      ["VOLTA", "Copa Airlines", "CM 447 · CM 757", "Orlando (MCO)", "São Paulo (GRU)", "2027-03-20", "14:30", "2027-03-21", "03:10", "1 parada em Cidade do Panamá (1h30)"],
    ]);
  });
  it("vira o ano e volta no mesmo dia", () => {
    expect(f("G3 1000 GRU-GIG 28/12 08:00 09:00\nG3 1001 GIG-GRU 28/12 18:00 19:00").map((x) => [x[0], x[5]])).toEqual([["IDA", "2026-12-28"], ["VOLTA", "2026-12-28"]]);
    expect(f("LA 1 GRU-MIA 28/12 08:00 16:00\nLA 2 MIA-GRU 05/01 18:00 05:00").map((x) => x[5])).toEqual(["2026-12-28", "2027-01-05"]);
  });
  it("página da companhia, com cada aeroporto numa linha", () => {
    expect(f("Voo LA3456 • 12/03/2027\nCGH 08:10  São Paulo\nSDU 09:15 Rio de Janeiro\n\nVoo LA3999 • 15/03/2027\nSDU 19:00\nCGH 20:05").map((x) => [x[0], x[2], x[5], x[6], x[8]])).toEqual([["IDA", "LA 3456", "2027-03-12", "08:10", "09:15"], ["VOLTA", "LA 3999", "2027-03-15", "19:00", "20:05"]]);
  });
  it("texto sem voo devolve vazio", () => expect(f("bom dia, segue o orçamento de R$ 5.000,00 para 2 pessoas em 10/03")).toEqual([]));
});
