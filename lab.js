import {
  OBR, buildImageUpload, buildSceneUpload, cfg, NS, CH, CHR, KEY,
  uid, sleep, absUrl, labUrl, ready, errStr, probe, mkItem, ensureScene,
  ownItems, clearLab, me, snapshot, installRemote, isOurs,
} from './common.js';

await ready();
installRemote('panel');

const $ = (s) => document.querySelector(s);
const ME = await me();
const STORE = 'hxt-lab-results-v1';
const PARAMS = 'hxt-lab-params-v1';
let results = {};
try { results = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(results)); } catch (e) {} };
try { $('#sheet').value = localStorage.getItem(PARAMS) || ''; } catch (e) {}
$('#sheet').addEventListener('change', () => { try { localStorage.setItem(PARAMS, $('#sheet').value); } catch (e) {} });

$('#build').textContent = cfg.BUILD;
$('#who').textContent = `sala=${OBR.room.id} | ${ME.role} | ${ME.name} | pid=${ME.playerId.slice(0, 8)} | cid=${ME.connectionId.slice(0, 8)}`;

// ---------- log ----------
const LOG = [];
function logLine(id, res, detail) {
  const line = `${new Date().toISOString()} | ${id} | ${res} | ${String(detail).replace(/\n/g, ' ⏎ ')}`;
  LOG.push(line);
  const ta = $('#log');
  ta.value += line + '\n';
  ta.scrollTop = ta.scrollHeight;
}
$('#b-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(LOG.join('\n')); logLine('LAB', 'INFO', 'log copiado'); }
  catch (e) { $('#log').select(); document.execCommand && document.execCommand('copy'); }
};
$('#b-clearlog').onclick = () => { LOG.length = 0; $('#log').value = ''; };
function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click();
}
$('#b-json').onclick = () => download('hxt-lab-resultados.json', JSON.stringify({ results, log: LOG }, null, 2), 'application/json');
$('#b-csv').onclick = () => {
  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const rows = [['ID', 'Status', 'Data', 'Dispositivo/navegador', 'Evidência', 'Observações', 'Decisão tomada']];
  for (const t of TESTS) {
    const r = results[t.id] || {};
    rows.push([t.id, r.status || 'NÃO TESTADO', r.date || '', r.dev || '', (r.last || '').slice(0, 400), r.obs || '', r.dec || '']);
  }
  download('hxt-lab-resultados.csv', rows.map((r) => r.map(q).join(',')).join('\n'), 'text/csv');
};
$('#b-clear').onclick = async () => {
  try { logLine('LAB', 'INFO', `${await clearLab()} item(ns) do lab removidos`); } catch (e) { logLine('LAB', 'ERRO', errStr(e)); }
};
$('#b-sum').onclick = () => {
  const c = {};
  for (const t of TESTS.filter((t) => t.prio === 'P0')) {
    const s = (results[t.id] || {}).status || 'NÃO TESTADO';
    (c[s] = c[s] || []).push(t.id);
  }
  logLine('P0', 'RESUMO', Object.entries(c).map(([k, v]) => `${k}: ${v.join(' ')}`).join(' | '));
};

// ---------- comunicação com outros clientes ----------
const pending = new Map();
const seen = [];
OBR.broadcast.onMessage(CHR, (ev) => {
  const r = ev.data;
  if (!r) return;
  if (r.cmd === 'SEEN') { seen.push({ ...r, rx: Date.now() }); return; }
  const p = pending.get(r.id);
  if (p) p.push({ ...r, rx: Date.now() });
});
async function ask(cmd, args = {}, { dest = 'REMOTE', wait = 2500, expect = 0, pad } = {}) {
  const id = uid();
  const arr = [];
  pending.set(id, arr);
  await OBR.broadcast.sendMessage(CH, { id, cmd, args, t: Date.now(), pad }, { destination: dest });
  const t0 = Date.now();
  while (Date.now() - t0 < wait) {
    await sleep(100);
    if (expect && arr.length >= expect) break;
  }
  pending.delete(id);
  return arr;
}
const fmtWho = (r) => `${r.src} ${r.from.role} "${r.from.name}" pid=${r.from.playerId.slice(0, 6)} cid=${r.from.connectionId.slice(0, 6)}`;
const others = async () => (await OBR.party.getPlayers()).length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

async function callGetters(obj) {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (typeof v === 'function' && /^(get|is|has)/.test(k)) {
      try { out.push(`${k}() = ${JSON.stringify(await v())}`); } catch (e) { out.push(`${k}() ERRO ${errStr(e)}`); }
    }
  }
  return out;
}
const keysOf = (o) => (o ? Object.keys(o).join(', ') : '(indefinido)');

// ---------- Supabase ----------
// chaves sb_publishable_* não são JWT: só vão no cabeçalho apikey
const sbHeaders = () => (cfg.SUPABASE_ANON_KEY.startsWith('sb_') ? { apikey: cfg.SUPABASE_ANON_KEY } : { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY });
const needSb = () => { if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) throw new Error('Preencha SUPABASE_URL e SUPABASE_ANON_KEY em config.js'); };
function rtConnect(onEvent, onStatus) {
  needSb();
  const u = cfg.SUPABASE_URL.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + cfg.SUPABASE_ANON_KEY + '&vsn=1.0.0';
  const ws = new WebSocket(u);
  let ref = 1, hb;
  ws.onopen = () => {
    onStatus('open');
    ws.send(JSON.stringify({ topic: 'realtime:hxt-lab', event: 'phx_join', ref: String(ref++),
      payload: { config: { postgres_changes: [{ event: '*', schema: 'public', table: cfg.TABLE }] } } }));
    hb = setInterval(() => ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref++) })), 25000);
  };
  ws.onmessage = (e) => { try { onEvent(JSON.parse(e.data)); } catch (x) {} };
  ws.onerror = () => onStatus('error');
  ws.onclose = (e) => { clearInterval(hb); onStatus('close ' + e.code); };
  return { close: () => { clearInterval(hb); ws.close(); } };
}

// ---------- cenas do lab ----------
const loadCatalog = async () => (await fetch(labUrl('scenes-lab.json') + '?nc=' + uid())).json();
function sceneItems(sc) {
  const items = [];
  const m = sc.map;
  items.push(mkItem(labUrl(m.url), { w: m.width, h: m.height, dpi: m.dpi, layer: 'MAP', locked: true, hit: false, tag: 'map', keyExtra: { scene: sc.id } }));
  for (const t of sc.tokens) {
    items.push(mkItem(labUrl(t.url), { w: t.width, h: t.height, dpi: t.dpi || t.width, x: t.x, y: t.y, text: t.name, tag: 'token', keyExtra: { scene: sc.id, tokenId: t.id } }));
  }
  return items;
}
async function activate(sc, items = sceneItems(sc)) {
  await ensureScene();
  const old = (await ownItems()).filter((i) => i.metadata[KEY].scene !== sc.id);
  const t0 = performance.now();
  await OBR.scene.items.addItems(items);
  const tAdd = Math.round(performance.now() - t0);
  if (old.length) await OBR.scene.items.deleteItems(old.map((i) => i.id));
  const tTotal = Math.round(performance.now() - t0);
  await OBR.room.setMetadata({ [NS + '/active']: sc.id });
  return { n: items.length, removed: old.length, tAdd, tTotal };
}
function synthScene(id, n, mapUrl = 'maps/map-2k.webp') {
  const tokens = [];
  for (let i = 0; i < n; i++) tokens.push({ id: 't' + i, name: 'T' + i, url: 'tokens/token-square-300.webp', width: 300, height: 300, x: (i % 10) * 200 - 900, y: Math.floor(i / 10) * 200 - 400 });
  return { id, map: { url: mapUrl, width: 2048, height: 1448, dpi: 140 }, tokens };
}
async function tokenAt(file, o = {}) {
  const u = labUrl('tokens/' + file);
  const info = await probe(u);
  return mkItem(u, { w: info.w, h: info.h, ...o });
}

