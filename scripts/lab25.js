/* Lab 25 (07/12/2026): pedido do usuário — "alertar quando chegar numa área próxima aos topos/fundos do H1, até se não estiver na
   tendência; já vi povo usando Fibonacci, use o que for melhor". Velas M15/H1 do MT5 (12 ativos, ~3,5 anos), treino 60% / teste 40%.
   Só das 07:00 às 17:59 de Brasília (10–20 UTC), como a varredura. Spread descontado (ouro no mínimo 0,35).

   Zonas (calculadas só com velas fechadas):
     H1   topo/fundo de pivô do H1 (P velas de cada lado) dos últimos 5 dias, ainda não rompido (o preço não fechou além dele)
     FIB  último movimento do H1 entre dois pivôs (fundo→topo ou topo→fundo) de pelo menos 3 ATR(H1): zona 50–61,8% de retração
   Armar: uma vela M15 chega a ≤ 0,15·ATR(H1) do nível (sem fechar além dele mais que 0,3·ATR(H1)).
   Gatilho (na mesma vela ou nas 4 seguintes): vela M15 de rejeição, que fecha de volta, na direção oposta à chegada
     (no topo: fecha em baixa e abaixo do nível -> VENDER; no fundo: COMPRAR). Entrada no fechamento.
   Stop: além da ponta (máx/mín desde que armou) + 0,1·ATR(H1). Alvo A·R. Saída em até 8 h (32 velas M15).
   Filtro de tendência (EMA50×EMA200 do H1): todos | só a favor | só contra.
   Uso: node scripts/lab25.js */
'use strict';
const fs = require('fs');
const D = __dirname + '/../.bt-data-mt5/';
const ATIVOS = ['XAUUSD', 'US30', 'NAS100', 'EURUSD', 'GBPUSD', 'AUDUSD', 'USDJPY', 'USDCAD', 'EURJPY', 'AUDJPY', 'GBPJPY', 'CADJPY'];
const SPREAD_MIN = { XAUUSD: 0.35, US30: 2.5, NAS100: 1.5, EURUSD: 0.00012, GBPUSD: 0.00015, AUDUSD: 0.00014, USDJPY: 0.015, USDCAD: 0.0002, EURJPY: 0.02, AUDJPY: 0.02, GBPJPY: 0.025, CADJPY: 0.025 };
const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
const atrArr = (c, n) => { const o = new Array(c.length).fill(null); let s = 0; const tr = (i) => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
  for (let i = 1; i < c.length; i++) { s += tr(i); if (i > n) s -= tr(i - n); if (i >= n) o[i] = s / n; } return o; };
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);

const V = {};
for (const a of ATIVOS) {
  const f = JSON.parse(fs.readFileSync(D + a + '.json'));
  const semFds = (c) => c.filter((x) => { const w = new Date(x.t * 1000).getUTCDay(); return w !== 0 && w !== 6; });
  V[a] = { M15: semFds(f.M15), H1: semFds(f.H1), spread: Math.max(f.spread || 0, SPREAD_MIN[a]) };
}
const T0 = Math.max(...ATIVOS.map((a) => V[a].M15[2000].t)), T1 = Math.min(...ATIVOS.map((a) => V[a].M15.at(-1).t)), CUT = T0 + Math.round((T1 - T0) * 0.6);
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const DIAS = [dias(T0, CUT), dias(CUT, T1)];

