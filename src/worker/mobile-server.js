// Zero-dependency mobile/Android web companion + native DeepSeek Harness Chat UI
// + HTTP/WebSocket reverse proxy (/dsh/*) + SSE live stream + REST API + Streamable HTTP MCP server.
// Security:
// - Binds to 127.0.0.1 by default (opt-in 0.0.0.0 for LAN / Tailscale Android pairing)
// - Every /api/* and /mcp call requires a cryptographic Bearer token (timingSafeEqual)
// - Mobile HTML escapes all dynamic content, guards localStorage in strict iframes, and uses CSP

import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import { DEFAULT_MOBILE_HOST, DEFAULT_MOBILE_PORT } from '../shared/constants.js'
import { escapeHtml, maskToken } from '../shared/util.js'

/** Generates a URL-safe cryptographic pairing token. */
export function generatePairingToken() {
  return randomBytes(24).toString('base64url')
}

/**
 * Constant-time token verification.
 * @param {string | undefined} provided
 * @param {string} expected
 */
export function verifyToken(provided, expected) {
  if (!provided || !expected) return false
  const a = Buffer.from(String(provided))
  const b = Buffer.from(String(expected))
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * Extracts a Bearer token from header (or `?token=` only for EventSource SSE).
 * @param {http.IncomingMessage} req
 * @param {URL} url
 */
function extractToken(req, url) {
  const auth = req.headers.authorization
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim()
  }
  const headerToken = req.headers['x-dsh-token']
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim()
  }
  if (url.pathname === '/api/events') {
    return url.searchParams.get('token') ?? undefined
  }
  return undefined
}

/** Collects reachable LAN / loopback URLs for displaying Android pairing addresses. */
export function listAccessUrls(host, port) {
  if (host !== '0.0.0.0' && host !== '::') {
    return [`http://${host}:${port}`]
  }
  const urls = [`http://127.0.0.1:${port}`]
  const nets = os.networkInterfaces()
  for (const entries of Object.values(nets)) {
    if (!entries) continue
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`)
      }
    }
  }
  return Array.from(new Set(urls))
}

/**
 * Reads bounded JSON body from an HTTP request.
 * @param {http.IncomingMessage} req
 * @param {number} maxBytes
 */
async function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > maxBytes) {
        req.destroy()
        reject(new Error('Request body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  res.end(payload)
}

/** Rewrites Set-Cookie Path=/ to Path=/dsh/ when reverse-proxying native `dsh --profile web`. */
function rewriteProxySetCookie(cookies, mountPrefix = '/dsh/') {
  if (!cookies) return cookies
  const list = Array.isArray(cookies) ? cookies : [cookies]
  return list.map((cookie) =>
    String(cookie).replace(/;\s*Path=\/(?=;|$)/i, `; Path=${mountPrefix}`)
  )
}

/** Parses a live `dsh web` URL into `{ hostname, port, pathAndQuery }`. */
function parseProxyTarget(rawUrl) {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:') return null
    return {
      origin: parsed.origin,
      hostname: parsed.hostname,
      port: Number(parsed.port) || 80,
      tokenUrl: `${parsed.pathname}${parsed.search}`
    }
  } catch {
    return null
  }
}

/** Proxies HTTP requests from `/dsh/*` to the running native `dsh --profile web` server. */
function proxyHttpToDshWeb(req, res, targetUrl) {
  const target = parseProxyTarget(targetUrl)
  if (!target) {
    sendJson(res, 503, { error: 'dsh_web_not_running' })
    return
  }
  const rawPath = req.url || '/dsh/'
  const stripped = rawPath.startsWith('/dsh') ? rawPath.slice(4) || '/' : rawPath
  const upstreamPath = stripped.startsWith('/') ? stripped : `/${stripped}`
  const headers = { ...req.headers }
  // Preserve browser-facing Host so DSH Host/Origin fence sees the external authority (when trusted).
  const upstream = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      path: upstreamPath,
      method: req.method,
      headers
    },
    (up) => {
      const outHeaders = { ...up.headers }
      if (outHeaders['set-cookie']) {
        outHeaders['set-cookie'] = rewriteProxySetCookie(outHeaders['set-cookie'], '/dsh/')
      }
      if (typeof outHeaders.location === 'string' && outHeaders.location.startsWith('/')) {
        outHeaders.location = `/dsh${outHeaders.location}`
      }
      res.writeHead(up.statusCode || 502, outHeaders)
      up.pipe(res)
    }
  )
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'dsh_web_proxy_error', detail: err.message })
    } else {
      res.end()
    }
  })
  req.pipe(upstream)
}

