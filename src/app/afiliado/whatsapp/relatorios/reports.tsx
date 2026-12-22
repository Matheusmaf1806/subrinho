"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Table2, BarChart3 } from "lucide-react";
import type { WhatsappReport } from "@/server/whatsapp/reports";
import { PageBody, PageHeader, Section, Stat, useLiveRefresh } from "../_components/page";
import { btn, cx, select } from "../_components/styles";

const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function dur(s: number | null): string {
  if (s == null) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${(s / 3600).toFixed(1).replace(".", ",")} h`;
  return `${(s / 86400).toFixed(1).replace(".", ",")} d`;
}
const n = (v: number) => v.toLocaleString("pt-BR");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

export function Reports({ report: r, days, accountId, accounts }: { report: WhatsappReport; days: number; accountId: string | null; accounts: { id: string; label: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  useLiveRefresh(["conversation"], 10_000);
  const go = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    router.replace(`${path}?${q}`, { scroll: false });
  };
  const s = r.summary;

  return (
    <>
      <PageHeader title="Relatórios" description="Volume, rapidez no atendimento e desempenho da equipe no WhatsApp." />
      <PageBody>
        {/* filtros numa linha só, acima dos gráficos */}
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período" className="inline-flex rounded-xl bg-wa-sunken p-1">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => go("d", String(d))} className={cx("rounded-lg px-3 py-1.5 text-[13px] font-medium transition", days === d ? "bg-wa-panel shadow-sm ring-1 ring-wa-line" : "text-wa-muted hover:text-wa-text")}>
                {d} dias
              </button>
            ))}
          </div>
          {accounts.length > 1 && (
            <select className={cx(select, "max-w-[220px]")} value={accountId ?? ""} onChange={(e) => go("a", e.target.value || null)} aria-label="Número">
              <option value="">Todos os números</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Conversas abertas no período" value={n(s.opened)} hint={`${n(s.openNow)} abertas agora · ${n(s.waitingNow)} esperando resposta`} />
          <Stat label="Primeira resposta (mediana)" value={dur(s.frtMedian)} hint={`${pct(s.frtWithin5, s.responded)} respondidas em até 5 min`} />
          <Stat label="Tempo até resolver (mediana)" value={dur(s.resolutionMedian)} hint={`${n(s.closed)} encerradas no período`} />
          <Stat label="Contatos novos" value={n(s.newContacts)} hint={`${n(s.inbound)} mensagens recebidas`} />
        </div>

        <Section title="Mensagens por dia" className="mt-5">
          <Daily data={r.daily} />
          <p className="mt-3 text-[12.5px] text-wa-muted">
            Das {n(s.outbound)} enviadas: {n(s.byAgent)} pela equipe, {n(s.automated)} por automações e IA, {n(s.broadcast)} em disparos
            {s.failed > 0 && <>, {n(s.failed)} não entregues</>}.
          </p>
        </Section>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Section title="Quando os clientes chamam">
            <Heat data={r.heat} />
          </Section>
          <Section title="Funil de vendas (hoje)">
            <Bars items={r.funnel.map((f) => ({ key: f.id, label: f.name, dot: f.color, n: f.n }))} empty="Nenhuma etapa criada" />
          </Section>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Section title="Equipe">
            <div className="-mx-4 overflow-x-auto px-4">
              <table className="w-full min-w-[480px] text-[13.5px]">
                <thead className="text-left text-[12px] text-wa-muted">
                  <tr>
                    <th className="py-2 font-medium">Atendente</th>
                    <th className="py-2 text-right font-medium" title="Conversas atribuídas no período">Recebeu</th>
                    <th className="py-2 text-right font-medium">Encerrou</th>
                    <th className="py-2 text-right font-medium">Msgs</th>
                    <th className="py-2 text-right font-medium">1ª resposta</th>
                    <th className="py-2 text-right font-medium" title="Conversas abertas agora">Abertas</th>
                    <th className="py-2 text-right font-medium" title="Média da pesquisa de satisfação nas conversas que a pessoa encerrou">Nota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-wa-line tabular-nums">
                  {r.agents.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-medium">{a.name}</td>
                      <td className="py-2 text-right">{n(a.assigned)}</td>
                      <td className="py-2 text-right">{n(a.closed)}</td>
                      <td className="py-2 text-right">{n(a.messages)}</td>
                      <td className="py-2 text-right">{dur(a.frtAvg)}</td>
                      <td className="py-2 text-right">{n(a.openNow)}</td>
                      <td className="py-2 text-right" title={a.csatN ? `${n(a.csatN)} avaliações` : "Sem avaliações no período"}>
                        {a.csatAvg != null ? a.csatAvg.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          <Section title="Motivos de encerramento">
            <Bars items={r.categories.map((c) => ({ key: c.category, label: c.category, n: c.n }))} empty="Nenhuma conversa encerrada no período" />
          </Section>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Section title="Satisfação dos clientes" description="Pesquisa enviada ao encerrar a conversa (ligue em Configurações, Atendimento).">
            <Csat data={r.csat} />
          </Section>
          <Section title="Agente de IA" description="Conversas em que a IA respondeu no período.">
            {r.ai.handled ? (
              <div className="grid grid-cols-3 gap-3">
                <MiniStat label="Atendidas pela IA" value={n(r.ai.handled)} />
                <MiniStat label="Resolvidas sem pessoa" value={pct(r.ai.handled - r.ai.handoff, r.ai.handled)} hint={`${n(r.ai.handoff)} ${r.ai.handoff === 1 ? "passada" : "passadas"} para a equipe`} />
                <MiniStat label="Respostas da IA" value={n(r.ai.replies)} />
              </div>
            ) : (
              <p className="py-8 text-center text-[13px] text-wa-muted">A IA não atendeu ninguém no período. Ligue em Configurações, Agente de IA.</p>
            )}
          </Section>
        </div>
      </PageBody>
    </>
  );
}

function MiniStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-wa-sunken px-3 py-2.5">
      <p className="text-[12px] text-wa-muted">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-[11.5px] text-wa-faint">{hint}</p>}
    </div>
  );
}

const STARS = ["", "Péssimo", "Ruim", "Regular", "Bom", "Excelente"];

function Csat({ data }: { data: WhatsappReport["csat"] }) {
  if (!data.responses) return <p className="py-8 text-center text-[13px] text-wa-muted">Nenhuma avaliação no período.</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Nota média" value={`${(data.average ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} de 5`} />
        <MiniStat label="Satisfeitos (4 e 5)" value={pct(Math.round((data.satisfied ?? 0) * data.responses), data.responses)} />
        <MiniStat label="Avaliações" value={n(data.responses)} />
      </div>
      <Bars items={[...data.distribution].reverse().map((d) => ({ key: String(d.score), label: `${d.score} · ${STARS[d.score]}`, n: d.n }))} empty="" />
      {data.comments.length > 0 && (
        <div>
          <p className="mb-2 text-[12px] font-semibold text-wa-muted">Comentários recentes</p>
          <ul className="space-y-2">
            {data.comments.map((c, i) => (
              <li key={i} className="rounded-xl bg-wa-sunken px-3 py-2 text-[13px]">
                <a href={`/afiliado/whatsapp?c=${c.conversationId}`} className="flex items-baseline gap-2 hover:underline">
                  <span className="font-semibold">{c.name ?? "Cliente"}</span>
                  <span className="text-[12px] text-wa-muted">nota {c.score}</span>
                </a>
                <p className="mt-0.5 text-wa-text">{c.comment}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ───────────── Barras agrupadas por dia (recebidas x enviadas) ─────────────

function Daily({ data }: { data: WhatsappReport["daily"] }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => Math.max(d.inbound, d.outbound)));
  const nice = niceMax(max);
  const H = 180;
  const label = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const every = data.length > 31 ? 14 : data.length > 10 ? 5 : 1;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[12.5px] text-wa-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--wa-s1)" }} /> Recebidas
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--wa-s2)" }} /> Enviadas
        </span>
        <button type="button" className={btn("ghost", "xs", "ml-auto")} onClick={() => setTable((v) => !v)} aria-pressed={table}>
          {table ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />} {table ? "Ver gráfico" : "Ver tabela"}
        </button>
      </div>
      {table ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-[13px] tabular-nums">
            <thead className="sticky top-0 bg-wa-panel text-left text-[12px] text-wa-muted">
              <tr>
                <th className="py-1.5 font-medium">Dia</th>
                <th className="py-1.5 text-right font-medium">Recebidas</th>
                <th className="py-1.5 text-right font-medium">Enviadas</th>
                <th className="py-1.5 text-right font-medium">Conversas abertas</th>
                <th className="py-1.5 text-right font-medium">Encerradas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-wa-line">
              {data.map((d) => (
                <tr key={d.day}>
                  <td className="py-1.5">{label(d.day)}</td>
                  <td className="py-1.5 text-right">{n(d.inbound)}</td>
                  <td className="py-1.5 text-right">{n(d.outbound)}</td>
                  <td className="py-1.5 text-right">{n(d.opened)}</td>
                  <td className="py-1.5 text-right">{n(d.closed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative flex gap-2">
          <div className="flex w-8 shrink-0 flex-col justify-between text-right text-[11px] text-wa-faint tabular-nums" style={{ height: H }}>
            <span>{n(nice)}</span>
            <span>{n(Math.round(nice / 2))}</span>
            <span>0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative" style={{ height: H }} onMouseLeave={() => setHover(null)}>
              {[0, 0.5, 1].map((g) => (
                <div key={g} className="absolute inset-x-0 border-t border-wa-line" style={{ top: `${g * 100}%` }} aria-hidden />
              ))}
              <div className="absolute inset-0 flex items-end">
                {data.map((d, i) => (
                  <div key={d.day} className={cx("relative flex h-full flex-1 items-end justify-center gap-[2px] px-[1px]", hover === i && "bg-wa-hover")} onMouseEnter={() => setHover(i)}>
                    <span className="w-full max-w-[16px] rounded-t-[4px]" style={{ height: `${(d.inbound / nice) * 100}%`, background: "var(--wa-s1)", minHeight: d.inbound ? 2 : 0 }} />
                    <span className="w-full max-w-[16px] rounded-t-[4px]" style={{ height: `${(d.outbound / nice) * 100}%`, background: "var(--wa-s2)", minHeight: d.outbound ? 2 : 0 }} />
                  </div>
                ))}
              </div>
              {hover !== null && data[hover] && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute top-0 z-10 rounded-lg bg-wa-panel px-3 py-2 text-[12.5px] shadow-lg ring-1 ring-wa-line"
                  style={{ left: `${((hover + 0.5) / data.length) * 100}%`, transform: `translateX(${hover > data.length / 2 ? "-105%" : "5%"})` }}
                >
                  <p className="font-semibold">{new Date(`${data[hover].day}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" })}</p>
                  <p className="flex items-center gap-1.5 tabular-nums">
                    <span className="h-2 w-2 rounded-sm" style={{ background: "var(--wa-s1)" }} /> {n(data[hover].inbound)} recebidas
                  </p>
                  <p className="flex items-center gap-1.5 tabular-nums">
                    <span className="h-2 w-2 rounded-sm" style={{ background: "var(--wa-s2)" }} /> {n(data[hover].outbound)} enviadas
                  </p>
                  <p className="text-wa-muted tabular-nums">
                    {n(data[hover].opened)} conversas abertas · {n(data[hover].closed)} encerradas
                  </p>
                </div>
              )}
            </div>
            <div className="mt-1.5 flex text-[11px] text-wa-faint">
              {data.map((d, i) => (
                <span key={d.day} className="flex-1 text-center whitespace-nowrap">
                  {i % every === 0 ? label(d.day) : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return Math.max(2, m * p);
  return v;
}

// ───────────── Mapa de calor (dia x hora) ─────────────

function Heat({ data }: { data: WhatsappReport["heat"] }) {
  const grid = useMemo(() => {
    const g: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const h of data) g[h.dow][h.hour] = h.n;
    return g;
  }, [data]);
  const max = Math.max(0, ...data.map((d) => d.n));
  const step = (v: number) => (v === 0 ? 0 : Math.min(6, 1 + Math.floor((v / Math.max(1, max)) * 5.999)));
  const [tip, setTip] = useState<{ d: number; h: number } | null>(null);
  if (!max) return <p className="py-8 text-center text-[13px] text-wa-muted">Nenhuma mensagem recebida no período</p>;
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[360px] gap-[2px]" style={{ gridTemplateColumns: "32px repeat(24, minmax(0, 1fr))" }} onMouseLeave={() => setTip(null)}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center text-[10px] text-wa-faint tabular-nums">
              {h % 3 === 0 ? h : ""}
            </span>
          ))}
          {grid.map((row, d) => (
            <div key={d} className="contents">
              <span className="self-center text-[11px] text-wa-muted">{DOW[d]}</span>
              {row.map((v, h) => (
                <span
                  key={h}
                  className={cx("aspect-square rounded-[3px]", tip?.d === d && tip.h === h && "ring-2 ring-wa-text")}
                  style={{ background: `var(--wa-q${step(v)})` }}
                  onMouseEnter={() => setTip({ d, h })}
                  aria-label={`${DOW[d]} ${h}h: ${v} mensagens`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-wa-muted">
        <span className="min-h-[18px] flex-1 tabular-nums">
          {tip ? (
            <>
              {DOW[tip.d]}, {tip.h}h às {tip.h + 1}h: <b className="text-wa-text">{n(grid[tip.d][tip.h])}</b> {grid[tip.d][tip.h] === 1 ? "mensagem" : "mensagens"}
            </>
          ) : (
            "Passe o mouse para ver cada hora"
          )}
        </span>
        <span>menos</span>
        {[1, 2, 3, 4, 5, 6].map((q) => (
          <span key={q} className="h-3 w-3 rounded-[3px]" style={{ background: `var(--wa-q${q})` }} />
        ))}
        <span>mais</span>
      </div>
    </div>
  );
}

// ───────────── Barras horizontais (uma série) ─────────────

function Bars({ items, empty }: { items: { key: string; label: string; n: number; dot?: string }[]; empty: string }) {
  const max = Math.max(0, ...items.map((i) => i.n));
  const total = items.reduce((a, b) => a + b.n, 0);
  if (!items.length) return <p className="py-8 text-center text-[13px] text-wa-muted">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.key} className="group" title={`${i.label}: ${n(i.n)} (${pct(i.n, total)})`}>
          <div className="mb-1 flex items-center gap-2 text-[13px]">
            {i.dot && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: i.dot }} />}
            <span className="min-w-0 flex-1 truncate">{i.label}</span>
            <span className="font-semibold tabular-nums">{n(i.n)}</span>
            <span className="w-10 text-right text-[12px] text-wa-faint tabular-nums">{pct(i.n, total)}</span>
          </div>
          <div className="h-2 rounded-full bg-wa-sunken">
            <div className="h-full rounded-full transition-[width] group-hover:opacity-80" style={{ width: max ? `${(i.n / max) * 100}%` : 0, background: "var(--wa-s1)", minWidth: i.n ? 4 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
