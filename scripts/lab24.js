/* Lab 24 (04/12/2026): o SCALPING M5 de produção (js/scalp.js) com a ENTRADA do jeito que o usuário faz:
   "você alerta, eu espero um pouco movimentar e depois entro, SL fica pouco e consigo um TP bom".
   Sinais: exatamente os do lab22 (avaliados nos horários da varredura, a cada 15 min). Depois do aviso (preço E, stop S, R0 = |E−S|):
     base       entra em E, stop S, alvo 1R, até 12 velas M5 (produção)
     confirma x espera o preço andar x·R0 a favor (até 30 min); entra lá (E'); stop: S original, E (o preço do aviso) ou E' − r·R0;
                alvo em múltiplos do risco novo; até 12 velas M5 depois de entrar
     recuo y    ordem limitada y·R0 melhor que E (até 30 min), stop S, alvo em múltiplos do risco novo
   Velas M5 do MT5 (~15 meses), treino 60% / teste 40%, spread descontado (pesa mais com stop curto). Na vela da entrada só conta
   o stop se ela FECHOU além dele (a ordem dentro da vela é desconhecida); o alvo só a partir da vela seguinte.
   Uso: node scripts/lab24.js */
'use strict';
const { V, ATIVOS } = require('./lab19.js');
require('../js/scalp.js');
const MA = globalThis.MA;
// spread do ouro no MT5 exportado (0,04) é bem menor que o da corretora: usa o do config.js (0,35)
if (V.XAUUSD) V.XAUUSD.spread = Math.max(V.XAUUSD.spread, 0.35);
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const T0 = Math.max(...ATIVOS.map((a) => V[a].M5[300].t)), T1 = Math.min(...ATIVOS.map((a) => V[a].M5.at(-1).t)), CUT = T0 + Math.round((T1 - T0) * 0.6);
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const DIAS = [dias(T0, CUT), dias(CUT, T1)], fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);

// 1) os sinais de produção
const SIN = [];
for (const a of ATIVOS) {
  const M = V[a].M5, H = V[a].H1, D = V[a].D1, asset = { name: a, digits: 8 };
  let ultimo = 0;
  for (let i = 300; i < M.length - 1; i++) {
    const T = M[i].t + 300; if (T % 900 || T < T0 || T > T1) continue;
    const h = new Date(M[i].t * 1000).getUTCHours(); if (h < 7 || h > 20) continue;
    const hi = idx(H, T - 3600); if (hi < 600) continue;
    const di = idx(D, T - 86400);
    const r = MA.scalp.detect(asset, { M5: M.slice(i - 199, i + 1), H1: H.slice(hi - 599, hi + 1), D1: D.slice(Math.max(0, di - 59), di + 1) }, T);
    if (!r || r.status !== 'ENTRAR' || r.gatilhoT === ultimo) continue;
    ultimo = r.gatilhoT;
    SIN.push({ a, i, T, k: r.dir === 'compra' ? 1 : -1, E: r.entry, S: r.sl });
  }
}

// 2) simula uma operação a partir da vela j (entrada e, stop sl, alvo tp), até mv velas
function opera(M, j, k, e, sl, tp, mv, fill) {
  const ult = Math.min(M.length - 1, j + mv);
  for (let q = j; q <= ult; q++) {
    const c = M[q];
    if (q === j && fill) { if (k > 0 ? c.c <= sl : c.c >= sl) return -1; continue; }
    if (k > 0 ? c.l <= sl : c.h >= sl) return -1;
    if (k > 0 ? c.h >= tp : c.l <= tp) return Math.abs(tp - e) / Math.abs(e - sl);
  }
  return k * (M[ult].c - e) / Math.abs(e - sl);
}

