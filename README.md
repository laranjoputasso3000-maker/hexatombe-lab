# HXT Lab

Extensão descartável do Owlbear Rodeo para executar o *Plano de Testes (pré-implementação)* do HEXATOMBE Companion.
Cada teste do plano tem um cartão: botão **Rodar** (quando automatizável), seletor de status
(PASSOU / FALHOU / PARCIAL / NÃO TESTADO), campos de observação e decisão, e um log copiável.
Os resultados ficam salvos no navegador e saem em CSV (seção 16) ou JSON.

## Arquivos

| Arquivo | Para quê |
|---|---|
| `manifest.json` | Instalação normal (URLs absolutas) — A1 |
| `manifest-rel.json`, `manifest-slash.json` | Caminhos relativos e com barra inicial — A2 |
| `manifest-site.json` | Popover direto para o site HEXATOMBE — A4/A5 |
| `manifest-nobg.json` | Sem `background_url`, para comparar — F3 |
| `lab.html` / `lab.js` | Painel (popover) com todos os testes |
| `bg.html` / `bg.js` | Background: responde comandos com o painel fechado; vigia troca de arte |
| `common.js` | Funções compartilhadas e comandos remotos (PING, ECHO, MEASURE, PRELOAD, READ_ITEMS, TRY_EDIT, FADE) |
| `config.js` | URLs, Supabase e nomes de colunas |
| `_lab/scenes-lab.json` | Catálogo das cenas A e B (G1/G4) |
| `gen_assets.py` | Gera os mapas e tokens de teste |
| `configure.py` | Troca os placeholders (domínio, usuário do GitHub, Supabase) |

## Passo a passo

1. `python3 configure.py --self https://SEU-DOMINIO --user SEU_USUARIO_GITHUB --site https://SEU_SITE` (ou edite `config.js` e os manifestos).
2. Hospede esta pasta (menos `_lab/` e scripts, se quiser) em dois lugares, como o plano pede para o grupo A:
   na raiz de um domínio **e** em subpasta do GitHub Pages.
3. `pip install pillow && python3 gen_assets.py` → copie `_lab/` (com `scenes-lab.json`) para `hexatombe-assets/_lab/`.
   O `map-2k.mp4` é manual (instruções no topo do script).
4. No Owlbear: perfil → extensões → adicionar pela URL de `manifest.json`.
5. Entre numa sala de teste com cena vazia: GM no Chrome, jogador em outro navegador, e o celular.
   Todos precisam ter o HXT Lab instalado (os testes de broadcast respondem entre clientes).
6. Siga a ordem do plano (seção 14): Rodada 1 (H1–H7, A1, A2, A4) → Rodada 2 (C, D1–D4, F3) → Rodada 3 (E3, E5, G1, G4–G6, J2).

## Notas

- O SDK é carregado de `https://esm.sh/@owlbear-rodeo/sdk@3.1.0` (configurável em `SDK_URL`). Sem build.
- Testes marcados "(manual)" não têm automação possível (instalação, celular, outras extensões).
- Testes com dois cliques (C2, C5, E8, G9, I2, K3) usam o 1º para iniciar/gravar e o 2º para encerrar/comparar.
- "Limpar itens do lab" remove só itens com a chave `com.hexatombe.lab/item`.
- Alguns nomes do SDK não foram confirmados (ex.: `buildSceneUpload`, setters de grade). Falhas por método inexistente aparecem com o erro bruto no log e já respondem H1/H2/H4.
- Testes I3–I8 dependem do esquema das tabelas do site (ver perguntas na mensagem de entrega).
