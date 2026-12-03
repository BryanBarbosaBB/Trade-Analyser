/* Lab 22 (03/12/2026): o SCALPING M5 de produção (js/scalp.js, o mesmo código do site) como a nuvem o usaria: avaliado só nos
   horários da varredura (a cada 15 min), entrando no preço do momento. Velas M5 do MT5 (7 ativos, ~15 meses). Spread descontado.
   Variantes da "mistura" com o H1: base (tendência do H1), +D1, nível do M5 perto de topo/fundo do H1 (conf 0,5 e 1 ATR do H1).
   Uso: node scripts/lab22.js */
'use strict';
const { V, ATIVOS } = require('./lab19.js');
require('../js/scalp.js');
const MA = globalThis.MA;
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const T0 = Math.max(...ATIVOS.map((a) => V[a].M5[300].t)), T1 = Math.min(...ATIVOS.map((a) => V[a].M5.at(-1).t)), CUT = T0 + Math.round((T1 - T0) * 0.6);
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const DIAS = [dias(T0, CUT), dias(CUT, T1)], fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
function roda(rot, opt) {
  const res = { n: [0, 0], s: [0, 0], g: [0, 0], s0: [0, 0] }, porAtivo = {};
  for (const a of ATIVOS) {
    const M = V[a].M5, H = V[a].H1, D = V[a].D1, asset = { name: a, digits: 8 };
    let busy = 0;
    for (let i = 300; i < M.length - 1; i++) {
      const T = M[i].t + 300; if (T % 900 || T < T0 || T > T1 || T < busy) continue;
      const h = new Date(M[i].t * 1000).getUTCHours(); if (h < 7 || h > 20) continue;
      const hi = idx(H, T - 3600); if (hi < 600) continue;
      const di = idx(D, T - 86400);
      const r = MA.scalp.detect(asset, { M5: M.slice(i - 199, i + 1), H1: H.slice(hi - 599, hi + 1), D1: D.slice(Math.max(0, di - 59), di + 1) }, T, opt);
      if (!r || r.status !== 'ENTRAR') continue;
      const k = r.dir === 'compra' ? 1 : -1, R = Math.abs(r.entry - r.sl), cost = V[a].spread / R, mv = (opt && opt.maxVelas) || MA.scalp.P.maxVelas;
      let o = null; const end = Math.min(M.length - 1, i + mv);
      for (let j = i + 1; j <= end && !o; j++) { const c = M[j];
        if (k > 0 ? c.l <= r.sl : c.h >= r.sl) o = { r: -1, fim: c.t + 300 };
        else if (k > 0 ? c.h >= r.tp : c.l <= r.tp) o = { r: Math.abs(r.tp - r.entry) / R, fim: c.t + 300 }; }
      if (!o) o = { r: k * (M[end].c - r.entry) / R, fim: M[end].t + 300 };
      busy = o.fim;
      const p = T < CUT ? 0 : 1; res.n[p]++; res.s0[p] += o.r; res.s[p] += o.r - cost; if (o.r - cost > 0) res.g[p]++;
      porAtivo[a] = (porAtivo[a] || 0) + o.r - cost;
    }
  }
  console.log(rot.padEnd(34), '| treino', (res.n[0] / DIAS[0]).toFixed(1) + '/dia', Math.round(100 * res.g[0] / res.n[0]) + '%', fx(res.s[0] / res.n[0]) + 'R (sem spread ' + fx(res.s0[0] / res.n[0]) + ')',
    '| teste', (res.n[1] / DIAS[1]).toFixed(1) + '/dia', Math.round(100 * res.g[1] / res.n[1]) + '%', fx(res.s[1] / res.n[1]) + 'R (sem spread ' + fx(res.s0[1] / res.n[1]) + ')');
  console.log('   por ativo (R):', Object.entries(porAtivo).map(([x, r]) => x + ' ' + r.toFixed(0)).join(', '));
}
const v = process.argv[2] || 'todas';
const VARS = [['base: tendência H1, alvo 1R, 1 h', {}], ['+ D1 a favor', { d1: 1 }], ['nível M5 perto de topo H1 (1 ATR)', { conf: 1 }], ['nível M5 perto de topo H1 (0,5 ATR)', { conf: 0.5 }],
  ['base, alvo 1,5R, 1 h', { alvo: 1.5 }], ['base, alvo 2R, 2 h', { alvo: 2, maxVelas: 24 }]];
for (const [rot, opt] of VARS) if (v === 'todas' || rot.startsWith(v)) roda(rot, opt);
