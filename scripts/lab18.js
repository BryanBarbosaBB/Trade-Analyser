/* Lab 18 (03/12/2026): setup "pico contra a tendência até os topos/fundos anteriores" (pedido do usuário, trade no XAUUSD):
   tendência de BAIXA, o preço sobe forte, chega na região dos últimos topos e vira -> VENDA a favor da tendência (e o espelho na alta).
   Só velas fechadas antes do sinal. Spread descontado. Uma posição por ativo. Treino até 06/2025, teste depois.
   DETECÇÃO na vela M15 i (fechada):
     tendência  k = sinal(EMA50 − EMA200 do H1) e o fechamento do D1 de ontem do mesmo lado da EMA20 do D1
     pico       nas últimas N velas M15 o preço andou ≥ X·ATR(M15) CONTRA a tendência (mínima -> máxima na baixa)
     nível      a ponta do pico chegou a ≤ 0,3·ATR(H1) de um topo (baixa) / fundo (alta) de pivô do H1 dos últimos 5 dias,
                formado há mais de 6 h, sem passar dele mais que 1·ATR(H1)
     gatilho    a vela i fecha a favor da tendência e além da mínima/máxima da vela anterior (rejeição), com a ponta nas últimas 3 velas
     stop       além da ponta do pico + 0,2·ATR(M15) (mínimo 0,5·ATR(M15))
   SAÍDAS: alvo 1R/1,5R/2R/3R/5R, tempo máximo 2 h/4 h/8 h/24 h.
   Uso: node scripts/lab18.js */
'use strict';
const L = require('./lab8.js');
const { V, SPREAD, CUT } = L;
const ATIVOS = process.env.ATIVOS ? process.env.ATIVOS.split(',') : ['XAUUSD', 'US30', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'USDCAD', 'NAS100', 'GBPJPY', 'CADJPY', 'GBPUSD', 'AUDUSD'];
const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
const atrArr = (c, n) => { const o = new Array(c.length).fill(null); let s = 0; const tr = (i) => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
  for (let i = 1; i < c.length; i++) { s += tr(i); if (i > n) s -= tr(i - n); if (i >= n) o[i] = s / n; } return o; };
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };

