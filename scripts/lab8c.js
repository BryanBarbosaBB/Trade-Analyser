/* Lab 8c (01/12/2026): com os filtros novos (fixing, VIX, força das moedas, DXY, horário), dá para baixar o score mínimo
   da ENTRADA e ter mais sinais sem perder qualidade? Grade pequena definida antes: 65, 70, 75 (atual).
   Aproximação: o histórico não guarda a trava "nível forte à frente"; para score < 75 ela não é conferida. */
const { raw, f2, f6, fA, fB, fJ, CUT } = require('./lab8.js');
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
const dias = (lo, hi) => { const ts = raw.filter((s) => s.t >= lo && s.t < hi).map((s) => s.t); return (Math.max(...ts) - Math.min(...ts)) / 86400 * 5 / 7; };
const DT = dias(0, CUT), DE = dias(CUT, Infinity);
function st(f) {
  const busy = {}, rs = [];
  for (const s of [...raw].sort((a, b) => a.t - b.t)) { if (!f(s) || !s.out.tp3) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; rs.push([s.t, s.out.tp3.r]); }
  const g = (p, d) => { const r = rs.filter((x) => p(x[0])).map((x) => x[1]); return String(r.length).padStart(4) + ' (' + (r.length / d).toFixed(2) + '/dia) ' + fx(r.reduce((a, b) => a + b, 0) / (r.length || 1)) + ' total ' + r.reduce((a, b) => a + b, 0).toFixed(0) + 'R'; };
  const sems = [...new Set(rs.map((x) => sem(x[0])))].sort().slice(1);
  return 'TREINO ' + g((t) => t < CUT, DT) + ' | TESTE ' + g((t) => t >= CUT, DE) + ' | ' + sems.map((k) => { const r = rs.filter((x) => sem(x[0]) === k).map((x) => x[1]); return fx(r.reduce((a, b) => a + b, 0) / (r.length || 1)); }).join(' ');
}
const filtros = (s) => f2(s) && f6(s) && fA(24)(s) && fB(s) && fJ(s);
const ok = (s) => s.sessionGood && s.align >= 30 && s.rrNext >= 1;
console.log('ENTRADA atual (75) + filtros      ', st((s) => s.status === 'ENTRADA' && filtros(s)));
for (const m of [70, 65]) console.log(('score >= ' + m + ' + filtros').padEnd(34), st((s) => (s.status === 'ENTRADA' || (ok(s) && s.score >= m && s.score < 75)) && filtros(s)));
console.log('só a faixa 70–74 + filtros         ', st((s) => s.status !== 'ENTRADA' && ok(s) && s.score >= 70 && s.score < 75 && filtros(s)));
console.log('só a faixa 65–69 + filtros         ', st((s) => s.status !== 'ENTRADA' && ok(s) && s.score >= 65 && s.score < 70 && filtros(s)));
