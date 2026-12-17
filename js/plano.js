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
  const ATIVOS = {
    USD: { name: 'XAUUSD', td: 'XAU/USD', digits: 2, pip: 0.1, min: 80, contrato: 100, usd: true },
    EUR: { name: 'EURUSD', td: 'EUR/USD', yahoo: 'EURUSD=X', digits: 5, pip: 0.0001, min: 7, usd: true },
    GBP: { name: 'GBPUSD', td: 'GBP/USD', yahoo: 'GBPUSD=X', digits: 5, pip: 0.0001, min: 8, usd: true },
    JPY: { name: 'USDJPY', td: 'USD/JPY', yahoo: 'JPY=X', digits: 3, pip: 0.01, min: 8 },
    CAD: { name: 'USDCAD', td: 'USD/CAD', yahoo: 'CAD=X', digits: 5, pip: 0.0001, min: 10 },
    AUD: { name: 'AUDUSD', td: 'AUD/USD', yahoo: 'AUDUSD=X', digits: 5, pip: 0.0001, min: 10, usd: true },
    NZD: { name: 'NZDUSD', td: 'NZD/USD', yahoo: 'NZDUSD=X', digits: 5, pip: 0.0001, min: 9, usd: true },
    CHF: { name: 'USDCHF', td: 'USD/CHF', yahoo: 'CHF=X', digits: 5, pip: 0.0001, min: 9 },
  };
  ATIVOS.CNY = ATIVOS.AUD; // a China mexe mais com o dólar australiano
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

  /* Distâncias em pips. atr em preço (sem ele, fica o mínimo do ativo e medido = false). */
  function plano(ativo, atr, risco = RISCO) {
    const medido = atr > 0;
    const dist = Math.max(ativo.min, medido ? Math.ceil(+(K * atr / ativo.pip).toFixed(4)) : 0);
    const sl = SL_X * dist; // em pips, com 1 casa = 1 ponto do MT5
    return { dist, sl, tp: Math.max(1, Math.round(sl * risco.tp / risco.sl * 10) / 10), medido };
  }

  /* Lote para o SL custar no máximo risco.sl dólares (arredonda para baixo, de 0,01 em 0,01).
     Devolve { lote, sl, tp } com os dólares reais desse lote; null sem preço (pares como USDJPY precisam dele).
     lote 0 = o risco é pequeno demais até para 0,01. Supõe contrato padrão e conta em dólar. */
  function lote(ativo, p, risco, preco) {
    if (!ativo.usd && !(preco > 0)) return null;
    const porPip = (ativo.contrato || 100000) * ativo.pip / (ativo.usd ? 1 : preco);
    const n = Math.floor(risco.sl / (p.sl * porPip) * 100 + 1e-6) / 100;
    return { lote: n, sl: n * p.sl * porPip, tp: n * p.tp * porPip };
  }

  /* Preços das duas ordens. ask = bid quando só há um preço (o da nuvem). */
  function niveis(ativo, p, bid, ask = bid) {
    const f = (x) => x.toFixed(ativo.digits), u = ativo.pip, b = ask + p.dist * u, s = bid - p.dist * u;
    return { buy: { entra: f(b), sl: f(b - p.sl * u), tp: f(b + p.tp * u) }, sell: { entra: f(s), sl: f(s + p.sl * u), tp: f(s - p.tp * u) } };
  }

  const api = { ATIVOS, RISCO, FALA, grupos, plano, niveis, lote };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PLANO = api;
})(this);
