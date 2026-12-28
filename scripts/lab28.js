/* Lab 28 (28/12/2026): auditoria do plano de notícia (js/plano.js) contra o histórico M5 do MT5, com spread aberto e escorregão.
   Eventos: FOMC Minutes (14:00 NY, só XAUUSD) e payroll (1ª sexta, 08:30 NY; XAU/EUR/GBP/JPY).
   Para cada evento: ordens armadas no preço da vela do evento (bid; ask = bid + spread normal), janela de 30 min, saída a mercado no fim.
   Spread da notícia S = k × spread normal nas 2 primeiras velas M5, depois volta ao normal. Escorregão do SL = metade de S.
   Pessimista: vela que toca SL e TP = SL; vela que toca as duas entradas = as duas abrem.
   ANTIGO = plano sem spread de notícia (distância pelo mínimo/ATR, lote só pelo SL); NOVO = plano.js atual.
   P&L em dólares calculado do movimento do PREÇO (contrato × movimento), sem usar os pips do plano: confere o lote.
   Uso: node scripts/lab28.js [risco_sl=50] */
'use strict';
const fs = require('fs'), P = require('../js/plano.js');
const D = __dirname + '/../.bt-data-mt5/M5/';
const SL_USD = +process.argv[2] || 50, R = { sl: SL_USD, tp: SL_USD * (+process.env.TPX || 2) };
const A = { XAUUSD: 'USD', EURUSD: 'EUR', GBPUSD: 'GBP', USDJPY: 'JPY' };
const SN = { XAUUSD: 4, EURUSD: 1, GBPUSD: 1.5, USDJPY: 1.5 };
const ny = (t) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', weekday: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const MINUTES = ['2025-07-09', '2025-08-20', '2025-10-08', '2025-11-19', '2026-02-18', '2026-04-08', '2026-05-20', '2026-07-08', '2026-08-19', '2026-10-07'];

function eventos(m, nome) {
  const E = [];
  for (let i = 60; i < m.length - 8; i++) {
    if (m[i].t % 1800 !== 0) continue;
    const l = ny(m[i].t); l.hour = +l.hour; l.minute = +l.minute;
    const iso = l.year + '-' + String(l.month).padStart(2, '0') + '-' + String(l.day).padStart(2, '0');
    if (l.hour === 8 && l.minute === 30 && l.weekday === 'Fri' && +l.day <= 7) E.push({ i, tipo: 'payroll', titulo: 'Non-Farm Employment Change', iso });
    if (nome === 'XAUUSD' && l.hour === 14 && l.minute === 0 && MINUTES.includes(iso)) E.push({ i, tipo: 'FOMC Minutes', titulo: 'FOMC Meeting Minutes', iso });
  }
  return E;
}

/* dólares por lote para um movimento de preço mov (na moeda de cotação), sem passar pelos pips do plano */
const usd = (nome, mov, preco) => (nome === 'XAUUSD' ? 100 : 100000) * mov / (nome === 'USDJPY' ? preco : 1);

