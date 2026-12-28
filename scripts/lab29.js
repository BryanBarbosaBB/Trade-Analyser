/* Lab 29 (28/12/2026): o plano de notícia (js/plano.js) em 3,5 anos de histórico M15 do MT5, com spread aberto e escorregão.
   Calendário reconstruído por REGRA (sem olhar o preço): payroll (3ª sexta depois da semana do dia 12; 08:30 NY; vale também como
   "dia do emprego" do Canadá no USDCAD), decisão do FOMC (datas oficiais, 14:00 NY) e ata do FOMC (decisão + 21 dias, 14:00 NY).
   CONTROLE: o mesmo horário em todos os outros dias úteis (sem a notícia). Se a notícia não ganha do controle, não há vantagem.
   Janela de 30 min = 2 velas M15. Spread da notícia S = k × spread normal nas 2 velas; escorregão = S/2. Pessimista: vela que toca as duas
   entradas abre as duas; vela que toca SL e TP = SL. O usuário apaga a outra ordem quando uma abre numa vela anterior.
   ATR M5 ≈ ATR M15 ÷ razão medida no trecho em que existem as duas (aprox.). P&L pelo movimento do preço (confere o lote).
   Uso: node scripts/lab29.js [risco_sl=50] [tp/sl=2]   (SO=XAUUSD limita; BASE=1 ignora o plano novo e usa o antigo) */
'use strict';
const fs = require('fs'), P = require('../js/plano.js');
const SL_USD = +process.argv[2] || 50, TPX = +process.argv[3] || 2, R = { sl: SL_USD, tp: SL_USD * TPX };
const OPT = !!process.env.OPT, D = __dirname + '/../.bt-data-mt5/';
const ATV = { XAUUSD: 'USD', USDCAD: 'CAD', EURUSD: 'EUR', GBPUSD: 'GBP', USDJPY: 'JPY' };
const SN = { XAUUSD: 4, USDCAD: 2, EURUSD: 1, GBPUSD: 1.5, USDJPY: 1.5 };
const TIPOS = { USDCAD: ['payroll'], XAUUSD: ['payroll', 'FOMC decisão', 'FOMC ata'], EURUSD: ['payroll', 'FOMC decisão'], GBPUSD: ['payroll', 'FOMC decisão'], USDJPY: ['payroll', 'FOMC decisão'] };
const TITULO = { payroll: 'Non-Farm Employment Change', 'FOMC decisão': 'Federal Funds Rate', 'FOMC ata': 'FOMC Meeting Minutes' };
const FOMC = ['2023-02-01', '2023-03-22', '2023-05-03', '2023-06-14', '2023-07-26', '2023-09-20', '2023-11-01', '2023-12-13', '2024-01-31', '2024-03-20', '2024-05-01', '2024-06-12', '2024-07-31', '2024-09-18', '2024-11-07', '2024-12-18',
  '2025-01-29', '2025-03-19', '2025-05-07', '2025-06-18', '2025-07-30', '2025-09-17', '2025-10-29', '2025-12-10', '2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28'];
const iso = (d) => d.toISOString().slice(0, 10), add = (s, n) => iso(new Date(Date.parse(s + 'T12:00:00Z') + n * 86400000));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

/* instante UTC (s) em que o relógio de Nova York marca dia hh:mm */
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });
function utcNY(dia, h, mi) {
  for (const off of [4, 5]) { const t = Date.parse(dia + 'T00:00:00Z') / 1000 + (h + off) * 3600 + mi * 60, p = Object.fromEntries(nyFmt.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value])); if (+p.hour === h && +p.minute === mi) return t; }
  return null;
}
/* payroll: sexta = sábado que fecha a semana do dia 12 + 20 dias */
const payroll = (ano, mes) => { const d12 = new Date(Date.UTC(ano, mes, 12, 12)), sab = new Date(d12.getTime() + (6 - d12.getUTCDay()) * 86400000); return iso(new Date(sab.getTime() + 20 * 86400000)); };

