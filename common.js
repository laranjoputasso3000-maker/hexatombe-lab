// Núcleo compartilhado entre painel (lab.js) e background (bg.js).
const cfg = window.HXT_CONFIG;
const boot = (s) => { try { window.__boot && window.__boot(s); } catch (e) {} };
let SDK = null;
for (const u of [cfg.SDK_URL, ...(cfg.SDK_FALLBACKS || [])]) {
  try {
    boot('carregando SDK: ' + u);
    SDK = await import(u);
    if (!SDK || !(SDK.default || SDK.OBR)) throw new Error('módulo sem export default (chaves: ' + Object.keys(SDK || {}).join(',') + ')');
    boot('SDK ok: ' + u);
    break;
  } catch (e) {
    boot('FALHOU ' + u + ' → ' + (e && e.message ? e.message : e));
    SDK = null;
  }
}
if (!SDK) throw new Error('Nenhuma URL do SDK carregou. Veja as linhas acima.');

export const OBR = SDK.default || SDK.OBR;
export const { buildImage, buildShape, buildImageUpload, buildSceneUpload } = SDK;
export { cfg };

export const NS = 'com.hexatombe.lab';
export const CH = NS + '/cmd';      // comandos
export const CHR = NS + '/reply';   // respostas
export const KEY = NS + '/item';    // metadata dos itens do laboratório

export const uid = () => Math.random().toString(36).slice(2, 9);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const absUrl = (base, p) => base.replace(/\/$/, '') + '/' + p.replace(/^\//, '');
export const labUrl = (p) => absUrl(cfg.ASSETS_BASE, '_lab/' + p);
export const ready = () =>
  new Promise((res, rej) => {
    boot('aguardando OBR.onReady…');
    const t = setTimeout(() => rej(new Error('OBR.onReady não disparou em 10s (a página está dentro do Owlbear?)')), 10000);
    OBR.onReady(() => { clearTimeout(t); boot('OBR pronto'); res(); });
  });
export const errStr = (e) => (e && (e.name ? e.name + ': ' : '') + (e.message || e)) || String(e);

export function guessMime(u) {
  const ext = u.split('?')[0].split('.').pop().toLowerCase();
  return (
    { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' }[ext] ||
    'image/png'
  );
}

// Carrega imagem (ou vídeo) e devolve tamanho real + tempo. nc=true evita cache.
export function probe(u, nc = false) {
  const url = nc ? u + (u.includes('?') ? '&' : '?') + 'nc=' + uid() : u;
  const isVideo = /\.(mp4|webm)(\?|$)/i.test(u);
  const t0 = performance.now();
  return new Promise((res, rej) => {
    if (isVideo) {
      const v = document.createElement('video');
      v.crossOrigin = 'anonymous';
      v.preload = 'metadata';
      v.onloadedmetadata = () => res({ w: v.videoWidth, h: v.videoHeight, ms: Math.round(performance.now() - t0), kind: 'video' });
      v.onerror = () => rej(new Error('vídeo não carregou: ' + u));
      v.src = url;
    } else {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight, ms: Math.round(performance.now() - t0), kind: 'image' });
      i.onerror = () => rej(new Error('imagem não carregou (404/CORS): ' + u));
      i.src = url;
    }
  });
}

// Monta um item de imagem do laboratório. dpi = pixels da imagem por célula.
export function mkItem(u, o) {
  const { w, h, layer = 'CHARACTER', x = 0, y = 0, name, locked = false, hit = true, text, tag = 'lab', meta = {} } = o;
  const dpi = o.dpi || w;
  const b = buildImage(
    { url: u, width: w, height: h, mime: o.mime || guessMime(u) },
    { dpi, offset: { x: w / 2, y: h / 2 } }
  )
    .layer(layer)
    .position({ x, y })
    .name(name || u.split('?')[0].split('/').pop())
    .locked(locked)
    .disableHit(!hit)
    .metadata({ [KEY]: { tag, ...(o.keyExtra || {}) }, ...meta });
  if (text) b.plainText(text);
  return b.build();
}

export async function ensureScene() {
  if (!(await OBR.scene.isReady())) throw new Error('Nenhuma cena aberta. Abra uma cena na sala.');
}

export const isOurs = (i) => i.metadata && i.metadata[KEY] !== undefined;

export async function ownItems() {
  return OBR.scene.items.getItems(isOurs);
}

export async function clearLab() {
  await ensureScene();
  const items = await ownItems();
  if (items.length) await OBR.scene.items.deleteItems(items.map((i) => i.id));
  return items.length;
}

export async function me() {
  return {
    playerId: OBR.player.id,
    connectionId: await OBR.player.getConnectionId(),
    role: await OBR.player.getRole(),
    name: await OBR.player.getName(),
  };
}

// Foto do estado (E8/G9): itens do laboratório + marcador de cena ativa.
export async function snapshot() {
  const items = await ownItems();
  const meta = await OBR.room.getMetadata();
  return {
    n: items.length,
    ids: items.map((i) => i.id).sort(),
    active: meta[NS + '/active'] ?? null,
  };
}