// ---------- TESTES ----------
const TESTS = [];
const T = (id, grp, prio, title, how, ok, fn) => TESTS.push({ id, grp, prio, title, how, ok, fn });
const G0 = '0 · Leitura de documentação (introspecção)';
const GA = 'A · Instalação e hospedagem';
const GB = 'B · Identidade e papéis';
const GC = 'C · Rede e site';
const GD = 'D · Imagens, mapas e tokens';
const GE = 'E · Metadata, atualização, permissões';
const GF = 'F · Broadcast e sincronização';
const GG = 'G · Cenas';
const GI = 'I · Integração HEXATOMBE';
const GJ = 'J · Visual, mobile e UX';
const GK = 'K · Robustez';

// --- Grupo 0
T('H1', G0, 'P0', 'Scene (raiz)', 'Lista os métodos reais de OBR.scene e lê isReady/metadata.', 'Métodos registrados; isReady/onReadyChange existem?', async () => {
  const meta = await OBR.scene.getMetadata().then((m) => JSON.stringify(m)).catch(errStr);
  return `OBR.scene: ${keysOf(OBR.scene)}\nisReady=${await OBR.scene.isReady()} | onReadyChange=${typeof OBR.scene.onReadyChange}\nscene.metadata=${meta}\nsetMetadata=${typeof OBR.scene.setMetadata}\n(limite da metadata de cena: confirmar na doc)`;
});
T('H2', G0, 'P0', 'Scene: grid e fog', 'Lista métodos de grid/fog e chama os getters.', 'dpi e tipo de grade lidos; setters existem?', async () => {
  const g = await callGetters(OBR.scene.grid);
  const f = await callGetters(OBR.scene.fog);
  return `grid: ${keysOf(OBR.scene.grid)}\n${g.join('\n')}\nfog: ${keysOf(OBR.scene.fog)}\n${f.join('\n')}`;
});
T('H3', G0, 'P1', 'Party', 'Lista jogadores conectados (exclui você).', 'Id, nome e papel de cada um', async () => {
  const p = await OBR.party.getPlayers();
  return `OBR.party: ${keysOf(OBR.party)}\n` + (p.length ? p.map((x) => `${x.role} "${x.name}" id=${x.id.slice(0, 8)} cid=${(x.connectionId || '').slice(0, 8)}`).join('\n') : '(nenhum outro jogador)');
});
T('H4', G0, 'P0', 'Permission / room', 'Lista métodos de room e player, chama getters (permissões).', 'Nomes reais das permissões e como o mestre define', async () => {
  const r = await callGetters(OBR.room);
  const p = await callGetters(OBR.player);
  return `room: ${keysOf(OBR.room)}\n${r.join('\n')}\nplayer: ${keysOf(OBR.player)}\n${p.join('\n')}\nhasPermission=${typeof OBR.player.hasPermission} | getPermissions=${typeof OBR.room.getPermissions}`;
});
T('H5', G0, 'P2', 'Modal, Theme, Viewport, Tool, Context Menu', 'Lista métodos de cada módulo.', 'Registro dos nomes reais', async () => {
  const th = await OBR.theme.getTheme().then((t) => JSON.stringify(t)).catch(errStr);
  return ['modal', 'theme', 'viewport', 'tool', 'contextMenu', 'action', 'popover', 'interaction'].map((k) => `${k}: ${keysOf(OBR[k])}`).join('\n') + `\ntheme=${th}`;
});
T('H6', G0, 'P0', 'Existe API para trocar a cena ativa?', 'Varre todos os módulos do SDK por nomes tipo open/activate/switch/scene.', 'Resposta clara sim/não (leia também issues e Discord)', async () => {
  const re = /open|activate|switch|(set|load|show|change|select)\w*scene/i;
  const hits = [];
  for (const m of Object.keys(OBR)) {
    const mod = OBR[m];
    if (mod && typeof mod === 'object') for (const k of Object.keys(mod)) if (re.test(k)) hits.push(`${m}.${k}`);
  }
  return `Candidatos por nome: ${hits.join(', ') || '(nenhum)'}\nOBR.scene: ${keysOf(OBR.scene)}\nOBR.assets: ${keysOf(OBR.assets)}\nOBR (módulos): ${keysOf(OBR)}\nPreencha o status manualmente após conferir doc/issues/Discord.`;
});
T('H7', G0, 'P1', 'Limites de armazenamento (ajuda do Owlbear)', 'Leitura manual: limite de imagem, cenas e cota.', 'Números anotados', null);

// --- Grupo A
T('A1', GA, 'P0', 'Manifesto com URLs completas', 'Instale manifest.json (URLs absolutas) pelo perfil.', 'Botão aparece e abre o painel (você está vendo isto = PASSOU)', async () => `Painel carregou. SELF_BASE=${cfg.SELF_BASE}. Se não instalou por manifest.json, este teste não vale.`);
T('A2', GA, 'P0', 'Caminhos relativos / barra inicial', 'Instale manifest-rel.json e depois manifest-slash.json em subpasta do Pages.', 'Dizer qual dos três formatos funciona', null);
T('A3', GA, 'P1', 'Atualização da extensão', 'Mude version no manifesto e BUILD em config.js, republique, recarregue a sala.', 'Novo BUILD aparece; anote se precisou reinstalar', async () => {
  const m = await fetch(absUrl(cfg.SELF_BASE, 'manifest.json') + '?nc=' + uid()).then((r) => r.json()).catch((e) => ({ version: errStr(e) }));
  return `BUILD em execução=${cfg.BUILD}\nversion no manifesto publicado=${m.version}`;
});
T('A4', GA, 'P0', 'Popover = site HEXATOMBE', 'Instale manifest-site.json e abra o botão.', 'Site renderiza no iframe com rolagem e toque', null);
T('A5', GA, 'P0', 'Site funcionando no iframe', 'Com A4: ficha, senha, PV, áudio, YouTube, dados.', 'Tudo funciona ou lista do que quebra', null);
T('A6', GA, 'P2', 'Limites de nome/descrição', 'Edite o manifesto com 45/128 caracteres.', 'Sem cortes estranhos', null);

// --- Grupo B
const idReport = async () => {
  const r = await ask('PING', {}, { dest: 'ALL', wait: 2000 });
  const uniq = new Map(r.map((x) => [x.src + x.from.connectionId, x]));
  const rows = [...uniq.values()].map(fmtWho);
  return `room.id(meu)=${OBR.room.id}\neu: ${ME.role} pid=${ME.playerId} cid=${ME.connectionId}\n-- respostas (bg/panel) --\n${rows.join('\n')}`;
};
T('B1', GB, 'P1', 'room.id igual e fixo', 'Rode em GM, jogador e celular; saia e volte.', 'Mesmo valor em todos', idReport);
T('B2', GB, 'P1', 'player.id estável', 'Rode, saia/entre, troque de dispositivo com a mesma conta.', 'Mesmo id por pessoa; distinto entre contas', idReport);
T('B3', GB, 'P1', 'getRole GM/PLAYER', 'Rode nos três participantes.', 'GM no mestre, PLAYER nos outros', idReport);
T('B4', GB, 'P1', 'connectionId único por aba', 'Abra duas abas do mesmo jogador e rode.', 'cids diferentes; mesmo pid', idReport);
let b5 = false;
T('B5', GB, 'P2', 'Papel muda em sessão?', 'Liga um listener de player.onChange; troque o papel do mestre (se possível).', 'Registrar comportamento e evento', async () => {
  if (b5) return 'listener já ativo; veja o log.';
  b5 = true;
  OBR.player.onChange((p) => logLine('B5', 'EVENTO', `role=${p.role} name=${p.name}`));
  return `listener ligado. role atual=${await OBR.player.getRole()}`;
});

