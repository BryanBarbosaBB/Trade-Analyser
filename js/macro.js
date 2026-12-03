/* Filtros "de fora do gráfico" aprovados no scripts/lab8.js (histórico MT5 3,5 anos; melhoraram treino E teste,
   cada um sozinho e os três juntos: ENTRADA de −0,008R/+0,116R para +0,092R/+0,296R por operação, 6 de 7 semestres melhores).
     A força das moedas: média dos retornos de 24 h (velas H1 fechadas) de cada moeda nos 9 pares de moedas acompanhados.
       Compra de XXXYYY só com XXX mais forte que YYY (e o contrário na venda). Ouro e índices não usam.
     B dólar (DXY): último fechamento diário acima da média de 20 dias = dólar em alta. Operação que compra dólar só com o
       DXY acima da média, que vende dólar só abaixo. Índices não usam.
     J sazonalidade de horário (Breedon & Ranaldo 2013: cada moeda costuma se desvalorizar no horário comercial do país):
       sem compra de EUR/GBP das 07 às 12 UTC e sem compra de dólar das 13 às 17 UTC.
   A e B ("contra o fluxo") também impedem POSSÍVEL ENTRADA (lab11: contra o fluxo perderam −0,09R/op no treino e no teste).
   J é trava "leve": o gatilho que só falhou nela pode virar POSSÍVEL ENTRADA (com o motivo). */
