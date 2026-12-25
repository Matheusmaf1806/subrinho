import { describe, expect, it } from "vitest";
import { iconicFirst } from "@/app/loja/[slug]/_lib/tickets";
import { ticketTitlePt } from "@/server/suppliers/tue/titles";
import type { PricedSummary } from "@/server/catalog";

describe("audioguia não se passa por entrada", () => {
  const sagrada = ticketTitlePt("Audioguide, explore the Sagrada Familia in Barcelona");
  it("o nome diz que é só o áudio", () => {
    expect(sagrada).toMatch(/^Audioguia .*entrada não incluída/);
    expect(ticketTitlePt("Prado Museum tour in Madrid with audio guide")).toMatch(/^Audioguia .*entrada não incluída/);
  });
  it("não abre a lista dos lugares famosos", () => {
    const list = [sagrada, "Zoológico de Barcelona: entrada", "Torre Eiffel: 2º andar"].map((title) => ({ title }) as PricedSummary);
    expect(iconicFirst(list).map((p) => p.title)).toEqual(["Torre Eiffel: 2º andar", sagrada, "Zoológico de Barcelona: entrada"]);
  });
});
