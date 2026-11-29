// HXT Lab — configuração. Rode `python3 configure.py` ou edite à mão.
window.HXT_CONFIG = {
  BUILD: 'lab-0.1.0',

  // Onde ESTA extensão está hospedada (sem barra final). Ex.: https://hxt.exemplo.com
  SELF_BASE: 'https://laranjoputasso3000-maker.github.io/hexatombe-lab',

  // Repositório de assets (GitHub Pages / raw / github.com/raw)
  ASSETS_BASE: 'https://laranjoputasso3000-maker.github.io/hexatombe-assets',
  RAW_BASE: 'https://raw.githubusercontent.com/laranjoputasso3000-maker/hexatombe-assets/main',
  GITHUB_RAW_BASE: 'https://github.com/laranjoputasso3000-maker/hexatombe-assets/raw/main',

  // Site HEXATOMBE (usado só em manifest-site.json)
  SITE_URL: 'https://hexatombes.laranjoputasso3000.workers.dev',

  // Supabase (somente chave PÚBLICA/anon)
  SUPABASE_URL: 'https://vtkmryboutjnqdorhqyl.supabase.co',        // ex.: https://xxxx.supabase.co
  SUPABASE_ANON_KEY: 'sb_publishable_SDK0czzxIYz8f4nClJ9DrA__qqK9SBT',
  SUPABASE_JS: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',

  // Esquema da tabela (ajuste aos nomes reais)
  TABLE: 'ficha_estado',
  ID_COL: 'personagem_id',
  PV_COL: 'pv_atual',
  PV_MAX_COL: 'pv_max',
  MASK_COL: 'mascara',

  // SDK do Owlbear (versão fixa)
  SDK_URL: 'https://esm.sh/@owlbear-rodeo/sdk@3.1.0',
  // tentadas em ordem se a primeira falhar
  SDK_FALLBACKS: [
    'https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm',
    'https://esm.sh/@owlbear-rodeo/sdk@3.0.0',
    'https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.0.0/+esm',
  ],
};