(function (MA) {
  'use strict';
  const FXP = ['GBPJPY', 'CADJPY', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD', 'USDCAD'];
  const sgn = (dir) => (dir === 'compra' ? 1 : -1);
  const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(100 * x).toFixed(2).replace('.', ',') + '%';
  const horaBR = (h) => String((h + 21) % 24).padStart(2, '0') + 'h';

  /* h1: { PAR: velas H1 fechadas em ordem }. Devolve { USD: x, EUR: y, ... } (retorno log médio em `horas`). */
  function strength(h1, horas = 24) {
    const acc = {}, n = {};
    for (const p of FXP) {
      const c = h1[p];
      if (!c || c.length <= horas) continue;
      const a = c[c.length - 1], b = c[c.length - 1 - horas];
      if (!(a.c > 0 && b.c > 0) || a.t - b.t > horas * 3600 * 3.5) continue; // buraco grande (fim de semana já incluso)
      const r = Math.log(a.c / b.c), base = p.slice(0, 3), quote = p.slice(3);
      acc[base] = (acc[base] || 0) + r; n[base] = (n[base] || 0) + 1;
      acc[quote] = (acc[quote] || 0) - r; n[quote] = (n[quote] || 0) + 1;
    }
    const out = {};
    for (const k in acc) out[k] = +(acc[k] / n[k]).toFixed(6);
    return out;
  }

  /* Exposição da operação por moeda: +1 comprada, −1 vendida. */
  function exposure(name, dir) {
    const s = sgn(dir);
    if (name === 'XAUUSD') return { USD: -s };
    if (name === 'NAS100' || name === 'US30' || name === 'BTCUSD') return {};
    return { [name.slice(0, 3)]: s, [name.slice(3, 6)]: -s };
  }

  function forcaBlock(asset, dir, forca) {
    if (!forca || !FXP.includes(asset.name)) return null;
    const b = asset.name.slice(0, 3), q = asset.name.slice(3);
    if (forca[b] == null || forca[q] == null || sgn(dir) * (forca[b] - forca[q]) > 0) return null;
    const forte = forca[b] > forca[q] ? b : q;
    return 'força das moedas em 24 h contra a operação (' + b + ' ' + pct(forca[b]) + ' × ' + q + ' ' + pct(forca[q]) + ': ' + forte + ' mais forte)';
  }

  function dxyBlock(asset, dir, dxy) {
    if (!dxy || dxy.valor == null || dxy.media == null) return null;
    const u = exposure(asset.name, dir).USD;
    if (!u || u * (dxy.valor - dxy.media) > 0) return null;
    return 'dólar (DXY ' + dxy.valor.toFixed(2) + ', média de 20 dias ' + dxy.media.toFixed(2) + ') em ' + (dxy.valor > dxy.media ? 'alta' : 'baixa') +
      ': a operação ' + (u > 0 ? 'compra' : 'vende') + ' dólar contra a tendência dele';
  }

  function horarioBlock(asset, dir, nowSec) {
    if (!nowSec) return null;
    const h = new Date(nowSec * 1000).getUTCHours(), x = exposure(asset.name, dir);
    if (h >= 7 && h < 12 && (x.EUR > 0 || x.GBP > 0))
      return 'manhã de Londres (' + horaBR(7) + '–' + horaBR(12) + ' Brasília): compra de ' + (x.EUR > 0 ? 'EUR' : 'GBP') + ' costuma perder nesse horário';
    if (h >= 13 && h < 17 && x.USD > 0)
      return 'horário de Nova York (' + horaBR(13) + '–' + horaBR(17) + ' Brasília): compra de dólar costuma perder nesse horário';
    return null;
  }

  /* lab15: sinais com a vela fechando das 14:00 às 16:59 UTC (11:00–13:59 de Brasília, abertura de Nova York) perderam
     nos dois períodos (27% de acerto, −0,031R treino / −0,369R teste). Sem eles: treino +0,474R -> +0,602R, teste +0,623R -> +0,923R. */
  function meioDiaBlock(nowSec) {
    if (!nowSec) return null;
    const h = new Date(nowSec * 1000).getUTCHours();
    return h >= 14 && h < 17 ? 'abertura de Nova York (' + horaBR(14) + '–' + horaBR(17) + ' Brasília): sinais nesse horário perderam no histórico (27% de acerto)' : null;
  }

  /* lab12 (aprovados pela regra definida antes de rodar; juntos: treino +0,092R → +0,190R, teste +0,296R → +0,384R, 7/7 semestres).
     Mesmo cálculo do scripts/lab12.js: ATR = média simples do true range; EMA semeada 60 velas antes. */
  const atrSMA = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
  const emaSeed = (c, i, n) => { if (i < n * 3) return null; const k = 2 / (n + 1); let e = c[i - n * 3].c; for (let j = i - n * 3 + 1; j <= i; j++) e = c[j].c * k + e * (1 - k); return e; };
  /* EXT: preço esticado. D1 = velas diárias fechadas (a última é ontem). Corta se ontem fechou a mais de 2,5 ATR(14) além da
     EMA20 do D1, a favor da operação (compra com preço muito acima da média, venda muito abaixo). */
  function extBlock(d1, dir) {
    const i = d1 ? d1.length - 1 : -1, e = emaSeed(d1, i, 20), a = atrSMA(d1, i, 14);
    if (!e || !a) return null;
    const x = sgn(dir) * (d1[i].c - e) / a;
    return x > 2.5 ? 'esticado: o D1 fechou ' + x.toFixed(1).replace('.', ',') + ' ATR ' + (dir === 'compra' ? 'acima' : 'abaixo') + ' da média de 20 dias (limite 2,5); costuma voltar' : null;
  }
  /* STOP: stop menor que o ATR(14) do M15 (velas antes da vela do gatilho) = cabe no ruído normal. */
  function stopBlock(m15, R) {
    const a = m15 ? atrSMA(m15, m15.length - 2, 14) : null;
    return a && R < a ? 'stop curto demais (' + (R / a).toFixed(2).replace('.', ',') + ' do ATR do M15): o ruído normal costuma pegar' : null;
  }

  MA.macro = { FXP, strength, exposure, forcaBlock, dxyBlock, horarioBlock, meioDiaBlock, extBlock, stopBlock };
})(globalThis.MA = globalThis.MA || {});
