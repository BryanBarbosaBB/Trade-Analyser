/* Laboratório 7 (01/12/2026): ideias da pesquisa (artigos e projetos abertos) como FILTROS da ENTRADA atual.
   Limiares definidos ANTES de rodar (nada ajustado olhando o resultado). Mesmos dados MT5 (backtest-result-mt5.json +
   .bt-data-mt5), saída TP3, uma posição por ativo. Treino até 06/2025, teste depois, e resultado por semestre.
     F1 números redondos (Osler 2003): nível redondo entre a entrada e 1R a favor = obstáculo → rejeita.
     F2 fixing de Londres (Krohn, Mueller & Whelan 2024): pares com USD e ouro, sem sinal das 15:30 às 16:30 de Londres.
     F3 momentum intradiário dos índices (Gao et al. 2018): NAS100/US30 depois das 10:00 ET só na direção do
        retorno do fechamento anterior (16:00 ET) até as 10:00 ET.
     F4 momentum de série temporal (Moskowitz et al. 2012): D1 a favor em 60 e em 250 dias.  F4b: só 60 dias.
     F5 regime de volatilidade: ATR(14) H1 entre o percentil 20 e 90 dos últimos 100 dias.
     F6 VIX (Brunnermeier et al. 2008): VIX do dia anterior > 1,10 × média de 20 dias = risco → sem compra em
        cruzes de JPY, AUD e índices.
   Uso: node scripts/lab7.js   (VIX: .bt-data-mt5/vix.json, baixado do Yahoo) */
const fs = require('fs'); globalThis.localStorage = { getItem: () => null, setItem() {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'setups', 'backtest']) require('../js/' + f + '.js');
const MA = globalThis.MA, D = __dirname + '/../.bt-data-mt5/';
const all = JSON.parse(fs.readFileSync(__dirname + '/../backtest-result-mt5.json')).filter((s) => s.status === 'ENTRADA');
const CUT = Date.UTC(2025, 6, 1) / 1000;
const V = {}; for (const a of new Set(all.map((s) => s.asset))) V[a] = JSON.parse(fs.readFileSync(D + a + '.json'));
const vix = JSON.parse(fs.readFileSync(D + 'vix.json'));

const idxAtOrBefore = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const local = (t, tz) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t * 1000)); const g = (k) => +p.find((x) => x.type === k).value; return g('hour') * 60 + g('minute'); };
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);

// F1
const STEP = (a) => (a === 'XAUUSD' ? 10 : a === 'NAS100' || a === 'US30' ? 100 : a.endsWith('JPY') ? 0.5 : 0.005);
function f1(s) {
  const st = STEP(s.asset), k = sgn(s), first = k > 0 ? Math.floor(s.entry / st + 1e-9) * st + st : Math.ceil(s.entry / st - 1e-9) * st - st;
  return !(k * (first - s.entry) > 0 && k * (first - s.entry) < s.R);
}
// F2
const usd = (a) => a.includes('USD') || a === 'NAS100' || a === 'US30';
const f2 = (s) => { if (!usd(s.asset) || s.asset === 'NAS100' || s.asset === 'US30') return true; const m = local(s.t, 'Europe/London'); return !(m >= 930 && m < 990); };
// F3
function f3(s) {
  if (s.asset !== 'NAS100' && s.asset !== 'US30') return true;
  const m = local(s.t, 'America/New_York');
  if (m < 600 || m > 960) return true;
  const c = V[s.asset].M15, i = idxAtOrBefore(c, s.t - 900);
  let j10 = -1, jc = -1;
  for (let j = i; j >= 0 && j > i - 200; j--) {
    const mm = local(c[j].t + 900, 'America/New_York'), sameDay = new Date((c[j].t - 4 * 3600) * 1000).getUTCDate() === new Date((s.t - 4 * 3600) * 1000).getUTCDate();
    if (j10 < 0 && sameDay && mm === 600) j10 = j;
    if (j10 >= 0 && !sameDay && mm === 960) { jc = j; break; }
  }
  if (j10 < 0 || jc < 0) return true;
  return sgn(s) * (c[j10].c - c[jc].c) > 0;
}
// F4
function f4(s, longToo = true) {
  const d = V[s.asset].D1, i = idxAtOrBefore(d, s.t - 86400);
  if (i < 250) return true;
  const ok60 = sgn(s) * (d[i].c - d[i - 60].c) > 0, ok250 = sgn(s) * (d[i].c - d[i - 250].c) > 0;
  return longToo ? ok60 && ok250 : ok60;
}
// F5
const ATR = {};
function atrH1(a) {
  if (ATR[a]) return ATR[a];
  const h = V[a].H1, out = new Array(h.length).fill(NaN); let v = NaN;
  for (let i = 1; i < h.length; i++) {
    const tr = Math.max(h[i].h - h[i].l, Math.abs(h[i].h - h[i - 1].c), Math.abs(h[i].l - h[i - 1].c));
    v = i < 15 ? (i === 14 ? tr : NaN) : (Number.isNaN(v) ? tr : (v * 13 + tr) / 14); out[i] = v;
  }
  return (ATR[a] = out);
}
function f5(s) {
  const h = V[s.asset].H1, i = idxAtOrBefore(h, s.t - 3600), at = atrH1(s.asset);
  if (i < 2400) return true;
  const w = at.slice(i - 2400, i).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  const p20 = w[Math.floor(w.length * 0.2)], p90 = w[Math.floor(w.length * 0.9)];
  return at[i] >= p20 && at[i] <= p90;
}
// F6
function riskOff(t) {
  let i = -1; for (let j = vix.length - 1; j >= 0; j--) if (vix[j][0] + 86400 <= t) { i = j; break; }
  if (i < 20) return false;
  const sma = vix.slice(i - 19, i + 1).reduce((a, x) => a + x[1], 0) / 20;
  return vix[i][1] > 1.1 * sma;
}
const riskAsset = (a) => /^(AUD|CAD|EUR|GBP)JPY$/.test(a) || a === 'AUDUSD' || a === 'NAS100' || a === 'US30';
const f6 = (s) => !(riskAsset(s.asset) && s.dir === 'compra' && riskOff(s.t));

