"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ClipboardList, Copy, Download, ExternalLink, Link2, Megaphone, MessageCircle, MessageSquareText, MoreHorizontal, MousePointerClick, Pause, Pencil, Play, Plus, QrCode, Trash2, UserPlus, Users } from "lucide-react";
import type { OriginRow } from "@/server/whatsapp/entry-links";
import type { leadsOverview } from "@/server/whatsapp/leads";
import { LeadForms } from "./lead-forms";
import { Confirm, Field, PageBody, PageHeader, Section, Stat, useAdmin, useLiveRefresh } from "../_components/page";
import { badge, btn, cx, iconBtn, input, select, textarea } from "../_components/styles";
import { Dialog, Empty, MenuItem, Popover, Spinner, useToast } from "../_components/ui";

type Link = { id: string; name: string; code: string; message: string; text: string; accountId: string | null; tagId: string | null; stageId: string | null; clicks: number; active: boolean; leads: number; leads30: number };
type Opt = { id: string; name: string; color: string };
type Acc = { id: string; label: string; hasPhone: boolean };
type Draft = { id?: string; name: string; message: string; accountId: string; tagId: string; stageId: string; active: boolean };

const n = (v: number) => v.toLocaleString("pt-BR");
const pct = (a: number, b: number) => (!b ? "–" : a > 0 && a / b < 0.01 ? "<1%" : `${Math.round((a / b) * 100)}%`);

/** Sugestões para o primeiro link: o que as agências mais usam. */
const IDEAS: { name: string; message: string }[] = [
  { name: "Instagram", message: "Olá! Vi o perfil de vocês no Instagram e quero um orçamento de viagem." },
  { name: "Site", message: "Olá! Vim pelo site e quero ajuda para planejar uma viagem." },
  { name: "Google", message: "Olá! Encontrei vocês no Google e quero um orçamento." },
  { name: "Panfleto", message: "Olá! Peguei o panfleto de vocês e quero saber dos pacotes." },
  { name: "Indicação", message: "Olá! Um amigo indicou vocês e quero um orçamento de viagem." },
];