// --- Grupo C
T('C1', GC, 'P0', 'Iframe fala com Supabase (REST)', 'fetch na tabela com a chave pública.', 'Dados chegam sem erro de CORS/CSP', async () => {
  needSb();
  const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/${cfg.TABLE}?select=*&limit=3`, { headers: sbHeaders() });
  const txt = await r.text();
  return { status: r.ok ? 'PASSOU' : 'FALHOU', detail: `HTTP ${r.status}\n${txt.slice(0, 600)}` };
});
let rt = null, rtStat = null;
T('C2', GC, 'P0', 'Realtime (websocket) no iframe', '1º clique: conecta e escuta 10 min. Mude PV no site. 2º clique: encerra e resume.', 'Evento <1s, estável por 10 min', async ({ say }) => {
  if (rt) {
    rt.sock.close();
    const s = rtStat; rt = null;
    const dur = Math.round((Date.now() - s.t0) / 1000);
    return { status: s.joined && s.events > 0 && dur >= 600 && !s.closed ? 'PASSOU' : undefined, detail: `duração=${dur}s joined=${s.joined} eventos=${s.events} latências(ms)=${s.lat.join(',')} heartbeats ok=${s.hb} encerrou sozinho=${s.closed}` };
  }
  rtStat = { t0: Date.now(), joined: false, events: 0, hb: 0, lat: [], closed: false };
  const sock = rtConnect((m) => {
    if (m.event === 'phx_reply' && m.topic === 'realtime:hxt-lab') { rtStat.joined = m.payload.status === 'ok'; logLine('C2', 'JOIN', JSON.stringify(m.payload).slice(0, 200)); }
    else if (m.topic === 'phoenix' && m.event === 'phx_reply') rtStat.hb++;
    else if (m.event === 'postgres_changes') {
      rtStat.events++;
      const ts = m.payload && m.payload.data && m.payload.data.commit_timestamp;
      const lat = ts ? Date.now() - Date.parse(ts) : NaN;
      rtStat.lat.push(lat);
      logLine('C2', 'EVENTO', `latência vs commit=${lat}ms ${JSON.stringify(m.payload.data.record || {}).slice(0, 160)}`);
    }
  }, (s) => { logLine('C2', 'WS', s); if (s.startsWith('close') || s === 'error') rtStat.closed = true; });
  rt = { sock };
  return 'conectado. Altere PV no site e clique de novo após 10 min.';
});
T('C3', GC, 'P0', 'supabase-js carrega no iframe', 'Importa o SDK via jsDelivr e faz um select.', 'Cliente criado, sem erro de CSP', async () => {
  needSb();
  const m = await import(cfg.SUPABASE_JS);
  const sb = m.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const { data, error } = await sb.from(cfg.TABLE).select('*').limit(1);
  return { status: error ? 'FALHOU' : 'PASSOU', detail: error ? JSON.stringify(error) : `ok, linhas=${data.length}` };
});
T('C4', GC, 'P0', 'scenes.json do GitHub Pages', 'fetch de _lab/scenes-lab.json e catalog/scenes.json.', 'Lido com CORS ok', async () => {
  const out = [];
  for (const u of [labUrl('scenes-lab.json'), absUrl(cfg.ASSETS_BASE, 'catalog/scenes.json')]) {
    try { const r = await fetch(u); out.push(`${r.status} ${u} (${(await r.text()).length} bytes)`); } catch (e) { out.push(`FALHOU ${u}: ${errStr(e)}`); }
  }
  return { status: out.every((l) => /^200/.test(l)) ? 'PASSOU' : undefined, detail: out.join('\n') };
});
T('C5', GC, 'P1', 'Cache do JSON', '1º clique grava a linha de base; edite o JSON, republique e clique de novo até mudar.', '<1 min ou parâmetro ?v= definido', async () => {
  const txt = await (await fetch(labUrl('scenes-lab.json'))).text();
  const h = txt.length + ':' + [...txt].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
  let base = null;
  try { base = JSON.parse(localStorage.getItem('c5') || 'null'); } catch (e) {}
  if (!base) { try { localStorage.setItem('c5', JSON.stringify({ h, t: Date.now() })); } catch (e) {} return `linha de base gravada (${h}). Edite o JSON e rode de novo.`; }
  const el = Math.round((Date.now() - base.t) / 1000);
  if (h !== base.h) { try { localStorage.removeItem('c5'); } catch (e) {} return `MUDOU após ${el}s desde a linha de base.`; }
  return `ainda igual após ${el}s.`;
});
T('C6', GC, 'P1', 'RLS do Supabase', 'GET e PATCH sem filtro-alvo (não altera linhas) com a chave pública.', 'Documentar o que é permitido hoje', async () => {
  needSb();
  const base = `${cfg.SUPABASE_URL}/rest/v1/${cfg.TABLE}`;
  const g = await fetch(base + '?select=*&limit=1', { headers: sbHeaders() });
  const p = await fetch(`${base}?${cfg.ID_COL}=eq.__hxt_lab_none__`, { method: 'PATCH', headers: { ...sbHeaders(), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ [cfg.ID_COL]: '__hxt_lab_none__' }) });
  return `GET sem login: HTTP ${g.status}\nPATCH (0 linhas): HTTP ${p.status} ${(await p.text()).slice(0, 200)}\nObs: 200/204 no PATCH = escrita permitida; 401/403 = bloqueada.`;
});

// --- Grupo D
const dpiScene = async () => OBR.scene.grid.getDpi().catch(() => 140);
T('D1', GD, 'P0', 'Imagens por host (Pages / raw / github.com/raw)', 'Cria o mesmo mapa a partir de três hosts.', 'Pages e raw aparecem; github.com/raw falha', async () => {
  await ensureScene();
  const hosts = { pages: cfg.ASSETS_BASE, raw: cfg.RAW_BASE, 'github.com/raw': cfg.GITHUB_RAW_BASE };
  const out = []; const items = []; let i = 0;
  for (const [k, b] of Object.entries(hosts)) {
    const u = absUrl(b, '_lab/maps/map-1k.webp');
    let cors = 'ok', info = null;
    try { await fetch(u, { mode: 'cors' }); } catch (e) { cors = 'FALHOU ' + errStr(e); }
    try { info = await probe(u, true); } catch (e) { out.push(`${k}: ${errStr(e)} | fetch cors: ${cors}`); }
    if (info) { out.push(`${k}: carregou ${info.w}x${info.h} em ${info.ms}ms | fetch cors: ${cors}`); items.push(mkItem(u, { w: info.w, h: info.h, layer: 'PROP', x: i * 1200, name: 'D1 ' + k, tag: 'D1' })); }
    i++;
  }
  if (items.length) await OBR.scene.items.addItems(items);
  return `${out.join('\n')}\nConfira visualmente se os itens renderizam no Owlbear (GM e jogador).`;
});
T('D2', GD, 'P0', 'Formatos aceitos', 'Insere webp, png, jpg, gif animado e mp4.', 'Anotar quais renderizam e animam', async () => {
  await ensureScene();
  const files = ['map-2k.webp', 'map-2k.png', 'map-2k.jpg', 'map-2k-anim.gif', 'map-2k.mp4'];
  const out = []; const items = []; let i = 0;
  for (const f of files) {
    const u = labUrl('maps/' + f);
    try { const info = await probe(u, true); out.push(`${f}: ${info.kind} ${info.w}x${info.h} ${info.ms}ms`); items.push(mkItem(u, { w: info.w, h: info.h, layer: 'PROP', x: (i % 3) * 2200, y: Math.floor(i / 3) * 1600, name: 'D2 ' + f, tag: 'D2' })); }
    catch (e) { out.push(`${f}: ${errStr(e)}`); }
    i++;
  }
  try { if (items.length) await OBR.scene.items.addItems(items); } catch (e) { out.push('addItems: ' + errStr(e)); }
  return out.join('\n') + '\nVeja quais aparecem e se o gif/mp4 animam.';
});
T('D3', GD, 'P0', 'Tamanho máximo prático', 'Insere mapas de 1k–8k e 20MB, mede o tempo local e nos outros clientes (sem cache).', 'Definir limite de resolução/peso sem falhas', async ({ say }) => {
  await ensureScene();
  const files = ['map-1k.webp', 'map-2k.webp', 'map-4k.webp', 'map-8k.webp', 'map-huge-20mb.webp'];
  const n = await others();
  const out = [];
  for (const f of files) {
    const u = labUrl('maps/' + f);
    say(`medindo ${f}…`);
    const remote = ask('MEASURE', { url: u }, { wait: 30000, expect: n });
    try {
      const info = await probe(u, true);
      const t0 = performance.now();
      await OBR.scene.items.addItems([mkItem(u, { w: info.w, h: info.h, layer: 'MAP', locked: true, hit: false, name: 'D3 ' + f, tag: 'D3' })]);
      const rem = (await remote).map((r) => `${r.from.name}:${r.ms ?? r.error}ms`).join(' ');
      out.push(`${f} ${info.w}x${info.h}: download local ${info.ms}ms, addItems ${Math.round(performance.now() - t0)}ms | outros: ${rem || '(sem resposta)'}`);
    } catch (e) { out.push(`${f}: FALHOU ${errStr(e)}`); await remote; }
    await clearLab();
  }
  return out.join('\n') + '\nUse a limitação de rede da aba Rede para simular internet ruim e repita.';
});
T('D4', GD, 'P0', 'Calibração da grade', 'Insere map-grid-test.png (células de 140px) com dpi 140.', 'Linhas desenhadas e grade nativa alinham', async () => {
  await ensureScene();
  const u = labUrl('maps/map-grid-test.png');
  const info = await probe(u, true);
  const sd = await dpiScene();
  await OBR.scene.items.addItems([mkItem(u, { w: info.w, h: info.h, dpi: 140, layer: 'MAP', locked: true, hit: false, name: 'D4 grid', tag: 'D4' })]);
  return `imagem ${info.w}x${info.h}; item dpi=140; dpi da cena=${sd}\nAtive a grade nativa e compare as linhas. Se não alinhar, teste dpi=${sd} ou razão ${sd}/140.`;
});
T('D5', GD, 'P1', 'Posição em unidades da cena', 'Insere token no centro da célula (col 3, linha 2).', 'Saber converter célula → posição', async () => {
  await ensureScene();
  const sd = await dpiScene();
  const col = 3, row = 2;
  const x = col * sd + sd / 2, y = row * sd + sd / 2;
  const it = await tokenAt('token-square-300.webp', { dpi: 300, x, y, name: 'D5', tag: 'D5', text: `c${col},l${row}` });
  await OBR.scene.items.addItems([it]);
  return `dpi cena=${sd}; posição=(${x},${y}) para célula (${col},${row}) com origem no canto do mapa em (0,0)?\nVeja em qual célula caiu (a grade pode começar em outro ponto).`;
});
T('D6', GD, 'P1', 'Tamanho informado errado deforma', 'Insere token com width/height errados de propósito.', 'Efeito documentado; ler tamanho real resolve', async () => {
  await ensureScene();
  const u = labUrl('tokens/token-portrait-05.webp');
  const info = await probe(u);
  await OBR.scene.items.addItems([
    mkItem(u, { w: info.w, h: info.h, x: 0, y: 0, name: 'D6 certo', tag: 'D6', text: 'real' }),
    mkItem(u, { w: info.w, h: info.w, x: 300, y: 0, name: 'D6 errado', tag: 'D6', text: 'errado' }),
  ]);
  return `tamanho real ${info.w}x${info.h}; o item "errado" usa ${info.w}x${info.w}. Compare a deformação.`;
});
T('D7', GD, 'P1', 'Camadas e travas', 'Mapa MAP locked+disableHit; token em CHARACTER.', 'Jogador não seleciona/arrasta o mapa; arrasta o token', async () => {
  await ensureScene();
  const mu = labUrl('maps/map-2k.webp');
  const mi = await probe(mu);
  await OBR.scene.items.addItems([
    mkItem(mu, { w: mi.w, h: mi.h, dpi: 140, layer: 'MAP', locked: true, hit: false, name: 'D7 mapa', tag: 'D7' }),
    await tokenAt('token-square-300.webp', { dpi: 300, x: 0, y: 0, name: 'D7 token', tag: 'D7', text: 'arraste' }),
  ]);
  return 'Peça ao jogador para tentar selecionar/arrastar o mapa e o token.';
});
T('D8', GD, 'P1', 'Retratos e transparência como token', 'Retrato 0,5 e 0,8, transparente e opaco em 1, 2 e 3 células.', 'Escolher padrão visual de token', async () => {
  await ensureScene();
  const sd = await dpiScene();
  const files = ['token-portrait-05.webp', 'token-portrait-08.webp', 'token-transparent.webp', 'token-opaque.jpg'];
  const items = [];
  for (let r = 0; r < files.length; r++) for (let c = 0; c < 3; c++) {
    const u = labUrl('tokens/' + files[r]);
    const info = await probe(u);
    const cells = c + 1;
    items.push(mkItem(u, { w: info.w, h: info.h, dpi: info.w / cells, x: c * 450, y: r * 450, name: `D8 ${files[r]} x${cells}`, tag: 'D8', text: `${cells}c` }));
  }
  await OBR.scene.items.addItems(items);
  return 'Inseridos 4 arquivos × 3 escalas (dpi = largura/células). Compare visualmente.';
});
T('D9', GD, 'P2', '20 tokens iguais', 'Insere 20 tokens com a mesma imagem.', 'Sem lentidão perceptível', async () => {
  await ensureScene();
  const items = [];
  for (let i = 0; i < 20; i++) items.push(await tokenAt('token-square-300.webp', { dpi: 300, x: (i % 5) * 200, y: Math.floor(i / 5) * 200, name: 'D9 ' + i, tag: 'D9' }));
  const t0 = performance.now();
  await OBR.scene.items.addItems(items);
  return `addItems de 20 em ${Math.round(performance.now() - t0)}ms. Observe fluidez no GM e no jogador.`;
});

// --- Grupo E
T('E1', GE, 'P1', 'Metadata de item persiste e sincroniza', 'Grava metadata, lê local e nos outros clientes.', 'Mesmo valor nos dois', async () => {
  await ensureScene();
  const it = await tokenAt('token-square-300.webp', { dpi: 300, name: 'E1', tag: 'E1', keyExtra: { sheetId: 'jonas', teste: 123 } });
  await OBR.scene.items.addItems([it]);
  const local = (await OBR.scene.items.getItems([it.id]))[0].metadata[KEY];
  const r = await ask('READ_ITEMS', {}, { expect: await others() });
  return `local: ${JSON.stringify(local)}\n` + r.map((x) => `${x.from.name}: ${JSON.stringify((x.items || []).filter((i) => i.name === 'E1').map((i) => i.meta))}`).join('\n');
});
T('E2', GE, 'P1', 'updateItems muda texto/rótulo', 'Altera image.text.plainText do token E1.', 'Todos veem o rótulo novo', async () => {
  await ensureScene();
  const label = 'PV ' + Math.floor(Math.random() * 20);
  await OBR.scene.items.updateItems((i) => i.metadata[KEY] && i.metadata[KEY].tag === 'E1', (d) => { for (const i of d) i.text.plainText = label; });
  const r = await ask('READ_ITEMS', {}, { expect: await others() });
  return `rótulo="${label}"\n` + r.map((x) => `${x.from.name}: ${(x.items || []).filter((i) => i.name === 'E1').map((i) => i.text)}`).join('\n') + '\n(rode E1 antes)';
});
const swapSetup = async () => {
  await ensureScene();
  let it = (await OBR.scene.items.getItems((i) => i.metadata[KEY] && i.metadata[KEY].tag === 'E3'))[0];
  if (!it) { const n = await tokenAt('jonas-base.webp', { dpi: 140, x: 280, y: 280, name: 'E3', tag: 'E3', text: 'Jonas' }); await OBR.scene.items.addItems([n]); it = n; }
  return it;
};
T('E3', GE, 'P0', 'updateItems troca a arte (image.url)', 'Alterna jonas-base ↔ jonas-machucado no mesmo item.', 'Mesmo item muda de arte nos dois clientes, sem perder posição', async () => {
  const it = await swapSetup();
  const before = (await OBR.scene.items.getItems([it.id]))[0];
  const target = before.image.url.includes('machucado') ? 'jonas-base.webp' : 'jonas-machucado.webp';
  const nu = labUrl('tokens/' + target);
  const t0 = performance.now();
  await OBR.scene.items.updateItems([it.id], (d) => { d[0].image.url = nu; });
  const ms = Math.round(performance.now() - t0);
  const after = (await OBR.scene.items.getItems([it.id]))[0];
  const same = after.id === before.id && after.position.x === before.position.x && after.position.y === before.position.y;
  const r = await ask('READ_ITEMS', {}, { expect: await others() });
  return { status: after.image.url === nu && same ? 'PARCIAL' : 'FALHOU', detail: `url agora=${after.image.url.split('/').pop()} mesmo id/posição=${same} updateItems=${ms}ms\noutros: ${r.map((x) => `${x.from.name}:${(x.items || []).filter((i) => i.name === 'E3').map((i) => i.url)}`).join(' ')}\n(PARCIAL = local ok; confirme visualmente no outro cliente e marque PASSOU)` };
});
T('E4', GE, 'P1', 'Troca de arte sem piscar', 'Compara troca com pré-carga (PRELOAD + cache) e mede chegada nos outros (relógios podem divergir).', '<1s com pré-carga', async () => {
  const it = await swapSetup();
  const urls = ['jonas-base.webp', 'jonas-machucado.webp'].map((f) => labUrl('tokens/' + f));
  const pre = await ask('PRELOAD', { urls }, { expect: await others(), wait: 15000 });
  await Promise.all(urls.map((u) => probe(u)));
  seen.length = 0;
  const cur = (await OBR.scene.items.getItems([it.id]))[0].image.url;
  const nu = cur.includes('machucado') ? urls[0] : urls[1];
  const t0 = Date.now();
  await OBR.scene.items.updateItems([it.id], (d) => { d[0].image.url = nu; });
  await sleep(3000);
  return `pré-carga: ${pre.map((r) => `${r.from.name}:${r.ok}ok/${r.fail}falha ${r.ms}ms`).join(' ') || '(sem outros)'}\nchegada nos outros (≈, depende de relógio): ${seen.map((s) => `${s.t - t0}ms`).join(', ') || '(nenhum evento visto)'}\nObserve se pisca.`;
});
T('E5', GE, 'P0', 'Quem pode mover o quê', 'Cria tokens: próprio, de outro, travado, do GM. O jogador (bg) tenta mover todos.', 'Saber o que o Owlbear impõe e o que precisa de convenção', async ({ say }) => {
  await ensureScene();
  const party = await OBR.party.getPlayers();
  const pl = party.find((p) => p.role === 'PLAYER') || party[0];
  const mk = (tag, x, extra = {}) => tokenAt('token-square-300.webp', { dpi: 300, x, y: 600, name: 'E5 ' + tag, tag, text: tag, keyExtra: extra, ...extra.opts });
  const items = [
    await mk('own', 0, { ownerId: pl && pl.id }),
    await mk('other', 200, { ownerId: 'outra-pessoa' }),
    await tokenAt('token-square-300.webp', { dpi: 300, x: 400, y: 600, name: 'E5 locked', tag: 'locked', text: 'locked', locked: true }),
    await mk('gm', 600, { ownerId: ME.playerId }),
  ];
  await OBR.scene.items.addItems(items);
  const r = await ask('TRY_EDIT', { mode: 'move' }, { expect: party.length, wait: 8000 });
  return `permissões padrão da sala; dono "own"=${pl ? pl.name : '(sem jogador)'}\n` + (r.map((x) => `${x.from.role} ${x.from.name}: ${(x.out || []).map((o) => `${o.item}=${o.ok ? 'MOVEU' : 'NÃO' + (o.err ? '(' + o.err.slice(0, 40) + ')' : '')}`).join(' ')}`).join('\n') || '(sem resposta: o jogador precisa estar na sala com o lab instalado)') + '\nTambém teste arrastar manualmente no jogador.';
});
T('E6', GE, 'P1', 'Jogador altera metadata do GM / apaga item', 'Jogador (bg) tenta mudar metadata e apagar item "victim".', 'Documentar; ver se o GM pode desfazer', async () => {
  await ensureScene();
  const v = await tokenAt('token-square-300.webp', { dpi: 300, x: 800, y: 600, name: 'E6 victim', tag: 'victim', text: 'victim' });
  await OBR.scene.items.addItems([v]);
  const n = await others();
  const m = await ask('TRY_EDIT', { mode: 'meta' }, { expect: n, wait: 6000 });
  const d = await ask('TRY_EDIT', { mode: 'delete' }, { expect: n, wait: 6000 });
  const fmt = (r) => r.map((x) => `${x.from.role} ${x.from.name}: ${(x.out || []).map((o) => `${o.item}=${o.ok}`).join(' ')}`).join('\n');
  return `metadata:\n${fmt(m)}\ndelete victim:\n${fmt(d)}`;
});
T('E7', GE, 'P1', 'Limite de 16kB da room metadata', 'Grava valores crescentes e para no erro.', 'Limite confirmado; código de sessão cabe com folga', async () => {
  const k = NS + '/e7';
  let last = 0, err = null;
  for (const kb of [1, 2, 4, 8, 12, 14, 15, 16, 17, 20]) {
    try { await OBR.room.setMetadata({ [k]: 'x'.repeat(kb * 1000) }); last = kb; } catch (e) { err = `${kb}kB: ${errStr(e)}`; break; }
  }
  await OBR.room.setMetadata({ [k]: 'x' }).catch(() => {});
  return `maior gravação ok=${last}kB ${err ? '| primeira falha ' + err : ''}`;
});
T('E8', GE, 'P1', 'Estado sobrevive a recarregar', '1º clique grava foto; recarregue a sala; 2º clique compara.', 'Itens, metadata e id da cena ativa continuam', async () => {
  const k = NS + '/snap-e8';
  const meta = await OBR.room.getMetadata();
  const cur = await snapshot();
  if (!meta[k]) { await OBR.room.setMetadata({ [k]: cur }); return `foto gravada: ${cur.n} itens, ativa=${cur.active}. Feche e reabra a sala; rode de novo.`; }
  const old = meta[k];
  const same = JSON.stringify(old.ids) === JSON.stringify(cur.ids) && old.active === cur.active;
  await OBR.room.setMetadata({ [k]: undefined }).catch(() => {});
  await OBR.room.setMetadata({ [k]: null }).catch(() => {});
  return { status: same ? 'PASSOU' : 'FALHOU', detail: `antes ${old.n} itens ativa=${old.active} | agora ${cur.n} itens ativa=${cur.active}` };
});

// --- Grupo F
T('F1', GF, 'P1', 'Destinos REMOTE / LOCAL / ALL', 'Envia ECHO com cada destino e lista quem recebeu.', 'Recebe quem deve, no formato esperado', async () => {
  const out = [];
  for (const d of ['REMOTE', 'LOCAL', 'ALL']) {
    const r = await ask('ECHO', { label: d }, { dest: d, wait: 2500 });
    const who = [...new Set(r.map((x) => `${x.from.role}/${x.from.name}/${x.src}`))];
    out.push(`${d}: ${who.join(', ') || '(ninguém respondeu)'}`);
  }
  return out.join('\n') + '\nEsperado: REMOTE = só outros; LOCAL = só eu; ALL = todos.';
});
T('F2', GF, 'P1', 'Limite de 16KB do broadcast', 'Envia 8KB, 15KB e 17KB.', 'Os dois primeiros passam; o último falha de forma tratável', async () => {
  const out = [];
  for (const kb of [8, 15, 17]) {
    try {
      const r = await ask('ECHO', { label: kb + 'kB' }, { pad: 'x'.repeat(kb * 1024), wait: 2500 });
      out.push(`${kb}KB: enviado; ${r.length} resposta(s); bytes vistos=${r[0] ? r[0].bytes : '-'}`);
    } catch (e) { out.push(`${kb}KB: FALHOU ${errStr(e)}`); }
  }
  return out.join('\n');
});
T('F3', GF, 'P0', 'Jogador recebe broadcast com o painel fechado', 'Jogador FECHA o painel; GM roda. Compare com manifest-nobg.json.', 'Respostas "bg" do jogador chegam (background obrigatório)', async () => {
  const r = await ask('PING', {}, { wait: 2500 });
  const rows = r.map(fmtWho);
  const hasBg = r.some((x) => x.src === 'bg' && x.from.role === 'PLAYER');
  const hasPanel = r.some((x) => x.src === 'panel' && x.from.role === 'PLAYER');
  return `${rows.join('\n') || '(sem respostas)'}\njogador via bg=${hasBg} | via painel=${hasPanel}\nSe só "bg" respondeu com o painel fechado ⇒ background_url é obrigatório.`;
});
T('F4', GF, 'P1', 'Latência ida e volta', '10 pings; mediana por cliente.', '<1s em rede comum', async () => {
  const per = new Map();
  for (let i = 0; i < 10; i++) {
    const t0 = Date.now();
    const r = await ask('PING', {}, { wait: 1500, expect: (await others()) * 2 });
    for (const x of r) { const k = `${x.from.role} ${x.from.name} (${x.src})`; (per.get(k) || per.set(k, []).get(k)).push(x.rx - t0); }
  }
  return [...per].map(([k, v]) => `${k}: mediana=${median(v)}ms máx=${Math.max(...v)}ms n=${v.length}`).join('\n') || '(sem respostas)';
});
T('F5', GF, 'P1', 'Quem entra tarde se atualiza', 'Entre na sala depois que o GM ativou cena; rode no atrasado.', 'Vê os itens e o id da cena ativa', async () => {
  const s = await snapshot();
  return `itens do lab vistos=${s.n}; cena ativa na room metadata=${s.active}`;
});

// --- Grupo G
T('G1', GG, 'P0', 'Cena virtual troca sem piscar', 'Ativa A, depois B (adiciona e depois apaga). Mapa 2k + 6 tokens.', 'Troca limpa para GM e jogador; sem sobra de itens', async ({ say }) => {
  const cat = await loadCatalog();
  const out = [];
  for (const sc of cat.scenes.slice(0, 2)) { say('ativando ' + sc.id); out.push(`${sc.id}: ${JSON.stringify(await activate(sc))}`); await sleep(2500); }
  const left = (await ownItems()).length;
  return `${out.join('\n')}\nitens finais=${left} (esperado=${1 + cat.scenes[1].tokens.length})\nObserve piscar de mapa vazio no jogador.`;
});
T('G2', GG, 'P1', 'Tempo de ativação escala', 'Cenas sintéticas com 5, 20 e 50 itens.', 'Tempo total aceitável (meta <3s)', async () => {
  const out = [];
  for (const n of [5, 20, 50]) out.push(`${n} tokens: ${JSON.stringify(await activate(synthScene('s' + n, n)))}`);
  return out.join('\n');
});
T('G3', GG, 'P1', 'Limpar remove só o nosso', 'Cria itens de "outra extensão", limpa e confere.', 'Só itens com nossa chave somem', async () => {
  await ensureScene();
  const f = await tokenAt('token-square-300.webp', { dpi: 300, x: -400, y: 0, name: 'FOREIGN', tag: 'x' });
  f.metadata = { 'com.outra.extensao/x': { a: 1 } };
  await OBR.scene.items.addItems([f]);
  const removed = await clearLab();
  const left = await OBR.scene.items.getItems((i) => i.name === 'FOREIGN');
  await OBR.scene.items.deleteItems(left.map((i) => i.id));
  return { status: left.length === 1 ? 'PASSOU' : 'FALHOU', detail: `removidos=${removed}; item estranho sobreviveu=${left.length === 1}. Teste também com itens manuais.` };
});
T('G4', GG, 'P0', 'Pré-carga aquece o cache do Owlbear', 'PRELOAD nos outros; depois ativa cena A; olhe a aba Rede do jogador.', 'Itens surgem do cache (sem novo download)', async () => {
  const cat = await loadCatalog();
  const sc = cat.scenes[0];
  const urls = [sc.map, ...sc.tokens].map((x) => labUrl(x.url));
  const pre = await ask('PRELOAD', { urls }, { expect: await others(), wait: 30000 });
  const a = await activate(sc);
  return `pré-carga: ${pre.map((r) => `${r.from.name}:${r.ok}/${urls.length} ${r.ms}ms`).join(' ') || '(sem outros)'}\nativação: ${JSON.stringify(a)}\nAgora veja a aba Rede do jogador: as URLs vieram de "memory/disk cache" ou baixaram de novo?`;
});
T('G5', GG, 'P1', 'uploadScenes (abordagem B)', 'Baixa mapa como blob e envia cena ao Atlas (abre seletor).', 'Cena aparece no Atlas; anote cliques, tempo, cota', async () => {
  const u = labUrl('maps/map-2k.webp');
  const blob = await (await fetch(u)).blob();
  const file = new File([await blob.arrayBuffer()], 'map-2k.webp', { type: 'image/webp' });
  const img = buildImageUpload(file).name('HXT Lab mapa').dpi(140).build();
  const sc = buildSceneUpload().name('HXT Lab cena').baseMap(img).build();
  const t0 = performance.now();
  await OBR.assets.uploadScenes([sc], false);
  return `uploadScenes terminou em ${Math.round(performance.now() - t0)}ms. Confira o Atlas.`;
});
T('G6', GG, 'P0', 'Abrir cena enviada automaticamente?', 'Ver H6; após G5, observe se a cena abre sozinha (disableShowScenes=false).', 'Resposta clara: sim ou não', null);
T('G7', GG, 'P1', 'Grade e fog por código', 'Chama setters de grade se existirem.', 'Funciona e sincroniza', async () => {
  const names = Object.keys(OBR.scene.grid).filter((k) => /^set/.test(k));
  const f = Object.keys(OBR.scene.fog).filter((k) => /^set/.test(k));
  if (!names.length && !f.length) return { status: 'FALHOU', detail: `Sem setters. grid: ${keysOf(OBR.scene.grid)} | fog: ${keysOf(OBR.scene.fog)}` };
  const out = [`setters grid: ${names.join(', ')} | fog: ${f.join(', ')}`];
  if (OBR.scene.grid.setType) { const t = await OBR.scene.grid.getType(); try { await OBR.scene.grid.setType(t); out.push(`setType(${t}) ok`); } catch (e) { out.push('setType: ' + errStr(e)); } }
  return out.join('\n') + '\nTeste valores diferentes manualmente e veja se sincroniza.';
});
T('G8', GG, 'P2', 'Transição por item local (fade)', 'Broadcast FADE: todos iniciam um fade local no mesmo instante.', 'Fade sincronizado o bastante', async () => {
  const startAt = Date.now() + 1000;
  const r = await ask('FADE', { ms: 1500, startAt }, { dest: 'ALL', wait: 5000 });
  return r.map((x) => `${x.from.name}: atraso de início ${x.startLagMs ?? x.error}ms`).join('\n') || '(sem resposta)';
});
T('G9', GG, 'P1', 'Cena grande persiste na sala', 'Ativa cena de 50 itens; 1º clique grava; recarregue; 2º clique compara.', 'Estado idêntico', async () => {
  const k = NS + '/snap-g9';
  const meta = await OBR.room.getMetadata();
  if (!meta[k]) { await activate(synthScene('g9', 50)); const s = await snapshot(); await OBR.room.setMetadata({ [k]: s }); return `ativada e gravada (${s.n} itens). Recarregue a sala e rode de novo.`; }
  const cur = await snapshot();
  const same = JSON.stringify(meta[k].ids) === JSON.stringify(cur.ids);
  await OBR.room.setMetadata({ [k]: null }).catch(() => {});
  return { status: same ? 'PASSOU' : 'FALHOU', detail: `antes ${meta[k].n} / agora ${cur.n}; ids iguais=${same}` };
});

// --- Grupo I
const sheet = () => $('#sheet').value.trim();
T('I1', GI, 'P1', 'personagem_id ↔ token', 'Informe o id da ficha no topo; lê a linha e cria token com sheetId.', 'Vínculo correto para os personagens existentes', async () => {
  needSb(); if (!sheet()) throw new Error('preencha o id da ficha no topo');
  const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/${cfg.TABLE}?${cfg.ID_COL}=eq.${encodeURIComponent(sheet())}&select=*`, { headers: sbHeaders() });
  const rows = await r.json();
  if (rows.length) { await ensureScene(); await OBR.scene.items.addItems([await tokenAt('token-square-300.webp', { dpi: 300, name: 'I ' + sheet(), tag: 'I', text: sheet(), keyExtra: { sheetId: sheet() } })]); }
  return `HTTP ${r.status}; linhas=${rows.length}\ncolunas: ${rows[0] ? Object.keys(rows[0]).join(', ') : '-'}`;
});
let i2 = null;
T('I2', GI, 'P1', 'PV do site no rótulo do token', 'Liga Realtime; ao mudar PV no site, atualiza o rótulo do token da ficha (rode I1 antes). 2º clique desliga.', 'Rótulo muda em <2s', async () => {
  if (i2) { i2.close(); i2 = null; return 'desligado.'; }
  await ensureScene();
  i2 = rtConnect((m) => {
    if (m.event !== 'postgres_changes') return;
    const rec = m.payload.data.record || {};
    if (String(rec[cfg.ID_COL]) !== sheet()) return;
    const t0 = Date.now();
    OBR.scene.items.updateItems((i) => i.metadata[KEY] && i.metadata[KEY].sheetId === sheet(), (d) => { for (const i of d) i.text.plainText = `${sheet()} — PV ${rec[cfg.PV_COL]}`; })
      .then(() => logLine('I2', 'ATUALIZOU', `PV=${rec[cfg.PV_COL]} updateItems=${Date.now() - t0}ms latência vs commit=${Date.now() - Date.parse(m.payload.data.commit_timestamp)}ms`));
  }, (s) => logLine('I2', 'WS', s));
  return 'ligado; mude o PV da ficha no site.';
});
T('I3', GI, 'P1', 'PV < metade troca a arte', 'Depende de E3 + coluna PV_MAX. Aguarda confirmação de E3.', 'Troca automática e volta ao curar', null);
T('I4', GI, 'P1', 'Máscara ativa troca a arte', 'Depende de E3 e do esquema da ficha (campo de máscara).', 'Token troca para a arte da máscara', null);
T('I5', GI, 'P1', 'Turno atual destaca token', 'Depende do esquema de sessao.turno.', 'Token destacado', null);
T('I6', GI, 'P1', 'Dados de ameaças viram token', 'Depende do esquema da tabela ameacas (img, pv, machucado).', 'Token com nome e PV certos', null);
T('I7', GI, 'P2', 'Escrever no Supabase a partir do Owlbear', 'Só depois de C6 (RLS).', 'Sincroniza sem conflito de ts', null);
T('I8', GI, 'P1', 'Não duplicar o que o site faz', 'Lista manual de overlap Owlbear × site.', 'Lista de "não fazer"', null);

