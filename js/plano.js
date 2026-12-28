/* Notícias fortes -> em qual ativo operar e a que distância pôr o BUY STOP e o SELL STOP.
   Usado pela nuvem (scripts/avisos.js) e pelo site (js/app.js): os dois mostram o mesmo número.
   Evento: { t (epoch s), moeda, imp: 'H'|'M'|'L', titulo, prev (esperado), ant (anterior) }.
   Distância = 2,5 × ATR (mediana da faixa das velas M5 das 4 h antes), nunca menos que o mínimo do ativo (~5 spreads normais,
   porque o spread abre na hora). Stop = 1,5 × a distância (escolha do usuário em 16/12/2026). Testes: scripts/lab26.js e lab27.js.
   Risco em US$ ({ sl, tp }, padrão em risco.json): o lote faz o SL custar `sl`, e o TP fica na distância que rende `tp`. */
(function (root) {
  'use strict';
  // contrato: unidades em 1 lote (padrão 100.000; ouro 100 onças); usd: o par já é cotado em dólar
  // pip: tamanho em preço; min: distância mínima em pips; 1 pip = 10 pontos do MT5 em todos eles
  // sn: spread normal em pips (suposição; o site usa o que o MT5 mostra se for maior). O da notícia = sn × TOP (notícia que mais abre spread) ou × MED
  const ATIVOS = {
    USD: { name: 'XAUUSD', td: 'XAU/USD', digits: 2, pip: 0.1, min: 80, sn: 4, contrato: 100, usd: true },
    EUR: { name: 'EURUSD', td: 'EUR/USD', yahoo: 'EURUSD=X', digits: 5, pip: 0.0001, min: 7, sn: 1, usd: true },
    GBP: { name: 'GBPUSD', td: 'GBP/USD', yahoo: 'GBPUSD=X', digits: 5, pip: 0.0001, min: 8, sn: 1.5, usd: true },
    JPY: { name: 'USDJPY', td: 'USD/JPY', yahoo: 'JPY=X', digits: 3, pip: 0.01, min: 8, sn: 1.5 },
    CAD: { name: 'USDCAD', td: 'USD/CAD', yahoo: 'CAD=X', digits: 5, pip: 0.0001, min: 10, sn: 2 },
    AUD: { name: 'AUDUSD', td: 'AUD/USD', yahoo: 'AUDUSD=X', digits: 5, pip: 0.0001, min: 10, sn: 1.5, usd: true },
    NZD: { name: 'NZDUSD', td: 'NZD/USD', yahoo: 'NZDUSD=X', digits: 5, pip: 0.0001, min: 9, sn: 2, usd: true },
    CHF: { name: 'USDCHF', td: 'USD/CHF', yahoo: 'CHF=X', digits: 5, pip: 0.0001, min: 9, sn: 2 },
  };
  ATIVOS.CNY = ATIVOS.AUD; // a China mexe mais com o dólar australiano
  const TOP = 8, MED = 4, FOLGA = 0.75; // spread na notícia = normal × TOP/MED; distância >= FOLGA × esse spread
  const FORTE = /Non-Farm|Employment Change|CPI|Rate Decision|Policy Rate|Federal Funds|Interest Rate|Official Cash Rate|Monetary Policy|FOMC|GDP/i;
  const K = 2.5, SL_X = 1.5, RISCO = { sl: 100, tp: 150 };
  const FALA = /Press Conference|Speaks|Speech|Testifies|Testimony/i;

  /* Notícias fortes juntas por horário + moeda. fala = só discurso (sem número na hora). incerto = sai sem hora exata (Japão). */
  function grupos(eventos) {
    const g = new Map();
    for (const e of eventos || []) {
      const ativo = ATIVOS[e.moeda];
      if (e.imp !== 'H' || !ativo) continue;
      const k = e.t + '|' + e.moeda;
      if (!g.has(k)) g.set(k, { k, t: e.t, moeda: e.moeda, ativo, itens: [] });
      g.get(k).itens.push(e);
    }
    return [...g.values()].map((x) => ({ ...x, fala: x.itens.every((e) => FALA.test(e.titulo)),
      incerto: x.moeda === 'JPY' && x.itens.some((e) => /BOJ Policy Rate|Monetary Policy Statement/i.test(e.titulo)) })).sort((a, b) => a.t - b.t);
  }

  /* Spread (pips) que a notícia pode abrir: o normal (o maior entre o padrão do ativo e o que o MT5 mostra agora) × 8 nas
     notícias que mais abrem (emprego, inflação, juros, PIB) ou × 4 nas outras. itens = eventos do grupo. */
  function spreadNoticia(ativo, itens, normal) {
    const forte = (itens || []).some((e) => FORTE.test(e.titulo || ''));
    return Math.max(ativo.sn || 0, normal > 0 ? normal : 0) * (forte ? TOP : MED);
  }

  /* O que o histórico de 3,5 anos (scripts/lab29.js, M15, 2023-2026) mostrou para esta notícia. { ok, texto }.
     Risco de US$ 50 por notícia, TP = 2 × SL, spread normal; o "pior" e o "melhor" são as duas leituras da vela M15. */
  function historico(g) {
    const t = ((g && g.itens) || []).map((e) => e.titulo || '').join(' ');
    if (/Non-Farm/i.test(t) && g.moeda === 'USD') return { ok: true, texto: 'Histórico (38 payrolls): EURUSD, GBPUSD e USDJPY ganharam em média US$ 0 a 13 (pior leitura) ou US$ 17 a 23 (melhor) por notícia; com spread 4× normal cai para -US$ 10 a +US$ 11. Ouro: sem vantagem (-3 a 0). Considere operar no EURUSD.' };
    if (/FOMC|Federal Funds/i.test(t)) return { ok: false, texto: 'Histórico (25 a 27 casos): sem vantagem, média negativa em todos os ativos. Use risco mínimo ou pule.' };
    if (g && g.moeda === 'CAD') return { ok: false, texto: 'Histórico (38 casos, dia do emprego): média -US$ 4 a 0 com spread normal e -US$ 24 a -16 com spread 4×. Sem vantagem.' };
    return { ok: null, texto: 'Esta notícia nunca foi testada no histórico.' };
  }

  /* Distâncias em pips. atr em preço (sem ele, fica o mínimo do ativo e medido = false). */
  function plano(ativo, atr, risco = RISCO, sp = (ativo.sn || 0) * MED) {
    const medido = atr > 0;
    // dist nunca abaixo de 0,75 × o spread de notícia: com spread >= 2 x dist as DUAS ordens abrem sozinhas, sem o preço andar
    const dist = Math.max(ativo.min, Math.ceil(FOLGA * sp), medido ? Math.ceil(+(K * atr / ativo.pip).toFixed(4)) : 0);
    const sl = SL_X * dist; // em pips, com 1 casa = 1 ponto do MT5
    return { dist, sl, tp: Math.max(1, Math.round(sl * risco.tp / risco.sl * 10) / 10), medido };
  }

  /* Lote para o SL custar no máximo risco.sl dólares (arredonda para baixo, de 0,01 em 0,01).
     Devolve { lote, sl, tp, pior } com os dólares reais desse lote (pior = SL + 1 spread de notícia); null sem preço (pares como USDJPY precisam dele).
     lote 0 = o risco é pequeno demais até para 0,01. Supõe contrato padrão e conta em dólar. */
  function lote(ativo, p, risco, preco, sp = (ativo.sn || 0) * MED) {
    if (!ativo.usd && !(preco > 0)) return null;
    const porPip = (ativo.contrato || 100000) * ativo.pip / (ativo.usd ? 1 : preco);
    // pior caso: o SL sai pior que o preço (spread aberto + escorregão) -> o lote conta o SL mais 1 spread de notícia
    const n = Math.floor(risco.sl / ((p.sl + sp) * porPip) * 100 + 1e-6) / 100;
    return { lote: n, sl: n * p.sl * porPip, tp: n * p.tp * porPip, pior: n * (p.sl + sp) * porPip };
  }

  /* Preços das duas ordens. ask = bid quando só há um preço (o da nuvem). */
  function niveis(ativo, p, bid, ask = bid) {
    const f = (x) => x.toFixed(ativo.digits), u = ativo.pip, b = ask + p.dist * u, s = bid - p.dist * u;
    return { buy: { entra: f(b), sl: f(b - p.sl * u), tp: f(b + p.tp * u) }, sell: { entra: f(s), sl: f(s + p.sl * u), tp: f(s - p.tp * u) } };
  }

  const api = { ATIVOS, RISCO, FALA, grupos, plano, niveis, lote, spreadNoticia, historico };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PLANO = api;
})(this);
