"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CircleHelp,
  Clock,
  ExternalLink,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import type { WaBusinessHours } from "@/server/db/whatsapp-schema";
import {
  ColorPicker,
  Confirm,
  CopyField,
  Field,
  PageBody,
  PageHeader,
  Section,
  Tabs,
  useAdmin,
  useLiveRefresh,
} from "../_components/page";
import { badge, btn, cx, input, select, textarea } from "../_components/styles";
import { Dialog, Empty, Spinner, Switch, useToast } from "../_components/ui";
import { ago } from "../_components/inbox/util";

type Settings = {
  label: string | null;
  timezone: string;
  businessHours: WaBusinessHours;
  welcomeEnabled: boolean;
  welcomeText: string | null;
  awayEnabled: boolean;
  awayText: string | null;
  awayCooldownMinutes: number;
  autoCloseHours: number;
  autoAssign: "NONE" | "ROUND_ROBIN" | "LEAST_OPEN";
  autoAssignTeamId: string | null;
  agentVisibility: "ALL" | "MINE";
  optOutKeywords: string;
  optOutReply: string | null;
  optInKeywords: string;
  optInReply: string | null;
  sendRatePerMinute: number;
  csatEnabled: boolean;
  csatQuestion: string;
  csatAskComment: boolean;
  csatThanks: string;
  aiEnabled: boolean;
  aiName: string;
  aiInstructions: string | null;
  aiKnowledge: string | null;
  aiMode: "ALWAYS" | "OUT_OF_HOURS" | "UNASSIGNED";
  aiHandoffKeywords: string;
  aiMaxReplies: number;
  aiHandoffTeamId: string | null;
  callIconVisible: boolean;
  coexistence: boolean;
};

export type SettingsData = {
  isAdmin: boolean;
  accounts: {
    id: string;
    label: string | null;
    /** WHATSAPP ou INSTAGRAM (Direct ligado em Captação: sem credenciais, webhook, ligações nem coexistência aqui). */
    channel: "WHATSAPP" | "INSTAGRAM";
    phoneNumberId: string;
    wabaId: string;
    displayPhone: string | null;
    verifiedName: string | null;
    status: string;
    statusDetail: string | null;
    qualityRating: string | null;
    messagingLimit: string | null;
    nameStatus: string | null;
    graphVersion: string;
    webhookUrl: string;
    verifyToken: string;
    webhookVerifiedAt: string | null;
    lastWebhookAt: string | null;
    lastCheckedAt: string | null;
    settings: Settings;
    calling: { enabled: boolean; syncedAt: string | null };
    historyRequestedAt: string | null;
    historyProgress: number | null;
  }[];
  ai: { provider: "anthropic" | "simulator" | null; model: string };
  tags: { id: string; name: string; color: string }[];
  stages: {
    id: string;
    name: string;
    color: string;
    isDefault: boolean;
    isLost: boolean;
  }[];
  fields: {
    id: string;
    key: string;
    label: string;
    type: string;
    options: string[];
  }[];
  snippets: {
    id: string;
    shortcut: string;
    title: string;
    body: string;
    fileId: string | null;
  }[];
  teams: { id: string; name: string; memberIds: string[] }[];
  users: { id: string; name: string; role: string }[];
};

type Tab =
  | "numeros"
  | "atendimento"
  | "ia"
  | "respostas"
  | "etiquetas"
  | "funil"
  | "campos"
  | "equipes";

