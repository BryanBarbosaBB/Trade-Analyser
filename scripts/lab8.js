/* Laboratório 8 (01/12/2026): segunda rodada de ideias sobre a ENTRADA em produção (com fixing + VIX, lab7).
   Limiares definidos antes de rodar. Mesmos dados MT5. Treino até 06/2025, teste depois, e por semestre.
   SAÍDAS (simuladas vela a vela no M15, conservador: SL e alvo na mesma vela = SL; 24 h sem saída fecha a mercado):
     X0 TP3 (atual) | X1 stop na entrada ao atingir +1R | X2 idem em +1,5R | X3 stop móvel 1R atrás da máxima após +1R
     X4 alvo fixo 1R | X5 limite de 8 h | X6 metade no TP1 + stop na entrada + resto no TP3
   FILTROS (saída TP3):
     A força das moedas em 24 h (média dos retornos H1 dos pares de cada moeda) a favor | A2 idem em 8 h
     B DXY acima/abaixo da média de 20 dias a favor (pares com USD e ouro)
     J sazonalidade de horário local (Breedon & Ranaldo 2013): sem compra de EUR/GBP das 07 às 12 UTC e sem compra de USD
       das 13 às 17 UTC
     H "mesma aposta": sinal que repete a exposição (mesma moeda, mesmo lado) de outro sinal ainda aberto
     E resultado por faixa de horário (só diagnóstico; corta faixa só se < −0,15R no treino E no teste, n ≥ 30)
   Uso: node scripts/lab8.js */
const fs = require('fs'); globalThis.localStorage = { getItem: () => null, setItem() {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'setups', 'backtest']) require('../js/' + f + '.js');
const MA = globalThis.MA, D = __dirname + '/../.bt-data-mt5/';
const CUT = Date.UTC(2025, 6, 1) / 1000, MAX = 96;
const raw = JSON.parse(fs.readFileSync(process.env.BT_FILE || __dirname + '/../backtest-result-mt5.json'));
const V = {}, SPREAD = {};
for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled || x.forca)) { const f = JSON.parse(fs.readFileSync(D + a.name + '.json')); V[a.name] = f; SPREAD[a.name] = Math.max(f.spread || 0, a.spread || 0); }
const yahoo = (f) => { const j = JSON.parse(fs.readFileSync(D + f)).chart ? JSON.parse(fs.readFileSync(D + f)).chart.result[0] : null; return j.timestamp.map((t, i) => [t, j.indicators.quote[0].close[i]]).filter((x) => x[1] > 0); };
const vix = JSON.parse(fs.readFileSync(D + 'vix.json')), dxy = yahoo('y_DXYNYB.json');

const idxAtOrBefore = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const local = (t, tz) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t * 1000)); const g = (k) => +p.find((x) => x.type === k).value; return (g('hour') % 24) * 60 + g('minute'); };
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
const smaPrev = (ser, t, n) => { let i = -1; for (let j = ser.length - 1; j >= 0; j--) if (ser[j][0] + 86400 <= t) { i = j; break; } if (i < n) return null; return { v: ser[i][1], m: ser.slice(i - n + 1, i + 1).reduce((a, x) => a + x[1], 0) / n }; };

// produção: ENTRADA + fixing (F2) + VIX (F6)
const f2 = (s) => !(/USD/.test(s.asset) && (() => { const m = local(s.t, 'Europe/London'); return m >= 930 && m < 990; })());
const RISCO = /^(AUD|CAD|EUR|GBP)JPY$|^AUDUSD$|^NAS100$|^US30$/;
const f6 = (s) => { if (!(RISCO.test(s.asset) && s.dir === 'compra')) return true; const x = smaPrev(vix, s.t, 20); return !(x && x.v > 1.1 * x.m); };
const base = raw.filter((s) => s.status === 'ENTRADA' && f2(s) && f6(s));

// ---------- saídas ----------
function exitSim(s, kind) {
  const m = V[s.asset].M15, k = sgn(s), R = s.R, e = s.entry, cost = SPREAD[s.asset] / R;
  let stop = s.sl, half = false, banked = 0, best = 0;
  const end = Math.min(m.length - 1, s.i + (kind === 'X5' ? 32 : MAX));
  const tgt = kind === 'X4' ? e + k * R : s.tp3;
  for (let j = s.i + 1; j <= end; j++) {
    const c = m[j], fav = k > 0 ? c.h - e : e - c.l, adv = k > 0 ? c.l : c.h;
    if (k > 0 ? adv <= stop : adv >= stop) { const r = k * (stop - e) / R; return (half ? banked + 0.5 * r : r) - cost; }
    if (kind === 'X6' && !half && fav >= R) { half = true; banked = 0.5; stop = e; }
    if (k > 0 ? c.h >= tgt : c.l <= tgt) { const r = k * (tgt - e) / R; return (half ? banked + 0.5 * r : r) - cost; }
    best = Math.max(best, fav);
    if (kind === 'X1' && best >= R) stop = k > 0 ? Math.max(stop, e) : Math.min(stop, e);
    if (kind === 'X2' && best >= 1.5 * R) stop = k > 0 ? Math.max(stop, e) : Math.min(stop, e);
    if (kind === 'X3' && best >= R) { const ts = e + k * (best - R); stop = k > 0 ? Math.max(stop, ts) : Math.min(stop, ts); }
  }
  const r = k * (m[end].c - e) / R; return (half ? banked + 0.5 * r : r) - cost;
}