const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
function linha(nome, f) {
  const p = (filtro) => MA.backtest.stats(all, 'tp3', filtro);
  const tr = p((s) => s.t < CUT && f(s)), te = p((s) => s.t >= CUT && f(s));
  const sems = [...new Set(all.map((s) => sem(s.t)))].sort().slice(1);
  const ps = sems.map((k) => { const st = p((s) => sem(s.t) === k && f(s)); return fx(st.avgR).padStart(6); }).join(' ');
  console.log(nome.padEnd(34), 'TREINO', String(tr.n).padStart(4), fx(tr.avgR), 'PF', tr.pf.toFixed(2), '| TESTE', String(te.n).padStart(4), fx(te.avgR), 'PF', te.pf.toFixed(2), 'total', te.totalR.toFixed(0).padStart(4) + 'R', '|', ps);
}
console.log('semestres:', [...new Set(all.map((s) => sem(s.t)))].sort().slice(1).join(' '));
linha('ENTRADA atual', () => true);
linha('F1 números redondos', f1);
linha('F2 fixing de Londres', f2);
linha('F3 momentum intradiário índices', f3);
linha('F4 D1 60 e 250 dias a favor', (s) => f4(s, true));
linha('F4b D1 60 dias a favor', (s) => f4(s, false));
linha('F5 volatilidade p20–p90', f5);
linha('F6 VIX risco: sem compra arriscada', f6);
linha('F1+F2+F6', (s) => f1(s) && f2(s) && f6(s));
linha('todos', (s) => f1(s) && f2(s) && f3(s) && f4(s, true) && f5(s) && f6(s));
// quanto cada filtro corta e como foram os cortados
console.log('\nsinais cortados por filtro (todo o período): quantidade e média TP3 deles');
for (const [n, f] of [['F1', f1], ['F2', f2], ['F3', f3], ['F4', (s) => f4(s, true)], ['F4b', (s) => f4(s, false)], ['F5', f5], ['F6', f6]]) {
  const cut = all.filter((s) => !f(s)); console.log(n, cut.length, fx(cut.reduce((a, s) => a + s.out.tp3.r, 0) / (cut.length || 1)));
}
console.log('');
linha('F2+F6 (fixing + VIX)', (s) => f2(s) && f6(s));
const cort6 = all.filter((s) => !f6(s)), porAtivo = {};
for (const s of cort6) (porAtivo[s.asset] = porAtivo[s.asset] || []).push(s.out.tp3.r);
console.log('F6 cortados por ativo:', Object.entries(porAtivo).map(([a, r]) => a + ' ' + r.length + ' ' + fx(r.reduce((x, y) => x + y, 0) / r.length)).join(' | '));
console.log('F6 cortados treino/teste:', ['tr', 'te'].map((p) => { const r = cort6.filter((s) => (p === 'tr' ? s.t < CUT : s.t >= CUT)).map((s) => s.out.tp3.r); return r.length + ' ' + fx(r.reduce((x, y) => x + y, 0) / (r.length || 1)); }).join(' / '));