const POR = {};
function roda(rot, plano) {
  const n = [0, 0], s = [0, 0], g = [0, 0], perdidos = [0, 0];
  const livre = {};
  for (const x of SIN) {
    if (x.T < (livre[x.a] || 0)) continue;
    const M = V[x.a].M5, R0 = Math.abs(x.E - x.S), p = x.T < CUT ? 0 : 1;
    const o = plano(M, x, R0);
    if (!o) { perdidos[p]++; continue; }
    if (o.risco < (+process.env.MINSP || 0) * V[x.a].spread) continue; // stop mínimo em múltiplos do spread
    livre[x.a] = M[Math.min(M.length - 1, o.fimIdx)].t + 300;
    const r = o.r - (process.env.SEM_SPREAD ? 0 : V[x.a].spread) / o.risco;
    n[p]++; s[p] += r; if (r > 0) g[p]++;
    if (process.env.POR_ATIVO && rot.startsWith(process.env.POR_ATIVO)) { const k = x.a + (p ? ' teste' : ' treino'); POR[k] = POR[k] || [0, 0]; POR[k][0]++; POR[k][1] += r; }
  }
  console.log(rot.padEnd(46), ...[0, 1].map((p) => (p ? '| teste ' : '| treino ') + (n[p] / DIAS[p]).toFixed(1) + '/dia ' + String(Math.round(100 * g[p] / n[p])).padStart(2) + '% ' + fx(s[p] / n[p]) + 'R'
    + ' (soma ' + s[p].toFixed(0) + 'R)'));
  return [s[0] / n[0], s[1] / n[1]];
}

const MV = 12, ESPERA = 6;
const base = (alvo) => (M, x, R0) => ({ r: opera(M, x.i + 1, x.k, x.E, x.S, x.E + x.k * alvo * R0, MV, false), risco: R0, fimIdx: x.i + 1 + MV });
// confirma: espera o preço passar E + k·xR0; stopModo: 'S' | 'E' | número r (risco novo r·R0)
const confirma = (xR, stopModo, alvo) => (M, x, R0) => {
  const alvoPreco = x.E + x.k * xR * R0;
  for (let j = x.i + 1; j <= x.i + ESPERA && j < M.length; j++) {
    const c = M[j];
    if (x.k > 0 ? c.l <= x.S : c.h >= x.S) return null; // bateu o stop antes de confirmar: não entra
    if (x.k > 0 ? c.h >= alvoPreco : c.l <= alvoPreco) {
      const e = alvoPreco, sl = stopModo === 'S' ? x.S : stopModo === 'E' ? x.E : e - x.k * stopModo * R0, risco = Math.abs(e - sl);
      return { r: opera(M, j, x.k, e, sl, e + x.k * alvo * risco, MV, true), risco, fimIdx: j + MV };
    }
  }
  return null;
};
const recuo = (y, alvo) => (M, x, R0) => {
  const lim = x.E - x.k * y * R0;
  for (let j = x.i + 1; j <= x.i + ESPERA && j < M.length; j++) {
    const c = M[j];
    if (x.k > 0 ? c.l <= lim : c.h >= lim) { const risco = Math.abs(lim - x.S); return { r: opera(M, j, x.k, lim, x.S, lim + x.k * alvo * risco, MV, true), risco, fimIdx: j + MV }; }
  }
  return null;
};

console.log('Sinais SCALPING de produção:', SIN.length, 'em', DIAS[0] + DIAS[1], 'dias úteis; treino até', new Date(CUT * 1000).toISOString().slice(0, 10));
const tab = [];
const t = (rot, pl) => tab.push([rot, ...roda(rot, pl)]);
for (const a of [1, 1.5, 2, 3]) t('base: entra no aviso, alvo ' + a + 'R', base(a));
for (const xR of [0.25, 0.5, 1]) for (const sm of ['S', 'E', 0.5, 1]) for (const a of [1, 2, 3]) {
  const st = sm === 'S' ? 'stop original' : sm === 'E' ? 'stop no preço do aviso' : 'stop ' + sm + '·R0';
  t('confirma ' + xR + 'R0, ' + st + ', alvo ' + a + 'R', confirma(xR, sm, a));
}
for (const y of [0.25, 0.5]) for (const a of [1, 2, 3]) t('recuo ' + y + 'R0 (limitada), alvo ' + a + 'R', recuo(y, a));
const boas = tab.filter((x) => x[1] > 0 && x[2] > 0);
console.log('\nPositivas no treino E no teste:', boas.length, 'de', tab.length, boas.map((x) => '\n  ' + x[0] + ' ' + fx(x[1]) + ' / ' + fx(x[2])).join(''));

if (process.env.POR_ATIVO) console.log(Object.entries(POR).sort().map(([k, v]) => k + ': ' + v[0] + ' ops ' + fx(v[1] / v[0]) + 'R').join('\n'));
