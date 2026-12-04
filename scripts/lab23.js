/* Lab 23 (04/12/2026): operar a REAÇÃO à notícia americana das 08:30 de Nova York (NFP, CPI, vendas no varejo, auxílio-desemprego…).
   Pedido do usuário depois do NFP de 04/12 (USD caiu forte e nada avisou, porque a notícia TRAVA a ENTRADA).
   Sem histórico de calendário: o evento é a vela M5 das 08:30 NY (12:30/13:30 UTC) com faixa ≥ K × mediana das 48 M5 anteriores
   no EURUSD (detector de "saiu notícia forte"). Velas M5 do MT5 (~15 meses): EURUSD, GBPUSD, USDJPY, XAUUSD, US30.
   Regra: depois de E velas M5 do anúncio, mede o "dólar" = média do movimento (em ATR M5) desde a abertura das 08:30, com sinal do USD
   em cada par (EURUSD/GBPUSD/XAUUSD sobem = USD caiu). Se ≥ 3 dos 4 pares concordam e o movimento médio ≥ M ATR, entra em cada par
   na direção (a mercado, no fechamento), SL = abertura das 08:30 (volta toda) ou metade do caminho, alvo A R, até 60 min.
   Custo: 3× o spread normal (spread abre na notícia). Treino = primeiros 60% dos eventos, teste = resto.
   Uso: node scripts/lab23.js */
'use strict';
const fs = require('fs');
const D = __dirname + '/../.bt-data-mt5/';
const PARES = { EURUSD: 1, GBPUSD: 1, XAUUSD: 1, USDJPY: -1 }; // +1: par sobe quando o USD cai
const SPREAD = { EURUSD: 0.00012, GBPUSD: 0.00015, XAUUSD: 0.35, USDJPY: 0.015 };
const V = {};
for (const a of Object.keys(PARES)) {
  const m = JSON.parse(fs.readFileSync(D + 'M5/' + a + '.json'));
  V[a] = { m, idx: new Map(m.map((c, i) => [c.t, i])) };
}

// 08:30 em Nova York (horário de verão americano: 2º domingo de março até 1º domingo de novembro)
function nyOffset(t) {
  const d = new Date(t * 1000), y = d.getUTCFullYear();
  const dom = (mes, n) => { const x = new Date(Date.UTC(y, mes, 1)); const w = x.getUTCDay(); return Date.UTC(y, mes, 1 + ((7 - w) % 7) + 7 * (n - 1)) / 1000; };
  const ini = dom(2, 2) + 7 * 3600, fim = dom(10, 1) + 6 * 3600;
  return t >= ini && t < fim ? 4 : 5;
}
const eventos = [];
const E = V.EURUSD.m;
for (let i = 48; i < E.length; i++) {
  const d = new Date(E[i].t * 1000);
  if (d.getUTCDay() < 1 || d.getUTCDay() > 5) continue;
  if (d.getUTCHours() !== 8 + nyOffset(E[i].t) || d.getUTCMinutes() !== 30) continue;
  const fx = E.slice(i - 48, i).map((c) => c.h - c.l).sort((a, b) => a - b), med = fx[24];
  eventos.push({ t: E[i].t, forca: (E[i].h - E[i].l) / med });
}

function roda({ K, Evelas, M, stopMeio, A, maxMin = 60 }) {
  const ops = [];
  for (const ev of eventos) {
    if (ev.forca < K) continue;
    const mv = {};
    let ok = true;
    for (const a in PARES) {
      const { m, idx } = V[a], i = idx.get(ev.t);
      if (i == null || i < 48 || !m[i + Evelas]) { ok = false; break; }
      const fx = m.slice(i - 48, i).map((c) => c.h - c.l).sort((x, y) => x - y), atr = fx[24];
      const c = m[i + Evelas - 1].c, o = m[i].o;
      mv[a] = { i, o, c, atr, usd: -PARES[a] * (c - o) / atr }; // >0 = USD subiu
    }
    if (!ok) continue;
    const vals = Object.values(mv).map((x) => x.usd), media = vals.reduce((s, x) => s + x, 0) / vals.length;
    const dirUsd = Math.sign(media), concordam = vals.filter((x) => Math.sign(x) === dirUsd).length;
    if (concordam < 3 || Math.abs(media) < M) continue;
    for (const a in PARES) {
      const x = mv[a], k = -PARES[a] * dirUsd; // +1 compra o par
      if (Math.sign(x.c - x.o) !== k) continue; // esse par não foi junto
      const custo = (+process.env.CUSTO || 3) * SPREAD[a], entry = x.c + k * custo / 2;
      const sl = stopMeio ? x.o + (x.c - x.o) / 2 : x.o, R = k * (entry - sl);
      if (!(R > 0)) continue;
      const tp = entry + k * A * R, m = V[a].m;
      let r = null;
      for (let j = x.i + Evelas; j < x.i + Evelas + maxMin / 5 && m[j]; j++) {
        const c = m[j];
        if (k > 0 ? c.l <= sl : c.h >= sl) { r = -1; break; }
        if (k > 0 ? c.h >= tp : c.l <= tp) { r = A; break; }
        r = k * (c.c - custo / 2 - entry) / R;
      }
      if (r != null) ops.push({ t: ev.t, a, r });
    }
  }
  return ops;
}

const corte = eventos[Math.floor(eventos.length * 0.6)].t;
const resumo = (ops) => { const n = ops.length, s = ops.reduce((a, o) => a + o.r, 0); return n ? n + ' ops, ' + (s / n >= 0 ? '+' : '') + (s / n).toFixed(3) + 'R/op, total ' + s.toFixed(1) + 'R, acerto ' + Math.round(100 * ops.filter((o) => o.r > 0).length / n) + '%' : '0 ops'; };
console.log('Eventos 08:30 NY:', eventos.length, '| com faixa ≥2× :', eventos.filter((e) => e.forca >= 2).length, '| ≥4× :', eventos.filter((e) => e.forca >= 4).length,
  '| treino até', new Date(corte * 1000).toISOString().slice(0, 10));
const linhas = [];
for (const K of [2, 4]) for (const Evelas of [1, 2, 3]) for (const M of [1, 2]) for (const stopMeio of [false, true]) for (const A of [1, 2]) {
  const ops = roda({ K, Evelas, M, stopMeio, A });
  const tr = ops.filter((o) => o.t < corte), te = ops.filter((o) => o.t >= corte);
  const m = (x) => (x.length ? x.reduce((s, o) => s + o.r, 0) / x.length : 0);
  linhas.push({ nome: `K${K} após ${Evelas * 5}min M${M} stop ${stopMeio ? 'meio' : 'abertura'} alvo ${A}R`, tr: resumo(tr), te: resumo(te), mtr: m(tr), mte: m(te) });
}
linhas.sort((a, b) => b.mtr - a.mtr);
for (const l of linhas) console.log(l.nome.padEnd(42), '| treino', l.tr.padEnd(45), '| teste', l.te);
const pos = linhas.filter((l) => l.mtr > 0 && l.mte > 0).length;
console.log('\nVariantes positivas no treino E no teste:', pos, 'de', linhas.length);
