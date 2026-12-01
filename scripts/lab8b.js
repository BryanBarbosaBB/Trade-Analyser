/* Lab 8b (01/12/2026): os filtros do lab8 (A força das moedas 24 h, B DXY, J sazonalidade) também servem para a
   POSSÍVEL ENTRADA (gatilho com D1/H4 a favor na sessão, que não passou em tudo)? Uso: node scripts/lab8b.js */
const { raw, f2, f6, fA, fB, fJ, CUT } = require('./lab8.js');
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
function st(sel, f) {
  const busy = {}, rs = [];
  for (const s of [...sel].sort((a, b) => a.t - b.t)) { if (!f(s) || !s.out.tp3) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; rs.push([s.t, s.out.tp3.r]); }
  const g = (p) => { const r = rs.filter((x) => p(x[0])).map((x) => x[1]); return String(r.length).padStart(4) + ' ' + fx(r.reduce((a, b) => a + b, 0) / (r.length || 1)); };
  const sems = [...new Set(rs.map((x) => sem(x[0])))].sort().slice(1);
  return 'TREINO ' + g((t) => t < CUT) + ' | TESTE ' + g((t) => t >= CUT) + ' | ' + sems.map((k) => g((t) => sem(t) === k).split(' ').pop()).join(' ');
}
const ABJ = (s) => fA(24)(s) && fB(s) && fJ(s);
const P = raw.filter((s) => s.status !== 'ENTRADA' && s.sessionGood && s.align >= 30 && f2(s) && f6(s));
console.log('POSSÍVEL base               ', st(P, () => true));
console.log('POSSÍVEL + A                ', st(P, fA(24)));
console.log('POSSÍVEL + A+B+J            ', st(P, ABJ));
console.log('POSSÍVEL score>=65 + A+B+J  ', st(P, (s) => s.score >= 65 && ABJ(s)));
console.log('POSSÍVEL caminho>=1R + A+B+J', st(P, (s) => s.rrNext >= 1 && ABJ(s)));
console.log('POSSÍVEL caminho>=1R + A    ', st(P, (s) => s.rrNext >= 1 && fA(24)(s)));
