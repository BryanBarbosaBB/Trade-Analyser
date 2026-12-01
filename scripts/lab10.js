/* Laboratório 10 (01/12/2026): taxa de acerto × lucro por tipo de alvo, na ENTRADA de produção (fixing + VIX + A+B+J).
   Pergunta: dá para acertar mais de 50% sem perder o lucro? Regra (antes de rodar): troca o alvo só se a média em R
   melhorar no treino E no teste. Mesma simulação conservadora do lab8 (SL e alvo na mesma vela = SL; 24 h fecha a mercado).
   Uso: node scripts/lab10.js */
const L = require('./lab8.js');
const { base, fA, fB, fJ, CUT, V, SPREAD, MAX } = L;
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
function alvoR(s, mult) { // alvo fixo em múltiplos de R
  const m = V[s.asset].M15, k = sgn(s), R = s.R, e = s.entry, cost = SPREAD[s.asset] / R, end = Math.min(m.length - 1, s.i + MAX), tgt = e + k * mult * R;
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= s.sl : c.h >= s.sl) return k * (s.sl - e) / R - cost;
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return mult - cost; }
  return k * (m[end].c - e) / R - cost;
}
function pick(f) { const busy = {}, out = []; for (const s of [...base].sort((a, b) => a.t - b.t)) { if (!f(s)) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; out.push(s); } return out; }
const sel = pick((s) => fA(24)(s) && fB(s) && fJ(s));
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
function st(rs) { const n = rs.length, w = rs.filter((r) => r > 0).length; let seq = 0, mx = 0; for (const r of rs) { seq = r > 0 ? 0 : seq + 1; mx = Math.max(mx, seq); }
  const avgW = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0) / (w || 1), avgL = -rs.filter((r) => r <= 0).reduce((a, b) => a + b, 0) / ((n - w) || 1);
  return { n, avg: rs.reduce((a, b) => a + b, 0) / (n || 1), win: w / (n || 1), mx, be: avgL / (avgW + avgL) }; }
function linha(nome, val) {
  const tr = st(sel.filter((s) => s.t < CUT).map(val)), te = st(sel.filter((s) => s.t >= CUT).map(val)), all = st(sel.map(val));
  console.log(nome.padEnd(24), 'TREINO', fx(tr.avg), 'ac', (Math.round(100 * tr.win) + '%').padStart(4), '| TESTE', fx(te.avg), 'ac', (Math.round(100 * te.win) + '%').padStart(4),
    '| TUDO ac', (Math.round(100 * all.win) + '%').padStart(4), 'precisa', (Math.round(100 * all.be) + '%').padStart(4), 'pior seq. de perdas', all.mx);
}
console.log('ENTRADA com todos os filtros:', sel.length, 'sinais (treino', sel.filter((s) => s.t < CUT).length, '/ teste', sel.filter((s) => s.t >= CUT).length + ')');
for (const k of ['tp05', 'tp1', 'tp2', 'tp3', 'parcial']) linha('backtest ' + k, (s) => s.out[k].r);
for (const m of [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4]) linha('alvo fixo ' + m + 'R', (s) => alvoR(s, m));