function calendario() {
  const E = { payroll: [], 'FOMC decisão': FOMC.map((d) => ({ dia: d, h: 14, mi: 0 })), 'FOMC ata': FOMC.map((d) => ({ dia: add(d, 21), h: 14, mi: 0 })) };
  for (let a = 2023; a <= 2026; a++) for (let m = 0; m < 12; m++) E.payroll.push({ dia: payroll(a, m), h: 8, mi: 30 });
  return E;
}

const usd = (nome, mov, preco) => (nome === 'XAUUSD' ? 100 : 100000) * mov / (nome === 'USDJPY' || nome === 'USDCAD' ? preco : 1);


function roda(nome, m, i, tit, k, antigo, ref) {
  const a = P.ATIVOS[ATV[nome]], u = a.pip, o = m[i].o, atr = med(m.slice(i - 16, i).map((c) => c.h - c.l)) / ref, spN = SN[nome] * u, S = k * spN;
  const sp = antigo ? 0 : P.spreadNoticia(a, [{ titulo: tit }], 0), p = P.plano(a, atr, R, sp), lo = P.lote(a, p, R, o, sp), n = P.niveis(a, p, o, o + spN);
  if (!lo.lote) return null;
  const L = lo.lote, buy = { e: +n.buy.entra, sl: +n.buy.sl, tp: +n.buy.tp }, sell = { e: +n.sell.entra, sl: +n.sell.sl, tp: +n.sell.tp }, slip = S / 2;
  let pb = null, ps = null, pnl = 0, ab = -1, as = -1, pior = 0, ganhos = 0;
  const fecha = (pos, preco) => { const v = L * usd(nome, pos.lado * (preco - pos.fill), preco); pnl += v; pior = Math.min(pior, v); if (v > 0) ganhos++; pos.fim = true; };
  for (let j = i; j < i + 2; j++) {
    const c = m[j], spr = j === i ? S : spN;
    const tocaB = c.h + spr >= buy.e, tocaS = c.l <= sell.e, soUm = OPT && tocaB && tocaS ? (c.c >= c.o ? 'B' : 'S') : null; // OPT: a vela que toca as duas abre só o lado do fechamento
    if (!pb && ab < 0 && !(as >= 0 && as < j) && tocaB && soUm !== 'S') { pb = { lado: 1, fill: buy.e + slip }; ab = j; }
    if (!ps && as < 0 && !(ab >= 0 && ab < j) && tocaS && soUm !== 'B') { ps = { lado: -1, fill: sell.e - slip }; as = j; }
    for (const [pos, x] of [[pb, buy], [ps, sell]]) {
      if (!pos || pos.fim) continue;
      if (pos.lado > 0) { const sl = c.l <= x.sl, tp = c.h >= x.tp; if (OPT && sl && tp) fecha(pos, x.tp); else if (sl) fecha(pos, x.sl - slip); else if (tp) fecha(pos, x.tp); }
      else { const sl = c.h + spr >= x.sl, tp = c.l + spr <= x.tp; if (OPT && sl && tp) fecha(pos, x.tp); else if (sl) fecha(pos, x.sl + slip); else if (tp) fecha(pos, x.tp); }
    }
  }
  const fim = m[i + 1];
  if (pb && !pb.fim) fecha(pb, fim.c); if (ps && !ps.fim) fecha(ps, fim.c + spN);
  return { pnl, fill: !!(pb || ps), dois: !!(pb && ps), pior, ganhos, dist: p.dist, lote: L };
}

const stats = (rs) => { const n = rs.length, s = rs.reduce((q, r) => q + r.pnl, 0), mu = s / n, sd = Math.sqrt(rs.reduce((q, r) => q + (r.pnl - mu) ** 2, 0) / Math.max(1, n - 1));
  return { n, f: rs.filter((r) => r.fill).length, d: rs.filter((r) => r.dois).length, g: rs.reduce((q, r) => q + r.ganhos, 0), mu, t: mu / (sd / Math.sqrt(n) || 1), s, pe: Math.min(...rs.map((r) => r.pnl)), pp: Math.min(...rs.map((r) => r.pior)) }; };
