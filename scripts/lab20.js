/* Lab 20 (03/12/2026): o SCALPING de produção (js/scalp.js, o mesmo código do site) rodado vela a vela no histórico MT5 de
   3,5 anos dos 12 ativos. Só velas fechadas; janelas de 600 H1 / 60 D1 / 120 M15 (a EMA200 do H1 converge em 600 velas).
   Spread descontado. Uma posição por ativo. Saída: stop, alvo 2R ou 16 velas M15 (4 h). Treino até 06/2025, teste depois.
   Também conta quantos OLHO / ZONA aparecem por dia (o que o site mostra).
   Uso: node scripts/lab20.js */
'use strict';
const L = require('./lab8.js');
const { V, SPREAD, CUT } = L;
require('../js/scalp.js');
const MA = globalThis.MA;
const ATIVOS = process.env.ATIVOS ? process.env.ATIVOS.split(',') : ['XAUUSD', 'US30', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'USDCAD', 'NAS100', 'GBPJPY', 'CADJPY', 'GBPUSD', 'AUDUSD'];
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
function sim(asset, i, k, e, sl, tp, maxV) {
  const m = V[asset].M15, R = Math.abs(e - sl), cost = SPREAD[asset] / R, end = Math.min(m.length - 1, i + maxV);
  for (let j = i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= sl : c.h >= sl) return { r: -1 - cost, fim: c.t + 900 };
    if (k > 0 ? c.h >= tp : c.l <= tp) return { r: Math.abs(tp - e) / R - cost, fim: c.t + 900 };
  }
  return { r: k * (m[end].c - e) / R - cost, fim: m[end].t + 900 };
}
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const tot = { n: [0, 0], s: [0, 0], g: [0, 0] }, est = { OLHO: 0, ZONA: 0 }, porAtivo = {}, porSem = {};
let t0 = Infinity, t1 = 0;
for (const a of ATIVOS.filter((x) => V[x])) {
  const M = V[a].M15, H = V[a].H1, D = V[a].D1, asset = { name: a, digits: 6 };
  let busy = 0;
  for (let i = 400; i < M.length - 1; i++) {
    const T = M[i].t + 900, h = new Date(M[i].t * 1000).getUTCHours();
    if (h < 7 || h > 20) continue;
    const hi = idx(H, T - 3600), di = idx(D, T - 86400);
    if (hi < 600 || di < 60) continue;
    t0 = Math.min(t0, T); t1 = Math.max(t1, T);
    const r = MA.scalp.detect(asset, { M15: M.slice(i - 119, i + 1), H1: H.slice(hi - 599, hi + 1), D1: D.slice(di - 59, di + 1) }, T);
    if (!r || !r.status) continue;
    if (r.status !== 'ENTRAR') { est[r.status]++; continue; }
    if (T < busy) continue;
    const k = r.dir === 'compra' ? 1 : -1, o = sim(a, i, k, r.entry, r.sl, r.tp, MA.scalp.P.maxVelas);
    busy = o.fim;
    const p = T < CUT ? 0 : 1; tot.n[p]++; tot.s[p] += o.r; if (o.r > 0) tot.g[p]++;
    porAtivo[a] = (porAtivo[a] || 0) + o.r;
    const sem = new Date(T * 1000).getUTCFullYear() + (new Date(T * 1000).getUTCMonth() < 6 ? 'a' : 'b'); porSem[sem] = (porSem[sem] || 0) + o.r;
  }
  console.log(a, 'feito');
}
const Dd = [dias(t0, CUT), dias(CUT, t1)];
for (const p of [0, 1]) console.log(p ? 'TESTE ' : 'TREINO', (tot.n[p] / Dd[p]).toFixed(2) + ' entradas/dia', Math.round(100 * tot.g[p] / (tot.n[p] || 1)) + '% ganharam', fx(tot.s[p] / (tot.n[p] || 1)) + 'R/op', fx(tot.s[p] / Dd[p]) + 'R/dia');
console.log('OLHO por dia (ativo×vela):', (est.OLHO / (Dd[0] + Dd[1])).toFixed(1), '| ZONA:', (est.ZONA / (Dd[0] + Dd[1])).toFixed(1));
console.log('Por ativo (R):', Object.entries(porAtivo).map(([a, r]) => a + ' ' + r.toFixed(1)).join(', '));
console.log('Por semestre (R):', Object.entries(porSem).sort().map(([a, r]) => a + ' ' + r.toFixed(1)).join(', '));