// --- Grupo J
T('J1', GJ, 'P1', 'Painel cabe no popover', 'Cicla setWidth/setHeight 380×560, 500×700, 320×420.', 'Sem cortes; limites documentados', async () => {
  const out = [];
  for (const [w, h] of [[380, 560], [500, 700], [320, 420], [420, 640]]) { await OBR.action.setWidth(w); await OBR.action.setHeight(h); out.push(`${w}x${h} (janela interna ${innerWidth}x${innerHeight})`); await sleep(1500); }
  return out.join('\n');
});
T('J2', GJ, 'P0', 'Painel no celular', 'Abra pelo botão no iPhone/Android; role e toque na área abaixo.', 'Abre, rola, toques funcionam', async () => {
  const touch = 'ontouchstart' in window;
  const el = document.createElement('div'); el.id = 'touch'; el.textContent = 'toque/arraste aqui';
  ['touchstart', 'touchend', 'click'].forEach((ev) => el.addEventListener(ev, () => logLine('J2', 'EVENTO', ev), { passive: true }));
  $('#logwrap').prepend(el);
  return `touch=${touch} janela=${innerWidth}x${innerHeight} dpr=${devicePixelRatio}\nUA=${navigator.userAgent}\nUma área de toque foi adicionada acima do log.`;
});
T('J3', GJ, 'P2', 'Fontes no iframe', 'Carrega Metal Mania, Bebas Neue e Oswald.', 'Aparecem corretamente', async () => {
  const fam = ['Metal Mania', 'Bebas Neue', 'Oswald'];
  const res = await Promise.allSettled(fam.map((f) => document.fonts.load(`18px "${f}"`)));
  const el = document.createElement('div'); el.className = 'fonts';
  el.innerHTML = fam.map((f) => `<span style="font-family:'${f}'">${f} — HEXATOMBE 12345</span>`).join('');
  $('#logwrap').prepend(el);
  return fam.map((f, i) => `${f}: ${res[i].status === 'fulfilled' && res[i].value.length ? 'carregou' : 'NÃO carregou'}`).join('\n');
});
T('J4', GJ, 'P2', 'Efeitos pesados não travam o Owlbear', 'Liga/desliga um overlay animado com blur; observe o desempenho da cena.', 'Sem queda de desempenho perceptível', async () => {
  const h = $('#heavy'); h.style.display = h.style.display === 'block' ? 'none' : 'block';
  return `overlay ${h.style.display === 'block' ? 'LIGADO' : 'desligado'}; mova o mapa e compare.`;
});

