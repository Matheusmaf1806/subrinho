import { expect, it } from "vitest";
import { roomNamePt } from "@/lib/room-name";
import { dropPlaces, venueName } from "@/lib/venue-name";

it.each([
  ["Standard room 2 double beds", "Quarto standard, 2 camas de casal"],
  ["Superior Room Double Or Twin Bed City View", "Quarto superior, cama de casal ou 2 de solteiro, vista da cidade"],
  ["Deluxe Suite King Bed Accessible", "Suíte deluxe, cama king, acessível"],
  ["Standard Room Double Bed And Sofa Bed", "Quarto standard, cama de casal e sofá-cama"],
  ["Studio Suite King Bed", "Suíte estúdio, cama king"],
  ["Executive ROOM DOUBLE BED", "Quarto executivo, cama de casal"],
  ["Standard Twin Beds", "Quarto standard, 2 camas de solteiro"],
  ["Quadruple Standard", "Quarto standard quádruplo"],
  ["2 Double Beds Park Access Garden View", "Quarto, 2 camas de casal, acesso ao parque, vista do jardim"],
  ["Suite 2 Double Beds Living Area", "Suíte, 2 camas de casal, com sala de estar"],
  ["Superior Room Double Or Twin Bed With View", "Quarto superior, cama de casal ou 2 de solteiro, com vista"],
])("%s", (raw, pt) => expect(roomNamePt(raw)).toBe(pt));

it("palavra desconhecida mantém o nome do hotel", () => {
  for (const raw of ["Future Rock Star Suite Park Access", "Club Hard Rock King Bed", "Grand", "Suíte com 1 quarto", ""]) expect(roomNamePt(raw)).toBeNull();
});

it("local do ingresso", () => {
  expect(venueName("Plaza De La Bastilla", "Paris", "Paris", "Tour Marais")).toBe("Plaza de la Bastilla");
  expect(venueName("Las Vegas", "Las Vegas", "LAS VEGAS", "Grand Canyon")).toBeNull();
  expect(venueName("La Sagrada Familia", "Barcelona", "Barcelona", "Audio tour")).toBe("La Sagrada Familia");
  expect(venueName("Cruise on the Seine River with an English guide", "Paris", "Paris", "Cruise")).toBeNull();
  expect(dropPlaces(["France", "Paris", "Place des Vosges"], ["França", "France", "Paris"])).toEqual(["Place des Vosges"]);
});
