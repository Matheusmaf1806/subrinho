import type { Metadata } from "next";
import { connection } from "next/server";
import { db } from "@/server/db";
import { getCompanyInfo } from "@/server/settings";
import { platformTerms } from "@/lib/legal";
import { LegalPage } from "../loja/[slug]/_components/legal-page";

/** Termos de uso da plataforma (é o endereço de termos informado no app da Meta). */
export const metadata: Metadata = {
  title: "Termos de uso",
  description: "Regras para as agências usarem a Subrinho: painel, lojas, WhatsApp, Instagram e a conexão com o Facebook.",
};

export default async function Page() {
  await connection(); // dados da empresa vêm do banco a cada visita, não no build
  const company = await getCompanyInfo(db);
  return (
    <div className="min-h-screen bg-white">
      <LegalPage doc={platformTerms(company)} />
    </div>
  );
}
