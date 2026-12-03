/* Lab 19 (03/12/2026): SCALPING no M5 (pedido do usuário). Tendência de VENDA: o preço sobe até o topo anterior (zona),
   espera a primeira leve reversão e entra VENDENDO a favor da tendência (e o espelho na alta). Diferente do PICO (lab18),
   não exige o movimento forte de 3 ATR: basta chegar na zona.
   Dados: velas M5 do MT5 (.bt-data-mt5/M5, ~15 meses, só os ativos que têm M5) + M15/H1/D1 dos arquivos principais.
   Só velas fechadas antes do sinal. Spread descontado. Uma posição por ativo; cada zona é usada uma vez.
     tendência  k = sinal(EMA50 − EMA200 do H1) e o D1 de ontem do mesmo lado da EMA20 do D1
     zona       topo (baixa) / fundo (alta) de pivô do H1 (3 velas de cada lado) dos últimos 5 dias, confirmado há > 6 h
     armar      uma vela M5 chega a ≤ tol·ATR(H1) da zona (sem passar dela mais que 1·ATR(H1), senão a zona caiu)
     gatilho    T1: primeira vela M5 a favor da tendência fechando além da mínima/máxima da vela M5 anterior
                T2: duas velas M5 seguidas a favor da tendência
                T3: vela M15 de rejeição (como o PICO, sem exigir o movimento forte)
                o gatilho vale por até 2 h depois de armar
     stop       além da ponta (máxima/mínima desde que armou) + 0,2·ATR(M15), mínimo 0,3·ATR(M15)
   Uso: node scripts/lab19.js */
'use strict';
const fs = require('fs');
const D = __dirname + '/../.bt-data-mt5/';
const ATIVOS = fs.readdirSync(D + 'M5').map((f) => f.replace('.json', '')).filter((a) => a !== 'NAS100' || process.env.NAS);
const SPREAD_MIN = { EURUSD: 0.00008, GBPUSD: 0.0001, USDJPY: 0.012, EURJPY: 0.018, GBPJPY: 0.025, US30: 2.5, NAS100: 1.5 };
const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
const atrArr = (c, n) => { const o = new Array(c.length).fill(null); let s = 0; const tr = (i) => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
  for (let i = 1; i < c.length; i++) { s += tr(i); if (i > n) s -= tr(i - n); if (i >= n) o[i] = s / n; } return o; };
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const semFds = (c) => c.filter((x) => { const w = new Date(x.t * 1000).getUTCDay(); return w !== 0 && w !== 6; });

const V = {};
for (const a of ATIVOS) {
  const f = JSON.parse(fs.readFileSync(D + a + '.json'));
  V[a] = { M5: semFds(JSON.parse(fs.readFileSync(D + 'M5/' + a + '.json'))), M15: f.M15, H1: f.H1, D1: f.D1, spread: Math.max(f.spread || 0, SPREAD_MIN[a] || 0) };
}
const T0 = Math.max(...ATIVOS.map((a) => V[a].M5[300].t)), T1 = Math.min(...ATIVOS.map((a) => V[a].M5.at(-1).t));
const CUT = T0 + Math.round((T1 - T0) * 0.6); // treino: primeiros 60%, teste: últimos 40%

