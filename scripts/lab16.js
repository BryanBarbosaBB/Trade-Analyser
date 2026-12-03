/* Lab 16 (03/12/2026): busca automática de uma regra com MUITAS entradas por dia (≥ 2 por dia útil) e lucro.
   Pedido do usuário: "testa e retesta, sempre comparando com o último teste".
   Proteção contra sorte (com milhares de regras testadas, alguma sempre parece ótima por acaso):
     TREINO  até 31/12/2024  -> a busca otimiza aqui
     VALID   2025            -> a regra só conta se também for boa aqui (nota = o pior dos dois)
     RESERVA 2026 (jan–nov)  -> nunca usada na busca; só no fim, para as finalistas
   Universo: TODOS os gatilhos do backtest MT5 (60 mil, qualquer status), 12 ativos, uma posição por ativo.
   Saídas: alvo fixo k·R (com spread) e tempo máximo; opcional stop na entrada ao chegar a +1R.
   Uso: node scripts/lab16.js [iterações=20000] [semente=1] [mínimo por dia=2] */
'use strict';
const fs = require('fs');
const L = require('./lab8.js');
const { V, SPREAD } = L;
const FEAT = __dirname + '/../.bt-data-mt5/lab16-feat.json';
const T_VAL = Date.UTC(2025, 0, 1) / 1000, T_RES = Date.UTC(2026, 0, 1) / 1000;
const ASSETS = ['XAUUSD', 'NAS100', 'US30', 'GBPJPY', 'CADJPY', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD', 'USDCAD'];
const ALVOS = [0.75, 1, 1.5, 2, 3, 4, 5], TEMPOS = [8, 16, 32, 96]; // tempo em velas M15 (2 h, 4 h, 8 h, 24 h)
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const atr = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
const ema = (c, i, n) => { if (i < n * 3) return null; const k = 2 / (n + 1); let e = c[i - n * 3].c; for (let j = i - n * 3 + 1; j <= i; j++) e = c[j].c * k + e * (1 - k); return e; };

function sim(s, alvo, tempo, be) {
  const m = V[s.asset].M15, k = sgn(s), R = s.R, e = s.entry, cost = SPREAD[s.asset] / R, tgt = e + k * alvo * R;
  let stop = s.sl; const end = Math.min(m.length - 1, s.i + tempo);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= stop : c.h >= stop) return [+(k * (stop - e) / R - cost).toFixed(3), c.t + 900];
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return [+(alvo - cost).toFixed(3), c.t + 900];
    if (be && (k > 0 ? c.h - e : e - c.l) >= be * R) stop = k > 0 ? Math.max(stop, e) : Math.min(stop, e);
  }
  return [+(k * (m[end].c - e) / R - cost).toFixed(3), m[end].t + 900];
}

