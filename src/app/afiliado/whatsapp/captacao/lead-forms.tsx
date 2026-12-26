"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardList, Clock, FlaskConical, KeyRound, LogIn, MessageCircle, Plus, RefreshCw, Settings2, Unplug } from "lucide-react";
import type { LeadPageRow, LeadRow } from "@/server/whatsapp/leads";
import { Confirm, CopyField, Field, Section, useAdmin } from "../_components/page";
import { badge, btn, cx, input, select, type Tone } from "../_components/styles";
import { Dialog, Empty, Spinner, Switch, useToast } from "../_components/ui";
import { ago } from "../_components/inbox/util";

type Opt = { id: string; name: string; color: string };
type Acc = { id: string; label: string; hasPhone: boolean };
type Options = { tags: Opt[]; stages: Opt[]; accounts: Acc[] };
type Settings = { accountId: string; tagId: string; stageId: string };

const PERMISSIONS = ["leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads"];
/** Rota que leva à janela de login da Meta (ver src/server/whatsapp/facebook-login.ts). */
const FACEBOOK_START = "/api/afiliado/whatsapp/facebook";

const STATUS: Record<string, { label: string; tone: Tone }> = {
  DONE: { label: "No CRM", tone: "ok" },
  PENDING: { label: "Buscando na Meta", tone: "warn" },
  TEST: { label: "Teste recebido", tone: "info" },
  NO_PHONE: { label: "Sem telefone válido", tone: "warn" },
  FAILED: { label: "Falhou", tone: "danger" },
};

/** Formulários da Meta (Instagram e Facebook) caindo direto no CRM. */
export function LeadForms({ data, facebookLogin, ...opt }: { data: { pages: LeadPageRow[]; leads: LeadRow[]; pending: number }; facebookLogin: boolean } & Options) {
  const [connect, setConnect] = useState<{ replace: boolean; viaFacebook?: boolean } | null>(null);
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const toast = useToast();
  const handled = useRef(false);
  // volta da janela da Meta: ?facebook=ok abre a escolha da página; ?facebook=erro mostra o motivo
  useEffect(() => {
    const r = sp.get("facebook");
    if (!r || handled.current) return;
    handled.current = true;
    if (r === "ok") setConnect({ replace: false, viaFacebook: true });
    else toast({ tone: "error", text: sp.get("motivo")?.slice(0, 300) || "A Meta não concluiu o login. Tente de novo." });
    const q = new URLSearchParams(sp.toString());
    q.delete("facebook");
    q.delete("motivo");
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  }, [sp, path, router, toast]);
  const [showAll, setShowAll] = useState(false);
  const { pages, leads } = data;
  const shown = showAll ? leads : leads.slice(0, 8);
  return (
    <>
      <Section
        className="mt-5"
        title="Formulários da Meta"
        description="Quem preenche o formulário do seu anúncio no Instagram ou no Facebook entra no CRM em segundos, com todas as respostas."
        actions={
          pages.length > 0 && (
            <button type="button" className={btn("secondary", "sm")} onClick={() => setConnect({ replace: false })}>
              <Plus className="h-3.5 w-3.5" /> Conectar outra página
            </button>
          )
        }
      >
        {pages.length === 0 ? (
          <div className="py-4 text-center">
            <Empty icon={<ClipboardList />} title="Conecte a página dos seus anúncios">
              Os leads chegam direto da Meta, sem planilha e sem ferramenta no meio.
            </Empty>
            <button type="button" className={btn("primary", "md", "mt-3")} onClick={() => setConnect({ replace: false })}>
              Conectar página
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {pages.map((p) => (
              <PageCard key={p.id} page={p} onReplace={() => setConnect({ replace: true })} {...opt} />
            ))}
          </div>
        )}

        {leads.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-[13px] font-semibold">Últimos leads</h3>
            <ul className="divide-y divide-wa-line rounded-xl ring-1 ring-wa-line">
              {shown.map((l) => (
                <LeadItem key={l.id} lead={l} />
              ))}
            </ul>
            {leads.length > 8 && (
              <button type="button" className={btn("ghost", "sm", "mt-2")} onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Mostrar menos" : `Mostrar os últimos ${leads.length}`}
              </button>
            )}
          </div>
        )}
      </Section>
      {connect && <ConnectDialog replace={connect.replace} facebookLogin={facebookLogin} viaFacebook={!!connect.viaFacebook} onClose={() => setConnect(null)} {...opt} />}
    </>
  );
}