function simula(nome, m, ev, k, antigo, usuario, slipF) {
  const a = P.ATIVOS[A[nome]], u = a.pip, o = m[ev.i].o, atr = process.env.ATR0 ? 0.01 : med(m.slice(ev.i - 48, ev.i).map((c) => c.h - c.l));
  const spN = SN[nome] * u, S = k * spN;
  const sp = antigo ? 0 : P.spreadNoticia(a, [{ titulo: ev.titulo }], 0);
  const p = P.plano(a, atr, R, sp), lo = P.lote(a, p, R, o, sp), n = P.niveis(a, p, o, o + spN);
  if (!lo.lote) return null;
  const L = lo.lote, buy = { e: +n.buy.entra, sl: +n.buy.sl, tp: +n.buy.tp }, sell = { e: +n.sell.entra, sl: +n.sell.sl, tp: +n.sell.tp };
  const slip = slipF * S; let pb = null, ps = null, pnl = 0, abriuB = -1, abriuS = -1, piorPos = 0;
  const fecha = (pos, preco) => { const v = L * usd(nome, pos.lado * (preco - pos.fill), preco); pnl += v; piorPos = Math.min(piorPos, v); pos.fim = true; };
  for (let j = ev.i; j < ev.i + 6; j++) {
    const c = m[j], spr = j < ev.i + 2 ? S : spN;
    // entradas (ordem pode ser cancelada pelo usuário se a outra abriu numa vela anterior)
    if (!pb && abriuB < 0 && !(usuario && abriuS >= 0 && abriuS < j) && c.h + spr >= buy.e) { pb = { lado: 1, fill: buy.e + slip }; abriuB = j; }
    if (!ps && abriuS < 0 && !(usuario && abriuB >= 0 && abriuB < j) && c.l <= sell.e) { ps = { lado: -1, fill: sell.e - slip }; abriuS = j; }
    for (const [pos, x] of [[pb, buy], [ps, sell]]) {
      if (!pos || pos.fim) continue;
      if (pos.lado > 0) { if (c.l <= x.sl) fecha(pos, x.sl - slip); else if (c.h >= x.tp) fecha(pos, x.tp); }
      else { if (c.h + spr >= x.sl) fecha(pos, x.sl + slip); else if (c.l + spr <= x.tp) fecha(pos, x.tp); }
    }
  }
  const fim = m[ev.i + 5];
  if (pb && !pb.fim) fecha(pb, fim.c); if (ps && !ps.fim) fecha(ps, fim.c + spN);
  return { pnl, fill: !!(pb || ps), dois: !!(pb && ps), piorPos, lote: L, dist: p.dist, alvo: lo.pior };
}

const linha = (x) => x.n + ' ev | abriu ' + x.f + ' | 2 lados ' + x.d + ' | média ' + (x.s / x.n).toFixed(1) + ' | pior evento ' + x.pe.toFixed(0) + ' | pior posição ' + x.pp.toFixed(0) + ' | posição > risco ' + x.ex;
for (const nome of (process.env.SO ? [process.env.SO] : Object.keys(A))) {
  const m = JSON.parse(fs.readFileSync(D + nome + '.json')), E = eventos(m, nome);
  for (const tipo of [...new Set(E.map((e) => e.tipo))]) {
    const EV = E.filter((e) => e.tipo === tipo), mov = EV.map((e) => Math.max(...m.slice(e.i, e.i + 3).map((c) => Math.max(c.h - m[e.i].o, m[e.i].o - c.l))) / P.ATIVOS[A[nome]].pip);
    console.log('\n' + nome + ' ' + tipo + ' | ' + EV.length + ' eventos | andou em 15 min (pips): mediana ' + med(mov).toFixed(0) + ', máx ' + Math.max(...mov).toFixed(0) +
      ' | plano novo: distância ' + (() => { const a = P.ATIVOS[A[nome]]; return P.plano(a, med(m.slice(EV[0].i - 48, EV[0].i).map((c) => c.h - c.l)), R, P.spreadNoticia(a, [{ titulo: EV[0].titulo }], 0)).dist; })() + ' pips');
    for (const [rot, antigo] of [['ANTIGO', true], ['NOVO  ', false]]) for (const k of [1, 4, 8, 16]) {
      const x = { n: 0, f: 0, d: 0, s: 0, pe: 0, pp: 0, ex: 0 };
      for (const e of EV) { const r = simula(nome, m, e, k, antigo, true, 0.5); if (!r) continue; if (process.env.DBG && !antigo && k === 4) console.log('    ', e.iso, 'lote', r.lote, 'dist', r.dist, 'abriu', r.fill, 'pnl', r.pnl.toFixed(1)); x.n++; x.f += r.fill; x.d += r.dois; x.s += r.pnl; x.pe = Math.min(x.pe, r.pnl); x.pp = Math.min(x.pp, r.piorPos); if (r.piorPos < -SL_USD * 1.0001) x.ex++; }
      console.log('  ' + rot + ' spread x' + String(k).padEnd(2) + ' ' + linha(x));
    }
  }
}
