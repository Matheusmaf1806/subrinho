/**
 * Service worker do app instalável: notificações push (mensagem, ligação, menção), número no ícone
 * e uma tela simples quando a internet cai. Não guarda conversas no aparelho.
 */
const SW = String.raw`
const OFFLINE = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sem internet</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;font-family:system-ui,sans-serif;background:#0b1014;color:#e9edef;text-align:center;padding:24px"><div><div style="font-size:42px">📶</div><h1 style="font-size:20px;margin:12px 0 6px">Sem conexão com a internet</h1><p style="color:#8696a0;margin:0 0 18px">As conversas aparecem assim que a conexão voltar.</p><button onclick="location.reload()" style="border:0;border-radius:999px;padding:10px 18px;background:#25d366;color:#0b1014;font-weight:600;font-size:15px">Tentar de novo</button></div></body></html>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'WhatsApp', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    if (typeof d.badge === 'number' && 'setAppBadge' in self.navigator) {
      try { d.badge > 0 ? await self.navigator.setAppBadge(d.badge) : await self.navigator.clearAppBadge(); } catch (_) {}
    }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // com a tela aberta e em foco, ela mesma avisa (menos ligação, que sempre toca)
    if (d.kind !== 'call' && wins.some((w) => w.focused && w.visibilityState === 'visible')) return;
    await self.registration.showNotification(d.title || 'WhatsApp', {
      body: d.body || '',
      tag: d.tag,
      renotify: !!d.renotify,
      icon: '/afiliado/whatsapp/app-icon/192',
      badge: '/afiliado/whatsapp/app-icon/96',
      data: { url: d.url || '/afiliado/whatsapp' },
      requireInteraction: d.kind === 'call',
      vibrate: d.kind === 'call' ? [400, 200, 400, 200, 400] : [120],
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/afiliado/whatsapp', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((c) => new URL(c.url).pathname.startsWith('/afiliado/whatsapp'));
    // tela já aberta: só avisa a página (navigate() recarregaria e derrubaria uma ligação em andamento)
    if (w) { try { await w.focus(); } catch (_) {} w.postMessage({ type: 'wa-open', url }); return; }
    await self.clients.openWindow(url);
  })());
});
`;

export function GET() {
  return new Response(SW, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      // o worker fica em /afiliado/whatsapp/sw.js, mas cuida também de /afiliado/whatsapp (sem barra)
      "Service-Worker-Allowed": "/afiliado/whatsapp",
    },
  });
}