function Line({ tone, children }: { tone: "ok" | "warn" | "danger" | "wait"; children: ReactNode }) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "wait" ? Clock : AlertTriangle;
  return (
    <li className="flex items-start gap-2 text-[13px]">
      <Icon className={cx("mt-0.5 h-4 w-4 shrink-0", tone === "ok" ? "text-wa-ok" : tone === "danger" ? "text-wa-danger" : tone === "warn" ? "text-wa-warn" : "text-wa-faint")} />
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}

function PageCard({ page: p, onReplace, ...opt }: { page: LeadPageRow; onReplace: () => void } & Options) {
  const [run, busy] = useAdmin();
  const toast = useToast();
  const [dialog, setDialog] = useState<"settings" | "test" | "off" | "swap" | "igOff" | null>(null);
  const [manual, setManual] = useState(false);
  const c = p.checks;
  const key = (op: string) => `${op}:${p.id}`;
  const error = p.status === "ERROR";
  const instant = c.webhook === "OK" && c.subscribed !== false;

  async function check(force = false) {
    const r = await run<{ status: string; error: string | null; checks: LeadPageRow["checks"] }>("leads.check", { id: p.id, force }, { key: key("check") });
    if (!r) return;
    setDialog(null);
    const good = r.status === "CONNECTED" && !r.error && r.checks.webhook === "OK" && r.checks.subscribed;
    toast({ tone: good ? "ok" : "error", text: good ? "Tudo certo com a conexão" : (r.error ?? "A conexão funciona, mas veja os avisos no cartão") });
  }
  async function direct(on: boolean) {
    const r = await run<{ status: string; error: string | null }>("leads.instagram", { id: p.id, on }, { key: key("ig") });
    if (!r) return;
    setDialog(null);
    toast({ tone: "ok", text: on ? "Direct ligado: as mensagens do Instagram entram na caixa de entrada" : "Direct desligado" });
  }
  async function sync() {
    const r = await run<{ found: number }>("leads.sync", { id: p.id }, { key: key("sync") });
    if (r) toast({ tone: "ok", text: r.found ? `${r.found} lead${r.found > 1 ? "s novos" : " novo"}` : "Nenhum lead novo na Meta" });
  }

  return (
    <div className="rounded-xl p-4 ring-1 ring-wa-line">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="min-w-0 truncate text-[15px] font-semibold">{p.pageName}</h3>
        <span className={badge(error ? "danger" : instant ? "ok" : "warn")}>{error ? "Com erro" : instant ? "Conectada" : "Conectada, sem aviso na hora"}</span>
        <span className="flex-1" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn("secondary", "sm")} disabled={error || !p.forms.length} onClick={() => setDialog("test")}>
            <FlaskConical className="h-3.5 w-3.5" /> Lead de teste
          </button>
          <button type="button" className={btn("secondary", "sm")} disabled={busy === key("sync")} onClick={sync}>
            {busy === key("sync") ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />} Buscar agora
          </button>
          <button type="button" className={btn("secondary", "sm")} onClick={() => setDialog("settings")}>
            <Settings2 className="h-3.5 w-3.5" /> Configurar
          </button>
        </div>
      </div>

      <ul className="mt-3 space-y-1.5">
        {error && (
          <Line tone="danger">
            {p.statusDetail ?? "A Meta recusou a conexão."} Nenhum lead se perde: a Meta guarda por 90 dias e tudo entra quando você resolver.
          </Line>
        )}
        {!error && p.statusDetail && <Line tone="warn">{p.statusDetail}</Line>}
        {instant && <Line tone={p.lastWebhookAt ? "ok" : "wait"}>{p.lastWebhookAt ? `Aviso na hora funcionando. Último: ${ago(p.lastWebhookAt)}` : "Aviso na hora ligado. Ainda não chegou nenhum: mande um lead de teste para confirmar."}</Line>}
        {c.webhook === "OTHER" && (
          <Line tone="warn">
            O app {p.appName ?? "da Meta"} já avisa outro sistema (<b>{c.webhookDetail}</b>), e cada app avisa um só. Sem o aviso, os leads entram na conferência a cada 10 minutos.{" "}
            <button type="button" className="font-semibold text-wa-accent hover:underline" onClick={() => setDialog("swap")}>
              Avisar o Subrinho no lugar
            </button>
          </Line>
        )}
        {c.webhook === "FAILED" && (
          <Line tone="warn">
            Não deu para ligar o aviso na hora sozinho{c.webhookDetail ? `: ${c.webhookDetail}` : ""}.{" "}
            <button type="button" className="font-semibold text-wa-accent hover:underline" onClick={() => setManual((v) => !v)}>
              Ligar à mão
            </button>
          </Line>
        )}
        {c.subscribed === false && <Line tone="warn">A página não aceitou avisar o app. Confira a permissão pages_manage_metadata e teste de novo.</Line>}
        {!!c.missing?.length && <Line tone="warn">Faltam permissões no token: {c.missing.join(", ")}. Se algum dado não vier, gere outro token com elas.</Line>}
        {c.tokenExpiresAt && <Line tone="warn">O token vence em {new Date(c.tokenExpiresAt).toLocaleDateString("pt-BR")}. Use o de um usuário do sistema, que não vence.</Line>}
        {p.lastSyncAt && !error && <Line tone="ok">Conferência com a Meta em dia. Última: {ago(p.lastSyncAt)}</Line>}
      </ul>

      <InstagramLine page={p} busy={busy === key("ig")} onToggle={(on) => (on ? direct(true) : setDialog("igOff"))} />

      {manual && (
        <div className="mt-3 grid gap-3 rounded-xl bg-wa-sunken/60 p-3 sm:grid-cols-2">
          <p className="text-[13px] text-wa-muted sm:col-span-2">No app da Meta, abra Webhooks, escolha Page, cole os dois campos, confirme e assine leadgen. Depois clique em Testar conexão.</p>
          <CopyField label="URL de callback" value={p.webhookUrl} />
          <CopyField label="Token de verificação" value={p.verifyToken} secret />
        </div>
      )}

      {p.forms.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {p.forms
            .filter((f) => f.active || f.leads > 0)
            .map((f) => (
              <span key={f.id} className={badge(f.active ? "neutral" : "warn")} title={f.active ? "Formulário ativo" : "Formulário arquivado na Meta"}>
                {f.name} · {f.leads.toLocaleString("pt-BR")} lead{f.leads === 1 ? "" : "s"}
              </span>
            ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1 border-t border-wa-line pt-2">
        <button type="button" className={btn("ghost", "sm")} disabled={busy === key("check")} onClick={() => check()}>
          {busy === key("check") ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Testar conexão
        </button>
        <button type="button" className={btn("ghost", "sm")} onClick={onReplace}>
          <KeyRound className="h-3.5 w-3.5" /> Trocar token
        </button>
        <button type="button" className={btn("ghost", "sm")} onClick={() => setDialog("off")}>
          <Unplug className="h-3.5 w-3.5" /> Desconectar
        </button>
      </div>

      {dialog === "settings" && <SettingsDialog page={p} onClose={() => setDialog(null)} {...opt} />}
      {dialog === "test" && <TestDialog page={p} onClose={() => setDialog(null)} />}
      <Confirm open={dialog === "swap"} onClose={() => setDialog(null)} title="Avisar o Subrinho no lugar?" confirmLabel="Trocar" busy={busy === key("check")} onConfirm={() => check(true)}>
        O sistema em <b className="text-wa-text">{c.webhookDetail}</b> para de receber os avisos de página deste app. Só troque se ele não for mais usado.
      </Confirm>
      <Confirm open={dialog === "igOff"} onClose={() => setDialog(null)} title="Desligar o Direct do Instagram?" confirmLabel="Desligar" busy={busy === key("ig")} onConfirm={() => direct(false)}>
        As conversas que já entraram continuam, mas as mensagens novas de <b className="text-wa-text">{igName(p)}</b> deixam de chegar na caixa de entrada.
      </Confirm>
      <Confirm
        open={dialog === "off"}
        onClose={() => setDialog(null)}
        title="Desconectar esta página?"
        confirmLabel="Desconectar"
        busy={busy === key("off")}
        onConfirm={async () => {
          if (await run("leads.disconnect", { id: p.id }, { ok: "Página desconectada", key: key("off") })) setDialog(null);
        }}
      >
        Os leads novos de <b className="text-wa-text">{p.pageName}</b> deixam de entrar no CRM. Os contatos e as respostas que já chegaram continuam.
        {p.instagram.direct && p.instagram.direct.status !== "DISABLED" && " O Direct do Instagram desta página também é desligado."}
      </Confirm>
    </div>
  );
}

const igName = (p: LeadPageRow) => (p.instagram.username ? `@${p.instagram.username}` : "o Instagram da página");

/** Direct do Instagram ligado à página: entra na caixa de entrada como mais um canal. */
function InstagramLine({ page: p, busy, onToggle }: { page: LeadPageRow; busy: boolean; onToggle: (on: boolean) => void }) {
  const ig = p.instagram;
  const d = ig.direct;
  const on = !!d && d.status !== "DISABLED";
  const noAccess = (p.checks.igMissing ?? []).length > 0;
  if (!ig.linked && !on)
    return (
      <p className="mt-3 flex items-start gap-2 border-t border-wa-line pt-3 text-[13px] text-wa-muted">
        <MessageCircle className="mt-0.5 h-4 w-4 shrink-0" />
        {noAccess
          ? "Para responder o Direct do Instagram por aqui, entre com o Facebook de novo e aceite o acesso às mensagens do Instagram."
          : "Esta página não tem um Instagram profissional ligado. Para responder o Direct por aqui, ligue o Instagram à página no Facebook e clique em Testar conexão."}
      </p>
    );
  return (
    <div className="mt-3 border-t border-wa-line pt-3">
      <div className="flex flex-wrap items-center gap-3">
        <MessageCircle className="h-4 w-4 shrink-0 text-wa-muted" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">Direct do Instagram {ig.username ? `@${ig.username}` : ""}</p>
          <p className="text-[12.5px] text-wa-muted">Mensagens do Instagram entram na caixa de entrada e a equipe responde por aqui, dentro de 24 h da última mensagem do cliente.</p>
        </div>
        {busy ? <Spinner className="h-4 w-4" /> : <Switch checked={on} label="Direct do Instagram" disabled={busy} onChange={onToggle} />}
      </div>
      {on && (
        <ul className="mt-2 space-y-1.5">
          {d.status === "ERROR" ? (
            <Line tone="danger">{d.statusDetail ?? "A Meta recusou o acesso ao Direct."}</Line>
          ) : d.lastWebhookAt ? (
            <Line tone="ok">Mensagens chegando. Último aviso: {ago(d.lastWebhookAt)}</Line>
          ) : (
            <Line tone="wait">Ligado. Mande uma mensagem para {igName(p)} pelo Instagram para confirmar.</Line>
          )}
          {/* sem igCommentsMissing a página ainda não foi conferida com a permissão de comentários: não promete nada */}
          {d.status !== "ERROR" &&
            p.checks.igCommentsMissing &&
            (p.checks.igCommentsMissing.length ? (
              <Line tone="wait">Quer responder comentários no Direct? Entre com o Facebook de novo e aceite o acesso aos comentários do Instagram.</Line>
            ) : p.checks.igComments === "FAILED" ? (
              <Line tone="danger">A Meta recusou o aviso de comentários. Enquanto o app não passar pela análise da Meta, isso pode acontecer.</Line>
            ) : (
              <li className="pl-6 text-[12.5px] text-wa-muted">
                Quem comenta no post pode receber a sua mensagem no Direct na hora.{" "}
                <Link href="/afiliado/whatsapp/automacoes" className="font-medium text-wa-accent hover:underline">
                  Criar automação por comentário
                </Link>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function LeadItem({ lead: l }: { lead: LeadRow }) {
  const [open, setOpen] = useState(false);
  const [run, busy] = useAdmin();
  const st = STATUS[l.status] ?? { label: l.status, tone: "neutral" as const };
  const retry = l.status === "FAILED" || (l.status === "PENDING" && !!l.error);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-wa-hover">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold">{l.status === "TEST" ? "Lead de teste da Meta" : l.name || l.phone || l.email || "Lead novo"}</span>
          <span className="block truncate text-[12px] text-wa-muted">{[l.adName ?? l.formName, ago(l.at)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className={badge(st.tone)}>{st.label}</span>
        <ChevronDown className={cx("h-4 w-4 shrink-0 text-wa-faint transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 text-[13px]">
          {l.error && l.status !== "DONE" && <p className="text-wa-danger">{l.error}</p>}
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {[{ label: "Telefone", value: l.phone }, { label: "E-mail", value: l.email }, ...l.answers, { label: "Formulário", value: l.formName }, { label: "Anúncio", value: l.adName }, { label: "Campanha", value: l.campaignName }]
              .filter((x) => x.value)
              .map((x, i) => (
                <div key={i} className="min-w-0">
                  <dt className="text-[12px] text-wa-muted">{x.label}</dt>
                  <dd className="break-words">{x.value}</dd>
                </div>
              ))}
          </dl>
          <div className="flex gap-2">
            {l.conversationId && (
              <Link className={btn("secondary", "sm")} href={`/afiliado/whatsapp?c=${l.conversationId}`}>
                <MessageCircle className="h-3.5 w-3.5" /> Abrir conversa
              </Link>
            )}
            {retry && (
              <button type="button" className={btn("secondary", "sm")} disabled={!!busy} onClick={() => run("leads.retry", { id: l.id })}>
                {busy ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />} Tentar de novo
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function SettingsFields({ v, onChange, tags, stages, accounts }: { v: Settings; onChange: (v: Settings) => void } & Options) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Etiqueta" hint="Marca todo lead que chegar.">
        <select className={select} value={v.tagId} onChange={(e) => onChange({ ...v, tagId: e.target.value })}>
          <option value="">Nenhuma</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Etapa do funil" hint="Quem já está em negociação não volta para trás.">
        <select className={select} value={v.stageId} onChange={(e) => onChange({ ...v, stageId: e.target.value })}>
          <option value="">Etapa inicial</option>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      {accounts.length > 1 && (
        <Field label="Número de WhatsApp" hint="Onde a conversa com o lead abre.">
          <select className={select} value={v.accountId} onChange={(e) => onChange({ ...v, accountId: e.target.value })}>
            <option value="">O primeiro conectado</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {accounts.length === 0 && <p className="text-[12.5px] text-wa-muted sm:col-span-2">Sem número de WhatsApp conectado, os leads entram em Contatos. A conversa só abre depois que houver um número.</p>}
    </div>
  );
}

function SettingsDialog({ page: p, onClose, ...opt }: { page: LeadPageRow; onClose: () => void } & Options) {
  const [v, setV] = useState<Settings>({ accountId: p.accountId ?? "", tagId: p.tagId ?? "", stageId: p.stageId ?? "" });
  const [run, busy] = useAdmin();
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Leads de ${p.pageName}`}
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary")}
            disabled={!!busy}
            onClick={async () => {
              if (await run("leads.settings", { id: p.id, accountId: v.accountId || null, tagId: v.tagId || null, stageId: v.stageId || null }, { ok: "Configuração salva" })) onClose();
            }}
          >
            {busy && <Spinner className="h-4 w-4" />} Salvar
          </button>
        </>
      }
    >
      <SettingsFields v={v} onChange={setV} {...opt} />
      <p className="mt-4 text-[13px] text-wa-muted">
        Para mandar a primeira mensagem sozinho, crie uma automação com o gatilho <b className="text-wa-text">Lead de formulário</b> e um modelo aprovado.
      </p>
    </Dialog>
  );
}

function TestDialog({ page: p, onClose }: { page: LeadPageRow; onClose: () => void }) {
  const active = p.forms.filter((f) => f.active);
  const [form, setForm] = useState(active[0]?.id ?? "");
  const [phone, setPhone] = useState("");
  const [run, busy] = useAdmin();
  return (
    <Dialog
      open
      onClose={onClose}
      title="Mandar um lead de teste"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary")}
            disabled={!!busy || !form}
            onClick={async () => {
              if (await run("leads.test", { id: p.id, formId: form, phone }, { ok: "Teste enviado à Meta. Ele aparece em Últimos leads em alguns segundos." })) onClose();
            }}
          >
            {busy && <Spinner className="h-4 w-4" />} Mandar teste
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] text-wa-muted">A Meta cria um lead falso e avisa o Subrinho pelo mesmo caminho dos leads reais.</p>
        <Field label="Formulário">
          <select className={select} value={form} onChange={(e) => setForm(e.target.value)}>
            {active.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Seu WhatsApp (opcional)" hint="Com um número, o teste vira contato e conversa de verdade e dispara suas automações. Sem ele, só confirma que o aviso chega.">
          <input className={input} inputMode="tel" autoComplete="off" value={phone} placeholder="11 98765-4321" onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

type Found = { app: { id: string; name: string | null }; missing: string[]; pages: { id: string; name: string; taken: "mine" | "other" | null }[] };

function ConnectDialog({ replace, facebookLogin, viaFacebook, onClose, ...opt }: { replace: boolean; facebookLogin: boolean; viaFacebook: boolean; onClose: () => void } & Options) {
  const [run, busy] = useAdmin();
  const toast = useToast();
  // com o login configurado, colar token vira a segunda opção
  const [manual, setManual] = useState(!facebookLogin);
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [pageId, setPageId] = useState("");
  const [past, setPast] = useState(true);
  const [v, setV] = useState<Settings>({ accountId: "", tagId: "", stageId: "" });
  // credencial trocada: a lista de páginas anterior não vale mais
  useEffect(() => {
    if (!viaFacebook) setFound(null);
  }, [token, secret, viaFacebook]);
  const chosen = found?.pages.find((p) => p.id === pageId);

  function pick(r: Found) {
    setFound(r);
    setPageId((r.pages.find((p) => (replace ? p.taken === "mine" : !p.taken)) ?? r.pages.find((p) => p.taken !== "other"))?.id ?? "");
  }
  async function find() {
    const r = await run<Found>("leads.pages", { token, secret }, { refresh: false });
    if (r) pick(r);
  }
  // voltou do login: as páginas vêm do token que ficou guardado no servidor
  const asked = useRef(false);
  useEffect(() => {
    if (!viaFacebook || asked.current) return;
    asked.current = true;
    void run<Found>("leads.fbPages", {}, { refresh: false }).then((r) => {
      if (r) pick(r);
      else onClose();
    });
  }, [viaFacebook]);
  async function connect() {
    const settings = { pageId, includePast: past, accountId: v.accountId || null, tagId: v.tagId || null, stageId: v.stageId || null };
    const r = await run<{ status: string; error: string | null }>(viaFacebook ? "leads.fbConnect" : "leads.connect", viaFacebook ? settings : { token, secret, ...settings });
    if (!r) return;
    toast({ tone: r.status === "CONNECTED" ? "ok" : "error", text: r.status === "CONNECTED" ? "Página conectada" : (r.error ?? "Conectada com erro: veja o cartão") });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={replace ? "Trocar token da página" : "Conectar página da Meta"}
      size="lg"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          {found ? (
            <button type="button" className={btn("primary")} disabled={!!busy || !chosen || chosen.taken === "other"} onClick={connect}>
              {busy && <Spinner className="h-4 w-4" />} {chosen?.taken === "mine" ? (viaFacebook ? "Atualizar acesso" : "Atualizar token") : "Conectar"}
            </button>
          ) : manual && !viaFacebook ? (
            <button type="button" className={btn("primary")} disabled={!!busy || !token.trim() || !secret.trim()} onClick={find}>
              {busy && <Spinner className="h-4 w-4" />} Continuar
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        {viaFacebook && !found && (
          <p className="flex items-center gap-2 py-6 text-[13.5px] text-wa-muted" role="status">
            <Spinner className="h-4 w-4" /> Buscando as páginas da sua conta na Meta…
          </p>
        )}
        {facebookLogin && !viaFacebook && !found && (
          <div className="space-y-3">
            <p className="text-[13.5px] text-wa-muted">Entre com a conta do Facebook que administra a página dos anúncios. A Meta mostra o que será liberado e você escolhe a página aqui.</p>
            <a href={FACEBOOK_START} className={btn("ghost", "md", "w-full !bg-[#1877F2] !text-white hover:!bg-[#166FE5] sm:w-auto")}>
              <LogIn className="h-4 w-4" /> Entrar com o Facebook
            </a>
            {!manual && (
              <button type="button" className="block text-[13px] text-wa-muted underline underline-offset-2 hover:text-wa-text" onClick={() => setManual(true)}>
                Prefiro colar um token
              </button>
            )}
          </div>
        )}
        {manual && !viaFacebook && !found && (
          <>
        <Field label="Token de acesso">
          <input className={input} type="password" autoComplete="off" spellCheck={false} value={token} placeholder="EAA..." onChange={(e) => setToken(e.target.value)} />
        </Field>
        <Field label="Chave secreta do app" hint="Do mesmo app que gerou o token. Os dois ficam cifrados e não voltam para a tela.">
          <input className={input} type="password" autoComplete="off" spellCheck={false} value={secret} placeholder="32 caracteres" onChange={(e) => setSecret(e.target.value)} />
        </Field>
        {!found && (
          <details className="rounded-xl bg-wa-sunken/60 px-3 py-2.5 text-[13px]">
            <summary className="cursor-pointer font-semibold">Onde encontro?</summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-wa-muted">
              <li>
                Em business.facebook.com, abra Configurações, Usuários do sistema. Escolha (ou crie) um e, em Atribuir ativos, dê acesso total à página e ao app.
              </li>
              <li>
                Clique em Gerar token, escolha o app, expiração Nunca e marque: <span className="font-mono text-[12px] break-words text-wa-text">{PERMISSIONS.join(", ")}</span>. Para ver o nome do anúncio de cada lead, marque também <span className="font-mono text-[12px] text-wa-text">ads_management</span> e atribua a conta de anúncios.
              </li>
              <li>A chave secreta está em developers.facebook.com, no app, em Configurações do app, Básico.</li>
            </ol>
          </details>
        )}
          </>
        )}
        {found && (
          <>
            {found.pages.length === 0 && <p className="rounded-xl bg-wa-warn/10 px-3 py-2 text-[13px] ring-1 ring-wa-warn/30">Esta conta não liberou nenhuma página. Entre de novo e, na janela da Meta, marque a página dos anúncios.</p>}
            <Field label="Página" hint={`App: ${found.app.name ?? found.app.id}`}>
              <select className={select} value={pageId} onChange={(e) => setPageId(e.target.value)}>
                {found.pages.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.taken === "other"}>
                    {p.name}
                    {p.taken === "mine" ? " (já conectada)" : p.taken === "other" ? " (em outra agência)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            {found.missing.length > 0 && <p className="rounded-xl bg-wa-warn/10 px-3 py-2 text-[13px] ring-1 ring-wa-warn/30">Faltam permissões neste token: {found.missing.join(", ")}.</p>}
            {chosen?.taken !== "mine" && (
              <>
                <SettingsFields v={v} onChange={setV} {...opt} />
                <label className="flex items-start gap-2.5 text-[13px]">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--wa-accent)]" checked={past} onChange={(e) => setPast(e.target.checked)} />
                  <span>
                    <b className="font-semibold">Trazer os leads dos últimos 90 dias</b>
                    <span className="block text-wa-muted">Entram só como contatos, sem abrir conversa e sem disparar automação.</span>
                  </span>
                </label>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