// ---------- força das moedas ----------
const FXP = ['GBPJPY', 'CADJPY', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD', 'USDCAD'];
function strength(t, horas) {
  const acc = {}, n = {};
  for (const p of FXP) {
    const h = V[p].H1, i = idxAtOrBefore(h, t - 3600); if (i < horas) continue;
    const r = Math.log(h[i].c / h[i - horas].c), b = p.slice(0, 3), q = p.slice(3);
    acc[b] = (acc[b] || 0) + r; n[b] = (n[b] || 0) + 1; acc[q] = (acc[q] || 0) - r; n[q] = (n[q] || 0) + 1;
  }
  const out = {}; for (const c in acc) out[c] = acc[c] / n[c]; return out;
}
const fA = (horas) => (s) => { if (!FXP.includes(s.asset)) return true; const st = strength(s.t, horas), b = s.asset.slice(0, 3), q = s.asset.slice(3); if (st[b] == null || st[q] == null) return true; return sgn(s) * (st[b] - st[q]) > 0; };
// ---------- DXY ----------
const usdLado = (s) => { // +1 = a operação compra USD
  if (s.asset === 'XAUUSD') return -sgn(s);
  if (s.asset.startsWith('USD')) return sgn(s);
  if (s.asset.endsWith('USD')) return -sgn(s);
  return 0;
};
const fB = (s) => { const u = usdLado(s); if (!u) return true; const x = smaPrev(dxy, s.t, 20); if (!x) return true; return u * (x.v - x.m) > 0; };
// ---------- sazonalidade ----------
const exposicao = (s) => { // moeda -> +1 comprada / -1 vendida
  if (s.asset === 'XAUUSD') return { USD: -sgn(s) };
  if (s.asset === 'NAS100' || s.asset === 'US30') return { USD: 0 };
  return { [s.asset.slice(0, 3)]: sgn(s), [s.asset.slice(3)]: -sgn(s) };
};
const fJ = (s) => { const h = new Date(s.t * 1000).getUTCHours(), x = exposicao(s);
  if (h >= 7 && h < 12 && (x.EUR > 0 || x.GBP > 0)) return false;
  if (h >= 13 && h < 17 && x.USD > 0) return false; return true; };
// ---------- mesma aposta ----------
const dup = new Set();
{ const abertos = [];
  for (const s of [...base].sort((a, b) => a.t - b.t)) {
    const fim = s.out.tp3 ? s.out.tp3.exitT : s.t; const x = exposicao(s);
    for (const o of abertos) if (o.fim > s.t && o.asset !== s.asset) for (const c in x) if (x[c] && x[c] === o.x[c]) dup.add(s);
    abertos.push({ fim, x, asset: s.asset });
  } }
const fH = (s) => !dup.has(s);

module.exports = { raw, base, f2, f6, fA, fB, fJ, exposicao, strength, CUT, V, SPREAD, MAX };
if (require.main !== module) return; // usado pelo lab8b

// ---------- relatório ----------
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
const SEMS = [...new Set(base.map((s) => sem(s.t)))].sort().slice(1);
function stats(rs) { const n = rs.length, sum = rs.reduce((a, b) => a + b, 0); let gp = 0, gl = 0; rs.forEach((r) => (r > 0 ? (gp += r) : (gl -= r))); return { n, avg: n ? sum / n : 0, sum, pf: gl ? gp / gl : 0, win: n ? rs.filter((r) => r > 0).length / n : 0 }; }
/* uma posição por ativo (mesma regra do backtest): usa exitT do TP3 como ocupação (aproximação para as outras saídas) */
function pick(filtro) { const busy = {}, out = []; for (const s of [...base].sort((a, b) => a.t - b.t)) { if (!filtro(s)) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3 ? s.out.tp3.exitT : s.t; out.push(s); } return out; }
function linha(nome, filtro, val = (s) => s.out.tp3.r) {
  const sel = pick(filtro), r = (f) => stats(sel.filter(f).map(val));
  const tr = r((s) => s.t < CUT), te = r((s) => s.t >= CUT);
  console.log(nome.padEnd(36), 'TREINO', String(tr.n).padStart(4), fx(tr.avg), 'PF', tr.pf.toFixed(2), 'ac', Math.round(100 * tr.win) + '%', '| TESTE', String(te.n).padStart(4), fx(te.avg), 'PF', te.pf.toFixed(2), 'ac', Math.round(100 * te.win) + '%', '|', SEMS.map((k) => fx(r((s) => sem(s.t) === k).avg).padStart(6)).join(' '));
}
console.log('base = ENTRADA + fixing + VIX:', base.length, 'sinais | semestres', SEMS.join(' '));
console.log('\n== SAÍDAS ==');
const cache = {}; const ex = (k) => (s) => ((cache[k] = cache[k] || new Map()).has(s) ? cache[k].get(s) : (cache[k].set(s, exitSim(s, k)), cache[k].get(s)));
linha('X0 TP3 (atual, simulação própria)', () => true, ex('X0'));
linha('X0 TP3 (backtest original)', () => true);
linha('X1 stop na entrada em +1R', () => true, ex('X1'));
linha('X2 stop na entrada em +1,5R', () => true, ex('X2'));
linha('X3 stop móvel 1R após +1R', () => true, ex('X3'));
linha('X4 alvo fixo 1R', () => true, ex('X4'));
linha('X5 limite de 8 h', () => true, ex('X5'));
linha('X6 metade TP1 + entrada + TP3', () => true, ex('X6'));
console.log('\n== FILTROS (TP3) ==');
linha('base', () => true);
linha('A força das moedas 24 h', fA(24));
linha('A2 força das moedas 8 h', fA(8));
linha('B DXY a favor', fB);
linha('J sazonalidade horário local', fJ);
linha('H sem "mesma aposta"', fH);
const cortH = base.filter((s) => dup.has(s)); console.log('  "mesma aposta":', cortH.length, 'sinais, média', fx(cortH.reduce((a, s) => a + s.out.tp3.r, 0) / (cortH.length || 1)),
  '| treino', fx(stats(cortH.filter((s) => s.t < CUT).map((s) => s.out.tp3.r)).avg), 'teste', fx(stats(cortH.filter((s) => s.t >= CUT).map((s) => s.out.tp3.r)).avg));
console.log('\n== E: por faixa de horário (UTC) ==');
for (const [a, b] of [[7, 10], [10, 12], [12, 14], [14, 16], [16, 18], [18, 21]]) linha('  ' + a + 'h–' + b + 'h', (s) => { const h = new Date(s.t * 1000).getUTCHours(); return h >= a && h < b; });
console.log('\n== por setup ==');
linha('  pullback', (s) => s.setup.startsWith('Pull'));
linha('  rompimento', (s) => s.setup.startsWith('Romp'));

console.log('\n== combinações e robustez ==');
linha('A+J', (s) => fA(24)(s) && fJ(s));
linha('A+B', (s) => fA(24)(s) && fB(s));
linha('A+B+J', (s) => fA(24)(s) && fB(s) && fJ(s));
linha('B+J', (s) => fB(s) && fJ(s));
for (const h of [12, 16, 36, 48, 72]) linha('A força ' + h + ' h (sensibilidade)', fA(h));
const cortA = base.filter((s) => !fA(24)(s)); console.log('  cortados por A:', cortA.length, 'treino', fx(stats(cortA.filter((s) => s.t < CUT).map((s) => s.out.tp3.r)).avg), 'teste', fx(stats(cortA.filter((s) => s.t >= CUT).map((s) => s.out.tp3.r)).avg));
const cortJ = base.filter((s) => !fJ(s)); console.log('  cortados por J:', cortJ.length, 'treino', fx(stats(cortJ.filter((s) => s.t < CUT).map((s) => s.out.tp3.r)).avg), 'teste', fx(stats(cortJ.filter((s) => s.t >= CUT).map((s) => s.out.tp3.r)).avg));
// J por parte: EUR/GBP de manhã vs USD à tarde
linha('J1 só "sem compra EUR/GBP 07–12"', (s) => { const h = new Date(s.t * 1000).getUTCHours(), x = exposicao(s); return !(h >= 7 && h < 12 && (x.EUR > 0 || x.GBP > 0)); });
linha('J2 só "sem compra USD 13–17"', (s) => { const h = new Date(s.t * 1000).getUTCHours(), x = exposicao(s); return !(h >= 13 && h < 17 && x.USD > 0); });
// A aplicado também à POSSÍVEL ENTRADA?
