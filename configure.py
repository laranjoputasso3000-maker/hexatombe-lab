#!/usr/bin/env python3
"""Troca os placeholders em config.js e nos manifestos.
Uso: python3 configure.py --self https://hxt.exemplo.com \
       --user MEUUSUARIO --site https://meu-site.exemplo \
       [--repo hexatombe-assets] [--supa-url https://x.supabase.co --supa-key ANON]
"""
import argparse, glob, re

a = argparse.ArgumentParser()
a.add_argument("--self", dest="self_base", required=True, help="URL base onde o lab será hospedado, sem barra final")
a.add_argument("--user", required=True, help="usuário do GitHub")
a.add_argument("--repo", default="hexatombe-assets")
a.add_argument("--site", default="https://SEU_SITE_HEXATOMBE")
a.add_argument("--supa-url", default="")
a.add_argument("--supa-key", default="")
o = a.parse_args()

self_base = o.self_base.rstrip("/")
host = re.sub(r"^https?://", "", self_base)
for f in glob.glob("manifest*.json") + ["config.js"]:
    s = open(f, encoding="utf-8").read()
    s = s.replace("https://SEU-DOMINIO", self_base).replace("SEU-DOMINIO", host)
    s = s.replace("SEU_USUARIO", o.user).replace("hexatombe-assets", o.repo)
    s = s.replace("https://SEU_SITE_HEXATOMBE", o.site.rstrip("/"))
    if f == "config.js":
        s = s.replace("SUPABASE_URL: ''", f"SUPABASE_URL: '{o.supa_url}'").replace("SUPABASE_ANON_KEY: ''", f"SUPABASE_ANON_KEY: '{o.supa_key}'")
    open(f, "w", encoding="utf-8").write(s)
    print("ok", f)