/* Sinais de um ativo para uma configuração. */
function sinais(a, { tipo, P = 3, tend = 'todos', alvo = 1, tol = 0.15 }) {
  const { M15: M, H1: H } = V[a], e50 = emaArr(H, 50), e200 = emaArr(H, 200), aH = atrArr(H, 14);
  const piv = []; // {p, tipo: +1 topo / -1 fundo, ok: quando foi confirmado}
  for (let j = P; j < H.length - P; j++) {
    let top = true, bot = true;
    for (let d = 1; d <= P; d++) { if (H[j].h <= H[j - d].h || H[j].h <= H[j + d].h) top = false; if (H[j].l >= H[j - d].l || H[j].l >= H[j + d].l) bot = false; }
    if (top) piv.push({ t: H[j].t, ok: H[j + P].t + 3600, p: H[j].h, tipo: 1 });
    if (bot) piv.push({ t: H[j].t, ok: H[j + P].t + 3600, p: H[j].l, tipo: -1 });
  }
  piv.sort((x, y) => x.ok - y.ok);
  const out = [], usados = new Set();
  let livre = 0, pi = 0, ativos = [];
  for (let i = 300; i < M.length - 40; i++) {
    const c = M[i], T = c.t + 900;
    if (T < T0 || T > T1) continue;
    while (pi < piv.length && piv[pi].ok <= T) ativos.push(piv[pi++]);
    ativos = ativos.filter((z) => T - z.t < 5 * 86400);
    const hUTC = new Date(c.t * 1000).getUTCHours();
    if (hUTC < 10 || hUTC > 20 || T < livre) continue;
    const hi = idx(H, T - 3600); if (hi < 210 || !aH[hi]) continue;
    const atr = aH[hi], k = e50[hi] > e200[hi] ? 1 : -1;
    // níveis candidatos
    const niveis = [];
    if (tipo === 'H1') {
      for (const z of ativos) {
        // ainda não rompido: nenhum fechamento H1 além dele depois de confirmado
        let rompido = false;
        for (let q = idx(H, z.ok - 3600) + 1; q <= hi; q++) if (z.tipo > 0 ? H[q].c > z.p : H[q].c < z.p) { rompido = true; break; }
        if (!rompido) niveis.push({ p: z.p, lado: z.tipo, id: a + z.t + z.tipo });
      }
    } else {
      // FIB: último par de pivôs alternados
      const ult = ativos.filter((z) => z.ok <= T).slice(-6);
      for (let q = ult.length - 1; q > 0; q--) {
        const b = ult[q], o = ult.slice(0, q).reverse().find((z) => z.tipo !== b.tipo);
        if (!o) continue;
        const amp = Math.abs(b.p - o.p);
        if (amp < 3 * atr) break;
        // movimento de alta (fundo o -> topo b): retração 50–61,8% é suporte -> compra (lado -1 = fundo)
        const up = b.tipo > 0, f50 = b.p - (up ? 1 : -1) * 0.5 * amp, f62 = b.p - (up ? 1 : -1) * 0.618 * amp;
        niveis.push({ p: (f50 + f62) / 2, banda: Math.abs(f62 - f50) / 2, lado: up ? -1 : 1, id: a + 'F' + b.t + o.t, inval: o.p });
        break;
      }
    }
    for (const z of niveis) {
      if (usados.has(z.id)) continue;
      const lado = z.lado; // +1: nível acima (topo) -> venda; -1: nível abaixo (fundo) -> compra
      const dir = -lado;  // +1 compra
      if (tend === 'favor' && dir !== k) continue;
      if (tend === 'contra' && dir === k) continue;
      const larg = (z.banda || 0) + tol * atr;
      const chegou = lado > 0 ? c.h >= z.p - larg : c.l <= z.p + larg;
      const passou = lado > 0 ? c.c > z.p + (z.banda || 0) + 0.3 * atr : c.c < z.p - (z.banda || 0) - 0.3 * atr;
      if (!chegou) continue;
      usados.add(z.id);
      if (passou) continue;
      // gatilho: vela de rejeição nesta ou nas 4 seguintes
      let ponta = lado > 0 ? c.h : c.l;
      for (let j = i; j <= i + 4; j++) {
        const g = M[j];
        ponta = lado > 0 ? Math.max(ponta, g.h) : Math.min(ponta, g.l);
        if (lado > 0 ? g.c > z.p + (z.banda || 0) + 0.3 * atr : g.c < z.p - (z.banda || 0) - 0.3 * atr) break; // rompeu
        const rejeita = lado > 0 ? g.c < g.o && g.c < z.p : g.c > g.o && g.c > z.p;
        if (!rejeita) continue;
        const e = g.c, sl = ponta + lado * 0.1 * atr, R = Math.abs(e - sl);
        if (!(R > 0)) break;
        const tp = e + dir * alvo * R;
        let r = null, fim = j + 32;
        for (let q = j + 1; q <= j + 32 && q < M.length; q++) {
          const b = M[q];
          if (dir > 0 ? b.l <= sl : b.h >= sl) { r = -1; fim = q; break; }
          if (dir > 0 ? b.h >= tp : b.l <= tp) { r = alvo; fim = q; break; }
        }
        if (r == null) r = dir * (M[Math.min(M.length - 1, j + 32)].c - e) / R;
        out.push({ t: g.t + 900, r: r - (process.env.SEM_SPREAD ? 0 : V[a].spread) / R, R, a, aFavor: dir === k });
        livre = M[fim].t + 900;
        break;
      }
      break;
    }
  }
  return out;
}

function resumo(rot, cfg) {
  const ops = ATIVOS.flatMap((a) => sinais(a, cfg));
  const p = [ops.filter((o) => o.t < CUT), ops.filter((o) => o.t >= CUT)];
  const m = p.map((x) => x.reduce((s, o) => s + o.r, 0) / (x.length || 1));
  console.log(rot.padEnd(40), ...p.map((x, i) => (i ? '| teste ' : '| treino ') + (x.length / DIAS[i]).toFixed(1) + '/dia ' + String(Math.round(100 * x.filter((o) => o.r > 0).length / (x.length || 1))).padStart(2) + '% ' + fx(m[i]) + 'R (soma ' + x.reduce((s, o) => s + o.r, 0).toFixed(0) + ')'));
  return { rot, m, ops };
}

console.log('Período', new Date(T0 * 1000).toISOString().slice(0, 10), '→', new Date(T1 * 1000).toISOString().slice(0, 10), '| teste a partir de', new Date(CUT * 1000).toISOString().slice(0, 10));
const tab = [];
for (const tipo of ['H1', 'FIB']) for (const tend of ['todos', 'favor', 'contra']) for (const alvo of [1, 2, 3]) tab.push(resumo(tipo + ' ' + tend + ' alvo ' + alvo + 'R', { tipo, tend, alvo }));
const boas = tab.filter((x) => x.m[0] > 0 && x.m[1] > 0);
console.log('\nPositivas no treino E no teste:', boas.length, 'de', tab.length, boas.map((x) => x.rot).join(', '));
if (process.env.POR) {
  const x = tab.find((y) => y.rot === process.env.POR), por = {};
  for (const o of x.ops) { const k = o.a + (o.t < CUT ? ' treino' : ' teste'); por[k] = por[k] || [0, 0]; por[k][0]++; por[k][1] += o.r; }
  console.log(Object.entries(por).sort().map(([k, v]) => k + ': ' + v[0] + ' ' + fx(v[1] / v[0])).join('\n'));
}
module.exports = { sinais, V, ATIVOS, CUT };
