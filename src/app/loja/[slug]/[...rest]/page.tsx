import { notFound } from "next/navigation";

/** Endereço que não existe na loja: 404 com a identidade da agência (../not-found.tsx), não a da Subrinho. */
export default function EnderecoInexistente() {
  notFound();
}