const fmt = (x) => String(x.n).padStart(3) + ' ev | abriu ' + String(x.f).padStart(3) + ' | 2 lados ' + String(x.d).padStart(2) + ' | ganhos ' + String(x.g).padStart(3) + ' | média ' + x.mu.toFixed(1).padStart(6) + ' | t ' + x.t.toFixed(1).padStart(5) + ' | total ' + x.s.toFixed(0).padStart(6) + ' | pior evento ' + x.pe.toFixed(0) + ' | pior posição ' + x.pp.toFixed(0);

const cal = calendario();
console.log('Risco SL US$ ' + SL_USD + ', TP US$ ' + SL_USD * TPX + ' | janela 30 min | spread S = k × normal, escorregão S/2');
for (const nome of (process.env.SO ? [process.env.SO] : Object.keys(ATV))) {
  const j = JSON.parse(fs.readFileSync(D + nome + '.json')), m = j.M15, idx = new Map(m.map((c, i) => [c.t, i]));
  let rs = []; try { const m5 = JSON.parse(fs.readFileSync(D + 'M5/' + nome + '.json')); const r = []; for (let q = 400; q < m5.length - 400; q += 997) { const t = m5[q].t - (m5[q].t % 900), i = idx.get(t); if (i > 20) r.push(med(m.slice(i - 16, i).map((c) => c.h - c.l)) / med(m5.slice(q - 48, q).map((c) => c.h - c.l))); } rs = r; } catch (e) { /* sem M5 */ }
  const ref = rs.length ? med(rs) : 1.8;
  console.log('\n=== ' + nome + ' | razão ATR M15/M5 ' + ref.toFixed(2) + ' | ' + m.length + ' velas M15 de ' + new Date(m[0].t * 1e3).toISOString().slice(0, 10));
  for (const tipo of TIPOS[nome]) {
    const ev = [], dias = new Set();
    for (const e of cal[tipo]) { const t = utcNY(e.dia, e.h, e.mi), i = idx.get(t); if (i > 20 && i < m.length - 3) { ev.push(i); dias.add(e.dia); } }
    const h = tipo === 'payroll' ? [8, 30] : [14, 0], ctl = [];
    for (let d = m[0].t; d < m[m.length - 1].t; d += 86400) { const dia = new Date(d * 1000).toISOString().slice(0, 10), w = new Date(dia + 'T12:00:00Z').getUTCDay(); if (w === 0 || w === 6 || dias.has(dia) || cal['FOMC decisão'].some((e) => e.dia === dia) || cal['FOMC ata'].some((e) => e.dia === dia) || cal.payroll.some((e) => e.dia === dia)) continue;
      const i = idx.get(utcNY(dia, h[0], h[1])); if (i > 20 && i < m.length - 3) ctl.push(i); }
    const mov = ev.map((i) => Math.max(m[i].h - m[i].o, m[i].o - m[i].l, m[i + 1].h - m[i].o, m[i].o - m[i + 1].l) / P.ATIVOS[ATV[nome]].pip);
    console.log('\n' + nome + ' ' + tipo + ': ' + ev.length + ' notícias, ' + ctl.length + ' dias de controle | andou em 30 min (pips): mediana ' + med(mov).toFixed(0) + ', máx ' + Math.max(...mov).toFixed(0));
    for (const [rot, antigo] of process.env.BASE ? [['ANTIGO', true], ['NOVO  ', false]] : [['NOVO  ', false]]) for (const k of [1, 4, 8, 16]) {
      const f = (L) => stats(L.map((i) => roda(nome, m, i, TITULO[tipo], k, antigo, ref)).filter(Boolean));
      console.log('  ' + rot + ' x' + String(k).padEnd(2) + ' notícia  ' + fmt(f(ev)));
      if (k === 1) console.log('  ' + rot + ' x' + String(k).padEnd(2) + ' controle ' + fmt(f(ctl)));
    }
  }
}