function features() {
  if (fs.existsSync(FEAT)) return JSON.parse(fs.readFileSync(FEAT));
  console.log('calculando atributos e saídas de', L.raw.length, 'gatilhos (só na primeira vez)…');
  const out = [];
  for (const s of L.raw) {
    if (!V[s.asset] || !(s.R > 0)) continue;
    const d = new Date(s.t * 1000), D1 = V[s.asset].D1, di = idx(D1, s.t - 86400), H1 = V[s.asset].H1, hi = idx(H1, s.t - 3600), M = V[s.asset].M15;
    const e20 = ema(D1, di, 20), a14 = atr(D1, di, 14), am = atr(M, s.i - 1, 14);
    let erv = null; if (hi > 25) { let p = 0; for (let j = hi - 23; j <= hi; j++) p += Math.abs(H1[j].c - H1[j - 1].c); erv = p ? Math.abs(H1[hi].c - H1[hi - 24].c) / p : null; }
    const v24 = atr(H1, hi, 24), v480 = atr(H1, hi, 480);
    const st = L.strength(s.t, 24), b = s.asset.slice(0, 3), q = s.asset.slice(3);
    const forca = st[b] != null && st[q] != null ? sgn(s) * (st[b] - st[q]) : null;
    const ex = {}; for (const a of ALVOS) for (const t of TEMPOS) ex[a + '|' + t] = sim(s, a, t, 0);
    for (const a of [2, 3, 5]) ex[a + '|96|be'] = sim(s, a, 96, 1);
    out.push({ t: s.t, a: s.asset, set: s.setup === 'Pullback na tendência' ? 'P' : 'R', dir: sgn(s), st: s.status[0],
      sc: s.score, al: s.align, rr: +s.rrNext.toFixed(2), ses: s.sessionGood ? 1 : 0, h: d.getUTCHours(), m: d.getUTCMinutes(), dw: d.getUTCDay(),
      fa: forca == null ? null : +forca.toFixed(5), fb: L.fB(s) ? 1 : 0, fj: L.fJ(s) ? 1 : 0, f2: L.f2(s) ? 1 : 0, f6: L.f6(s) ? 1 : 0,
      ext: e20 && a14 ? +(sgn(s) * (D1[di].c - e20) / a14).toFixed(2) : 0, stp: am ? +(s.R / am).toFixed(2) : 1,
      er: erv == null ? 0.3 : +erv.toFixed(2), vr: v24 && v480 ? +(v24 / v480).toFixed(2) : 1, ex });
  }
  fs.writeFileSync(FEAT, JSON.stringify(out));
  return out;
}

const F = features().sort((x, y) => x.t - y.t);
const diasUteis = (t0, t1) => { let n = 0; for (let t = t0; t < t1; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w > 0 && w < 6) n++; } return n; };
const T0 = F[0].t - (F[0].t % 86400), T1 = F[F.length - 1].t + 86400;
const DIAS = [diasUteis(T0, T_VAL), diasUteis(T_VAL, T_RES), diasUteis(T_RES, T1)];
const semestre = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
const parte = (t) => (t < T_VAL ? 0 : t < T_RES ? 1 : 2);

/* Regra = conjunto de condições + saída. */
function passa(r, f) {
  if (!r.ativos.includes(f.a)) return false;
  if (r.set !== '*' && f.set !== r.set) return false;
  if (r.dir && f.dir !== r.dir) return false;
  if (r.st === 'E' && f.st !== 'E') return false;
  if (r.st === 'EO' && f.st === 'S') return false;
  if (f.sc < r.sc || f.al < r.al || f.rr < r.rr) return false;
  if (r.ses && !f.ses) return false;
  if (!r.horas[f.h]) return false;
  if (r.meia && f.h >= 11 && f.m % 30 !== 0) return false;
  if (r.fa != null && f.fa != null && f.fa < r.fa) return false;
  if (r.fb && !f.fb) return false;
  if (r.fj && !f.fj) return false;
  if (r.f26 && !(f.f2 && f.f6)) return false;
  if (f.ext > r.ext) return false;
  if (f.stp < r.stp) return false;
  if (f.er < r.er) return false;
  if (f.vr < r.vr[0] || f.vr > r.vr[1]) return false;
  if (r.semSeg && f.dw === 1) return false;
  if (r.semSex && f.dw === 5) return false;
  return true;
}
function avalia(r, partes = [0, 1]) {
  const busy = {}, n = [0, 0, 0], soma = [0, 0, 0], g = [0, 0, 0], key = r.alvo + '|' + r.tempo + (r.be ? '|be' : ''), sem = {};
  for (const f of F) {
    const p = parte(f.t); if (!partes.includes(p)) continue;
    if (busy[f.a] && f.t < busy[f.a]) continue;
    if (!passa(r, f)) continue;
    const [res, fim] = f.ex[key]; busy[f.a] = fim;
    n[p]++; soma[p] += res; if (res > 0) g[p]++;
    const k = semestre(f.t); (sem[k] = sem[k] || [0, 0])[0] += res; sem[k][1]++;
  }
  const o = n.map((x, i) => ({ n: x, porDia: x / DIAS[i], media: x ? soma[i] / x : 0, rDia: soma[i] / DIAS[i], acerto: x ? g[i] / x : 0 }));
  return { o, sem };
}
/* Nota: o pior R por dia útil entre treino e validação; regra com menos do mínimo de entradas/dia em qualquer um vale nada. */
const MIN_DIA = +(process.argv[4] || 2);
/* ROBUSTO=1 (segunda rodada): a nota é o PIOR semestre de treino+validação em R por dia útil (cada semestre tem de ganhar),
   e a direção não pode ser escolhida (só compra/só venda pegou a alta do ouro e dos índices de 2023–25 e perdeu em 2026). */