export function Settings({ data }: { data: SettingsData }) {
  const tabs = useMemo(() => {
    const all: { id: Tab; label: string; count?: number; admin?: boolean }[] = [
      {
        id: "numeros",
        label: "Números",
        count: data.accounts.length,
        admin: true,
      },
      { id: "atendimento", label: "Atendimento", admin: true },
      { id: "ia", label: "Agente de IA", admin: true },
      {
        id: "respostas",
        label: "Respostas rápidas",
        count: data.snippets.length,
      },
      {
        id: "etiquetas",
        label: "Etiquetas",
        count: data.tags.length,
        admin: true,
      },
      { id: "funil", label: "Funil", count: data.stages.length, admin: true },
      {
        id: "campos",
        label: "Campos do contato",
        count: data.fields.length,
        admin: true,
      },
      {
        id: "equipes",
        label: "Equipes",
        count: data.teams.length,
        admin: true,
      },
    ];
    return all.filter((t) => data.isAdmin || !t.admin);
  }, [data]);
  const [tab, setTab] = useState<Tab>(data.isAdmin ? "numeros" : "respostas");
  useEffect(() => {
    // segue o endereço (#etiquetas etc.), também em links de outras telas que apontam para uma aba
    const sync = () => {
      const h = location.hash.slice(1) as Tab;
      if (tabs.some((t) => t.id === h)) setTab(h);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [tabs]);
  const change = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  };

  return (
    <>
      <PageHeader
        title="Configurações"
        description={
          data.isAdmin
            ? "Conexão com a Meta, regras de atendimento e o CRM da agência."
            : "Respostas rápidas da equipe. O resto fica com o gerente da agência."
        }
      >
        <Tabs tabs={tabs} value={tab} onChange={change} />
      </PageHeader>
      <PageBody>
        {tab === "numeros" && <Accounts data={data} />}
        {tab === "atendimento" && <Service data={data} />}
        {tab === "ia" && <Service data={data} mode="ai" />}
        {tab === "respostas" && <Snippets data={data} />}
        {tab === "etiquetas" && <TagsTab data={data} />}
        {tab === "funil" && <Stages data={data} />}
        {tab === "campos" && <Fields data={data} />}
        {tab === "equipes" && <Teams data={data} />}
      </PageBody>
    </>
  );
}

// ───────────── Números ─────────────

const STATUS: Record<
  string,
  { label: string; tone: "ok" | "warn" | "danger" | "neutral" }
> = {
  CONNECTED: { label: "Conectado", tone: "ok" },
  PENDING: { label: "Aguardando teste", tone: "warn" },
  ERROR: { label: "Com erro", tone: "danger" },
  DISABLED: { label: "Desligado", tone: "neutral" },
};
const QUALITY: Record<string, string> = {
  GREEN: "Alta",
  YELLOW: "Média",
  RED: "Baixa",
  UNKNOWN: "Sem nota",
};
const LIMIT: Record<string, string> = {
  TIER_50: "50 por dia",
  TIER_250: "250 por dia",
  TIER_1K: "1.000 por dia",
  TIER_10K: "10.000 por dia",
  TIER_100K: "100.000 por dia",
  TIER_UNLIMITED: "Sem limite",
};

function Accounts({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  useLiveRefresh(["account"]);
  const [edit, setEdit] = useState<
    SettingsData["accounts"][number] | "new" | null
  >(null);
  const [del, setDel] = useState<SettingsData["accounts"][number] | null>(null);
  /** desligar para o atendimento inteiro do número: pede confirmação (ligar de novo não precisa) */
  const [off, setOff] = useState<SettingsData["accounts"][number] | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-wa-muted">
          Cada número usa a API oficial do WhatsApp (Cloud API da Meta). As
          chaves ficam guardadas com criptografia e nunca aparecem de novo. O
          passo a passo aparece na tela ao clicar em Conectar número.
        </p>
        <button
          type="button"
          className={btn("primary")}
          onClick={() => setEdit("new")}
        >
          <Plus className="h-4 w-4" /> Conectar número
        </button>
      </div>
      {!data.accounts.length && (
        <Empty
          icon={<Plug className="h-6 w-6" />}
          title="Nenhum número conectado"
          className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line"
        >
          Conecte o número do WhatsApp Business da agência para receber e
          responder clientes por aqui.
        </Empty>
      )}
      {data.accounts.map((a) => {
        const st = STATUS[a.status] ?? {
          label: a.status,
          tone: "neutral" as const,
        };
        if (a.channel === "INSTAGRAM")
          return (
            <Section
              key={a.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {a.label || a.displayPhone || "Instagram"}{" "}
                  <span className={badge(st.tone)}>{st.label}</span>
                </span>
              }
              description={`Direct do Instagram${a.verifiedName ? ` · página ${a.verifiedName}` : ""}`}
              actions={
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btn("secondary", "sm")}
                    disabled={!!busy}
                    onClick={() =>
                      run(
                        "account.check",
                        { id: a.id },
                        { ok: "Conexão testada", key: `check-${a.id}` },
                      )
                    }
                  >
                    {busy === `check-${a.id}` ? (
                      <Spinner />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}{" "}
                    Testar
                  </button>
                  <a
                    href="/afiliado/whatsapp/captacao"
                    className={btn("ghost", "sm")}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Abrir em Captação
                  </a>
                </div>
              }
            >
              {a.statusDetail && a.status !== "CONNECTED" && (
                <p className="mb-4 flex items-start gap-2 rounded-xl bg-wa-danger/10 px-3 py-2 text-[13px] text-wa-danger">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{" "}
                  {a.statusDetail}
                </p>
              )}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                <Info
                  label="Último aviso da Meta"
                  value={a.lastWebhookAt ? ago(a.lastWebhookAt) : "Nenhum ainda"}
                />
                <Info
                  label="Última checagem"
                  value={a.lastCheckedAt ? ago(a.lastCheckedAt) : "Nunca"}
                />
                <Info label="ID da página" value={a.wabaId} mono />
                <Info
                  label="ID do Instagram"
                  value={a.phoneNumberId.replace(/^ig:/, "")}
                  mono
                />
              </dl>
              <p className="mt-4 border-t border-wa-line pt-4 text-[12px] text-wa-muted">
                O acesso vem da página conectada em Captação: é lá que o Direct
                liga e desliga. Horário, boas-vindas, ausência e IA deste
                Instagram ficam nas outras abas, como num número.
              </p>
            </Section>
          );
        return (
          <Section
            key={a.id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {a.label || a.verifiedName || "Número"}{" "}
                <span className={badge(st.tone)}>{st.label}</span>
              </span>
            }
            description={
              [a.displayPhone, a.verifiedName].filter(Boolean).join(" · ") ||
              "Ainda não testado"
            }
            actions={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btn("secondary", "sm")}
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      "account.check",
                      { id: a.id },
                      { ok: "Conexão testada", key: `check-${a.id}` },
                    )
                  }
                >
                  {busy === `check-${a.id}` ? (
                    <Spinner />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}{" "}
                  Testar
                </button>
                <button
                  type="button"
                  className={btn("ghost", "sm")}
                  onClick={() => setEdit(a)}
                >
                  <Pencil className="h-3.5 w-3.5" /> Credenciais
                </button>
              </div>
            }
          >
            {a.statusDetail && a.status !== "CONNECTED" && (
              <p className="mb-4 flex items-start gap-2 rounded-xl bg-wa-danger/10 px-3 py-2 text-[13px] text-wa-danger">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{" "}
                {a.statusDetail}
              </p>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <CopyField
                  label="URL do webhook (cole na Meta)"
                  value={a.webhookUrl}
                />
                <CopyField
                  label="Token de verificação"
                  value={a.verifyToken}
                  secret
                />
                <p className="flex items-center gap-1.5 text-[12px] text-wa-muted">
                  {a.lastWebhookAt ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-wa-ok" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  {a.lastWebhookAt
                    ? `Último aviso da Meta ${ago(a.lastWebhookAt)}`
                    : a.webhookVerifiedAt
                      ? "Webhook verificado. Aguardando a primeira mensagem."
                      : "A Meta ainda não chamou o webhook"}
                </p>
                <WebhookHelp
                  initiallyOpen={!a.lastWebhookAt && !a.webhookVerifiedAt}
                />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                <Info
                  label="Qualidade"
                  value={
                    QUALITY[a.qualityRating ?? "UNKNOWN"] ?? a.qualityRating
                  }
                />
                <Info
                  label="Limite de conversas"
                  value={
                    LIMIT[a.messagingLimit ?? ""] ??
                    a.messagingLimit ??
                    "Desconhecido"
                  }
                />
                <Info label="ID do número" value={a.phoneNumberId} mono />
                <Info label="ID da conta (WABA)" value={a.wabaId} mono />
                <Info label="Versão da API" value={a.graphVersion} mono />
                <Info
                  label="Última checagem"
                  value={a.lastCheckedAt ? ago(a.lastCheckedAt) : "Nunca"}
                />
              </dl>
            </div>
            <div className="mt-4 grid gap-5 border-t border-wa-line pt-4 lg:grid-cols-2">
              <div className="flex flex-col items-start gap-2.5">
                <Switch
                  inline
                  checked={a.calling.enabled}
                  label="Ligações de voz pelo WhatsApp"
                  disabled={!!busy || a.settings.coexistence}
                  onChange={(v) =>
                    run(
                      "calling.set",
                      {
                        id: a.id,
                        enabled: v,
                        iconVisible: a.settings.callIconVisible,
                      },
                      {
                        ok: v
                          ? "Ligações ligadas na Meta"
                          : "Ligações desligadas",
                        key: `calling-${a.id}`,
                      },
                    )
                  }
                />
                {a.calling.enabled && (
                  <Switch
                    inline
                    checked={a.settings.callIconVisible}
                    label="Mostrar o botão de ligar para o cliente"
                    disabled={!!busy}
                    onChange={(v) =>
                      run(
                        "calling.set",
                        { id: a.id, enabled: true, iconVisible: v },
                        { ok: "Atualizado na Meta", key: `calling-${a.id}` },
                      )
                    }
                  />
                )}
                <p className="text-[12px] text-wa-muted">
                  {a.settings.coexistence
                    ? "A Meta não permite ligações em números que também estão no app do WhatsApp Business."
                    : "O atendente atende e liga pelo navegador. A Meta exige limite de pelo menos 2.000 conversas por dia (números de teste estão isentos) e o campo calls marcado no webhook."}
                </p>
              </div>
              <div className="flex flex-col items-start gap-2.5">
                <Switch
                  inline
                  checked={a.settings.coexistence}
                  label="Também uso este número no app WhatsApp Business"
                  disabled={!!busy}
                  onChange={(v) =>
                    run(
                      "account.settings",
                      { id: a.id, settings: { coexistence: v } },
                      {
                        ok: v
                          ? "Coexistência marcada"
                          : "Coexistência desmarcada",
                        key: `coex-${a.id}`,
                      },
                    )
                  }
                />
                <p className="text-[12px] text-wa-muted">
                  O que for mandado pelo celular aparece aqui como &quot;App do
                  WhatsApp&quot;. O número precisa ter entrado pelo Cadastro
                  Incorporado da Meta, feito por um provedor de tecnologia.
                </p>
                {a.settings.coexistence && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={btn("secondary", "sm")}
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          "coexistence.sync",
                          { id: a.id },
                          {
                            ok: "Pedido enviado. Os contatos e o histórico chegam em alguns minutos.",
                            key: `sync-${a.id}`,
                          },
                        )
                      }
                    >
                      {busy === `sync-${a.id}` ? (
                        <Spinner />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}{" "}
                      Trazer contatos e histórico do app
                    </button>
                    {a.historyRequestedAt && (
                      <span className="text-[12px] text-wa-muted">
                        {a.historyProgress != null && a.historyProgress >= 100
                          ? "Histórico importado"
                          : `Importando histórico: ${a.historyProgress ?? 0}%`}{" "}
                        · pedido {ago(a.historyRequestedAt)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-wa-line pt-4">
              <Switch
                inline
                checked={a.status !== "DISABLED"}
                label={a.status === "DISABLED" ? "Desligado" : "Ligado"}
                disabled={!!busy}
                onChange={(v) =>
                  v
                    ? run(
                        "account.enable",
                        { id: a.id, enabled: true },
                        { ok: "Número ligado. Teste a conexão." },
                      )
                    : setOff(a)
                }
              />
              <span className="flex-1" />
              <button
                type="button"
                className={btn("ghost", "sm", "text-wa-danger")}
                onClick={() => setDel(a)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remover
              </button>
            </div>
          </Section>
        );
      })}
      <AccountDialog
        open={!!edit}
        account={edit === "new" ? null : edit}
        onClose={() => setEdit(null)}
      />
      <Confirm
        open={!!off}
        onClose={() => setOff(null)}
        title="Desligar este número?"
        confirmLabel="Desligar"
        busy={busy === "account.enable"}
        onConfirm={async () => {
          if (
            off &&
            (await run(
              "account.enable",
              { id: off.id, enabled: false },
              { ok: "Número desligado" },
            ))
          )
            setOff(null);
        }}
      >
        Enquanto estiver desligado, ninguém da equipe consegue responder por
        ele, e as automações e os disparos dele param. Para voltar, é só ligar
        de novo e testar a conexão.
      </Confirm>
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Remover este número?"
        confirmLabel="Remover número"
        busy={busy === "account.delete"}
        onConfirm={async () => {
          if (
            del &&
            (await run(
              "account.delete",
              { id: del.id },
              { ok: "Número removido" },
            ))
          )
            setDel(null);
        }}
      >
        As conversas, mensagens e modelos deste número serão apagados daqui. Os
        contatos continuam no CRM. Isso não mexe no número lá na Meta.
      </Confirm>
    </div>
  );
}

function Info({
  label: l,
  value,
  mono,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-wa-muted">{l}</dt>
      <dd
        className={cx(
          "truncate font-medium",
          mono && "font-mono text-[12.5px]",
        )}
      >
        {value || "Não informado"}
      </dd>
    </div>
  );
}

// ───────────── Ajuda para achar cada dado na Meta ─────────────

const META = {
  apps: "https://developers.facebook.com/apps",
  business: "https://business.facebook.com/latest/settings",
  manager: "https://business.facebook.com/latest/whatsapp_manager",
};

function MetaLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-wa-accent hover:underline"
    >
      {children}
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

/** nome de botão ou menu como aparece na tela da Meta */
function Ui({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-wa-text">{children}</b>;
}

/** o mesmo nome em inglês, para quem usa a Meta em inglês */
function En({ children }: { children: ReactNode }) {
  return <span className="text-wa-faint">({children})</span>;
}

function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-wa-faint">
      {children}
    </ol>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <li className="-ml-5 list-none rounded-lg bg-wa-panel px-3 py-2 ring-1 ring-wa-line">
      {children}
    </li>
  );
}

/** permissão com um clique para copiar (a busca da Meta aceita colar o nome) */
function Perm({ children }: { children: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      title="Copiar"
      onClick={() =>
        navigator.clipboard.writeText(children).then(
          () => toast({ tone: "ok", text: `${children} copiado` }),
          () => toast({ tone: "error", text: "Não foi possível copiar" }),
        )
      }
      className="my-0.5 inline-block rounded-md bg-wa-panel px-1.5 py-0.5 font-mono text-[12px] text-wa-text ring-1 ring-wa-line transition hover:ring-wa-accent"
    >
      {children}
    </button>
  );
}

/** campo com o botão “Onde encontro?”, que abre o passo a passo logo abaixo */
function HelpField({
  label,
  hint,
  help,
  warn,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  help: ReactNode;
  warn?: string | null;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-semibold text-wa-text">
          {label}
        </label>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-help`}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1 text-[12px] font-semibold text-wa-accent hover:underline"
        >
          <CircleHelp className="h-3.5 w-3.5" /> Onde encontro?
          <ChevronDown
            className={cx("h-3.5 w-3.5 transition", open && "rotate-180")}
          />
        </button>
      </div>
      {children(id)}
      {warn ? (
        <span className="mt-1 flex items-start gap-1 text-xs text-wa-warn">
          <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" /> {warn}
        </span>
      ) : (
        hint && <span className="mt-1 block text-xs text-wa-muted">{hint}</span>
      )}
      {open && (
        <div
          id={`${id}-help`}
          className="wa-pop mt-2 rounded-xl bg-wa-sunken px-4 py-3 text-[13px] leading-relaxed text-wa-muted ring-1 ring-wa-line"
        >
          {help}
        </div>
      )}
    </div>
  );
}

function WebhookHelp({ initiallyOpen }: { initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-[12px] font-semibold text-wa-accent hover:underline"
      >
        <CircleHelp className="h-3.5 w-3.5" /> Como colar o webhook na Meta?
        <ChevronDown
          className={cx("h-3.5 w-3.5 transition", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="wa-pop mt-2 rounded-xl bg-wa-sunken px-4 py-3 text-[13px] leading-relaxed text-wa-muted ring-1 ring-wa-line">
          <Steps>
            <li>
              Abra <MetaLink href={META.apps}>seus apps na Meta</MetaLink>,
              entre no app e clique em <Ui>WhatsApp</Ui> e depois em{" "}
              <Ui>Configuração</Ui> <En>Configuration</En>.
            </li>
            <li>
              Em <Ui>Webhook</Ui>, clique em <Ui>Editar</Ui> <En>Edit</En>. Cole
              a <Ui>URL do webhook</Ui> em <Ui>URL de callback</Ui>{" "}
              <En>Callback URL</En> e o <Ui>Token de verificação</Ui> em{" "}
              <Ui>Verificar token</Ui> <En>Verify token</En>.
            </li>
            <li>
              Clique em <Ui>Verificar e salvar</Ui> <En>Verify and save</En>.
              Aqui passa a aparecer “Webhook verificado”.
            </li>
            <li>
              Ainda em Configuração, em <Ui>Campos do webhook</Ui>{" "}
              <En>Webhook fields</En>, clique em <Ui>Gerenciar</Ui>{" "}
              <En>Manage</En> e assine <Perm>messages</Perm> e{" "}
              <Perm>message_template_status_update</Perm>. Se for usar ligações,
              assine também <Perm>calls</Perm>.
            </li>
            <li>
              Mande um “oi” do seu celular para o número. Em segundos a mensagem
              aparece em Conversas.
            </li>
            <Tip>
              O resto o Subrinho faz sozinho ao conectar: liga o app à conta do
              WhatsApp e traz os modelos aprovados.
            </Tip>
          </Steps>
        </div>
      )}
    </div>
  );
}

function idWarn(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (/[^\d]/.test(t))
    return "Use só os números do ID, sem +, espaços ou traços.";
  if (t.length < 10)
    return "Parece curto demais. Confira se copiou o ID inteiro.";
  if (/^55\d{10,11}$/.test(t))
    return "Isso parece o telefone com DDD. Aqui vai o ID que a Meta mostra.";
  return null;
}
function tokenWarn(v: string): string | null {
  const t = v.trim();
  return t && !t.startsWith("EAA")
    ? "O token da Meta começa com EAA. Confira se copiou o token certo."
    : null;
}
function secretWarn(v: string): string | null {
  const t = v.trim();
  return t && !/^[a-f0-9]{32}$/i.test(t)
    ? "A chave secreta tem 32 letras e números. Confira se copiou inteira."
    : null;
}

function AccountDialog({
  open,
  account,
  onClose,
}: {
  open: boolean;
  account: SettingsData["accounts"][number] | null;
  onClose: () => void;
}) {
  const [run, busy] = useAdmin();
  const [f, setF] = useState({
    label: "",
    phoneNumberId: "",
    wabaId: "",
    accessToken: "",
    appSecret: "",
    graphVersion: "",
  });
  useEffect(() => {
    if (open)
      setF({
        label: account?.label ?? "",
        phoneNumberId: account?.phoneNumberId ?? "",
        wabaId: account?.wabaId ?? "",
        accessToken: "",
        appSecret: "",
        graphVersion: account?.graphVersion ?? "",
      });
  }, [open, account]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const isNew = !account;
  const ready =
    f.phoneNumberId.trim() &&
    f.wabaId.trim() &&
    (!isNew || (f.accessToken.trim() && f.appSecret.trim()));
  async function save() {
    const r = await run<{
      status: string;
      error: string | null;
      templates: number | null;
    }>("account.save", { id: account?.id, ...f }, { key: "save" });
    if (!r) return;
    onClose();
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isNew ? "Conectar número do WhatsApp" : "Atualizar credenciais"}
      size="lg"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary")}
            disabled={!ready || busy === "save"}
            onClick={save}
          >
            {busy === "save" && <Spinner />}{" "}
            {isNew ? "Conectar e testar" : "Salvar e testar"}
          </button>
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void save();
        }}
        autoComplete="off"
      >
        <div className="space-y-2 rounded-xl bg-wa-sunken px-4 py-3 text-[13px] text-wa-muted sm:col-span-2">
          <p className="font-semibold text-wa-text">Antes de começar</p>
          <p>
            Você vai precisar de acesso de administrador ao portfólio
            empresarial da agência na Meta e de um app com o WhatsApp
            adicionado, já com o número da agência. Cada campo abaixo tem o
            botão <b className="text-wa-text">Onde encontro?</b> com o caminho
            exato e o link da tela da Meta.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <MetaLink href={META.apps}>Meus apps na Meta</MetaLink>
            <MetaLink href={META.business}>Configurações do negócio</MetaLink>
            <MetaLink href={META.manager}>Gerenciador do WhatsApp</MetaLink>
          </div>
        </div>
        <Field
          label="Nome interno"
          hint="Só para você reconhecer o número aqui. Ex.: Atendimento, Vendas"
          className="sm:col-span-2"
        >
          <input
            className={input}
            value={f.label}
            onChange={set("label")}
            maxLength={60}
            placeholder="Atendimento"
          />
        </Field>
        <HelpField
          label="ID do número de telefone"
          className="sm:col-span-2"
          warn={idWarn(f.phoneNumberId)}
          help={
            <Steps>
              <li>
                Abra <MetaLink href={META.apps}>seus apps na Meta</MetaLink> e
                entre no app da agência.
              </li>
              <li>
                No menu da esquerda, clique em <Ui>WhatsApp</Ui> e depois em{" "}
                <Ui>Configuração da API</Ui> <En>API Setup</En>.
              </li>
              <li>
                No campo <Ui>De</Ui> <En>From</En>, escolha o número da agência.
                Logo abaixo aparece a{" "}
                <Ui>Identificação do número de telefone</Ui>{" "}
                <En>Phone number ID</En>. Copie e cole aqui.
              </li>
              <Tip>
                Também aparece no{" "}
                <MetaLink href={META.manager}>Gerenciador do WhatsApp</MetaLink>
                , em <Ui>Ferramentas da conta</Ui>, <Ui>Números de telefone</Ui>
                , clicando no número. Não é o telefone com DDD: é um código
                longo, só com números.
              </Tip>
            </Steps>
          }
        >
          {(id) => (
            <input
              id={id}
              className={cx(input, "font-mono")}
              value={f.phoneNumberId}
              onChange={set("phoneNumberId")}
              inputMode="numeric"
              placeholder="106540352242922"
              required
            />
          )}
        </HelpField>
        <HelpField
          label="ID da conta do WhatsApp Business"
          className="sm:col-span-2"
          warn={idWarn(f.wabaId)}
          help={
            <Steps>
              <li>
                Na mesma tela, <Ui>WhatsApp</Ui>, <Ui>Configuração da API</Ui>{" "}
                <En>API Setup</En>, logo abaixo do ID do número.
              </li>
              <li>
                Copie a <Ui>Identificação da conta do WhatsApp Business</Ui>{" "}
                <En>WhatsApp Business Account ID</En>. A Meta às vezes chama de{" "}
                <En>Messaging account ID</En>: é o mesmo.
              </li>
              <Tip>
                Outro caminho:{" "}
                <MetaLink href={META.business}>
                  Configurações do negócio
                </MetaLink>
                , <Ui>Contas</Ui>, <Ui>Contas do WhatsApp</Ui>, clique na conta.
                O ID fica no painel que abre.
              </Tip>
            </Steps>
          }
        >
          {(id) => (
            <input
              id={id}
              className={cx(input, "font-mono")}
              value={f.wabaId}
              onChange={set("wabaId")}
              inputMode="numeric"
              placeholder="102290129340398"
              required
            />
          )}
        </HelpField>
        <HelpField
          label="Token de acesso permanente"
          hint={isNew ? undefined : "Deixe vazio para manter o atual"}
          className="sm:col-span-2"
          warn={tokenWarn(f.accessToken)}
          help={
            <Steps>
              <li>
                Abra as{" "}
                <MetaLink href={META.business}>
                  Configurações do negócio
                </MetaLink>{" "}
                e, no menu, clique em <Ui>Usuários do sistema</Ui>{" "}
                <En>System users</En>.
              </li>
              <li>
                Clique em <Ui>Adicionar</Ui>, dê um nome (ex.: Subrinho) e
                escolha a função <Ui>Administrador</Ui> <En>Admin</En>.
              </li>
              <li>
                Com o usuário selecionado, clique em <Ui>Atribuir ativos</Ui>{" "}
                <En>Assign assets</En>. Em <Ui>Apps</Ui>, marque o app com{" "}
                <Ui>Controle total</Ui>. Em <Ui>Contas do WhatsApp</Ui>, marque
                a conta com <Ui>Controle total</Ui>.
              </li>
              <li>
                Clique em <Ui>Gerar token</Ui> <En>Generate token</En>, escolha
                o app e, em <Ui>Expiração do token</Ui>, escolha <Ui>Nunca</Ui>{" "}
                <En>Never</En>.
              </li>
              <li>
                Marque estas 3 permissões (busque por “business”):{" "}
                <Perm>whatsapp_business_messaging</Perm>{" "}
                <Perm>whatsapp_business_management</Perm>{" "}
                <Perm>business_management</Perm>
              </li>
              <li>
                Clique em <Ui>Gerar token</Ui> e copie na hora: a Meta mostra o
                token uma vez só. Ele começa com <Ui>EAA</Ui>.
              </li>
              <Tip>
                Não use o token da tela Configuração da API: ele vence em 24
                horas e o número para de funcionar.
              </Tip>
            </Steps>
          }
        >
          {(id) => (
            <input
              id={id}
              className={cx(input, "font-mono")}
              type="password"
              value={f.accessToken}
              onChange={set("accessToken")}
              placeholder={isNew ? "EAAG…" : "••••••••"}
              autoComplete="new-password"
            />
          )}
        </HelpField>
        <HelpField
          label="Chave secreta do app"
          hint={
            isNew
              ? "Usada para conferir a assinatura de cada aviso da Meta"
              : "Deixe vazio para manter a atual"
          }
          className="sm:col-span-2"
          warn={secretWarn(f.appSecret)}
          help={
            <Steps>
              <li>
                Abra <MetaLink href={META.apps}>seus apps na Meta</MetaLink> e
                entre no app da agência.
              </li>
              <li>
                No menu da esquerda, clique em <Ui>Configurações do app</Ui>{" "}
                <En>App settings</En> e depois em <Ui>Básico</Ui> <En>Basic</En>
                .
              </li>
              <li>
                Em <Ui>Chave secreta do app</Ui> <En>App secret</En>, clique em{" "}
                <Ui>Mostrar</Ui>, confirme sua senha do Facebook e copie. São 32
                letras e números.
              </li>
            </Steps>
          }
        >
          {(id) => (
            <input
              id={id}
              className={cx(input, "font-mono")}
              type="password"
              value={f.appSecret}
              onChange={set("appSecret")}
              placeholder={isNew ? "32 letras e números" : "••••••••"}
              autoComplete="new-password"
            />
          )}
        </HelpField>
        <Field
          label="Versão da API"
          hint="Deixe vazio. Só mude se o suporte pedir."
          className="sm:col-span-2"
        >
          <input
            className={cx(input, "font-mono")}
            value={f.graphVersion}
            onChange={set("graphVersion")}
            placeholder="v26.0"
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

// ───────────── Atendimento ─────────────

const DAYS = [
  ["1", "Segunda"],
  ["2", "Terça"],
  ["3", "Quarta"],
  ["4", "Quinta"],
  ["5", "Sexta"],
  ["6", "Sábado"],
  ["0", "Domingo"],
] as const;
const TIMEZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Cuiaba",
  "America/Belem",
  "America/Fortaleza",
  "America/Recife",
  "America/Bahia",
  "America/Porto_Velho",
  "America/Rio_Branco",
  "America/Noronha",
  "Europe/Lisbon",
  "America/New_York",
  "UTC",
];
const TZ_LABEL: Record<string, string> = {
  "America/Sao_Paulo": "Brasília (São Paulo, Rio, Sul, Sudeste, Goiás, DF)",
  "America/Manaus": "Manaus (Amazonas)",
  "America/Cuiaba": "Cuiabá (Mato Grosso)",
  "America/Belem": "Belém (Pará, Amapá)",
  "America/Fortaleza": "Fortaleza (Ceará, Maranhão, Piauí, RN, PB)",
  "America/Recife": "Recife (Pernambuco)",
  "America/Bahia": "Salvador (Bahia)",
  "America/Porto_Velho": "Porto Velho (Rondônia)",
  "America/Rio_Branco": "Rio Branco (Acre)",
  "America/Noronha": "Fernando de Noronha",
  "Europe/Lisbon": "Lisboa (Portugal)",
  "America/New_York": "Nova York",
  UTC: "UTC",
};
const toHM = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHM = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

function Service({
  data,
  mode = "service",
}: {
  data: SettingsData;
  mode?: "service" | "ai";
}) {
  const [run, busy] = useAdmin();
  const [accId, setAccId] = useState(data.accounts[0]?.id ?? "");
  const acc = data.accounts.find((a) => a.id === accId) ?? data.accounts[0];
  const [s, setS] = useState<Settings | null>(acc?.settings ?? null);
  const saved = JSON.stringify(acc?.settings ?? null);
  // só reinicia o formulário quando o número muda ou o salvo mudou de verdade (não a cada atualização da página)
  useEffect(() => setS(JSON.parse(saved) as Settings | null), [acc?.id, saved]);
  if (!acc || !s)
    return (
      <Empty
        icon={<Plug className="h-6 w-6" />}
        title="Conecte um número primeiro"
      >
        As regras de atendimento valem por número.
      </Empty>
    );
  // compara sem depender da ordem das chaves (o banco devolve o JSON com as chaves reordenadas)
  const dirty = stableJson(s) !== stableJson(acc.settings);
  const up = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    setS((x) => (x ? { ...x, [k]: v } : x));
  const setDay = (day: string, ranges: { from: number; to: number }[]) =>
    up("businessHours", { ...s.businessHours, [day]: ranges });

  return (
    <div className="space-y-4">
      {data.accounts.length > 1 && (
        <Field label="Número">
          <select
            className={cx(select, "max-w-sm")}
            value={acc.id}
            onChange={(e) => setAccId(e.target.value)}
          >
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label || a.displayPhone || a.phoneNumberId}
              </option>
            ))}
          </select>
        </Field>
      )}

      {mode === "ai" && <AiSection s={s} up={up} data={data} />}
      {mode === "service" && (
        <>
          <Section
            title="Horário de atendimento"
            description="Fora deste horário, a mensagem de ausência responde sozinha. Também serve para as automações que só rodam no horário."
          >
            <div className="mb-4 max-w-sm">
              <Field label="Fuso horário">
                <select
                  className={select}
                  value={s.timezone}
                  onChange={(e) => up("timezone", e.target.value)}
                >
                  {[...new Set([s.timezone, ...TIMEZONES])].map((t) => (
                    <option key={t} value={t}>
                      {TZ_LABEL[t] ??
                        t
                          .replace("America/", "")
                          .replace("Europe/", "")
                          .replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="divide-y divide-wa-line rounded-xl ring-1 ring-wa-line">
              {DAYS.map(([d, name]) => {
                const ranges = s.businessHours[d] ?? [];
                return (
                  <div
                    key={d}
                    className="flex flex-wrap items-center gap-3 px-3 py-2.5"
                  >
                    <div className="w-32">
                      <Switch
                        inline
                        checked={ranges.length > 0}
                        label={name}
                        onChange={(v) =>
                          setDay(d, v ? [{ from: 540, to: 1080 }] : [])
                        }
                      />
                    </div>
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      {!ranges.length && (
                        <span className="text-[13px] text-wa-faint">
                          Fechado
                        </span>
                      )}
                      {ranges.map((r, i) => (
                        <span
                          key={i}
                          className="flex items-center gap-1 rounded-lg bg-wa-sunken px-1.5 py-1 ring-1 ring-wa-line"
                        >
                          <input
                            type="time"
                            aria-label={`${name}: início`}
                            className="rounded bg-transparent px-1 text-[13px] tabular-nums outline-none"
                            value={toHM(r.from)}
                            onChange={(e) =>
                              setDay(
                                d,
                                ranges.map((x, j) =>
                                  j === i
                                    ? { ...x, from: fromHM(e.target.value) }
                                    : x,
                                ),
                              )
                            }
                          />
                          <span className="text-wa-faint">até</span>
                          <input
                            type="time"
                            aria-label={`${name}: fim`}
                            className="rounded bg-transparent px-1 text-[13px] tabular-nums outline-none"
                            value={toHM(r.to === 1440 ? 1439 : r.to)}
                            onChange={(e) =>
                              setDay(
                                d,
                                ranges.map((x, j) =>
                                  j === i
                                    ? {
                                        ...x,
                                        to:
                                          e.target.value === "23:59"
                                            ? 1440
                                            : fromHM(e.target.value),
                                      }
                                    : x,
                                ),
                              )
                            }
                          />
                          {ranges.length > 1 && (
                            <button
                              type="button"
                              className="px-1 text-wa-faint hover:text-wa-danger"
                              aria-label="Remover faixa"
                              onClick={() =>
                                setDay(
                                  d,
                                  ranges.filter((_, j) => j !== i),
                                )
                              }
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                      {ranges.length > 0 && ranges.length < 3 && (
                        <button
                          type="button"
                          className="text-[12px] font-semibold text-wa-accent"
                          onClick={() =>
                            setDay(d, [
                              ...ranges,
                              {
                                from: Math.min(
                                  1380,
                                  (ranges.at(-1)?.to ?? 720) + 60,
                                ),
                                to: Math.min(
                                  1440,
                                  (ranges.at(-1)?.to ?? 720) + 180,
                                ),
                              },
                            ])
                          }
                        >
                          + faixa
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={btn("soft", "xs")}
                onClick={() =>
                  up(
                    "businessHours",
                    Object.fromEntries(
                      ["1", "2", "3", "4", "5"].map((d) => [
                        d,
                        [{ from: 540, to: 1080 }],
                      ]),
                    ),
                  )
                }
              >
                Seg a sex, 9h às 18h
              </button>
              <button
                type="button"
                className={btn("soft", "xs")}
                onClick={() =>
                  up("businessHours", {
                    ...Object.fromEntries(
                      ["1", "2", "3", "4", "5"].map((d) => [
                        d,
                        [{ from: 540, to: 1080 }],
                      ]),
                    ),
                    "6": [{ from: 540, to: 780 }],
                  })
                }
              >
                + sábado de manhã
              </button>
              <button
                type="button"
                className={btn("soft", "xs")}
                onClick={() =>
                  up(
                    "businessHours",
                    Object.fromEntries(
                      ["0", "1", "2", "3", "4", "5", "6"].map((d) => [
                        d,
                        [{ from: 0, to: 1440 }],
                      ]),
                    ),
                  )
                }
              >
                24 horas
              </button>
            </div>
          </Section>

          <Section
            title="Mensagens automáticas"
            description="Use {{primeiro_nome}}, {{nome}} e {{agencia}} no texto. Na ausência, {{abre}} mostra quando a agência volta."
          >
            <div className="space-y-5">
              <div>
                <Switch
                  inline
                  checked={s.welcomeEnabled}
                  label="Boas-vindas quando uma conversa começa (no horário)"
                  onChange={(v) => {
                    up("welcomeEnabled", v);
                    // já liga com um texto pronto para editar (o exemplo cinza não conta como mensagem)
                    if (v && !s.welcomeText?.trim())
                      up(
                        "welcomeText",
                        "Olá, {{primeiro_nome}}! Aqui é da {{agencia}}. Já vamos te atender.",
                      );
                  }}
                />
                {s.welcomeEnabled && (
                  <textarea
                    className={cx(textarea, "mt-2")}
                    rows={3}
                    value={s.welcomeText ?? ""}
                    onChange={(e) => up("welcomeText", e.target.value)}
                    placeholder="Olá, {{primeiro_nome}}! Aqui é da {{agencia}}. Já vamos te atender."
                  />
                )}
              </div>
              <div>
                <Switch
                  inline
                  checked={s.awayEnabled}
                  label="Mensagem de ausência fora do horário"
                  onChange={(v) => {
                    up("awayEnabled", v);
                    if (v && !s.awayText?.trim())
                      up(
                        "awayText",
                        "Estamos fora do horário agora. Voltamos {{abre}}.",
                      );
                  }}
                />
                {s.awayEnabled && (
                  <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_200px]">
                    <textarea
                      className={textarea}
                      rows={3}
                      value={s.awayText ?? ""}
                      onChange={(e) => up("awayText", e.target.value)}
                      placeholder="Estamos fora do horário agora. Voltamos {{abre}}."
                    />
                    <Field
                      label="Repetir no máximo a cada"
                      hint="minutos, por contato"
                    >
                      <input
                        type="number"
                        min={0}
                        max={10080}
                        className={input}
                        value={s.awayCooldownMinutes}
                        onChange={(e) =>
                          up("awayCooldownMinutes", Number(e.target.value))
                        }
                      />
                    </Field>
                  </div>
                )}
              </div>
            </div>
          </Section>

          <Section title="Distribuição e visibilidade">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Novas conversas vão para"
                hint="Quem estiver ausente não recebe"
              >
                <select
                  className={select}
                  value={s.autoAssign}
                  onChange={(e) =>
                    up("autoAssign", e.target.value as Settings["autoAssign"])
                  }
                >
                  <option value="NONE">Ninguém (fila sem dono)</option>
                  <option value="ROUND_ROBIN">Um de cada vez (rodízio)</option>
                  <option value="LEAST_OPEN">
                    Quem tem menos conversas abertas
                  </option>
                </select>
              </Field>
              <Field label="Entre os atendentes de">
                <select
                  className={select}
                  value={s.autoAssignTeamId ?? ""}
                  onChange={(e) =>
                    up("autoAssignTeamId", e.target.value || null)
                  }
                  disabled={s.autoAssign === "NONE"}
                >
                  <option value="">Toda a agência</option>
                  {data.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      Equipe {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Atendentes veem" hint="Gerentes sempre veem tudo">
                <select
                  className={select}
                  value={s.agentVisibility}
                  onChange={(e) =>
                    up(
                      "agentVisibility",
                      e.target.value as Settings["agentVisibility"],
                    )
                  }
                >
                  <option value="ALL">Todas as conversas</option>
                  <option value="MINE">
                    Só as suas, as sem dono e as da sua equipe
                  </option>
                </select>
              </Field>
              <Field
                label="Encerrar sozinha depois de"
                hint="horas sem resposta do cliente (0 = nunca)"
              >
                <input
                  type="number"
                  min={0}
                  max={720}
                  className={input}
                  value={s.autoCloseHours}
                  onChange={(e) => up("autoCloseHours", Number(e.target.value))}
                />
              </Field>
            </div>
          </Section>

          <Section
            title="Descadastro e ritmo de envio"
            description="Quem manda a palavra de saída não recebe mais disparos nem automações de marketing."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Palavras para sair" hint="Separadas por vírgula">
                <input
                  className={input}
                  value={s.optOutKeywords}
                  onChange={(e) => up("optOutKeywords", e.target.value)}
                />
              </Field>
              <Field label="Resposta ao sair">
                <input
                  className={input}
                  value={s.optOutReply ?? ""}
                  onChange={(e) => up("optOutReply", e.target.value)}
                />
              </Field>
              <Field label="Palavras para voltar">
                <input
                  className={input}
                  value={s.optInKeywords}
                  onChange={(e) => up("optInKeywords", e.target.value)}
                />
              </Field>
              <Field label="Resposta ao voltar">
                <input
                  className={input}
                  value={s.optInReply ?? ""}
                  onChange={(e) => up("optInReply", e.target.value)}
                />
              </Field>
              <Field
                label="Mensagens por minuto nos disparos"
                hint="Vale para disparos e modelos das automações. Resposta a quem acabou de escrever sai na hora."
              >
                <input
                  type="number"
                  min={1}
                  max={1000}
                  className={input}
                  value={s.sendRatePerMinute}
                  onChange={(e) =>
                    up("sendRatePerMinute", Number(e.target.value))
                  }
                />
              </Field>
            </div>
          </Section>

          <Section
            title="Pesquisa de satisfação (CSAT)"
            description="Ao encerrar o atendimento, o cliente recebe uma nota de 1 a 5 para tocar. A resposta não reabre a conversa e aparece nos relatórios, por atendente."
          >
            <div className="space-y-4">
              <Switch
                inline
                checked={s.csatEnabled}
                label="Pedir avaliação quando a conversa for encerrada"
                onChange={(v) => up("csatEnabled", v)}
              />
              {s.csatEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Pergunta">
                    <input
                      className={input}
                      value={s.csatQuestion}
                      maxLength={1024}
                      onChange={(e) => up("csatQuestion", e.target.value)}
                    />
                  </Field>
                  <Field label="Agradecimento">
                    <input
                      className={input}
                      value={s.csatThanks}
                      maxLength={1024}
                      onChange={(e) => up("csatThanks", e.target.value)}
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Switch
                      inline
                      checked={s.csatAskComment}
                      label="Depois da nota, perguntar se quer deixar um comentário"
                      onChange={(v) => up("csatAskComment", v)}
                    />
                  </div>
                  <p className="text-[12.5px] text-wa-muted sm:col-span-2">
                    Só vai quando a janela de 24 horas está aberta (o cliente
                    falou nas últimas 24 h) e nunca para quem pediu para sair
                    dos envios.
                  </p>
                </div>
              )}
            </div>
          </Section>
        </>
      )}

      <div
        className={cx(
          "sticky bottom-3 z-10 flex items-center justify-end gap-2 rounded-2xl bg-wa-elev/95 px-4 py-3 ring-1 ring-wa-line backdrop-blur transition",
          dirty ? "wa-shadow opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <span className="mr-auto text-[13px] text-wa-muted">
          Alterações não salvas
        </span>
        <button
          type="button"
          className={btn("ghost", "sm")}
          onClick={() => setS(acc.settings)}
        >
          Descartar
        </button>
        <button
          type="button"
          className={btn("primary", "sm")}
          disabled={busy === "account.settings"}
          onClick={() =>
            run(
              "account.settings",
              { id: acc.id, settings: s },
              { ok: "Regras de atendimento salvas" },
            )
          }
        >
          {busy === "account.settings" && <Spinner />} Salvar
        </button>
      </div>
    </div>
  );
}

// ───────────── Respostas rápidas ─────────────

function Snippets({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  const [edit, setEdit] = useState<{
    id?: string;
    shortcut: string;
    title: string;
    body: string;
  } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const list = data.snippets.filter(
    (s) =>
      !q ||
      `${s.shortcut} ${s.title} ${s.body}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <Section
      title="Respostas rápidas"
      description="Na conversa, digite / e o atalho para inserir o texto. Variáveis: {{primeiro_nome}}, {{nome}}, {{telefone}}, {{agencia}}, {{atendente}}."
      actions={
        data.isAdmin && (
          <button
            type="button"
            className={btn("primary", "sm")}
            onClick={() => setEdit({ shortcut: "", title: "", body: "" })}
          >
            <Plus className="h-4 w-4" /> Nova
          </button>
        )
      }
    >
      {data.snippets.length > 6 && (
        <input
          className={cx(input, "mb-3 max-w-sm")}
          placeholder="Buscar resposta"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      {!data.snippets.length && (
        <Empty title="Nenhuma resposta rápida">
          Crie respostas para as perguntas que mais chegam: formas de pagamento,
          documentos para viagem, horário.
        </Empty>
      )}
      <ul className="divide-y divide-wa-line">
        {list.map((s) => (
          <li key={s.id} className="flex items-start gap-3 py-3">
            <code className="mt-0.5 shrink-0 rounded-md bg-wa-accent-soft px-1.5 py-0.5 text-[12px] font-semibold text-wa-accent">
              /{s.shortcut}
            </code>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold">{s.title}</p>
              <p className="line-clamp-2 text-[13px] whitespace-pre-line text-wa-muted">
                {s.body}
              </p>
            </div>
            {data.isAdmin && (
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  className={btn("ghost", "xs")}
                  onClick={() => setEdit(s)}
                  aria-label={`Editar /${s.shortcut}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={btn("ghost", "xs", "text-wa-danger")}
                  onClick={() => setDel(s.id)}
                  aria-label={`Excluir /${s.shortcut}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Editar resposta rápida" : "Nova resposta rápida"}
        footer={
          <>
            <button
              type="button"
              className={btn("ghost")}
              onClick={() => setEdit(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={btn("primary")}
              disabled={
                busy === "snippet.save" || !edit?.shortcut || !edit?.body.trim()
              }
              onClick={async () =>
                edit &&
                (await run("snippet.save", edit, { ok: "Resposta salva" })) &&
                setEdit(null)
              }
            >
              {busy === "snippet.save" && <Spinner />} Salvar
            </button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
              <Field label="Atalho" hint="Letras minúsculas, números, - e _">
                <div className="flex items-center rounded-xl bg-wa-sunken ring-1 ring-wa-line focus-within:ring-2 focus-within:ring-wa-accent">
                  <span className="pl-3 text-wa-faint">/</span>
                  <input
                    className="w-full bg-transparent px-1 py-2.5 text-[14px] outline-none"
                    value={edit.shortcut}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        // "Pix Agência" vira "pix-agencia": tira acento e troca espaço por hífen
                        shortcut: e.target.value
                          .toLowerCase()
                          .normalize("NFD")
                          .replace(/[\u0300-\u036f]/g, "")
                          .replace(/\s+/g, "-")
                          .replace(/[^a-z0-9_-]/g, ""),
                      })
                    }
                    maxLength={30}
                    placeholder="pix"
                  />
                </div>
              </Field>
              <Field label="Título">
                <input
                  className={input}
                  value={edit.title}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                  maxLength={80}
                  placeholder="Dados para pagamento por Pix"
                />
              </Field>
            </div>
            <Field label="Texto">
              <textarea
                className={textarea}
                rows={6}
                value={edit.body}
                onChange={(e) => setEdit({ ...edit, body: e.target.value })}
                maxLength={4096}
                placeholder="Olá, {{primeiro_nome}}! A chave Pix da {{agencia}} é…"
              />
            </Field>
          </div>
        )}
      </Dialog>
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Excluir resposta rápida?"
        confirmLabel="Excluir"
        busy={busy === "snippet.delete"}
        onConfirm={async () =>
          del &&
          (await run(
            "snippet.delete",
            { id: del },
            { ok: "Resposta excluída" },
          )) &&
          setDel(null)
        }
      >
        A equipe não vai mais encontrar este atalho na conversa.
      </Confirm>
    </Section>
  );
}

// ───────────── Etiquetas ─────────────

function TagsTab({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  const [edit, setEdit] = useState<{
    id?: string;
    name: string;
    color: string;
  } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  return (
    <Section
      title="Etiquetas"
      description="Marque contatos (ex.: Lua de mel, Grupo, VIP) para filtrar a caixa de entrada e escolher o público dos disparos."
      actions={
        <button
          type="button"
          className={btn("primary", "sm")}
          onClick={() => setEdit({ name: "", color: "#0ea5e9" })}
        >
          <Plus className="h-4 w-4" /> Nova
        </button>
      }
    >
      {!data.tags.length && <Empty title="Nenhuma etiqueta ainda" />}
      <ul className="flex flex-wrap gap-2">
        {data.tags.map((t) => (
          <li
            key={t.id}
            className="flex items-center gap-1 rounded-full bg-wa-sunken py-1 pr-1 pl-3 ring-1 ring-wa-line"
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: t.color }}
            />
            <span className="ml-1 text-[13px] font-medium">{t.name}</span>
            <button
              type="button"
              className="rounded-full p-1 text-wa-faint hover:bg-wa-hover hover:text-wa-text"
              onClick={() => setEdit(t)}
              aria-label={`Editar ${t.name}`}
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              className="rounded-full p-1 text-wa-faint hover:bg-wa-hover hover:text-wa-danger"
              onClick={() => setDel(t.id)}
              aria-label={`Excluir ${t.name}`}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ul>
      <NameColorDialog
        value={edit}
        onChange={setEdit}
        title={edit?.id ? "Editar etiqueta" : "Nova etiqueta"}
        busy={busy === "tag.save"}
        onSave={async () =>
          edit &&
          (await run("tag.save", edit, { ok: "Etiqueta salva" })) &&
          setEdit(null)
        }
      />
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Excluir etiqueta?"
        confirmLabel="Excluir"
        busy={busy === "tag.delete"}
        onConfirm={async () =>
          del &&
          (await run("tag.delete", { id: del }, { ok: "Etiqueta excluída" })) &&
          setDel(null)
        }
      >
        Ela sai de todos os contatos. Se alguma automação usa esta etiqueta, a
        exclusão é bloqueada.
      </Confirm>
    </Section>
  );
}

function NameColorDialog({
  value,
  onChange,
  title,
  busy,
  onSave,
  extra,
}: {
  value: { id?: string; name: string; color: string } | null;
  onChange: (
    v: { id?: string; name: string; color: string; isLost?: boolean } | null,
  ) => void;
  title: string;
  busy: boolean;
  onSave: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <Dialog
      open={!!value}
      onClose={() => onChange(null)}
      title={title}
      size="sm"
      footer={
        <>
          <button
            type="button"
            className={btn("ghost")}
            onClick={() => onChange(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary")}
            disabled={busy || !value?.name.trim()}
            onClick={onSave}
          >
            {busy && <Spinner />} Salvar
          </button>
        </>
      }
    >
      {value && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.name.trim()) onSave();
          }}
        >
          <Field label="Nome">
            <input
              className={input}
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              maxLength={40}
              autoFocus
            />
          </Field>
          <Field label="Cor">
            <ColorPicker
              value={value.color}
              onChange={(c) => onChange({ ...value, color: c })}
            />
          </Field>
          {extra}
        </form>
      )}
    </Dialog>
  );
}

// ───────────── Funil ─────────────

function Stages({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  const [edit, setEdit] = useState<{
    id?: string;
    name: string;
    color: string;
    isLost?: boolean;
  } | null>(null);
  const [del, setDel] = useState<SettingsData["stages"][number] | null>(null);
  const [moveTo, setMoveTo] = useState("");
  return (
    <Section
      title="Etapas do funil"
      description="O caminho do cliente até fechar a viagem. A etapa padrão é dada a todo contato novo."
      actions={
        <button
          type="button"
          className={btn("primary", "sm")}
          onClick={() => setEdit({ name: "", color: "#6366f1" })}
          disabled={data.stages.length >= 20}
        >
          <Plus className="h-4 w-4" /> Nova etapa
        </button>
      }
    >
      <ol className="divide-y divide-wa-line rounded-xl ring-1 ring-wa-line">
        {data.stages.map((s, i) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center gap-3 px-3 py-2.5"
          >
            <span className="w-5 text-center text-[12px] text-wa-faint tabular-nums">
              {i + 1}
            </span>
            <span
              className="h-3 w-3 rounded-full"
              style={{ background: s.color }}
            />
            <span className="min-w-0 flex-1 text-[14px] font-medium">
              {s.name}{" "}
              {s.isDefault && (
                <span className={badge("accent", "ml-1")}>Padrão</span>
              )}{" "}
              {s.isLost && (
                <span className={badge("danger", "ml-1")}>Perdido</span>
              )}
            </span>
            <div className="flex items-center gap-1">
              {!s.isDefault && (
                <button
                  type="button"
                  className={btn("ghost", "xs")}
                  onClick={() =>
                    run(
                      "stage.default",
                      { id: s.id },
                      { ok: `${s.name} agora é a etapa padrão` },
                    )
                  }
                >
                  Tornar padrão
                </button>
              )}
              <button
                type="button"
                className={btn("ghost", "xs")}
                disabled={i === 0 || !!busy}
                onClick={() => run("stage.move", { id: s.id, dir: -1 })}
                aria-label="Subir"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={btn("ghost", "xs")}
                disabled={i === data.stages.length - 1 || !!busy}
                onClick={() => run("stage.move", { id: s.id, dir: 1 })}
                aria-label="Descer"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={btn("ghost", "xs")}
                onClick={() => setEdit(s)}
                aria-label={`Editar ${s.name}`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={btn("ghost", "xs", "text-wa-danger")}
                onClick={() => {
                  setDel(s);
                  setMoveTo(data.stages.find((x) => x.id !== s.id)?.id ?? "");
                }}
                aria-label={`Excluir ${s.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <NameColorDialog
        value={edit}
        onChange={setEdit}
        title={edit?.id ? "Editar etapa" : "Nova etapa"}
        busy={busy === "stage.save"}
        onSave={async () =>
          edit &&
          (await run("stage.save", edit, { ok: "Etapa salva" })) &&
          setEdit(null)
        }
        extra={
          edit && (
            <Switch
              inline
              checked={!!edit.isLost}
              label="É uma etapa de perda (cliente desistiu)"
              onChange={(v) => setEdit({ ...edit, isLost: v })}
            />
          )
        }
      />
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title={`Excluir a etapa ${del?.name ?? ""}?`}
        confirmLabel="Excluir"
        busy={busy === "stage.delete"}
        onConfirm={async () =>
          del &&
          (await run(
            "stage.delete",
            { id: del.id, moveTo: moveTo || null },
            { ok: "Etapa excluída" },
          )) &&
          setDel(null)
        }
      >
        <p className="mb-3">Os contatos que estão nela vão para:</p>
        <select
          className={select}
          value={moveTo}
          onChange={(e) => setMoveTo(e.target.value)}
        >
          <option value="">Sem etapa</option>
          {data.stages
            .filter((x) => x.id !== del?.id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
      </Confirm>
    </Section>
  );
}

// ───────────── Campos ─────────────

const FIELD_TYPES: Record<string, string> = {
  TEXT: "Texto",
  NUMBER: "Número",
  DATE: "Data",
  LIST: "Lista de opções",
  CHECKBOX: "Sim ou não",
  EMAIL: "E-mail",
  URL: "Link",
};

function Fields({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  const [edit, setEdit] = useState<{
    id?: string;
    label: string;
    type: string;
    options: string;
  } | null>(null);
  const [del, setDel] = useState<SettingsData["fields"][number] | null>(null);
  return (
    <Section
      title="Campos do contato"
      description="Dados que a equipe preenche no painel do contato (destino, data da viagem, número de pessoas). Também viram variáveis nos modelos e condições nas automações."
      actions={
        <button
          type="button"
          className={btn("primary", "sm")}
          onClick={() => setEdit({ label: "", type: "TEXT", options: "" })}
        >
          <Plus className="h-4 w-4" /> Novo campo
        </button>
      }
    >
      {!data.fields.length && <Empty title="Nenhum campo personalizado" />}
      <ul className="divide-y divide-wa-line">
        {data.fields.map((f) => (
          <li key={f.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium">{f.label}</p>
              <p className="text-[12px] text-wa-muted">
                {FIELD_TYPES[f.type] ?? f.type}
                {f.options.length ? `: ${f.options.join(", ")}` : ""} · variável{" "}
                <code className="text-wa-accent">{`{{${f.key}}}`}</code>
              </p>
            </div>
            <button
              type="button"
              className={btn("ghost", "xs")}
              onClick={() =>
                setEdit({
                  id: f.id,
                  label: f.label,
                  type: f.type,
                  options: f.options.join("\n"),
                })
              }
              aria-label={`Editar ${f.label}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className={btn("ghost", "xs", "text-wa-danger")}
              onClick={() => setDel(f)}
              aria-label={`Excluir ${f.label}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Editar campo" : "Novo campo"}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={btn("ghost")}
              onClick={() => setEdit(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={btn("primary")}
              disabled={busy === "field.save" || !edit?.label.trim()}
              onClick={async () =>
                edit &&
                (await run(
                  "field.save",
                  {
                    id: edit.id,
                    label: edit.label,
                    type: edit.type,
                    options: edit.options
                      .split(/\n|,/)
                      .map((x) => x.trim())
                      .filter(Boolean),
                  },
                  { ok: "Campo salvo" },
                )) &&
                setEdit(null)
              }
            >
              {busy === "field.save" && <Spinner />} Salvar
            </button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <Field label="Nome do campo">
              <input
                className={input}
                value={edit.label}
                onChange={(e) => setEdit({ ...edit, label: e.target.value })}
                maxLength={40}
                placeholder="Destino de interesse"
                autoFocus
              />
            </Field>
            <Field label="Tipo">
              <select
                className={select}
                value={edit.type}
                onChange={(e) => setEdit({ ...edit, type: e.target.value })}
                disabled={!!edit.id}
              >
                {Object.entries(FIELD_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            {edit.type === "LIST" && (
              <Field label="Opções" hint="Uma por linha (no mínimo duas)">
                <textarea
                  className={textarea}
                  rows={5}
                  value={edit.options}
                  onChange={(e) =>
                    setEdit({ ...edit, options: e.target.value })
                  }
                  placeholder={"Nacional\nInternacional\nCruzeiro"}
                />
              </Field>
            )}
          </div>
        )}
      </Dialog>
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title={`Excluir o campo ${del?.label ?? ""}?`}
        confirmLabel="Excluir campo"
        busy={busy === "field.delete"}
        onConfirm={async () =>
          del &&
          (await run(
            "field.delete",
            { id: del.id },
            { ok: "Campo excluído" },
          )) &&
          setDel(null)
        }
      >
        O valor preenchido em todos os contatos será apagado. Isso não tem
        volta.
      </Confirm>
    </Section>
  );
}

// ───────────── Equipes ─────────────

function Teams({ data }: { data: SettingsData }) {
  const [run, busy] = useAdmin();
  const [edit, setEdit] = useState<{
    id?: string;
    name: string;
    memberIds: string[];
  } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  return (
    <Section
      title="Equipes"
      description="Agrupe atendentes (ex.: Nacional, Internacional, Pós-venda) para distribuir conversas e filtrar a caixa de entrada."
      actions={
        <button
          type="button"
          className={btn("primary", "sm")}
          onClick={() => setEdit({ name: "", memberIds: [] })}
        >
          <Plus className="h-4 w-4" /> Nova equipe
        </button>
      }
    >
      {!data.teams.length && (
        <Empty icon={<Users className="h-6 w-6" />} title="Nenhuma equipe" />
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {data.teams.map((t) => (
          <li key={t.id} className="rounded-xl p-3 ring-1 ring-wa-line">
            <div className="flex items-center gap-2">
              <p className="flex-1 text-[14px] font-semibold">{t.name}</p>
              <button
                type="button"
                className={btn("ghost", "xs")}
                onClick={() => setEdit(t)}
                aria-label={`Editar ${t.name}`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={btn("ghost", "xs", "text-wa-danger")}
                onClick={() => setDel(t.id)}
                aria-label={`Excluir ${t.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 text-[13px] text-wa-muted">
              {t.memberIds
                .map((id) => data.users.find((u) => u.id === id)?.name)
                .filter(Boolean)
                .join(", ") || "Sem membros"}
            </p>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Editar equipe" : "Nova equipe"}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={btn("ghost")}
              onClick={() => setEdit(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={btn("primary")}
              disabled={busy === "team.save" || !edit?.name.trim()}
              onClick={async () =>
                edit &&
                (await run("team.save", edit, { ok: "Equipe salva" })) &&
                setEdit(null)
              }
            >
              {busy === "team.save" && <Spinner />} Salvar
            </button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <Field label="Nome">
              <input
                className={input}
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                maxLength={40}
                autoFocus
              />
            </Field>
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">
                Membros
              </legend>
              <div className="space-y-1">
                {data.users.map((u) => (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-wa-hover"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--wa-accent)]"
                      checked={edit.memberIds.includes(u.id)}
                      onChange={(e) =>
                        setEdit({
                          ...edit,
                          memberIds: e.target.checked
                            ? [...edit.memberIds, u.id]
                            : edit.memberIds.filter((x) => x !== u.id),
                        })
                      }
                    />
                    <span className="text-[14px]">{u.name}</span>
                    <span className="text-[12px] text-wa-faint">
                      {u.role === "ADMIN" ? "Gerente" : "Atendente"}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        )}
      </Dialog>
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Excluir equipe?"
        confirmLabel="Excluir"
        busy={busy === "team.delete"}
        onConfirm={async () =>
          del &&
          (await run("team.delete", { id: del }, { ok: "Equipe excluída" })) &&
          setDel(null)
        }
      >
        As conversas da equipe ficam sem equipe. Ninguém perde acesso.
      </Confirm>
    </Section>
  );
}

// ───────────── Agente de IA ─────────────

const AI_MODES: { id: Settings["aiMode"]; label: string; hint: string }[] = [
  {
    id: "ALWAYS",
    label: "Sempre",
    hint: "A IA recebe toda conversa nova e passa para a equipe quando precisa.",
  },
  {
    id: "OUT_OF_HOURS",
    label: "Fora do horário",
    hint: "No horário de atendimento a equipe atende; fora dele, a IA.",
  },
  {
    id: "UNASSIGNED",
    label: "Enquanto ninguém assume",
    hint: "A IA responde até a conversa ter um responsável. Desligue a distribuição automática para usar este modo.",
  },
];

function AiSection({
  s,
  up,
  data,
}: {
  s: Settings;
  up: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  data: SettingsData;
}) {
  const ready = !!data.ai.provider;
  return (
    <>
      <div
        className={cx(
          "flex items-start gap-3 rounded-2xl px-4 py-3 text-[13px] ring-1",
          ready ? "bg-wa-panel ring-wa-line" : "bg-wa-note ring-wa-line",
        )}
      >
        {ready ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-wa-green" />
        ) : (
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-wa-warn" />
        )}
        <div className="min-w-0">
          {data.ai.provider === "anthropic" && (
            <p>
              Conectado à Anthropic, modelo{" "}
              <code className="rounded bg-wa-sunken px-1">{data.ai.model}</code>
              . Cada resposta da IA é cobrada na conta da Anthropic da agência.
            </p>
          )}
          {data.ai.provider === "simulator" && (
            <p>
              Usando o simulador local: as respostas são de teste e não custam
              nada. Em produção, configure a chave da Anthropic.
            </p>
          )}
          {!ready && (
            <p>
              O agente de IA ainda não foi liberado nesta plataforma. Fale com a
              equipe Subrinho para ativar. Enquanto isso, você já pode deixar as
              instruções e a base de conhecimento prontas.
            </p>
          )}
        </div>
      </div>

      <Section
        title="Agente de IA"
        description="Responde sozinho às conversas novas com base no que você escrever aqui e chama a equipe quando o cliente quer fechar, reclama ou pede uma pessoa. Quem assume a conversa desliga a IA nela."
      >
        <div className="space-y-4">
          <Switch
            inline
            checked={s.aiEnabled}
            disabled={!ready && !s.aiEnabled}
            label="Ligar o agente de IA neste número"
            onChange={(v) => up("aiEnabled", v)}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome que aparece na conversa">
              <input
                className={input}
                value={s.aiName}
                maxLength={40}
                onChange={(e) => up("aiName", e.target.value)}
              />
            </Field>
            <Field label="Quando a IA atende">
              <select
                className={select}
                value={s.aiMode}
                onChange={(e) =>
                  up("aiMode", e.target.value as Settings["aiMode"])
                }
              >
                {AI_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <p className="-mt-2 text-[12.5px] text-wa-muted sm:col-span-2">
              {AI_MODES.find((m) => m.id === s.aiMode)?.hint}
            </p>
          </div>
        </div>
      </Section>

      <Section
        title="O que a IA sabe"
        description="Escreva como se estivesse treinando alguém novo na agência. A IA não inventa: o que não estiver aqui, ela passa para a equipe."
      >
        <div className="space-y-4">
          <Field
            label="Instruções"
            hint="Tom de voz, o que perguntar, o que nunca fazer"
          >
            <textarea
              className={textarea}
              rows={5}
              maxLength={8000}
              value={s.aiInstructions ?? ""}
              onChange={(e) => up("aiInstructions", e.target.value)}
              placeholder={
                "Somos especialistas em viagens para a Serra Gaúcha e o Nordeste.\nPergunte destino, datas, quantas pessoas e se há crianças.\nNunca confirme preço sem consultar a equipe."
              }
            />
          </Field>
          <Field
            label="Base de conhecimento"
            hint={`${(s.aiKnowledge ?? "").length.toLocaleString("pt-BR")} de 60.000 caracteres`}
          >
            <textarea
              className={cx(textarea, "font-mono text-[12.5px]")}
              rows={10}
              maxLength={60_000}
              value={s.aiKnowledge ?? ""}
              onChange={(e) => up("aiKnowledge", e.target.value)}
              placeholder={
                "Pacotes, preços de referência, o que inclui, formas de pagamento, documentos, horário de atendimento, endereço…"
              }
            />
          </Field>
        </div>
      </Section>

      <Section
        title="Passagem para a equipe"
        description="Quando a IA passa a conversa, ela avisa o cliente, deixa um resumo numa nota interna e distribui para quem estiver online."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Palavras que chamam uma pessoa na hora"
            hint="Separadas por vírgula"
          >
            <input
              className={input}
              value={s.aiHandoffKeywords}
              onChange={(e) => up("aiHandoffKeywords", e.target.value)}
            />
          </Field>
          <Field label="Equipe que recebe">
            <select
              className={select}
              value={s.aiHandoffTeamId ?? ""}
              onChange={(e) => up("aiHandoffTeamId", e.target.value || null)}
            >
              <option value="">A mesma da distribuição automática</option>
              {data.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Respostas da IA por atendimento"
            hint="Depois disso, ela passa para a equipe"
          >
            <input
              type="number"
              min={1}
              max={50}
              className={input}
              value={s.aiMaxReplies}
              onChange={(e) => up("aiMaxReplies", Number(e.target.value))}
            />
          </Field>
        </div>
      </Section>

      {ready && <AiPlayground s={s} />}
    </>
  );
}

type PlayTurn = {
  role: "user" | "assistant";
  content: string;
  handoff?: { reason: string | null; summary: string | null };
};

/** Conversa de teste com a IA usando o que está no formulário (mesmo sem salvar). Não manda nada para ninguém. */
function AiPlayground({ s }: { s: Settings }) {
  const [run, busy] = useAdmin();
  const [turns, setTurns] = useState<PlayTurn[]>([]);
  const [text, setText] = useState("");
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const next: PlayTurn[] = [...turns, { role: "user", content: t }];
    setTurns(next);
    setText("");
    const r = (await run(
      "ai.preview",
      {
        settings: {
          aiName: s.aiName,
          aiInstructions: s.aiInstructions,
          aiKnowledge: s.aiKnowledge,
        },
        turns: next.map(({ role, content }) => ({ role, content })),
      },
      { key: "ai.preview" },
    )) as
      | {
          decision?: {
            action: string;
            message: string;
            reason: string | null;
            summary: string | null;
          };
        }
      | undefined;
    if (r?.decision)
      setTurns([
        ...next,
        {
          role: "assistant",
          content: r.decision.message,
          ...(r.decision.action === "handoff"
            ? {
                handoff: {
                  reason: r.decision.reason,
                  summary: r.decision.summary,
                },
              }
            : {}),
        },
      ]);
  };
  return (
    <Section
      title="Testar antes de ligar"
      description="Converse com a IA como se fosse um cliente. Usa o que está escrito acima, mesmo sem salvar, e não manda nada pelo WhatsApp."
      actions={
        turns.length > 0 && (
          <button
            type="button"
            className={btn("ghost", "sm")}
            onClick={() => setTurns([])}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Recomeçar
          </button>
        )
      }
    >
      <div className="wa-chat-bg flex max-h-[420px] min-h-[180px] flex-col gap-2 overflow-y-auto rounded-xl p-3 ring-1 ring-wa-line">
        {!turns.length && (
          <p className="m-auto max-w-xs text-center text-[13px] text-wa-muted">
            Escreva a primeira mensagem de um cliente, por exemplo: &quot;Oi,
            quanto fica um pacote para Gramado em julho?&quot;
          </p>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className={cx(
              "max-w-[85%] rounded-xl px-3 py-2 text-[13.5px] shadow-sm",
              t.role === "user" ? "self-start bg-wa-in" : "self-end bg-wa-out",
            )}
          >
            <p className="whitespace-pre-wrap">{t.content}</p>
            {t.handoff && (
              <div className="mt-2 rounded-lg bg-wa-note px-2 py-1.5 text-[12px]">
                <b>Passou para a equipe.</b> {t.handoff.reason}
                {t.handoff.summary && (
                  <span className="mt-1 block text-wa-muted">
                    Resumo: {t.handoff.summary}
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
        {busy === "ai.preview" && (
          <div className="self-end rounded-xl bg-wa-out px-3 py-2 text-[13px] text-wa-muted shadow-sm">
            <Spinner /> pensando…
          </div>
        )}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          className={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Mensagem do cliente"
          aria-label="Mensagem de teste para a IA"
        />
        <button
          type="submit"
          className={btn("primary")}
          disabled={!text.trim() || busy === "ai.preview"}
        >
          Enviar
        </button>
      </form>
    </Section>
  );
}

/** JSON com as chaves em ordem: duas configurações iguais dão o mesmo texto, venham de onde vierem. */
function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : x,
  );
}