function sinais(asset, P) {
  const M = V[asset].M15, H = V[asset].H1, D = V[asset].D1;
  const e50 = emaArr(H, 50), e200 = emaArr(H, 200), aH = atrArr(H, 14), aM = atrArr(M, 14), eD = emaArr(D, 20);
  // pivôs do H1 (3 velas de cada lado): topo e fundo, com o instante em que ficam confirmados
  const piv = [];
  for (let j = 3; j < H.length - 3; j++) {
    let top = true, bot = true;
    for (let d = 1; d <= 3; d++) { if (H[j].h <= H[j - d].h || H[j].h <= H[j + d].h) top = false; if (H[j].l >= H[j - d].l || H[j].l >= H[j + d].l) bot = false; }
    if (top) piv.push({ t: H[j].t, ok: H[j + 3].t + 3600, p: H[j].h, tipo: 1 });
    if (bot) piv.push({ t: H[j].t, ok: H[j + 3].t + 3600, p: H[j].l, tipo: -1 });
  }
  const out = [];
  for (let i = 300; i < M.length - 1; i++) {
    const T = M[i].t + 900, hUTC = new Date(M[i].t * 1000).getUTCHours();
    if (hUTC < P.h0 || hUTC > P.h1) continue;
    const hi = idx(H, T - 3600); if (hi < 210 || !aH[hi] || !aM[i]) continue;
    const di = idx(D, T - 86400); if (di < 25) continue;
    const k = e50[hi] > e200[hi] ? 1 : -1;
    if (P.d1 && Math.sign(D[di].c - eD[di]) !== k) continue;
    // pico contra a tendência nas últimas N velas
    let ponta = -k > 0 ? -Infinity : Infinity, ip = -1, origem = -k > 0 ? Infinity : -Infinity;
    for (let j = i - P.N + 1; j <= i; j++) {
      if (-k > 0) { if (M[j].h > ponta) { ponta = M[j].h; ip = j; } } else if (M[j].l < ponta) { ponta = M[j].l; ip = j; }
    }
    for (let j = i - P.N + 1; j <= ip; j++) origem = -k > 0 ? Math.min(origem, M[j].l) : Math.max(origem, M[j].h);
    if (i - ip > 2) continue; // a ponta tem de ser recente
    if (Math.abs(ponta - origem) < P.X * aM[i]) continue;
    // nível: topo (baixa) / fundo (alta) de pivô do H1 dos últimos 5 dias, confirmado há mais de 6 h
    const tol = 0.3 * aH[hi];
    const nivel = piv.some((q) => q.tipo === -k && q.ok <= T - 6 * 3600 && q.t >= T - 5 * 86400 &&
      (-k > 0 ? ponta >= q.p - tol && ponta <= q.p + aH[hi] : ponta <= q.p + tol && ponta >= q.p - aH[hi]));
    if (P.nivel && !nivel) continue;
    // gatilho: vela de rejeição a favor da tendência
    const c = M[i], p = M[i - 1];
    if (!(k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l))) continue;
    const entry = c.c, stop = ponta - k * 0.2 * aM[i];
    let R = k * (entry - stop); if (R < 0.5 * aM[i]) R = 0.5 * aM[i];
    out.push({ asset, t: T, i, k, entry, sl: entry - k * R, R });
  }
  return out;
}
function sim(s, alvo, tempo) {
  const m = V[s.asset].M15, k = s.k, e = s.entry, R = s.R, tgt = e + k * alvo * R, cost = SPREAD[s.asset] / R;
  const end = Math.min(m.length - 1, s.i + tempo);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= s.sl : c.h >= s.sl) return { r: -1 - cost, fim: c.t + 900 };
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return { r: alvo - cost, fim: c.t + 900 };
  }
  return { r: k * (m[end].c - e) / R - cost, fim: m[end].t + 900 };
}
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
function roda(P, saidas, rotulo) {
  let todos = []; for (const a of ATIVOS) todos = todos.concat(sinais(a, P));
  todos.sort((a, b) => a.t - b.t);
  const T0 = todos.length ? todos[0].t : 0, T1 = todos.length ? todos[todos.length - 1].t : 0, D = [dias(T0, CUT), dias(CUT, T1)];
  const res = [];
  for (const [alvo, tempo] of saidas) {
    const busy = {}, n = [0, 0], soma = [0, 0], g = [0, 0], porAtivo = {};
    for (const s of todos) { if (busy[s.asset] && s.t < busy[s.asset]) continue; const o = sim(s, alvo, tempo); busy[s.asset] = o.fim; const p = s.t < CUT ? 0 : 1; n[p]++; soma[p] += o.r; if (o.r > 0) g[p]++; porAtivo[s.asset] = (porAtivo[s.asset] || 0) + o.r; }
    const x = { rotulo, alvo, tempo, n, D, tr: soma[0] / (n[0] || 1), te: soma[1] / (n[1] || 1), ac: [g[0] / (n[0] || 1), g[1] / (n[1] || 1)], porAtivo };
    res.push(x);
    console.log(rotulo.padEnd(34), ('alvo ' + alvo + 'R').padEnd(9), ('máx ' + tempo / 4 + 'h').padEnd(8), '| treino', (n[0] / D[0]).toFixed(2) + '/dia', Math.round(100 * x.ac[0]) + '%', fx(x.tr) + 'R/op', fx(soma[0] / D[0]) + 'R/dia',
      '| teste', (n[1] / D[1]).toFixed(2) + '/dia', Math.round(100 * x.ac[1]) + '%', fx(x.te) + 'R/op', fx(soma[1] / D[1]) + 'R/dia');
  }
  return res;
}
if (require.main === module) {
  const SAIDAS = [[1, 8], [1.5, 8], [2, 16], [3, 32], [5, 96]];
  const base = { h0: 7, h1: 20, N: 8, X: 2, nivel: 1, d1: 1 };
  const todas = [];
  for (const v of [
    ['base (pico ≥2 ATR em 2 h, nível, D1)', base],
    ['pico ≥3 ATR', { ...base, X: 3 }],
    ['pico ≥1,5 ATR', { ...base, X: 1.5 }],
    ['janela 4 h (N=16)', { ...base, N: 16 }],
    ['sem exigir nível', { ...base, nivel: 0 }],
    ['sem D1', { ...base, d1: 0 }],
    ['24 h por dia', { ...base, h0: 0, h1: 23 }],
  ]) todas.push(...roda(v[1], SAIDAS, v[0]));
  const ok = todas.filter((x) => x.tr > 0 && x.te > 0);
  console.log('\nPositivas no treino E no teste:', ok.length ? '' : 'nenhuma');
  for (const x of ok) console.log('  ', x.rotulo, 'alvo', x.alvo + 'R', 'máx', x.tempo / 4 + 'h', '| por ativo (R):', Object.entries(x.porAtivo).map(([a, r]) => a + ' ' + r.toFixed(1)).join(', '));
}
module.exports = { sinais, sim, roda };
