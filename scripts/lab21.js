/* Lab 21 (03/12/2026): scalping CURTO de verdade no M5 (pergunta do usuário: "é scalping mesmo? e no 1m/5m com nível mais perto?").
   Em vez do topo do H1 (longe, 1–2 ATR do H1), o nível é um topo (na baixa) / fundo (na alta) de pivô do M5 das últimas
   L horas, a poucos pips do preço. Tendência: EMA50 vs EMA200 do M15 (rápida) ou do H1 (lenta), com o preço do lado certo.
   armar      vela M5 chega a ≤ 0,3·ATR(M5) do topo de pivô do M5 (2 velas de cada lado), sem passar dele mais que 1·ATR(M5)
   gatilho    primeira vela M5 a favor da tendência fechando além da mínima/máxima da anterior, em até 30 min
   stop       além da ponta + 0,2·ATR(M5) (mínimo 0,5·ATR(M5)); alvo 1R / 1,5R / 2R; tempo máximo 30 / 60 min
   Mostra o custo do spread em R (o que pesa no scalping) e o resultado com e sem spread. Treino 60% / teste 40%.
   Sem histórico de M1 aqui; o custo em R no M1 é estimado pelo ATR do M1 ≈ ATR(M5)/√5.
   Uso: node scripts/lab21.js */
'use strict';
const { V, ATIVOS } = require('./lab19.js');
const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
const atrArr = (c, n) => { const o = new Array(c.length).fill(null); let s = 0; const tr = (i) => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
  for (let i = 1; i < c.length; i++) { s += tr(i); if (i > n) s -= tr(i - n); if (i >= n) o[i] = s / n; } return o; };
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const T0 = Math.max(...ATIVOS.map((a) => V[a].M5[300].t)), T1 = Math.min(...ATIVOS.map((a) => V[a].M5.at(-1).t)), CUT = T0 + Math.round((T1 - T0) * 0.6);

function sinais(asset, P) {
  const { M5 } = V[asset], TF = P.tf === 'H1' ? V[asset].H1 : V[asset].M15, dt = P.tf === 'H1' ? 3600 : 900;
  const e50 = emaArr(TF, 50), e200 = emaArr(TF, 200), a5 = atrArr(M5, 14), out = [], usados = new Set();
  let arm = null;
  for (let i = 300; i < M5.length - 1; i++) {
    const c = M5[i], T = c.t + 300, h = new Date(c.t * 1000).getUTCHours();
    if (h < 7 || h > 20 || !a5[i]) { arm = null; continue; }
    const ti = idx(TF, T - dt); if (ti < 210) continue;
    const k = e50[ti] > e200[ti] ? 1 : -1;
    if (Math.sign(TF[ti].c - e50[ti]) !== k && P.lado) { arm = null; continue; }
    if (arm && arm.k !== k) arm = null;
    if (arm) {
      arm.ponta = k < 0 ? Math.max(arm.ponta, c.h) : Math.min(arm.ponta, c.l);
      if (-k * (arm.ponta - arm.nivel) > a5[i] || i - arm.i0 > 6) arm = null;
      else {
        const p = M5[i - 1];
        if (i > arm.i0 && k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l)) {
          let R = k * (c.c - (arm.ponta - k * 0.2 * a5[i])); if (R < 0.5 * a5[i]) R = 0.5 * a5[i];
          out.push({ asset, t: T, i, k, entry: c.c, sl: c.c - k * R, R }); arm = null;
        }
        continue;
      }
    }
    // pivôs do M5 (2 velas de cada lado) das últimas L horas, já confirmados
    for (let j = i - 3; j >= i - P.L * 12 && j >= 2; j--) {
      if (usados.has(asset + j)) continue;
      const v = k < 0 ? M5[j].h : M5[j].l;
      let piv = true; for (let d = 1; d <= 2; d++) if (k < 0 ? v <= M5[j - d].h || v <= M5[j + d].h : v >= M5[j - d].l || v >= M5[j + d].l) piv = false;
      if (!piv) continue;
      // o preço entre o pivô e agora não pode já ter voltado a ele (nível virgem)
      let virgem = true; for (let q = j + 3; q < i; q++) if (-k * ((k < 0 ? M5[q].h : M5[q].l) - v) >= -0.3 * a5[i]) { virgem = false; break; }
      if (!virgem) continue;
      const ext = k < 0 ? c.h : c.l;
      if (-k * (ext - v) >= -0.3 * a5[i] && -k * (ext - v) <= a5[i]) { usados.add(asset + j); arm = { k, nivel: v, ponta: ext, i0: i }; break; }
    }
  }
  return out;
}
function sim(s, alvo, velas, comCusto) {
  const m = V[s.asset].M5, k = s.k, e = s.entry, R = s.R, tgt = e + k * alvo * R, cost = comCusto ? V[s.asset].spread / R : 0;
  const end = Math.min(m.length - 1, s.i + velas);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= s.sl : c.h >= s.sl) return { r: -1 - cost, fim: c.t + 300 };
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return { r: alvo - cost, fim: c.t + 300 };
  }
  return { r: k * (m[end].c - e) / R - cost, fim: m[end].t + 300 };
}
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const DIAS = [dias(T0, CUT), dias(CUT, T1)];
console.log('Ativos:', ATIVOS.join(', '), '| dias úteis', DIAS.join(' + '));
for (const [rot, P] of [['tendência M15, níveis M5 de 2 h', { tf: 'M15', L: 2, lado: 1 }], ['tendência M15, níveis M5 de 4 h', { tf: 'M15', L: 4, lado: 1 }], ['tendência H1, níveis M5 de 4 h', { tf: 'H1', L: 4, lado: 1 }]]) {
  let todos = []; for (const a of ATIVOS) todos = todos.concat(sinais(a, P));
  todos = todos.filter((s) => s.t >= T0 && s.t <= T1).sort((a, b) => a.t - b.t);
  const custoR = todos.reduce((a, s) => a + V[s.asset].spread / s.R, 0) / todos.length;
  console.log('\n' + rot + ' | custo médio do spread: ' + custoR.toFixed(2) + 'R por operação (no M1 seria ~' + (custoR * Math.sqrt(5)).toFixed(2) + 'R)');
  for (const [alvo, velas] of [[1, 6], [1, 12], [1.5, 12], [2, 12]]) {
    const linha = [];
    for (const comCusto of [false, true]) {
      const busy = {}, n = [0, 0], s = [0, 0], g = [0, 0];
      for (const x of todos) { if (busy[x.asset] && x.t < busy[x.asset]) continue; const o = sim(x, alvo, velas, comCusto); busy[x.asset] = o.fim; const p = x.t < CUT ? 0 : 1; n[p]++; s[p] += o.r; if (o.r > 0) g[p]++; }
      linha.push((comCusto ? 'COM spread' : 'sem spread') + ' treino ' + Math.round(100 * g[0] / n[0]) + '% ' + fx(s[0] / n[0]) + 'R teste ' + Math.round(100 * g[1] / n[1]) + '% ' + fx(s[1] / n[1]) + 'R' + (comCusto ? ' (' + ((n[0] + n[1]) / (DIAS[0] + DIAS[1])).toFixed(1) + '/dia)' : ''));
    }
    console.log(('  alvo ' + alvo + 'R, máx ' + velas * 5 + ' min').padEnd(24), '|', linha.join(' | '));
  }
}
