import { OBR, KEY, CHR, ready, installRemote } from './common.js';

// Página invisível: responde a comandos mesmo com o painel fechado (teste F3)
// e observa troca de arte (E3/E4).
await ready();
installRemote('bg');

const known = new Map();
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  OBR.scene.items.onChange((items) => {
    for (const i of items) {
      if (i.type !== 'IMAGE' || i.metadata[KEY] === undefined) continue;
      const u = i.image.url;
      if (known.has(i.id) && known.get(i.id) !== u) {
        OBR.broadcast
          .sendMessage(
            CHR,
            { cmd: 'SEEN', src: 'bg', itemId: i.id, url: u, t: Date.now() },
            { destination: 'ALL' }
          )
          .catch(() => {});
      }
      known.set(i.id, u);
    }
  });
}

OBR.scene.onReadyChange((r) => {
  if (r) watch();
});
if (await OBR.scene.isReady()) watch();