const ROBUSTO = process.env.ROBUSTO === '1';
const DIAS_SEM = {}; for (let t = T0; t < T_RES; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w > 0 && w < 6) DIAS_SEM[semestre(t)] = (DIAS_SEM[semestre(t)] || 0) + 1; }
function nota(ev) {
  const [a, b] = ev.o; if (a.porDia < MIN_DIA || b.porDia < MIN_DIA) return -9 + Math.min(a.porDia, b.porDia);
  if (!ROBUSTO) return Math.min(a.rDia, b.rDia);
  let pior = Infinity; for (const k in DIAS_SEM) { if (DIAS_SEM[k] < 60) continue; const v = ev.sem[k] || [0, 0]; pior = Math.min(pior, v[0] / DIAS_SEM[k]); }
  return pior;
}

// ---------- busca ----------
let seed = +(process.argv[3] || 1); const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pickOne = (a) => a[Math.floor(rnd() * a.length)];
function aleatoria() {
  const h0 = pickOne([0, 6, 7, 8, 10, 12]), h1 = pickOne([16, 18, 20, 22, 24]), horas = Array.from({ length: 24 }, (_, h) => h >= h0 && h < h1);
  return { ativos: ASSETS.filter(() => rnd() < 0.8), set: pickOne(['*', '*', 'R', 'P']), dir: pickOne([0, 0, 1, -1]), st: pickOne(['*', 'EO', 'E']),
    sc: pickOne([0, 40, 50, 55, 60, 65, 70, 75]), al: pickOne([0, 8, 18, 30]), rr: pickOne([0, 0.5, 1, 1.5, 2]), ses: pickOne([0, 1]), horas,
    meia: pickOne([0, 0, 1]), fa: pickOne([null, null, 0, 0.0005, 0.001]), fb: pickOne([0, 1]), fj: pickOne([0, 1]), f26: pickOne([0, 1]),
    ext: pickOne([99, 3, 2.5, 2, 1.5]), stp: pickOne([0, 0.5, 0.8, 1, 1.5]), er: pickOne([0, 0, 0.1, 0.2, 0.3]), vr: [pickOne([0, 0.6, 0.8]), pickOne([99, 2, 1.5])],
    semSeg: pickOne([0, 0, 1]), semSex: pickOne([0, 0, 1]), alvo: pickOne(ALVOS), tempo: pickOne(TEMPOS), be: 0, ...(ROBUSTO ? { dir: 0 } : {}) };
}
function muta(r0) {
  const r = JSON.parse(JSON.stringify(r0)), x = aleatoria(), k = pickOne(Object.keys(x));
  if (k === 'ativos') { const a = pickOne(ASSETS); r.ativos = r.ativos.includes(a) ? r.ativos.filter((y) => y !== a) : [...r.ativos, a]; }
  else if (k === 'horas') { const h = Math.floor(rnd() * 24); r.horas[h] = !r.horas[h]; }
  else if (k === 'be') r.be = r.be ? 0 : 1;
  else r[k] = x[k];
  if (r.be && !([2, 3, 5].includes(r.alvo) && r.tempo === 96)) r.be = 0;
  return r;
}
const desc = (r) => { const hs = r.horas.map((v, h) => (v ? h : null)).filter((h) => h != null);
  return [r.ativos.length === 12 ? '12 ativos' : r.ativos.join(','), 'setup ' + r.set, r.dir ? (r.dir > 0 ? 'só compra' : 'só venda') : '', 'status ' + r.st, 'score≥' + r.sc, 'alinh≥' + r.al, 'rr≥' + r.rr,
    r.ses ? 'Londres/NY' : '', 'horas UTC ' + hs.join(','), r.meia ? ':00/:30' : '', r.fa != null ? 'força≥' + r.fa : '', r.fb ? 'DXY' : '', r.fj ? 'horárioJ' : '', r.f26 ? 'fixing+VIX' : '',
    r.ext < 99 ? 'ext≤' + r.ext : '', r.stp ? 'stop≥' + r.stp + 'ATR' : '', r.er ? 'ER≥' + r.er : '', 'vol ' + r.vr.join('–'), r.semSeg ? 'sem seg' : '', r.semSex ? 'sem sex' : '',
    'alvo ' + r.alvo + 'R', 'máx ' + r.tempo / 4 + 'h', r.be ? 'stop na entrada em +1R' : ''].filter(Boolean).join(' | '); };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const linha = (ev) => ev.o.map((x, i) => ['TREINO', 'VALID', 'RESERVA'][i] + ' ' + x.porDia.toFixed(2) + '/dia ' + fx(x.media) + 'R/op ' + fx(x.rDia) + 'R/dia acerto ' + Math.round(100 * x.acerto) + '%').join(' || ');