export function Capture({ base, days, report, links, tags, stages, accounts, forms, facebookLogin }: { forms: Awaited<ReturnType<typeof leadsOverview>>; facebookLogin: boolean; base: string; days: number; report: { rows: OriginRow[]; total: number }; links: Link[]; tags: Opt[]; stages: Opt[]; accounts: Acc[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [run, busy] = useAdmin();
  const toast = useToast();
  useLiveRefresh(["contact", "conversation"], 8_000);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [qr, setQr] = useState<Link | null>(null);
  const [del, setDel] = useState<Link | null>(null);
  const urlOf = (l: Pick<Link, "code">) => `${base}/w/${l.code}`;
  const go = (d: number) => {
    const q = new URLSearchParams(sp.toString());
    q.set("d", String(d));
    router.replace(`${path}?${q}`, { scroll: false });
  };
  const sum = (k: OriginRow["kind"]) => report.rows.filter((r) => r.kind === k).reduce((a, b) => a + b.n, 0);
  const noPhone = !accounts.some((a) => a.hasPhone);

  const blank = (idea?: { name: string; message: string }): Draft => ({ name: idea?.name ?? "", message: idea?.message ?? "", accountId: "", tagId: "", stageId: "", active: true });
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast({ tone: "ok", text: `${what} copiado` }), () => toast({ tone: "error", text: "Não foi possível copiar" }));
  const toggle = (l: Link) => run("link.save", { id: l.id, name: l.name, message: l.message, accountId: l.accountId, tagId: l.tagId, stageId: l.stageId, active: !l.active }, { ok: l.active ? "Link pausado: quem abrir vê um aviso" : "Link ativo de novo", key: l.id });

  return (
    <>
      <PageHeader
        title="Captação"
        description="Formulários da Meta, links e QR codes que trazem o cliente para o seu CRM e mostram de onde cada lead veio."
        actions={
          <button type="button" className={btn("primary")} onClick={() => setEdit(blank())}>
            <Plus className="h-4 w-4" /> Novo link
          </button>
        }
      />
      <PageBody>
        {noPhone && (
          <p className="mb-4 rounded-xl bg-wa-warn/10 px-4 py-3 text-[13px] text-wa-text ring-1 ring-wa-warn/30">Conecte um número em Configurações para os links abrirem o WhatsApp.</p>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período" className="inline-flex rounded-xl bg-wa-sunken p-1">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => go(d)} className={cx("rounded-lg px-3 py-1.5 text-[13px] font-medium transition", days === d ? "bg-wa-panel shadow-sm ring-1 ring-wa-line" : "text-wa-muted hover:text-wa-text")}>
                {d} dias
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <Stat label={`Leads em ${days} dias`} value={n(report.total)} hint="contatos novos no período" />
          <Stat label="Pelos seus links" value={n(sum("LINK"))} hint={pct(sum("LINK"), report.total) + " do total"} />
          <Stat label="Por formulários da Meta" value={n(sum("FORM"))} hint={pct(sum("FORM"), report.total) + " do total"} />
          <Stat label="Por anúncios da Meta" value={n(sum("AD"))} hint={pct(sum("AD"), report.total) + " do total"} />
          <Stat label="Chamaram direto" value={n(sum("DIRECT"))} hint="sem link nem anúncio" />
        </div>

        <LeadForms data={forms} facebookLogin={facebookLogin} tags={tags} stages={stages} accounts={accounts} />

        <Section
          className="mt-5"
          title="Seus links"
          description="Cada link abre o WhatsApp com uma mensagem pronta. Quando o cliente envia, ele já chega com a origem, a etiqueta e a etapa que você escolher."
        >
          {links.length === 0 ? (
            <div className="py-4">
              <Empty icon={<Link2 />} title="Crie seu primeiro link">
                Use na bio do Instagram, no site, no Google ou num QR code impresso. Comece por uma ideia:
              </Empty>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {IDEAS.map((i) => (
                  <button key={i.name} type="button" className={btn("secondary", "sm")} onClick={() => setEdit(blank(i))}>
                    <Plus className="h-3.5 w-3.5" /> {i.name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {links.map((l) => {
                const tag = tags.find((t) => t.id === l.tagId);
                const stage = stages.find((s) => s.id === l.stageId);
                return (
                  <li key={l.id} className={cx("rounded-xl p-4 ring-1 ring-wa-line", l.active ? "bg-wa-panel" : "bg-wa-sunken/60")}>
                    <div className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-wa-accent/10 text-wa-accent">
                        <Link2 className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-[15px] font-semibold">{l.name}</h3>
                          {!l.active && <span className={badge("warn")}>Pausado</span>}
                        </div>
                        <button type="button" onClick={() => copy(urlOf(l), "Link")} title="Copiar link" className="group mt-0.5 flex max-w-full items-center gap-1.5 text-[13px] text-wa-muted hover:text-wa-accent">
                          <span className="truncate font-mono">{urlOf(l).replace(/^https?:\/\//, "")}</span>
                          <Copy className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
                        </button>
                      </div>
                      <LinkMenu
                        name={l.name}
                        active={l.active}
                        busy={busy === l.id}
                        onTest={() => window.open(urlOf(l), "_blank", "noopener")}
                        onCopyText={() => copy(l.text, "Texto da mensagem")}
                        onToggle={() => void toggle(l)}
                        onDelete={() => setDel(l)}
                      />
                    </div>

                    <p className="mt-3 line-clamp-2 rounded-lg bg-wa-sunken px-3 py-2 text-[13px] text-wa-muted">“{l.text}”</p>

                    <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-wa-sunken px-2 py-2">
                        <dt className="flex items-center justify-center gap-1 text-[11.5px] whitespace-nowrap text-wa-muted"><MousePointerClick className="h-3.5 w-3.5" /> Cliques</dt>
                        <dd className="text-[17px] font-bold tabular-nums">{n(l.clicks)}</dd>
                      </div>
                      <div className="rounded-lg bg-wa-sunken px-2 py-2" title="Contatos que chegaram por este link (entre parênteses: quantos dos cliques viraram conversa)">
                        <dt className="flex items-center justify-center gap-1 text-[11.5px] whitespace-nowrap text-wa-muted"><Users className="h-3.5 w-3.5" /> Leads</dt>
                        <dd className="text-[17px] font-bold tabular-nums">
                          {n(l.leads)}
                          {l.clicks > 0 && <span className="ml-1 text-[11.5px] font-medium text-wa-faint">({pct(Math.min(l.leads, l.clicks), l.clicks)})</span>}
                        </dd>
                      </div>
                      <div className="rounded-lg bg-wa-sunken px-2 py-2" title="Leads que chegaram nos últimos 30 dias">
                        <dt className="flex items-center justify-center gap-1 text-[11.5px] whitespace-nowrap text-wa-muted"><UserPlus className="h-3.5 w-3.5" /> Em 30 dias</dt>
                        <dd className="text-[17px] font-bold tabular-nums">{n(l.leads30)}</dd>
                      </div>
                    </dl>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {tag ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-wa-sunken px-2.5 py-1 text-[12px] font-medium"><span className="h-2 w-2 rounded-full" style={{ background: tag.color }} />{tag.name}</span>
                      ) : null}
                      {stage ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-wa-sunken px-2.5 py-1 text-[12px] font-medium"><span className="h-2 w-2 rounded-sm" style={{ background: stage.color }} />Etapa: {stage.name}</span>
                      ) : null}
                      {!tag && !stage && <span className="text-[12px] text-wa-faint">Sem etiqueta nem etapa</span>}
                      <span className="flex-1" />
                      <button type="button" className={btn("ghost", "sm")} onClick={() => setEdit({ id: l.id, name: l.name, message: l.message, accountId: l.accountId ?? "", tagId: l.tagId ?? "", stageId: l.stageId ?? "", active: l.active })}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button type="button" className={btn("secondary", "sm")} onClick={() => setQr(l)}>
                        <QrCode className="h-3.5 w-3.5" /> QR code
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section className="mt-5" title="De onde vieram os leads" description={`Contatos novos dos últimos ${days} dias. Anúncios e formulários da Meta aparecem com o nome do anúncio, para você comparar os criativos.`}>
          <Origins rows={report.rows} total={report.total} />
        </Section>
      </PageBody>

      {edit && <LinkDialog draft={edit} onClose={() => setEdit(null)} tags={tags} stages={stages} accounts={accounts} onSaved={(r) => {
        setEdit(null);
        if (r.created) setQr({ id: r.id, code: r.code, name: r.name, message: "", text: "", accountId: null, tagId: null, stageId: null, clicks: 0, active: true, leads: 0, leads30: 0 });
      }} />}
      <QrDialog link={qr} url={qr ? urlOf(qr) : ""} onClose={() => setQr(null)} />
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Excluir este link?"
        confirmLabel="Excluir"
        busy={busy === "link.delete"}
        onConfirm={async () => {
          if (!del) return;
          if (await run("link.delete", { id: del.id }, { ok: "Link excluído" })) setDel(null);
        }}
      >
        Quem abrir <b className="text-wa-text">{del?.name}</b> (inclusive pelo QR code impresso) vai ver que o link não está mais ativo. Os contatos que já vieram por ele continuam com a origem marcada. Para parar só por um tempo, use Pausar.
      </Confirm>
    </>
  );
}

function LinkMenu({ name, active, busy, onTest, onCopyText, onToggle, onDelete }: { name: string; active: boolean; busy: boolean; onTest: () => void; onCopyText: () => void; onToggle: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const pick = (f: () => void) => () => {
    setOpen(false);
    f();
  };
  return (
    <>
      <button ref={ref} type="button" className={iconBtn} aria-label={`Mais ações do link ${name}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {busy ? <Spinner className="h-4 w-4" /> : <MoreHorizontal className="h-4 w-4" />}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} align="end" width={210}>
        <MenuItem icon={<ExternalLink />} onClick={pick(onTest)}>
          Testar o link
        </MenuItem>
        <MenuItem icon={<MessageCircle />} onClick={pick(onCopyText)}>
          Copiar a mensagem
        </MenuItem>
        <MenuItem icon={active ? <Pause /> : <Play />} onClick={pick(onToggle)}>
          {active ? "Pausar" : "Ativar"}
        </MenuItem>
        <MenuItem icon={<Trash2 />} danger onClick={pick(onDelete)}>
          Excluir
        </MenuItem>
      </Popover>
    </>
  );
}

function LinkDialog({ draft, onClose, onSaved, tags, stages, accounts }: { draft: Draft; onClose: () => void; onSaved: (r: { id: string; code: string; name: string; created: boolean }) => void; tags: Opt[]; stages: Opt[]; accounts: Acc[] }) {
  const [d, setD] = useState(draft);
  const [run, busy] = useAdmin();
  const up = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const preview = `${d.message.trim() || "Sua mensagem"} (cód. ${draft.id ? "•••••" : "XXXXX"})`;
  async function save() {
    const r = await run<{ id: string; code: string }>("link.save", { ...d, accountId: d.accountId || null, tagId: d.tagId || null, stageId: d.stageId || null }, { ok: d.id ? "Link salvo" : "Link criado" });
    if (r) onSaved({ id: r.id, code: r.code, name: d.name.trim(), created: !d.id });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={d.id ? "Editar link" : "Novo link de captação"}
      size="lg"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btn("primary")} disabled={!!busy || !d.name.trim() || !d.message.trim()} onClick={save}>
            {busy && <Spinner className="h-4 w-4" />}
            {d.id ? "Salvar" : "Criar link"}
          </button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_240px]">
        <div className="space-y-4">
          <Field label="Nome" hint="Onde você vai usar. Aparece no contato como origem do lead.">
            <input className={input} value={d.name} maxLength={60} autoFocus placeholder="Ex.: Instagram, Site, Panfleto Cancún" onChange={(e) => up("name", e.target.value)} />
          </Field>
          <Field label="Mensagem que o cliente manda" hint="O código (cód. XXXXX) entra sozinho no fim. Se o cliente apagar o código, a gente ainda reconhece pelo texto.">
            <textarea className={cx(textarea, "min-h-[88px]")} value={d.message} maxLength={500} placeholder="Olá! Quero um orçamento de viagem." onChange={(e) => up("message", e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Etiqueta" hint="Pode disparar uma automação.">
              <select className={select} value={d.tagId} onChange={(e) => up("tagId", e.target.value)}>
                <option value="">Nenhuma</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Etapa do funil">
              <select className={select} value={d.stageId} onChange={(e) => up("stageId", e.target.value)}>
                <option value="">Não mudar</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {accounts.length > 1 && (
            <Field label="Número">
              <select className={select} value={d.accountId} onChange={(e) => up("accountId", e.target.value)}>
                <option value="">O primeiro conectado</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {tags.length === 0 && <p className="text-[12.5px] text-wa-muted">Crie etiquetas em Configurações para separar os leads de cada canal.</p>}
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Como o cliente vê</p>
          <div className="rounded-2xl bg-wa-chat p-3 pt-10 ring-1 ring-wa-line">
            <div className="ml-auto max-w-[90%] rounded-lg rounded-tr-none bg-wa-out px-2.5 py-1.5 text-[13px] leading-snug break-words text-wa-out-text shadow-sm">
              {preview}
              <span className="ml-2 align-bottom text-[10.5px] opacity-60">agora</span>
            </div>
          </div>
          <p className="mt-2 text-[12px] text-wa-muted">O cliente só toca em enviar. Nada é enviado sem ele confirmar.</p>
        </div>
      </div>
    </Dialog>
  );
}

function QrDialog({ link, url, onClose }: { link: Link | null; url: string; onClose: () => void }) {
  const [png, setPng] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    setPng(null);
    if (!url) return;
    let alive = true;
    void import("qrcode").then((QR) => QR.toDataURL(url, { margin: 2, width: 1024, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } })).then((d) => alive && setPng(d));
    return () => {
      alive = false;
    };
  }, [url]);
  const file = useMemo(() => `qr-${(link?.name ?? "link").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, [link?.name]);
  return (
    <Dialog
      open={!!link}
      onClose={onClose}
      title={link ? `QR code: ${link.name}` : "QR code"}
      size="sm"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={() => navigator.clipboard.writeText(url).then(() => toast({ tone: "ok", text: "Link copiado" }))}>
            <Copy className="h-4 w-4" /> Copiar link
          </button>
          <a className={btn("primary", "md", !png ? "pointer-events-none opacity-60" : undefined)} href={png ?? undefined} download={file}>
            <Download className="h-4 w-4" /> Baixar PNG
          </a>
        </>
      }
    >
      <div className="grid place-items-center">
        <div className="grid h-60 w-60 place-items-center rounded-2xl bg-white p-2 ring-1 ring-wa-line">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {png ? <img src={png} alt={`QR code do link ${link?.name ?? ""}`} className="h-full w-full" /> : <Spinner className="h-6 w-6 text-wa-muted" />}
        </div>
        <p className="mt-3 break-all text-center font-mono text-[12.5px] text-wa-muted">{url.replace(/^https?:\/\//, "")}</p>
        <p className="mt-2 text-center text-[12.5px] text-wa-muted">Imprima em panfletos, cardápios, vitrine ou cartão. Cada leitura conta como clique.</p>
      </div>
    </Dialog>
  );
}

const KIND_ICON: Record<OriginRow["kind"], ReactNode> = {
  LINK: <Link2 className="h-3.5 w-3.5" />,
  AD: <Megaphone className="h-3.5 w-3.5" />,
  FORM: <ClipboardList className="h-3.5 w-3.5" />,
  COMMENT: <MessageSquareText className="h-3.5 w-3.5" />,
  DIRECT: <MessageCircle className="h-3.5 w-3.5" />,
  TEAM: <Users className="h-3.5 w-3.5" />,
};
const KIND_LABEL: Record<OriginRow["kind"], string> = { LINK: "Link", AD: "Anúncio", FORM: "Formulário", COMMENT: "Comentário", DIRECT: "Direto", TEAM: "Equipe" };

function Origins({ rows, total }: { rows: OriginRow[]; total: number }) {
  const max = Math.max(0, ...rows.map((r) => r.n));
  if (!rows.length) return <p className="py-8 text-center text-[13px] text-wa-muted">Nenhum contato novo no período.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} title={`${r.name}: ${n(r.n)} (${pct(r.n, total)})`}>
          <div className="mb-1 flex items-center gap-2 text-[13px]">
            <span className={cx(badge(r.kind === "AD" || r.kind === "FORM" || r.kind === "COMMENT" ? "info" : r.kind === "LINK" ? "accent" : "neutral"), "gap-1")}>
              {KIND_ICON[r.kind]}
              {KIND_LABEL[r.kind]}
            </span>
            <span className="min-w-0 flex-1 truncate">{r.name}</span>
            <span className="font-semibold tabular-nums">{n(r.n)}</span>
            <span className="w-10 text-right text-[12px] text-wa-faint tabular-nums">{pct(r.n, total)}</span>
          </div>
          <div className="h-2 rounded-full bg-wa-sunken">
            <div className="h-full rounded-full" style={{ width: max ? `${(r.n / max) * 100}%` : 0, background: r.kind === "AD" || r.kind === "FORM" || r.kind === "COMMENT" ? "var(--wa-s2)" : r.kind === "LINK" ? "var(--wa-s1)" : "var(--wa-faint)", minWidth: r.n ? 4 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