/** Proxies WebSocket upgrades from `/dsh/*` to the running native `dsh --profile web` server. */
function proxyWsToDshWeb(req, socket, head, targetUrl) {
  const target = parseProxyTarget(targetUrl)
  if (!target) {
    socket.destroy()
    return
  }
  const rawPath = req.url || '/dsh/'
  const stripped = rawPath.startsWith('/dsh') ? rawPath.slice(4) || '/' : rawPath
  const upstreamPath = stripped.startsWith('/') ? stripped : `/${stripped}`
  const upstream = net.connect(target.port, target.hostname, () => {
    const headerLines = [`${req.method || 'GET'} ${upstreamPath} HTTP/1.1`]
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
    }
    headerLines.push('', '')
    upstream.write(headerLines.join('\r\n'))
    if (head && head.length) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  upstream.on('error', () => socket.destroy())
  socket.on('error', () => upstream.destroy())
}

/** Mobile-first responsive DeepSeek Harness Chat + Orchestrator companion HTML. */
function renderMobileHtml({ title, previewToken = null }) {
  const safeTitle = escapeHtml(title)
  const previewTokExpr = previewToken ? JSON.stringify(String(previewToken)) : "''"
  const authSectionStyle = previewToken ? ' style="display:none"' : ''
  const appSectionClass = previewToken ? '' : ' class="hidden"'
  const navSectionClass = previewToken ? '' : ' class="hidden"'
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<title>${safeTitle}</title>
<style>
  :root{--bg:#0b1120;--card:#111a2e;--card2:#0f172a;--border:#24324d;--text:#e5ecf8;--muted:#93a4c3;--accent:#38bdf8;--accent-bg:rgba(56,189,248,.14);--ok:#22c55e;--warn:#f59e0b;--danger:#ef4444}
  @media (prefers-color-scheme: light){:root{--bg:#f4f7fb;--card:#ffffff;--card2:#eef3fa;--border:#d7e0ee;--text:#0f172a;--muted:#51607a;--accent:#0284c7;--accent-bg:rgba(2,132,199,.1)}}
  *{box-sizing:border-box}
  html,body{height:100%}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column}
  header{flex:0 0 auto;background:var(--card);border-bottom:1px solid var(--border);padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
  header h1{margin:0;font-size:16px;font-weight:650}
  main{flex:1 1 auto;overflow:auto;width:100%;max-width:860px;margin:0 auto;padding:12px 12px 84px}
  .card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:14px;margin-bottom:12px}
  .card.warn{border-color:rgba(245,158,11,.5);background:rgba(245,158,11,.08)}
  .card.ok{border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.08)}
  .row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  .muted{color:var(--muted);font-size:13px}
  code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
  code{background:var(--card2);border:1px solid var(--border);padding:1px 5px;border-radius:5px}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--accent-bg);color:var(--accent)}
  .badge.ok{background:rgba(34,197,94,.16);color:var(--ok)}
  .badge.warn{background:rgba(245,158,11,.18);color:var(--warn)}
  .badge.danger{background:rgba(239,68,68,.18);color:var(--danger)}
  button{background:var(--accent);color:#fff;border:0;border-radius:10px;padding:8px 13px;font-size:13px;font-weight:600;cursor:pointer}
  button:disabled{opacity:.55;cursor:not-allowed}
  button.ghost{background:transparent;border:1px solid var(--border);color:var(--text)}
  button.danger{background:var(--danger)}
  button.ok{background:var(--ok)}
  input,textarea,select{width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:10px 12px;font:inherit;margin-top:6px;margin-bottom:8px}
  nav{position:fixed;bottom:0;left:0;right:0;background:var(--card);border-top:1px solid var(--border);display:flex;justify-content:space-around;padding:8px 4px calc(8px + env(safe-area-inset-bottom));z-index:20}
  nav button{background:transparent;color:var(--muted);font-size:12px;padding:6px 10px}
  nav button.active{color:var(--accent)}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}
  .stat strong{display:block;font-size:22px}
  .hidden{display:none!important}
  .chat-list{display:flex;flex-direction:column;gap:10px;margin-bottom:12px}
  .msg{padding:11px 13px;border-radius:14px;border:1px solid var(--border);white-space:pre-wrap;word-break:break-word}
  .msg.user{align-self:flex-end;max-width:88%;background:var(--accent-bg);border-color:rgba(56,189,248,.35)}
  .msg.assistant{align-self:flex-start;max-width:94%;background:var(--card)}
  .msg.error{align-self:stretch;background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.45)}
  .msg-meta{font-size:11px;color:var(--muted);margin-bottom:4px;display:flex;justify-content:space-between;gap:8px}
  details.reason{margin-top:8px;padding:6px 8px;border-radius:8px;background:var(--card2);border:1px solid var(--border)}
  details.reason summary{cursor:pointer;font-size:12px;color:var(--muted)}
  .composer{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:10px}
  .composer textarea{margin:0 0 8px;resize:vertical}
  iframe.dsh-frame{width:100%;height:70vh;border:1px solid var(--border);border-radius:12px;background:#fff}
</style>
</head>
<body>
<header>
  <div class="row" style="gap:8px">
    <h1>${safeTitle}</h1>
    <span class="badge">native dsh</span>
  </div>
  <span id="conn" class="badge warn">Offline</span>
</header>
<main>
  <section id="auth" class="card"${authSectionStyle}>
    <h2 style="margin:0 0 6px;font-size:16px">Pairing Token</h2>
    <p class="muted" style="margin:0 0 8px">Token aus Orca Desktop (DSH Orchestrator → Cockpit) eingeben.</p>
    <input id="tok" type="password" placeholder="Pairing Token" autocomplete="off">
    <button id="saveTok">Verbinden</button>
    <p id="authErr" class="muted" style="color:var(--danger)"></p>
  </section>
  <section id="app"${appSectionClass}>
    <div id="tab-chat"></div>
    <div id="tab-web" class="hidden"></div>
    <div id="tab-home" class="hidden"></div>
    <div id="tab-ext" class="hidden"></div>
    <div id="tab-ideas" class="hidden"></div>
  </section>
</main>
<nav id="nav"${navSectionClass}>
  <button data-tab="chat" class="active">DSH Chat</button>
  <button data-tab="web">DSH Web</button>
  <button data-tab="home">Status</button>
  <button data-tab="ext">Freigaben</button>
  <button data-tab="ideas">Ideen</button>
</nav>
<script>
(() => {
  // Safe localStorage wrapper so strict cross-origin iframes never throw SecurityError.
  const store = (() => {
    const mem = Object.create(null);
    try {
      window.localStorage.getItem('__dsh_probe');
      return window.localStorage;
    } catch {
      return {
        getItem: (k) => (k in mem ? mem[k] : null),
        setItem: (k, v) => { mem[k] = String(v); },
        removeItem: (k) => { delete mem[k]; }
      };
    }
  })();

  window.addEventListener('error', (e) => {
    const el = document.getElementById('authErr');
    if (el && e?.message) el.textContent = 'UI-Fehler: ' + e.message;
  });

  const qs = new URLSearchParams(location.search);
  const previewTok = ${previewTokExpr};
  let token = previewTok || qs.get('token') || store.getItem('dsh_tok') || '';
  if (previewTok) {
    store.setItem('dsh_tok', previewTok);
  } else if (qs.get('token')) {
    store.setItem('dsh_tok', token);
    try { history.replaceState(null, '', location.pathname); } catch {}
  }

  let state = null;
  let chat = null;
  let es = null;
  let activeTab = 'chat';
  let chatDraft = '';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: {
        'content-type': 'application/json',
        'authorization': 'Bearer ' + token,
        ...(opts.headers || {})
      }
    });
    if (res.status === 401) { disconnect('Ungültiger Token'); throw new Error('unauthorized'); }
    return res.json();
  }

  function disconnect(msg) {
    if (es) { es.close(); es = null; }
    $('conn').textContent = 'Offline'; $('conn').className = 'badge warn';
    $('app').classList.add('hidden'); $('nav').classList.add('hidden'); $('auth').classList.remove('hidden');
    $('authErr').textContent = msg || '';
  }

  function renderChat() {
    const c = chat || state?.chat || {
      sessionId: null, messages: [], busy: false,
      nodeCompatible: false, requiredNodeRange: '^24.22.3 || >=26.13.1',
      dshFound: false, npxFound: false, webRunning: false, webUrl: null
    };

    const banner = !c.dshFound
      ? '<div class="card warn"><div class="row"><strong>Nativer dsh-CLI nicht gefunden</strong><span class="badge warn">Setup nötig</span></div>' +
        '<p class="muted" style="margin:6px 0">Dieser Chat spricht ausschließlich mit dem <strong>echten</strong> DeepSeek Harness (keine Fake-Antworten).</p>' +
        '<div class="muted">Installieren &amp; starten: <code>npm i -g @deepseek-ai/dsh</code> oder <code>npx @deepseek-ai/dsh web</code>' +
        (c.nodeCompatible ? '' : '<br>Node-Hinweis: benötigt <code>' + esc(c.requiredNodeRange) + '</code>.') +
        '</div></div>'
      : c.webRunning
        ? '<div class="card ok"><div class="row"><div><strong>Nativer DSH Web Chat läuft</strong><div class="muted">' + esc(c.webUrl || '/dsh/') + '</div></div>' +
          '<button id="openWebTab" class="ok">DSH Web öffnen</button></div></div>'
        : '<div class="card"><div class="row"><div><strong>Nativer dsh-CLI erkannt</strong><div class="muted">Starte die komplette DeepSeek Harness Web UI oder schreibe direkt unten via <code>dsh --profile headless --json</code>.</div></div>' +
          '<button id="launchWebBtn">DSH Web starten</button></div></div>';

    const msgs = (c.messages || []).length
      ? (c.messages || []).map((m) =>
          '<div class="msg ' + esc(m.role) + '">' +
          '<div class="msg-meta"><span>' + (m.role === 'user' ? 'Du' : m.role === 'error' ? 'DSH Hinweis / Fehler' : 'DeepSeek Harness') + '</span>' +
          (m.sessionId ? '<span>' + esc(String(m.sessionId).slice(0, 18)) + '</span>' : '') + '</div>' +
          '<div>' + esc(m.text) + '</div>' +
          (m.reasoning ? '<details class="reason"><summary>Reasoning</summary><pre style="margin:6px 0 0;white-space:pre-wrap">' + esc(m.reasoning) + '</pre></details>' : '') +
          '</div>'
        ).join('')
      : '<div class="card muted">Noch keine Nachrichten in dieser DSH-Session. Stelle eine Aufgabe — sie geht direkt an <code>dsh --profile headless --json</code> (oder starte die volle Web UI im Tab <strong>DSH Web</strong>).</div>';

    $('tab-chat').innerHTML =
      banner +
      '<div class="row" style="margin-bottom:8px">' +
        '<span class="muted">Session: <code>' + esc(c.sessionId || 'neu') + '</code></span>' +
        '<div class="row" style="gap:6px"><button id="resetChatBtn" class="ghost">Neue Session</button></div>' +
      '</div>' +
      '<div class="chat-list">' + msgs + '</div>' +
      '<div class="composer">' +
        '<textarea id="chatInput" rows="3" placeholder="Nachricht an DeepSeek Harness… (Strg/Cmd+Enter zum Senden)">' + esc(chatDraft) + '</textarea>' +
        '<div class="row">' +
          '<span class="muted">' + (c.busy ? 'DSH arbeitet…' : 'Echter nativer dsh-Prozess') + '</span>' +
          '<button id="chatSendBtn"' + (c.busy ? ' disabled' : '') + '>' + (c.busy ? 'Läuft…' : 'Senden') + '</button>' +
        '</div>' +
      '</div>';

    const input = $('chatInput');
    if (input) {
      input.oninput = () => { chatDraft = input.value; };
      input.onkeydown = (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          $('chatSendBtn')?.click();
        }
      };
    }
    if ($('openWebTab')) $('openWebTab').onclick = () => switchTab('web');
    if ($('launchWebBtn')) $('launchWebBtn').onclick = async () => {
      $('launchWebBtn').disabled = true;
      try {
        await api('/api/dsh-web/open', { method: 'POST' });
        await load();
        switchTab('web');
      } finally {
        if ($('launchWebBtn')) $('launchWebBtn').disabled = false;
      }
    };
    if ($('resetChatBtn')) $('resetChatBtn').onclick = async () => {
      chat = await api('/api/chat/reset', { method: 'POST' });
      renderChat();
    };
    if ($('chatSendBtn')) $('chatSendBtn').onclick = async () => {
      const prompt = (input?.value || chatDraft).trim();
      if (!prompt) return;
      chatDraft = '';
      if (input) input.value = '';
      $('chatSendBtn').disabled = true;
      $('chatSendBtn').textContent = 'Läuft…';
      try {
        chat = await api('/api/chat/send', { method: 'POST', body: JSON.stringify({ prompt }) });
        renderChat();
      } catch (err) {
        if (chat) renderChat();
        $('authErr').textContent = err?.message || String(err);
      }
    };
  }

  function renderWebTab() {
    const c = chat || state?.chat || {};
    if (c.webRunning && c.webUrl) {
      $('tab-web').innerHTML =
        '<div class="card ok"><div class="row"><div><strong>Nativer DSH Web Chat aktiv</strong><div class="muted">Reverse-Proxy: <code>/dsh/</code> · Quelle: <code>' + esc(c.webUrl) + '</code></div></div>' +
        '<div class="row" style="gap:6px"><a href="/dsh/" target="_blank" rel="noopener" style="color:var(--accent);font-size:13px">In Tab öffnen ↗</a>' +
        '<button id="stopWebBtn" class="ghost">Stoppen</button></div></div></div>' +
        '<iframe class="dsh-frame" src="/dsh/" title="DeepSeek Harness Web UI"></iframe>';
      if ($('stopWebBtn')) $('stopWebBtn').onclick = async () => {
        await api('/api/profiles/web/stop', { method: 'POST' });
        await load();
      };
    } else {
      $('tab-web').innerHTML =
        '<div class="card"><h3 style="margin:0 0 6px">Native DeepSeek Harness Web UI</h3>' +
        '<p class="muted">Bindet das offizielle <code>dsh --profile web</code> (Chat, Agent Teams, Settings → Models, Workspace-Auswahl, Plugins) live über den Reverse-Proxy <code>/dsh/</code> ein.</p>' +
        (c.dshFound
          ? '<button id="startWebBtn">dsh --profile web starten</button>'
          : '<div class="card warn" style="margin:10px 0 0"><strong>dsh CLI fehlt in dieser Umgebung</strong><p class="muted" style="margin:6px 0 0">Ausführen auf deinem Rechner (Node <code>' + esc(c.requiredNodeRange || '^24.22.3 || >=26.13.1') + '</code>):<br><code>npx @deepseek-ai/dsh web</code></p></div>') +
        '</div>';
      if ($('startWebBtn')) $('startWebBtn').onclick = async () => {
        $('startWebBtn').disabled = true;
        await api('/api/dsh-web/open', { method: 'POST' });
        await load();
      };
    }
  }

  function render() {
    if (!state) return;
    renderChat();
    renderWebTab();

    const pending = (state.extensions||[]).filter(e => e.status === 'pending_approval' || e.status === 'draft');
    const active = (state.extensions||[]).filter(e => e.status === 'active');
    const running = (state.runtime?.profiles||[]).filter(p => p.running);
    $('tab-home').innerHTML =
      '<div class="grid">' +
      '<div class="card stat"><span class="muted">Agents</span><strong>'+(state.agents||[]).length+'</strong></div>' +
      '<div class="card stat"><span class="muted">Freigaben</span><strong>'+pending.length+'</strong></div>' +
      '<div class="card stat"><span class="muted">Aktiv</span><strong>'+active.length+'</strong></div>' +
      '<div class="card stat"><span class="muted">DSH Hosts</span><strong>'+running.length+'</strong></div></div>' +
      '<div class="card"><h3 style="margin:0 0 8px">DSH Profile</h3>' +
      ((state.runtime?.profiles||[]).map(p =>
        '<div class="row" style="padding:6px 0;border-top:1px solid var(--border)"><div><strong>'+esc(p.name)+'</strong><div class="muted">'+(p.url?esc(p.url):p.lastError?esc(p.lastError):'Bereit')+'</div></div>' +
        '<button data-prof="'+esc(p.name)+'" data-act="'+(p.running?'stop':'start')+'" class="'+(p.running?'ghost':'')+'">'+(p.running?'Stop':'Start')+'</button></div>'
      ).join('') || '<p class="muted">Keine Profile gefunden.</p>') + '</div>' +
      '<div class="card"><h3 style="margin:0 0 8px">Aktive Agents</h3>' +
      ((state.agents||[]).map(a =>
        '<div class="row" style="padding:6px 0;border-top:1px solid var(--border)"><div><strong>'+esc(a.title||a.agent||'Agent')+'</strong></div><span class="badge '+(a.state==='working'?'':'warn')+'">'+esc(a.state)+'</span></div>'
      ).join('') || '<p class="muted">Keine aktiven Agents.</p>') + '</div>';

    $('tab-ext').innerHTML = (state.extensions||[]).map(e =>
      '<div class="card"><div class="row"><strong>'+esc(e.name)+'</strong><span class="badge '+(e.status==='active'?'ok':e.status==='pending_approval'?'warn':'')+'">'+esc(e.status)+'</span></div>' +
      '<p class="muted">'+esc(e.kind)+' · v'+esc(e.version)+' · Score '+esc(e.validation?.score ?? 0)+'/100</p>' +
      '<p style="margin:6px 0">'+esc(e.description)+'</p>' +
      '<div class="row">' +
      ((e.status==='pending_approval'||e.status==='draft') ? '<button class="ok" data-ext="'+esc(e.id)+'" data-eact="approve">Freigeben</button><button class="danger" data-ext="'+esc(e.id)+'" data-eact="reject">Ablehnen</button>' : '') +
      (e.status==='active' ? '<button class="ghost" data-ext="'+esc(e.id)+'" data-eact="rollback">Rollback</button>' : '') +
      '</div></div>'
    ).join('') || '<div class="card muted">Keine Erweiterungs-Entwürfe.</div>';

    $('tab-ideas').innerHTML =
      '<div class="card"><h3 style="margin:0 0 6px">Neue Idee / Anweisung</h3>' +
      '<input id="ideaTitle" placeholder="Titel">' +
      '<select id="ideaKind"><option value="dsh-plugin">DSH Cordis-Plugin</option><option value="skill">Agent Skill</option><option value="rule">Projekt-Regel</option><option value="automation">Automation</option><option value="orca-panel">Orca Panel</option></select>' +
      '<textarea id="ideaInst" rows="3" placeholder="Beschreibe die Idee…"></textarea>' +
      '<button id="sendIdea">Idee speichern</button></div>' +
      (state.ideas||[]).map(i => '<div class="card"><div class="row"><strong>'+esc(i.title)+'</strong><span class="badge">'+esc(i.status)+'</span></div><p class="muted">'+esc(i.instruction)+'</p></div>').join('');

    document.querySelectorAll('[data-prof]').forEach(btn => btn.onclick = async () => {
      await api('/api/profiles/'+encodeURIComponent(btn.dataset.prof)+'/'+btn.dataset.act, { method:'POST' });
      await load();
    });
    document.querySelectorAll('[data-ext]').forEach(btn => btn.onclick = async () => {
      await api('/api/extensions/'+encodeURIComponent(btn.dataset.ext)+'/'+btn.dataset.eact, { method:'POST' });
      await load();
    });
    if ($('sendIdea')) $('sendIdea').onclick = async () => {
      const title = $('ideaTitle').value.trim(); const instruction = $('ideaInst').value.trim();
      if (!title || !instruction) return;
      await api('/api/ideas', { method:'POST', body: JSON.stringify({ title, instruction, kind: $('ideaKind').value, source: 'mobile' }) });
      await load();
    };
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    ['chat','web','home','ext','ideas'].forEach(t => $('tab-'+t).classList.toggle('hidden', t !== tab));
  }

  async function load() {
    state = await api('/api/status');
    try { chat = await api('/api/chat/history'); } catch { chat = state.chat || null; }
    $('conn').textContent = 'Live'; $('conn').className = 'badge ok';
    $('auth').classList.add('hidden'); $('app').classList.remove('hidden'); $('nav').classList.remove('hidden');
    render();
    switchTab(activeTab);
    if (!es) {
      es = new EventSource('/api/events?token=' + encodeURIComponent(token));
      es.onmessage = () => { load().catch(() => {}); };
      es.onerror = () => { $('conn').textContent = 'Reconnect'; $('conn').className = 'badge warn'; };
    }
  }

  $('saveTok').onclick = () => { token = $('tok').value.trim(); store.setItem('dsh_tok', token); load().catch(() => {}); };
  document.querySelectorAll('nav button').forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab));
  if (token) load().catch(() => {});
})();
</script>
</body>
</html>`
}

/** Handles Streamable HTTP JSON-RPC 2.0 MCP calls on `/mcp`. */
async function handleMcp(req, res, handlers) {
  let body
  try {
    body = await readJsonBody(req)
  } catch (err) {
    return sendJson(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' }
    })
  }
  const { id = null, method, params = {} } = body ?? {}
  if (method === 'initialize') {
    return sendJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'dsh-orchestrator', version: '0.1.0' }
      }
    })
  }
  if (method === 'tools/list') {
    return sendJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        tools: [
          {
            name: 'dsh_status',
            description: 'Read current DSH Orchestrator status, profiles, agents and pending approvals.',
            inputSchema: { type: 'object', properties: {} }
          },
          {
            name: 'dsh_add_idea',
            description: 'Submit an idea or self-extension instruction into the DSH Orchestrator inbox.',
            inputSchema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                instruction: { type: 'string' },
                kind: {
                  type: 'string',
                  enum: ['dsh-plugin', 'skill', 'rule', 'automation', 'orca-panel']
                }
              },
              required: ['title', 'instruction']
            }
          },
          {
            name: 'dsh_draft_extension',
            description: 'Create an approval-gated self-extension draft (never activates without user approval).',
            inputSchema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                kind: {
                  type: 'string',
                  enum: ['dsh-plugin', 'skill', 'rule', 'automation', 'orca-panel']
                },
                instruction: { type: 'string' }
              },
              required: ['name', 'kind', 'instruction']
            }
          }
        ]
      }
    })
  }
  if (method === 'tools/call') {
    try {
      const toolName = params?.name
      const args = params?.arguments ?? {}
      let data
      if (toolName === 'dsh_status') data = await handlers.getStatus()
      else if (toolName === 'dsh_add_idea') data = await handlers.addIdea({ ...args, source: 'mcp' })
      else if (toolName === 'dsh_draft_extension') data = await handlers.draftExtension(args)
      else throw new Error(`Unknown tool: ${toolName}`)
      return sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
      })
    } catch (err) {
      return sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }]
        }
      })
    }
  }
  return sendJson(res, 404, {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  })
}

/**
 * Creates a controllable mobile/Android web companion HTTP server with native DSH Chat UI
 * and `/dsh/` HTTP + WebSocket reverse proxy to the real `dsh --profile web` server.
 */
export function createMobileServer(handlers) {
  /** @type {http.Server | null} */
  let server = null
  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set()
  let host = DEFAULT_MOBILE_HOST
  let port = DEFAULT_MOBILE_PORT
  let token = generatePairingToken()
  let allowIframe = false
  let previewToken = null
  let lastError = null
  let actualPort = port

  function status() {
    const running = Boolean(server?.listening)
    return {
      enabled: running,
      running,
      host,
      port: running ? actualPort : port,
      urls: running ? listAccessUrls(host, actualPort) : [],
      tokenPreview: maskToken(token),
      error: lastError
    }
  }

  function broadcast(reason = 'updated') {
    const payload = `data: ${JSON.stringify({ reason, at: Date.now() })}\n\n`
    for (const res of sseClients) {
      try {
        res.write(payload)
      } catch {
        sseClients.delete(res)
      }
    }
  }

  async function resolveDshWebUrl() {
    if (typeof handlers.getDshWebUrl !== 'function') return null
    try {
      return await handlers.getDshWebUrl()
    } catch {
      return null
    }
  }

  async function start(opts = {}) {
    if (opts.token) token = String(opts.token)
    if (opts.host) host = opts.host === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1'
    if (typeof opts.port === 'number' && opts.port >= 0 && opts.port <= 65535) {
      port = opts.port
    }
    allowIframe = Boolean(opts.allowIframe)
    previewToken = opts.previewToken ? String(opts.previewToken) : null

    if (server?.listening) {
      return status()
    }
    lastError = null

    server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`)
        const pathname = reqUrl.pathname

        if (pathname === '/favicon.ico') {
          res.writeHead(204)
          res.end()
          return
        }

        if (pathname === '/' && req.method === 'HEAD') {
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store'
          })
          res.end()
          return
        }

        if (pathname === '/' && req.method === 'GET') {
          const cspParts = [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            "connect-src 'self'",
            "img-src 'self' data:",
            "frame-src 'self'"
          ]
          if (!allowIframe) cspParts.push("frame-ancestors 'none'")
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy': cspParts.join('; ')
          })
          res.end(renderMobileHtml({ title: 'DSH Orchestrator', previewToken }))
          return
        }

        if (pathname === '/health' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, service: 'dsh-orchestrator-mobile' })
          return
        }

        // Reverse-proxy `/dsh/` -> running native `dsh --profile web` server (DSH handles its own session cookie/token).
        if (pathname === '/dsh') {
          res.writeHead(302, { location: '/dsh/' })
          res.end()
          return
        }
        if (pathname.startsWith('/dsh/')) {
          const targetUrl = await resolveDshWebUrl()
          proxyHttpToDshWeb(req, res, targetUrl)
          return
        }

        // All API, SSE and MCP endpoints require Bearer token authentication
        // (in explicit local preview mode with previewToken, allow direct same-origin preview access).
        if (!previewToken && !verifyToken(extractToken(req, reqUrl), token)) {
          sendJson(res, 401, { error: 'unauthorized' })
          return
        }

        if (pathname === '/mcp' && req.method === 'POST') {
          await handleMcp(req, res, handlers)
          return
        }

        if (pathname === '/api/events' && req.method === 'GET') {
          res.writeHead(200, {
            'content-type': 'text/event-stream',
            'cache-control': 'no-cache',
            connection: 'keep-alive'
          })
          res.write(`data: ${JSON.stringify({ reason: 'connected', at: Date.now() })}\n\n`)
          sseClients.add(res)
          req.on('close', () => sseClients.delete(res))
          return
        }

        if (pathname === '/api/status' && req.method === 'GET') {
          sendJson(res, 200, await handlers.getStatus())
          return
        }

        if (pathname === '/api/chat/history' && req.method === 'GET') {
          if (typeof handlers.getChatState === 'function') {
            sendJson(res, 200, await handlers.getChatState())
          } else {
            sendJson(res, 200, { sessionId: null, messages: [], busy: false, dshFound: false })
          }
          return
        }

        if (pathname === '/api/chat/send' && req.method === 'POST') {
          if (typeof handlers.sendChat !== 'function') {
            sendJson(res, 501, { error: 'chat_not_configured' })
            return
          }
          const body = await readJsonBody(req)
          sendJson(res, 200, await handlers.sendChat(body))
          return
        }

        if (pathname === '/api/chat/reset' && req.method === 'POST') {
          if (typeof handlers.resetChat !== 'function') {
            sendJson(res, 200, { sessionId: null, messages: [], busy: false })
            return
          }
          sendJson(res, 200, await handlers.resetChat())
          return
        }

        if (pathname === '/api/dsh-web/open' && req.method === 'POST') {
          if (typeof handlers.ensureDshWeb === 'function') {
            sendJson(res, 200, await handlers.ensureDshWeb())
          } else {
            sendJson(res, 200, await handlers.startProfile('web'))
          }
          return
        }

        if (pathname === '/api/ideas' && req.method === 'POST') {
          const body = await readJsonBody(req)
          sendJson(res, 201, await handlers.addIdea({ ...body, source: 'mobile' }))
          return
        }

        if (pathname === '/api/dispatch' && req.method === 'POST') {
          const body = await readJsonBody(req)
          sendJson(res, 200, await handlers.dispatch(body))
          return
        }

        const profMatch = /^\/api\/profiles\/([^/]+)\/(start|stop)$/.exec(pathname)
        if (profMatch && req.method === 'POST') {
          const profile = decodeURIComponent(profMatch[1])
          const action = profMatch[2]
          const result =
            action === 'start'
              ? await handlers.startProfile(profile)
              : await handlers.stopProfile(profile)
          sendJson(res, 200, result)
          return
        }

        const extMatch = /^\/api\/extensions\/([^/]+)\/(approve|reject|rollback)$/.exec(pathname)
        if (extMatch && req.method === 'POST') {
          const id = decodeURIComponent(extMatch[1])
          const action = extMatch[2]
          const result =
            action === 'approve'
              ? await handlers.approveExtension(id)
              : action === 'reject'
                ? await handlers.rejectExtension(id)
                : await handlers.rollbackExtension(id)
          sendJson(res, 200, result)
          return
        }

        sendJson(res, 404, { error: 'not_found' })
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) })
      }
    })

    server.on('upgrade', async (req, socket, head) => {
      try {
        const pathname = (req.url || '/').split('?')[0]
        if (pathname.startsWith('/dsh/')) {
          const targetUrl = await resolveDshWebUrl()
          proxyWsToDshWeb(req, socket, head, targetUrl)
          return
        }
        socket.destroy()
      } catch {
        socket.destroy()
      }
    })

    await new Promise((resolve) => {
      server.once('error', (err) => {
        lastError = err instanceof Error ? err.message : String(err)
        server = null
        resolve(undefined)
      })
      server.listen(port, host, () => {
        const addr = server?.address()
        actualPort = addr && typeof addr === 'object' ? addr.port : port
        resolve(undefined)
      })
    })
    return status()
  }

  async function stop() {
    for (const res of sseClients) {
      try {
        res.end()
      } catch {
        // Ignore
      }
    }
    sseClients.clear()
    if (!server) return status()
    const current = server
    server = null
    await new Promise((resolve) => current.close(() => resolve(undefined)))
    return status()
  }

  function rotateToken(next) {
    token = next || generatePairingToken()
    broadcast('token-rotated')
    return token
  }

  return {
    start,
    stop,
    status,
    broadcast,
    rotateToken,
    getToken: () => token
  }
}
