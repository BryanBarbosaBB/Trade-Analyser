/* Lab 26 (16/12/2026): BUY STOP + SELL STOP antes da notícia (o método do usuário). Que distância usar?
   Parte 1: XAUUSD/EURUSD/GBPUSD/USDJPY no M5 (~15 meses). Eventos por CALENDÁRIO, sem olhar o preço (não há histórico de notícias):
     payroll = 1ª sexta do mês, 08:30 NY; "todo dia" = 08:30 NY de todos os dias (a maioria sem notícia forte, serve de controle).
   Distância D = k × ATR (mediana da faixa M5 das 4 h antes), mínimo 3 spreads. Entrada com a piora de 1 spread de notícia (3× o normal).
   Vela M5 que toca os dois lados = perda (pessimista). Saída: stop, alvo ou fechamento 30 min depois.
   Parte 2: AUDUSD no M15 (3,5 anos), emprego da Austrália (11:30 de Sydney, quintas de 12 a 23; a maior de cada mês: escolhida pelo preço).
   Uso: node scripts/lab26.js */
'use strict';
const fs = require('fs');
const D = __dirname + '/../.bt-data-mt5/';
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const local = (t, tz) => { const o = {}; for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t * 1000))) o[p.type] = p.value; return o; };
const ATIVOS = { XAUUSD: [0.35, 0.1], EURUSD: [0.00012, 0.0001], GBPUSD: [0.00015, 0.0001], USDJPY: [0.015, 0.01] };
for (const [a, [sp, pip]] of Object.entries(ATIVOS)) {
  const m = JSON.parse(fs.readFileSync(D + 'M5/' + a + '.json')), ev = [];
  for (let i = 48; i < m.length - 7; i++) {
    const h = new Date(m[i].t * 1000).getUTCHours(); if (m[i].t % 3600 !== 1800 || (h !== 12 && h !== 13)) continue;
    const l = local(m[i].t, 'America/New_York'); if (l.hour !== '08' || l.minute !== '30') continue;
    ev.push({ i, nfp: l.weekday === 'Fri' && +l.day <= 7, atr: med(m.slice(i - 48, i).map((c) => c.h - c.l)) });
  }
  const N = ev.filter((e) => e.nfp);
  console.log('\n' + a, '| payroll:', N.length, '| ATR M5 antes', (med(N.map((e) => e.atr)) / pip).toFixed(1), 'pips | andou em 15 min (máx. dos lados), mediana',
    (med(N.map((e) => Math.max(...m.slice(e.i, e.i + 3).map((c) => Math.max(c.h - m[e.i].o, m[e.i].o - c.l))))) / pip).toFixed(1), 'pips');
  for (const k of [1, 1.5, 2, 3, 4]) for (const alvo of [1, 2]) {
    const roda = (E) => {
      let n = 0, s = 0, dois = 0, g = 0;
      for (const e of E) {
        const o = m[e.i].o, d = Math.max(k * e.atr, 3 * sp), up = o + d, dn = o - d, R = 2 * d, custo = 3 * sp; let lado = 0, r = null;
        for (let j = e.i; j < e.i + 6; j++) {
          const c = m[j];
          if (!lado) {
            if (c.h >= up && c.l <= dn) { lado = 1; r = -1 - custo / R; dois++; break; }
            if (c.h >= up) lado = 1; else if (c.l <= dn) lado = -1; else continue;
          } else if (lado > 0 ? c.l <= dn : c.h >= up) { r = -1 - custo / R; break; }
          if (lado > 0 ? c.h >= up + alvo * R : c.l <= dn - alvo * R) { r = alvo - custo / R; break; }
        }
        if (!lado) continue;
        if (r == null) r = (lado > 0 ? m[e.i + 5].c - up : dn - m[e.i + 5].c) / R - custo / R;
        n++; s += r; if (r > 0) g++;
      }
      return n ? `${n} ops ${(s / n >= 0 ? '+' : '') + (s / n).toFixed(2)}R acerto ${Math.round(100 * g / n)}% dois lados ${dois}` : '0 ops';
    };
    console.log(`  D=${k} ATR alvo ${alvo}R | payroll ${roda(N).padEnd(45)} | todo dia ${roda(ev)}`);
  }
}
{
  const m = JSON.parse(fs.readFileSync(D + 'AUDUSD.json')).M15, mes = new Map();
  for (let i = 17; i < m.length - 4; i++) {
    const l = local(m[i].t, 'Australia/Sydney'); if (l.hour !== '11' || l.minute !== '30' || l.weekday !== 'Thu' || +l.day < 12 || +l.day > 23) continue;
    const k = new Date(m[i].t * 1000).toISOString().slice(0, 7), x = { i, f: (m[i].h - m[i].l) / 1e-4 }; if (!mes.has(k) || mes.get(k).f < x.f) mes.set(k, x);
  }
  const E = [...mes.values()], L = (n, a) => console.log('  ' + n, 'p25/50/75/90:', [0.25, 0.5, 0.75, 0.9].map((p) => q(a, p).toFixed(1)).join(' / '));
  console.log('\nAUDUSD emprego:', E.length, 'meses (pips)');
  L('faixa dos 15 min antes', E.map((e) => (m[e.i - 1].h - m[e.i - 1].l) / 1e-4));
  L('mediana M15 das 4 h antes', E.map((e) => med(m.slice(e.i - 16, e.i).map((c) => c.h - c.l)) / 1e-4));
  L('faixa 1ª M15 depois', E.map((e) => e.f));
  L('lado maior', E.map((e) => Math.max(m[e.i].h - m[e.i].o, m[e.i].o - m[e.i].l) / 1e-4));
  L('lado menor', E.map((e) => Math.min(m[e.i].h - m[e.i].o, m[e.i].o - m[e.i].l) / 1e-4));
  for (const d of [4, 5, 6, 8, 10, 12]) console.log(`  D=${d} pips: um lado ${E.filter((e) => { const a = (m[e.i].h - m[e.i].o) / 1e-4 >= d, b = (m[e.i].o - m[e.i].l) / 1e-4 >= d; return a !== b; }).length}, os dois ${E.filter((e) => (m[e.i].h - m[e.i].o) / 1e-4 >= d && (m[e.i].o - m[e.i].l) / 1e-4 >= d).length}, nenhum ${E.filter((e) => e.f >= 0 && (m[e.i].h - m[e.i].o) / 1e-4 < d && (m[e.i].o - m[e.i].l) / 1e-4 < d).length}`);
}
{ // AUDUSD: a operação inteira (saída até 30 min = 2 velas M15; vela que toca os dois lados = perda)
  const m = JSON.parse(fs.readFileSync(D + 'AUDUSD.json')).M15, mes = new Map(), todas = [];
  for (let i = 17; i < m.length - 4; i++) {
    const l = local(m[i].t, 'Australia/Sydney'); if (l.hour !== '11' || l.minute !== '30' || l.weekday !== 'Thu' || +l.day < 12 || +l.day > 23) continue;
    todas.push(i); const k = new Date(m[i].t * 1000).toISOString().slice(0, 7); if (!mes.has(k) || m[mes.get(k)].h - m[mes.get(k)].l < m[i].h - m[i].l) mes.set(k, i);
  }
  for (const d of [6, 8, 10]) for (const alvo of [1, 2]) for (const [nome, E] of [['maior do mês', [...mes.values()]], ['todas as quintas', todas]]) {
    let n = 0, s = 0, g = 0; const u = 1e-4, R = 2 * d, custo = 4.2;
    for (const i of E) {
      const o = m[i].o; let lado = 0, r = null;
      for (const c of [m[i], m[i + 1]]) {
        const cima = (c.h - o) / u, baixo = (o - c.l) / u;
        if (!lado) { if (cima >= d && baixo >= d) { lado = 1; r = -1; break; } if (cima >= d) lado = 1; else if (baixo >= d) lado = -1; else continue; }
        else if ((lado > 0 ? baixo : cima) >= d) { r = -1; break; }
        if ((lado > 0 ? cima : baixo) >= d + alvo * R) { r = alvo; break; }
      }
      if (!lado) continue;
      if (r == null) r = (lado * (m[i + 1].c - o) / u - d) / R;
      r -= custo / R; n++; s += r; if (r > 0) g++;
    }
    console.log(`AUDUSD D=${d} alvo ${alvo}R, ${nome}: ${n} ops ${(s / n).toFixed(2)}R acerto ${Math.round(100 * g / n)}%`);
  }
}