// Fade local (G8): retângulo preto local que sobe e desce de opacidade.
async function localFade(ms, startAt) {
  const wait = startAt - Date.now();
  if (wait > 0) await sleep(wait);
  const started = Date.now();
  const shape = buildShape()
    .width(200000)
    .height(200000)
    .position({ x: -100000, y: -100000 })
    .shapeType('RECTANGLE')
    .fillColor('#000000')
    .fillOpacity(0)
    .strokeWidth(0)
    .strokeOpacity(0)
    .layer('NOTE')
    .disableHit(true)
    .build();
  await OBR.scene.local.addItems([shape]);
  const steps = 10;
  for (let s = 1; s <= steps; s++) {
    const o = s <= steps / 2 ? s / (steps / 2) : (steps - s) / (steps / 2);
    await OBR.scene.local.updateItems([shape.id], (d) => {
      d[0].style.fillOpacity = o;
    });
    await sleep(ms / steps);
  }
  await OBR.scene.local.deleteItems([shape.id]);
  return started - startAt;
}

// Manipuladores de comandos remotos. src = 'bg' | 'panel'.
// Comandos que alteram a cena só rodam no 'bg' (evita duplicar).
export function installRemote(src) {
  OBR.broadcast.onMessage(CH, async (ev) => {
    const m = ev.data;
    if (!m || !m.cmd) return;
    const who = await me();
    const reply = (data) =>
      OBR.broadcast.sendMessage(
        CHR,
        { id: m.id, cmd: m.cmd, src, from: who, t: Date.now(), ...data },
        { destination: 'ALL' }
      );
    try {
      switch (m.cmd) {
        case 'PING':
          return reply({});
        case 'ECHO':
          return reply({ label: m.args && m.args.label, bytes: JSON.stringify(m).length });
        case 'MEASURE': {
          if (src !== 'bg') return;
          const r = await probe(m.args.url, true);
          return reply({ url: m.args.url, ...r });
        }
        case 'PRELOAD': {
          if (src !== 'bg') return;
          const t0 = performance.now();
          const res = await Promise.allSettled(m.args.urls.map((u) => probe(u, false)));
          return reply({
            ok: res.filter((r) => r.status === 'fulfilled').length,
            fail: res.filter((r) => r.status === 'rejected').length,
            ms: Math.round(performance.now() - t0),
          });
        }
        case 'READ_ITEMS': {
          if (src !== 'bg') return;
          if (!(await OBR.scene.isReady())) return reply({ error: 'cena não pronta' });
          const items = await ownItems();
          return reply({
            items: items.map((i) => ({
              id: i.id.slice(0, 6),
              name: i.name,
              text: i.text && i.text.plainText,
              url: i.type === 'IMAGE' ? i.image.url.split('/').pop() : null,
              x: Math.round(i.position.x),
              y: Math.round(i.position.y),
              meta: i.metadata[KEY],
            })),
          });
        }
        case 'TRY_EDIT': {
          if (src !== 'bg') return;
          if (!(await OBR.scene.isReady())) return reply({ error: 'cena não pronta' });
          const mode = m.args.mode; // move | meta | delete
          const items = await ownItems();
          const out = [];
          for (const it of items) {
            const label = (it.metadata[KEY] && it.metadata[KEY].tag) || it.name;
            try {
              if (mode === 'move') {
                const before = it.position.x;
                await OBR.scene.items.updateItems([it.id], (d) => {
                  d[0].position.x += 5;
                });
                const after = (await OBR.scene.items.getItems([it.id]))[0];
                out.push({ item: label, ok: after && after.position.x !== before });
              } else if (mode === 'meta') {
                await OBR.scene.items.updateItems([it.id], (d) => {
                  d[0].metadata[KEY] = { ...d[0].metadata[KEY], hacked: true };
                });
                const after = (await OBR.scene.items.getItems([it.id]))[0];
                out.push({ item: label, ok: !!(after && after.metadata[KEY] && after.metadata[KEY].hacked) });
              } else if (mode === 'delete') {
                if ((it.metadata[KEY] || {}).tag !== 'victim') continue;
                await OBR.scene.items.deleteItems([it.id]);
                const after = await OBR.scene.items.getItems([it.id]);
                out.push({ item: label, ok: after.length === 0 });
              }
            } catch (e) {
              out.push({ item: label, ok: false, err: errStr(e) });
            }
          }
          return reply({ mode, out });
        }
        case 'FADE': {
          if (src !== 'bg') return;
          if (!(await OBR.scene.isReady())) return reply({ error: 'cena não pronta' });
          const lag = await localFade(m.args.ms || 1000, m.args.startAt);
          return reply({ startLagMs: lag });
        }
      }
    } catch (e) {
      reply({ error: errStr(e) }).catch(() => {});
    }
  });
}
