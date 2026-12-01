/* Laboratório 12 (01/12/2026): terceira rodada de ideias sobre a ENTRADA de produção (fixing + VIX + força + DXY + horário).
   Regra definida ANTES de rodar: filtro aprovado só se (1) a média em R melhora no treino E no teste, (2) mantém ≥ 50% dos
   sinais e (3) melhora em pelo menos 4 dos 7 semestres. Só velas fechadas antes do sinal.
   IDEIAS
     T20/T60  momento do D1 (Moskowitz et al. 2012, TSMOM): fechamento de ontem × 20/60 dias atrás a favor
     ER       eficiência da tendência no H1 (Kaufman): |deslocamento|/caminho das últimas 24 velas ≥ 0,30
     VH/VL    volatilidade H1 (ATR 24 velas ÷ ATR 480 velas): VH corta > 1,5 (choque) | VL corta < 0,8 (mercado parado)
     STOP     stop pequeno demais: R ≥ 1 ATR(14) do M15
     RN       número redondo (Osler 2003) entre a entrada e +1R: corta
     EXT      preço esticado: distância da EMA20 do D1 > 2,5 ATR(14) do D1, a favor da operação: corta
     ADR      dia esgotado: amplitude do dia até agora > 1,0 ATR(14) do D1: corta
     A3       força das moedas a favor em 8 h, 24 h e 72 h ao mesmo tempo
     AG       força a favor com folga: diferença ≥ 0,10%
   Uso: node scripts/lab12.js */
const L = require('./lab8.js');
const { base, fA, fB, fJ, CUT, V } = L;
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const atr = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const prod = base.filter((s) => fA(24)(s) && fB(s) && fJ(s));
function pick(f) { const busy = {}, out = []; for (const s of [...prod].sort((a, b) => a.t - b.t)) { if (!f(s)) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; out.push(s); } return out; }
const avg = (a) => a.reduce((x, s) => x + s.out.tp3.r, 0) / (a.length || 1);
const ref = pick(() => true), SEMS = [...new Set(ref.map((s) => sem(s.t)))].sort();
const refTr = avg(ref.filter((s) => s.t < CUT)), refTe = avg(ref.filter((s) => s.t >= CUT)), refSem = Object.fromEntries(SEMS.map((k) => [k, avg(ref.filter((s) => sem(s.t) === k))]));
console.log('produção:', ref.length, 'sinais | treino', fx(refTr), '| teste', fx(refTe));
function linha(nome, f) {
  const sel = pick(f), tr = sel.filter((s) => s.t < CUT), te = sel.filter((s) => s.t >= CUT);
  const melhores = SEMS.filter((k) => { const x = sel.filter((s) => sem(s.t) === k); return x.length && avg(x) > refSem[k]; }).length;
  const ok = avg(tr) > refTr && avg(te) > refTe && sel.length >= ref.length / 2 && melhores >= 4;
  console.log((ok ? 'APROVA ' : '       ') + nome.padEnd(8), 'n', String(sel.length).padStart(3), '| treino', String(tr.length).padStart(3), fx(avg(tr)), '| teste', String(te.length).padStart(3), fx(avg(te)), '| semestres melhores', melhores + '/7');
  return ok;
}
// ---- features ----
const d1prev = (s) => { const d = V[s.asset].D1; return { d, i: idx(d, s.t - 86400) }; };
const tsm = (n) => (s) => { const { d, i } = d1prev(s); if (i < n) return true; return sgn(s) * (d[i].c - d[i - n].c) > 0; };
const er = (s) => { const h = V[s.asset].H1, i = idx(h, s.t - 3600); if (i < 25) return true; let p = 0; for (let j = i - 23; j <= i; j++) p += Math.abs(h[j].c - h[j - 1].c); return p ? Math.abs(h[i].c - h[i - 24].c) / p >= 0.3 : true; };
const volr = (s) => { const h = V[s.asset].H1, i = idx(h, s.t - 3600); const a = atr(h, i, 24), b = atr(h, i, 480); return a && b ? a / b : 1; };
const stopOk = (s) => { const m = V[s.asset].M15, a = atr(m, s.i - 1, 14); return a ? s.R >= a : true; };
const passo = (s) => { const p = s.entry; if (s.asset.endsWith('JPY')) return 1; if (s.asset === 'XAUUSD') return 10; if (s.asset === 'NAS100') return 100; if (s.asset === 'US30') return 500; return 0.01; };
const rn = (s) => { const st = passo(s), k = sgn(s), a = s.entry, b = s.entry + k * s.R; const lo = Math.min(a, b), hi = Math.max(a, b); const n = Math.ceil(lo / st) * st; return !(n > lo && n < hi); };
const ema = (c, i, n) => { if (i < n * 3) return null; const k = 2 / (n + 1); let e = c[i - n * 3].c; for (let j = i - n * 3 + 1; j <= i; j++) e = c[j].c * k + e * (1 - k); return e; };
const ext = (s) => { const { d, i } = d1prev(s); const e = ema(d, i, 20), a = atr(d, i, 14); if (!e || !a) return true; return !(sgn(s) * (d[i].c - e) > 2.5 * a); };
const adr = (s) => { const { d, i } = d1prev(s); const a = atr(d, i, 14); if (!a) return true; const m = V[s.asset].M15, d0 = d[i].t + 86400; let hi = -Infinity, lo = Infinity; for (let j = s.i - 1; j >= 0 && m[j].t >= d0; j--) { hi = Math.max(hi, m[j].h); lo = Math.min(lo, m[j].l); } return !(hi - lo > a); };
const a3 = (s) => fA(8)(s) && fA(72)(s);
const FXP = ['GBPJPY', 'CADJPY', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD', 'USDCAD'];
const ag = (s) => { if (!FXP.includes(s.asset)) return true; const st = L.strength(s.t, 24), b = s.asset.slice(0, 3), q = s.asset.slice(3); if (st[b] == null) return true; return sgn(s) * (st[b] - st[q]) >= 0.001; };
const R = {};
R.T20 = linha('T20', tsm(20)); R.T60 = linha('T60', tsm(60)); R.ER = linha('ER', er);
R.VH = linha('VH', (s) => volr(s) <= 1.5); R.VL = linha('VL', (s) => volr(s) >= 0.8);
R.STOP = linha('STOP', stopOk); R.RN = linha('RN', rn); R.EXT = linha('EXT', ext); R.ADR = linha('ADR', adr);
R.A3 = linha('A3', a3); R.AG = linha('AG', ag);
const aprov = Object.keys(R).filter((k) => R[k]);
console.log('aprovados:', aprov.join(', ') || 'nenhum');
module.exports = { tsm, er, volr, stopOk, rn, ext, adr, a3, ag, pick, linha };
