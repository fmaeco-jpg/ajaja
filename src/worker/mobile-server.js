// Zero-dependency mobile/Android web companion + SSE live stream + REST API + Streamable HTTP MCP server.
// Security:
// - Binds to 127.0.0.1 by default (opt-in 0.0.0.0 for LAN / Tailscale Android pairing)
// - Every /api/* and /mcp call requires a cryptographic Bearer token (timingSafeEqual)
// - Mobile HTML escapes all dynamic content and uses strict CSP headers

import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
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

/** Mobile-first responsive HTML companion app (works cleanly in Android browsers & Orca Mobile web tabs). */
function renderMobileHtml({ title }) {
  const safeTitle = escapeHtml(title)
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<title>${safeTitle}</title>
<style>
  :root{--bg:#0b1120;--card:#111a2e;--border:#24324d;--text:#e5ecf8;--muted:#93a4c3;--accent:#38bdf8;--ok:#22c55e;--warn:#f59e0b;--danger:#ef4444}
  @media (prefers-color-scheme: light){:root{--bg:#f4f7fb;--card:#ffffff;--border:#d7e0ee;--text:#0f172a;--muted:#51607a;--accent:#0284c7}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding-bottom:76px}
  header{position:sticky;top:0;z-index:10;background:var(--card);border-bottom:1px solid var(--border);padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
  header h1{margin:0;font-size:17px;font-weight:650}
  main{max-width:720px;margin:0 auto;padding:12px}
  .card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:14px;margin-bottom:12px}
  .row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  .muted{color:var(--muted);font-size:13px}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:#1e293b;color:var(--accent)}
  .badge.ok{background:rgba(34,197,94,.16);color:var(--ok)}
  .badge.warn{background:rgba(245,158,11,.18);color:var(--warn)}
  .badge.danger{background:rgba(239,68,68,.18);color:var(--danger)}
  button{background:var(--accent);color:#fff;border:0;border-radius:10px;padding:9px 14px;font-size:14px;font-weight:600;cursor:pointer}
  button.ghost{background:transparent;border:1px solid var(--border);color:var(--text)}
  button.danger{background:var(--danger)}
  button.ok{background:var(--ok)}
  input,textarea,select{width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:10px 12px;font:inherit;margin-top:6px;margin-bottom:10px}
  nav{position:fixed;bottom:0;left:0;right:0;background:var(--card);border-top:1px solid var(--border);display:flex;justify-content:space-around;padding:8px 4px calc(8px + env(safe-area-inset-bottom))}
  nav button{background:transparent;color:var(--muted);font-size:12px;padding:6px 10px}
  nav button.active{color:var(--accent)}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}
  .stat strong{display:block;font-size:22px}
  .hidden{display:none!important}
</style>
</head>
<body>
<header>
  <h1>${safeTitle}</h1>
  <span id="conn" class="badge warn">Offline</span>
</header>
<main>
  <section id="auth" class="card">
    <h2 style="margin:0 0 6px;font-size:16px">Pairing Token</h2>
    <p class="muted" style="margin:0 0 8px">Token aus Orca Desktop (DSH Orchestrator → Cockpit) eingeben.</p>
    <input id="tok" type="password" placeholder="Pairing Token" autocomplete="off">
    <button id="saveTok">Verbinden</button>
    <p id="authErr" class="muted" style="color:var(--danger)"></p>
  </section>
  <section id="app" class="hidden">
    <div id="tab-home"></div>
    <div id="tab-ext" class="hidden"></div>
    <div id="tab-ideas" class="hidden"></div>
    <div id="tab-dispatch" class="hidden"></div>
  </section>
</main>
<nav id="nav" class="hidden">
  <button data-tab="home" class="active">Status</button>
  <button data-tab="ext">Freigaben</button>
  <button data-tab="ideas">Ideen</button>
  <button data-tab="dispatch">Dispatch</button>
</nav>
<script>
(() => {
  const qs = new URLSearchParams(location.search);
  let token = qs.get('token') || localStorage.getItem('dsh_tok') || '';
  if (qs.get('token')) { localStorage.setItem('dsh_tok', token); history.replaceState(null,'',location.pathname); }
  let state = null;
  let es = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function api(path, opts={}) {
    const res = await fetch(path, { ...opts, headers: { 'content-type':'application/json', 'authorization':'Bearer '+token, ...(opts.headers||{}) } });
    if (res.status === 401) { disconnect('Ungültiger Token'); throw new Error('unauthorized'); }
    return res.json();
  }
  function disconnect(msg) {
    if (es) { es.close(); es = null; }
    $('conn').textContent = 'Offline'; $('conn').className = 'badge warn';
    $('app').classList.add('hidden'); $('nav').classList.add('hidden'); $('auth').classList.remove('hidden');
    $('authErr').textContent = msg || '';
  }
  function render() {
    if (!state) return;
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
        '<div class="row" style="padding:6px 0;border-top:1px solid var(--border)"><div><strong>'+esc(p.name)+'</strong><div class="muted">'+(p.url?esc(p.url):'Bereit')+'</div></div>' +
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

    const wsOpts = (state.workspaces||[]).map(w => '<option value="'+esc(w.id)+'">'+esc(w.name)+'</option>').join('');
    $('tab-dispatch').innerHTML =
      '<div class="card"><h3 style="margin:0 0 6px">Aufgabe an Agent senden</h3>' +
      '<select id="dispWs">'+wsOpts+'</select>' +
      '<input id="dispAgent" value="dsh" placeholder="Agent ID (z.B. dsh, claude, codex)">' +
      '<textarea id="dispPrompt" rows="4" placeholder="Anweisung…"></textarea>' +
      '<button id="sendDisp">Starten</button></div>';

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
    if ($('sendDisp')) $('sendDisp').onclick = async () => {
      const prompt = $('dispPrompt').value.trim(); if (!prompt) return;
      await api('/api/dispatch', { method:'POST', body: JSON.stringify({ mode:'existing', workspaceId: $('dispWs').value, agent: $('dispAgent').value.trim()||'dsh', prompt }) });
      $('dispPrompt').value = '';
      await load();
    };
  }
  async function load() {
    state = await api('/api/status');
    $('conn').textContent = 'Live'; $('conn').className = 'badge ok';
    $('auth').classList.add('hidden'); $('app').classList.remove('hidden'); $('nav').classList.remove('hidden');
    render();
    if (!es) {
      es = new EventSource('/api/events?token=' + encodeURIComponent(token));
      es.onmessage = () => { load().catch(() => {}); };
      es.onerror = () => { $('conn').textContent = 'Reconnect'; $('conn').className = 'badge warn'; };
    }
  }
  $('saveTok').onclick = () => { token = $('tok').value.trim(); localStorage.setItem('dsh_tok', token); load().catch(() => {}); };
  document.querySelectorAll('nav button').forEach(btn => btn.onclick = () => {
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    ['home','ext','ideas','dispatch'].forEach(t => $('tab-'+t).classList.toggle('hidden', t !== btn.dataset.tab));
  });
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
 * Creates a controllable mobile/Android web companion HTTP server.
 */
export function createMobileServer(handlers) {
  /** @type {http.Server | null} */
  let server = null
  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set()
  let host = DEFAULT_MOBILE_HOST
  let port = DEFAULT_MOBILE_PORT
  let token = generatePairingToken()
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

  async function start(opts = {}) {
    if (opts.token) token = String(opts.token)
    if (opts.host) host = opts.host === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1'
    if (typeof opts.port === 'number' && opts.port >= 0 && opts.port <= 65535) {
      port = opts.port
    }
    if (server?.listening) {
      return status()
    }
    lastError = null

    server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`)
        const pathname = reqUrl.pathname

        if (pathname === '/' && req.method === 'GET') {
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy':
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'"
          })
          res.end(renderMobileHtml({ title: 'DSH Orchestrator' }))
          return
        }

        if (pathname === '/health' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, service: 'dsh-orchestrator-mobile' })
          return
        }

        // All API, SSE and MCP endpoints require Bearer token authentication
        if (!verifyToken(extractToken(req, reqUrl), token)) {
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