// --- Grupo K
T('K1', GK, 'P1', 'Convive com outras extensões', 'Instale Dice, Initiative Tracker e Dynamic Fog junto.', 'Sem conflito de metadata ou UI', null);
T('K2', GK, 'P1', 'items.onChange com 200 itens', 'Cena com 200 itens; mede chamadas e tempo do onChange.', 'Sem travar', async () => {
  await ensureScene();
  let calls = 0, maxMs = 0;
  const off = OBR.scene.items.onChange((items) => { const t = performance.now(); calls++; items.filter(isOurs).length; maxMs = Math.max(maxMs, performance.now() - t); });
  const items = [];
  for (let i = 0; i < 200; i++) items.push(await tokenAt('token-square-300.webp', { dpi: 300, x: (i % 20) * 160, y: Math.floor(i / 20) * 160, name: 'K2 ' + i, tag: 'K2' }));
  const t0 = performance.now();
  await OBR.scene.items.addItems(items);
  await sleep(1500);
  const el = Math.round(performance.now() - t0);
  off && off();
  await clearLab();
  return `addItems(200)+espera ${el}ms; onChange chamado ${calls}x; handler máx ${maxMs.toFixed(1)}ms. Itens removidos ao final.`;
});
let k3 = null;
T('K3', GK, 'P1', 'Reconexão', '1º clique inicia monitor (ping a cada 5s). Corte a rede do jogador por 30s e volte. 2º clique encerra.', 'Painel retoma Realtime e estado', async () => {
  if (k3) { clearInterval(k3.iv); const s = k3; k3 = null; return `encerrado. pings=${s.n} sem resposta=${s.miss}`; }
  k3 = { n: 0, miss: 0 };
  window.addEventListener('online', () => logLine('K3', 'REDE', 'online'));
  window.addEventListener('offline', () => logLine('K3', 'REDE', 'offline'));
  k3.iv = setInterval(async () => {
    k3.n++;
    const r = await ask('PING', {}, { wait: 2500, expect: 1 }).catch(() => []);
    if (!r.length) { k3.miss++; logLine('K3', 'PING', 'sem resposta'); } else logLine('K3', 'PING', `${r.length} resposta(s)`);
  }, 5000);
  return 'monitor ligado.';
});
T('K4', GK, 'P2', 'Dois GMs / troca de computador', 'Dois clientes GM ativam cenas (G1) quase juntos.', 'Nada quebra; última ativação vence', null);
T('K5', GK, 'P2', 'Falha de imagem tratada', 'Valida URLs antes de ativar; cena com URL inválida não é ativada.', 'Mensagem clara; cena não fica pela metade', async () => {
  const sc = synthScene('k5', 3);
  sc.tokens[1].url = 'tokens/nao-existe.webp';
  const bad = [];
  for (const u of [sc.map, ...sc.tokens].map((x) => labUrl(x.url))) await probe(u, true).catch((e) => bad.push(errStr(e)));
  if (bad.length) return { status: 'PASSOU', detail: `ativação ABORTADA antes de mexer na cena. Falhas:\n${bad.join('\n')}` };
  return { status: 'FALHOU', detail: 'validação não detectou a URL inválida' };
});