function sinais(asset, P) {
  const { M5, M15, H1: H, D1: Dd } = V[asset];
  const e50 = emaArr(H, 50), e200 = emaArr(H, 200), aH = atrArr(H, 14), aM = atrArr(M15, 14), eD = emaArr(Dd, 20);
  const piv = [];
  for (let j = 3; j < H.length - 3; j++) {
    let top = true, bot = true;
    for (let d = 1; d <= 3; d++) { if (H[j].h <= H[j - d].h || H[j].h <= H[j + d].h) top = false; if (H[j].l >= H[j - d].l || H[j].l >= H[j + d].l) bot = false; }
    if (top) piv.push({ t: H[j].t, ok: H[j + 3].t + 3600, p: H[j].h, tipo: 1 });
    if (bot) piv.push({ t: H[j].t, ok: H[j + 3].t + 3600, p: H[j].l, tipo: -1 });
  }
  const usados = new Set(), out = [];
  let arm = null; // { k, nivel, ponta, ate, aH, aM }
  for (let i = 300; i < M5.length - 1; i++) {
    const c = M5[i], T = c.t + 300, hUTC = new Date(c.t * 1000).getUTCHours();
    if (hUTC < P.h0 || hUTC > P.h1) { arm = null; continue; }
    const hi = idx(H, T - 3600), di = idx(Dd, T - 86400), mi = idx(M15, T - 900);
    if (hi < 210 || di < 25 || mi < 20 || !aH[hi] || !aM[mi]) continue;
    const k = e50[hi] > e200[hi] ? 1 : -1;
    if (Math.sign(Dd[di].c - eD[di]) !== k) { arm = null; continue; }
    if (arm && arm.k !== k) arm = null;
    if (arm) {
      // atualiza a ponta; se passou da zona mais que 1 ATR(H1), a zona caiu
      arm.ponta = -k > 0 ? Math.max(arm.ponta, c.h) : Math.min(arm.ponta, c.l);
      if (-k * (arm.ponta - arm.nivel) > arm.aH || T > arm.ate) { arm = null; }
      else {
        const p = M5[i - 1];
        let gat = false;
        if (P.gat === 'T1') gat = k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l);
        else if (P.gat === 'T2') gat = k * (c.c - c.o) > 0 && k * (p.c - p.o) > 0 && k * (c.c - p.c) > 0;
        else if (P.gat === 'T3') { if ((T % 900) === 0) { const m = M15[mi], q = M15[mi - 1]; gat = m.t + 900 === T && k * (m.c - m.o) > 0 && (k > 0 ? m.c > q.h : m.c < q.l); } }
        if (gat && i > arm.i0) {
          const entry = c.c; let R = k * (entry - (arm.ponta - k * 0.2 * aM[mi])); if (R < P.rMin * aM[mi]) R = P.rMin * aM[mi];
          out.push({ asset, t: T, i, k, entry, sl: entry - k * R, R });
          arm = null;
        }
        continue;
      }
    }
    // armar: a vela chega perto de uma zona ainda não usada
    const tol = P.tol * aH[hi];
    for (const q of piv) {
      if (q.tipo !== -k || q.ok > T - 6 * 3600 || q.t < T - 5 * 86400 || usados.has(q.t)) continue;
      const ext = -k > 0 ? c.h : c.l;
      if (-k * (ext - q.p) >= -tol && -k * (ext - q.p) <= aH[hi]) {
        usados.add(q.t); arm = { k, nivel: q.p, ponta: ext, ate: T + 7200, aH: aH[hi], i0: i };
        break;
      }
    }
  }
  return out;
}
function sim(s, alvo, velas) {
  const m = V[s.asset].M5, k = s.k, e = s.entry, R = s.R, tgt = e + k * alvo * R, cost = process.env.SEMCUSTO ? 0 : V[s.asset].spread / R;
  const end = Math.min(m.length - 1, s.i + velas);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= s.sl : c.h >= s.sl) return { r: -1 - cost, fim: c.t + 300 };
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return { r: alvo - cost, fim: c.t + 300 };
  }
  return { r: k * (m[end].c - e) / R - cost, fim: m[end].t + 300 };
}
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const DIAS = [dias(T0, CUT), dias(CUT, T1)];
function roda(P, saidas, rotulo) {
  let todos = []; for (const a of ATIVOS) todos = todos.concat(sinais(a, P));
  todos = todos.filter((s) => s.t >= T0 && s.t <= T1).sort((a, b) => a.t - b.t);
  const res = [];
  for (const [alvo, velas] of saidas) {
    const busy = {}, n = [0, 0], soma = [0, 0], g = [0, 0], porAtivo = {};
    for (const s of todos) { if (busy[s.asset] && s.t < busy[s.asset]) continue; const o = sim(s, alvo, velas); busy[s.asset] = o.fim; const p = s.t < CUT ? 0 : 1; n[p]++; soma[p] += o.r; if (o.r > 0) g[p]++; porAtivo[s.asset] = (porAtivo[s.asset] || 0) + o.r; }
    const x = { rotulo, alvo, velas, n, tr: soma[0] / (n[0] || 1), te: soma[1] / (n[1] || 1), ac: [g[0] / (n[0] || 1), g[1] / (n[1] || 1)], porAtivo, dia: [n[0] / DIAS[0], n[1] / DIAS[1]] };
    res.push(x);
    console.log(rotulo.padEnd(30), ('alvo ' + alvo + 'R').padEnd(10), ('máx ' + velas * 5 + 'min').padEnd(11), '| treino', x.dia[0].toFixed(2) + '/dia', Math.round(100 * x.ac[0]) + '%', fx(x.tr) + 'R/op',
      '| teste', x.dia[1].toFixed(2) + '/dia', Math.round(100 * x.ac[1]) + '%', fx(x.te) + 'R/op');
  }
  return res;
}
if (require.main === module) {
  console.log('Ativos:', ATIVOS.join(', '), '| período', new Date(T0 * 1000).toISOString().slice(0, 10), '->', new Date(T1 * 1000).toISOString().slice(0, 10),
    '| corte', new Date(CUT * 1000).toISOString().slice(0, 10), '| dias úteis', DIAS.join(' + '));
  const SAIDAS = [[1, 12], [1, 24], [1.5, 24], [2, 48], [3, 48]];
  const base = { h0: 7, h1: 20, tol: 0.3, rMin: 0.3, gat: 'T1' };
  const todas = [];
  for (const v of [
    ['T1 vela M5 de reversão', base],
    ['T2 duas velas M5', { ...base, gat: 'T2' }],
    ['T3 vela M15 de rejeição', { ...base, gat: 'T3' }],
    ['T1 zona mais larga (tol 0,6)', { ...base, tol: 0.6 }],
    ['T1 stop mínimo 0,6 ATR M15', { ...base, rMin: 0.6 }],
    ['T1 só 07–16 UTC', { ...base, h1: 15 }],
  ]) todas.push(...roda(v[1], SAIDAS, v[0]));
  const ok = todas.filter((x) => x.tr > 0 && x.te > 0);
  console.log('\nPositivas no treino E no teste:', ok.length ? '' : 'nenhuma');
  for (const x of ok) console.log('  ', x.rotulo, 'alvo', x.alvo + 'R', 'máx', x.velas * 5 + 'min', '| por ativo (R):', Object.entries(x.porAtivo).map(([a, r]) => a + ' ' + r.toFixed(1)).join(', '));
}
module.exports = { sinais, sim, roda, V, ATIVOS };
