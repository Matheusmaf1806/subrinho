/** Perguntas de cada página da loja. Texto simples: o mesmo vai para os dados estruturados. */
import type { FaqItem } from "../_components/faq";

type Ctx = { base: string; max: number; pix: boolean };
const pay = ({ max, pix }: Ctx) => `Cartão em até ${max}x sem juros${pix ? ", ou Pix, que tem o menor preço da loja" : ""}.`;

export const homeFaq = (c: Ctx & { chip: boolean }): FaqItem[] => [
  { q: "Posso comprar tudo de uma vez?", a: "Pode. Os itens ficam no mesmo carrinho, mesmo com datas e cidades diferentes, e você paga uma vez só." },
  { q: "O preço pode mudar na hora de pagar?", a: "Antes de cobrar, a loja consulta de novo o preço e a disponibilidade. Se algo tiver mudado, você vê o novo valor e decide se continua." },
  { q: "Quais são as formas de pagamento?", a: pay(c) },
  { q: "Como recebo os ingressos e as reservas?", a: "Eles aparecem na página do seu pedido, assim que cada reserva é confirmada. É só mostrar no celular." },
  { q: "Dá para cancelar?", a: "Depende do item. A regra de cada um aparece antes do pagamento.", link: { href: `${c.base}/cancelamento`, label: "Veja cancelamento e reembolso" } },
  ...(c.chip ? [{ q: "A internet da viagem funciona no meu celular?", a: "Ela usa um chip digital, o eSIM, e não precisa trocar o seu chip. Funciona em aparelhos com eSIM e desbloqueados de operadora: em geral, do iPhone XS, Galaxy S20 e Pixel 3 em diante.", link: { href: `${c.base}/chip`, label: "Veja os planos de internet" } }] : []),
];

export const ticketsFaq = (c: Ctx): FaqItem[] => [
  { q: "Como recebo o ingresso?", a: "Ele aparece na página do seu pedido assim que a reserva é confirmada. Você mostra no celular na entrada." },
  { q: "Preciso escolher a data antes de comprar?", a: "Na maioria dos passeios, sim: a data e, quando existe, o horário são escolhidos na página do ingresso. Os abertos avisam que valem para qualquer dia do período." },
  { q: "O guia fala português?", a: "Quando o idioma do guia é informado, ele aparece no nome ou na descrição do passeio. Muitos têm guia em espanhol ou inglês, e os que têm guia em áudio (audioguia) costumam ter vários idiomas." },
  { q: "Posso cancelar um ingresso?", a: "A regra aparece na página de cada ingresso, com a data limite do cancelamento grátis quando ele existe.", link: { href: `${c.base}/cancelamento`, label: "Veja como cancelar" } },
  { q: "Como posso pagar?", a: pay(c) },
];

export const lodgingFaq = (c: Ctx): FaqItem[] => [
  { q: "O preço é por noite ou pela estadia?", a: "Os dois aparecem: o valor por noite em destaque e, logo abaixo, o total da estadia, que é o que você paga." },
  { q: "O que são as taxas pagas no hotel?", a: "Alguns hotéis cobram taxa de resort ou imposto da cidade direto na recepção. Quando o hotel informa, o valor aparece na opção de quarto, antes da compra." },
  { q: "Como sei se dá para cancelar?", a: "Cada opção de quarto mostra se dá para cancelar e até que dia o cancelamento é grátis. O filtro “Dá para cancelar” deixa só essas.", link: { href: `${c.base}/cancelamento`, label: "Veja como cancelar" } },
  { q: "Crianças pagam?", a: "Depende do hotel. Informe a idade de cada criança na busca: o preço já sai com a regra aplicada." },
  { q: "Como posso pagar?", a: pay(c) },
];

export const housesFaq = (c: Ctx): FaqItem[] => [
  { q: "O preço inclui a taxa de limpeza?", a: "Sim. O total mostrado já soma aluguel, limpeza, taxas de serviço e impostos, e a página da casa lista o que está incluído." },
  { q: "Quantas pessoas cabem na casa?", a: "Cada casa mostra a capacidade máxima, contando adultos e crianças. A busca só traz casas que comportam o seu grupo." },
  { q: "Existe estadia mínima?", a: "Costuma existir, e muda por casa e época. Se a casa não aparecer, tente mais noites ou outras datas." },
  { q: "Todas têm piscina?", a: "Muitas têm piscina privativa. Use o filtro de piscina privativa para ver só essas." },
  { q: "Como posso pagar?", a: pay(c) },
];

export const chipFaq = (c: Ctx): FaqItem[] => [
  { q: "Quando os dias começam a contar?", a: "Na primeira conexão no destino, e não na compra. Pode instalar dias antes, em casa, sem gastar nada do plano." },
  { q: "Posso usar em mais de um celular?", a: "Cada eSIM funciona em um aparelho. Para a família, aumente a quantidade de chips. Nos planos que compartilham internet, dá para ligar o roteador do celular e conectar os outros." },
  { q: "E se a internet acabar no meio da viagem?", a: "Compre outro plano aqui e instale por Wi-Fi. O QR Code novo chega logo depois do pagamento." },
  { q: "Vou passar por vários países. Preciso de um chip para cada um?", a: "Não. Busque a região, como Europa, e escolha um plano que cubra todos. A lista de países aparece em cada plano." },
  { q: "Posso cancelar?", a: "Depende da regra de cada plano. Veja antes de comprar.", link: { href: `${c.base}/cancelamento`, label: "Cancelamento e reembolso" } },
];

export const insuranceFaq = (c: Ctx): FaqItem[] => [
  { q: "O seguro viagem é obrigatório?", a: "Em alguns destinos, sim. Os países do espaço Schengen, na Europa, podem pedir um seguro com cobertura médica mínima de 30 mil euros. Em outros lugares ele não é exigido, mas uma consulta ou internação no exterior costuma ser paga na hora e em moeda estrangeira." },
  { q: "Que datas devo informar?", a: "Do dia em que você sai do Brasil ao dia em que volta. O preço mostrado já é o total desse período, para todos os viajantes informados." },
  { q: "Qual cobertura escolher?", a: "Compare primeiro o valor da despesa médica, que é o que mais pesa em uma emergência, e depois a bagagem. Os dois aparecem em cada plano." },
  { q: "Quem tem mais de 65 anos pode contratar?", a: "Informe os viajantes por faixa de idade na busca. Os planos disponíveis aparecem com o preço certo para cada faixa." },
  { q: "Como posso pagar?", a: pay(c) },
];