if (require.main === module) {
  const ITER = +(process.argv[2] || 20000);
  console.log('gatilhos', F.length, '| dias úteis treino/valid/reserva', DIAS.join('/'), '| mínimo', MIN_DIA, 'por dia');
  const base = { ativos: ASSETS, set: '*', dir: 0, st: '*', sc: 0, al: 0, rr: 0, ses: 0, horas: Array(24).fill(true), meia: 0, fa: null, fb: 0, fj: 0, f26: 0, ext: 99, stp: 0, er: 0, vr: [0, 99], semSeg: 0, semSex: 0, alvo: 3, tempo: 96, be: 0 };
  console.log('SEM FILTRO:', linha(avalia(base)));
  const top = [];
  let melhorGeral = null, iter = 0;
  const REIN = 20, POR = Math.max(1, Math.floor(ITER / REIN));
  for (let rr = 0; rr < REIN; rr++) {
    let atual = aleatoria(), ev = avalia(atual), n = nota(ev);
    for (let k = 0; k < 100; k++) { const c = aleatoria(), e = avalia(c), m = nota(e); iter++; if (m > n) { atual = c; ev = e; n = m; } }
    let temp = 0.02;
    for (let k = 0; k < POR; k++, iter++) {
      const c = muta(atual), e = avalia(c), m = nota(e);
      if (m > n || rnd() < Math.exp((m - n) / temp)) { atual = c; ev = e; n = m; }
      temp *= 0.999;
      if (!melhorGeral || n > melhorGeral.n) { melhorGeral = { r: JSON.parse(JSON.stringify(atual)), n, ev }; console.log('[' + iter + '] NOVA MELHOR nota ' + fx(n) + '  ' + linha(ev).replace(/ \|\| RESERVA.*/, '')); }
    }
    top.push({ r: atual, n, ev });
    console.log('reinício ' + (rr + 1) + '/' + REIN + ': nota ' + fx(n));
  }
  top.sort((a, b) => b.n - a.n);
  console.log('\n===== FINALISTAS (agora, e só agora, olhando a RESERVA de 2026) =====');
  const fin = top.slice(0, 8).map((x) => ({ ...x, full: avalia(x.r, [0, 1, 2]) }));
  for (const x of fin) { console.log('\nnota ' + fx(x.n) + '  ' + desc(x.r)); console.log('   ' + linha(x.full)); console.log('   semestres R/op:', Object.entries(x.full.sem).map(([k, v]) => k + ' ' + fx(v[0] / v[1]) + '(' + v[1] + ')').join(' ')); }
  fs.writeFileSync(__dirname + '/../.bt-data-mt5/lab16-final-' + (ROBUSTO ? 'rob-' : '') + MIN_DIA + '.json', JSON.stringify(fin.map((x) => ({ r: x.r, n: x.n, full: x.full })), null, 1));
}
module.exports = { F, avalia, nota, desc, linha, passa, DIAS };