// ---------- render ----------
const devStr = () => `${ME.role} | ${navigator.userAgent.slice(0, 80)}`;
const STATUS = ['NÃO TESTADO', 'PASSOU', 'FALHOU', 'PARCIAL'];
function paintCard(t, card) {
  const s = (results[t.id] || {}).status || 'NÃO TESTADO';
  card.className = 't ' + s.replace(' ', '_');
  card.querySelector('select').value = s;
}
function render() {
  const root = $('#tests');
  const groups = [...new Set(TESTS.map((t) => t.grp))];
  groups.forEach((g, gi) => {
    const d = document.createElement('details');
    d.className = 'grp'; if (gi === 0) d.open = true;
    d.innerHTML = `<summary>${g}</summary>`;
    for (const t of TESTS.filter((x) => x.grp === g)) {
      const r = results[t.id] || {};
      const card = document.createElement('div');
      card.innerHTML = `
        <h3><span class="id">${t.id}</span><span class="p ${t.prio}">${t.prio}</span> ${t.title}</h3>
        <div class="how">${t.how}</div><div class="ok">Aprovado quando: ${t.ok}</div>
        <div class="row">${t.fn ? '<button class="run">Rodar</button>' : '<span class="how">(manual)</span>'}
          <select>${STATUS.map((s) => `<option>${s}</option>`).join('')}</select></div>
        <div class="row"><input class="obs" placeholder="observações" value="${(r.obs || '').replace(/"/g, '&quot;')}">
          <input class="dec" placeholder="decisão tomada" value="${(r.dec || '').replace(/"/g, '&quot;')}"></div>
        <div class="res"></div>`;
      const res = card.querySelector('.res');
      if (r.last) res.textContent = r.last;
      const setR = (patch) => { results[t.id] = { ...(results[t.id] || {}), ...patch, date: new Date().toISOString(), dev: devStr() }; save(); paintCard(t, card); };
      card.querySelector('select').onchange = (e) => { setR({ status: e.target.value }); logLine(t.id, e.target.value, 'status definido manualmente'); };
      card.querySelector('.obs').onchange = (e) => setR({ obs: e.target.value });
      card.querySelector('.dec').onchange = (e) => setR({ dec: e.target.value });
      const btn = card.querySelector('.run');
      if (btn) btn.onclick = async () => {
        btn.disabled = true; res.textContent = 'rodando…';
        try {
          const out = await t.fn({ say: (s) => (res.textContent = s) });
          const status = out && typeof out === 'object' ? out.status : undefined;
          const detail = out && typeof out === 'object' ? out.detail : out;
          res.textContent = detail;
          setR({ last: String(detail), ...(status ? { status } : {}) });
          logLine(t.id, status || 'EXECUTADO', detail);
        } catch (e) {
          res.textContent = 'ERRO: ' + errStr(e);
          setR({ last: 'ERRO: ' + errStr(e), status: 'FALHOU' });
          logLine(t.id, 'ERRO', errStr(e) + (e && e.stack ? ' | ' + e.stack.split('\n')[1] : ''));
        }
        btn.disabled = false;
      };
      paintCard(t, card);
      d.appendChild(card);
    }
    root.appendChild(d);
  });
}
render();
logLine('LAB', 'INFO', `iniciado ${cfg.BUILD} como ${ME.role} (${ME.name})`);
