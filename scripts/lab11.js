/* Lab 11 (01/12/2026): POSSÍVEL ENTRADA contra o fluxo (força das moedas 24 h ou dólar DXY contra a operação) × a favor.
   Pergunta do usuário: parar de avisar sinal contra o fluxo. Uso: node scripts/lab11.js */
const { raw, f2, f6, fA, fB, CUT } = require('./lab8.js');
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
function st(sel, f) {
  const busy = {}, rs = [];
  for (const s of [...sel].sort((a, b) => a.t - b.t)) { if (!f(s) || !s.out.tp3) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; rs.push([s.t, s.out.tp3.r]); }
  const g = (p) => { const r = rs.filter((x) => p(x[0])).map((x) => x[1]); return String(r.length).padStart(5) + ' ' + fx(r.reduce((a, b) => a + b, 0) / (r.length || 1)) + ' ac ' + Math.round(100 * r.filter((x) => x > 0).length / (r.length || 1)) + '%'; };
  return 'TREINO ' + g((t) => t < CUT) + ' | TESTE ' + g((t) => t >= CUT);
}
const P = raw.filter((s) => s.status !== 'ENTRADA' && s.sessionGood && s.align >= 30 && f2(s) && f6(s));
const flui = (s) => fA(24)(s) && fB(s);
console.log('POSSÍVEL todas           ', st(P, () => true));
console.log('POSSÍVEL a favor do fluxo', st(P, flui));
console.log('POSSÍVEL contra o fluxo  ', st(P, (s) => !flui(s)));
const E = raw.filter((s) => s.status === 'ENTRADA' && f2(s) && f6(s));
console.log('gatilhos de ENTRADA contra o fluxo (hoje viram POSSÍVEL)', st(E, (s) => !flui(s)));
