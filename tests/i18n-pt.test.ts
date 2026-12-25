/** Textos dos parceiros em português: dicionário, listas e frases padronizadas dos hotéis. */
import { describe, expect, it } from "vitest";
import dict from "@/server/i18n/textos.pt.json";
import { ptList, ptText, textKey } from "@/server/i18n/pt";

describe("ptText", () => {
  it("a chave ignora caixa, espaços e ponto final", () => {
    expect(textKey("  Free  Wi-Fi. ")).toBe(textKey("free wi-fi"));
  });
  it("frases padronizadas com números e itens", () => {
    expect(ptText("Safety features at this property include a security system, window guards, and a first aid kit")).toBe("Itens de segurança do hotel: sistema de segurança, grades nas janelas e kit de primeiros socorros");
    expect(ptText("Cash transactions at this property cannot exceed EUR 3217, due to national regulations. For further details, please contact the property using information in the booking confirmation.")).toMatch(/^Pagamentos em dinheiro no hotel não podem passar de EUR 3217/);
    expect(ptText("One child 11 years old or younger stays free when occupying the parent or guardian's room, using existing bedding.")).toMatch(/^Uma criança de até 11 anos/);
  });
  it("português de Portugal vira o do Brasil", () => {
    expect(ptText("Este alojamento aceita cartões de crédito; não se aceita numerário")).toBe("Este hotel aceita cartões de crédito; não se aceita dinheiro");
    expect(ptText("Alojamentos com 2 casas de banho e pequeno-almoço")).toContain("2 banheiros e café da manhã");
  });
  it("sem tradução volta igual, linha por linha", () => {
    const t = "Zxq unknown sentence here.\n\nInclui: zxq one; zxq two.";
    expect(ptText(t)).toBe(t);
    expect(ptText(null)).toBe("");
    expect(ptList(["zxq a", "zxq a"])).toEqual(["zxq a"]);
  });
  it("traduções sem travessão e sem nome de fornecedor", () => {
    for (const t of Object.values(dict as Record<string, string>)) {
      expect(t).not.toMatch(/—/);
      expect(t).not.toMatch(/tu ?experienza|hotelbeds|master vacation|mapro|goglobal|best buy/i);
    }
  });
});
