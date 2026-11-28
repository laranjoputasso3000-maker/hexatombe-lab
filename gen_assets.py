#!/usr/bin/env python3
"""Gera os assets de teste da pasta _lab/ (seção 2 do plano).
Uso:  pip install pillow  &&  python3 gen_assets.py [pasta_saida]
Cria _lab/maps e _lab/tokens. O mp4 NÃO é gerado (use qualquer vídeo curto
renomeado para map-2k.mp4, ou ffmpeg: ffmpeg -loop 1 -i map-2k.png -t 3 -pix_fmt yuv420p map-2k.mp4).
O map-huge-20mb.webp usa ruído para ficar pesado; o tamanho final é impresso.
"""
import os, random, sys
from PIL import Image, ImageDraw

out = sys.argv[1] if len(sys.argv) > 1 else "_lab"
maps, toks = os.path.join(out, "maps"), os.path.join(out, "tokens")
os.makedirs(maps, exist_ok=True); os.makedirs(toks, exist_ok=True)

def mb(p): return f"{os.path.getsize(p)/1e6:.1f}MB"

def base_map(w, h, cell):
    im = Image.new("RGB", (w, h), (28, 24, 30))
    d = ImageDraw.Draw(im)
    for x in range(0, w, cell): d.line([(x, 0), (x, h)], fill=(80, 60, 70), width=2)
    for y in range(0, h, cell): d.line([(0, y), (w, y)], fill=(80, 60, 70), width=2)
    d.rectangle([w*0.1, h*0.1, w*0.9, h*0.9], outline=(190, 40, 40), width=8)
    d.text((w*0.12, h*0.12), f"HXT LAB {w}x{h}", fill=(230, 230, 230))
    return im

# mapas por resolução (células de 140px na 2k)
for name, (w, h) in {"1k": (1024, 724), "2k": (2048, 1448), "4k": (4096, 2896), "8k": (8192, 5792)}.items():
    im = base_map(w, h, int(140 * w / 2048))
    p = os.path.join(maps, f"map-{name}.webp"); im.save(p, "WEBP", quality=85); print(p, mb(p))

im2k = base_map(2048, 1448, 140)
im2k.save(os.path.join(maps, "map-2k.png"))
im2k.save(os.path.join(maps, "map-2k.jpg"), quality=88)
frames = []
for i in range(6):
    f = im2k.copy(); ImageDraw.Draw(f).ellipse([200 + i*250, 600, 320 + i*250, 720], fill=(220, 60, 60)); frames.append(f.convert("P", palette=Image.ADAPTIVE))
frames[0].save(os.path.join(maps, "map-2k-anim.gif"), save_all=True, append_images=frames[1:], duration=300, loop=0)

# grade de calibração: 20x14 células de 140px = 2800x1960, linhas bem visíveis
g = Image.new("RGB", (2800, 1960), (20, 20, 20)); d = ImageDraw.Draw(g)
for x in range(0, 2801, 140): d.line([(x, 0), (x, 1960)], fill=(255, 255, 255), width=3)
for y in range(0, 1961, 140): d.line([(0, y), (2800, y)], fill=(255, 255, 255), width=3)
d.line([(0, 0), (2800, 1960)], fill=(255, 0, 0), width=4)
g.save(os.path.join(maps, "map-grid-test.png"))

# mapa pesado (~20MB) com ruído
random.seed(1)
big = Image.frombytes("RGB", (5000, 3500), os.urandom(5000 * 3500 * 3))
p = os.path.join(maps, "map-huge-20mb.webp"); big.save(p, "WEBP", quality=96); print(p, mb(p), "(ajuste o quality/tamanho para chegar perto de 20MB)")

# tokens
def token(w, h, color, text, alpha=True, name=None, ext="webp"):
    im = Image.new("RGBA" if alpha else "RGB", (w, h), (0, 0, 0, 0) if alpha else (40, 40, 40))
    d = ImageDraw.Draw(im)
    d.ellipse([8, 8, w-8, h-8] if alpha else [0, 0, w, h], fill=color)
    d.text((w/2-20, h/2), text, fill=(255, 255, 255))
    p = os.path.join(toks, name)
    if ext == "jpg": im.convert("RGB").save(p, quality=90)
    else: im.save(p, "WEBP", quality=90)
    print(p, mb(p))

token(300, 300, (200, 60, 60, 255), "SQ", name="token-square-300.webp")
token(300, 600, (60, 120, 200, 255), "0.5", name="token-portrait-05.webp")
token(320, 400, (60, 180, 120, 255), "0.8", name="token-portrait-08.webp")
token(300, 300, (220, 180, 40, 160), "TR", name="token-transparent.webp")
token(300, 300, (150, 80, 200, 255), "OP", alpha=False, name="token-opaque.jpg", ext="jpg")
token(300, 300, (60, 200, 60, 255), "JONAS", name="jonas-base.webp")
token(300, 300, (200, 30, 30, 255), "FERIDO", name="jonas-machucado.webp")
print("pronto. Copie _lab/ (e scenes-lab.json) para hexatombe-assets/_lab/")
