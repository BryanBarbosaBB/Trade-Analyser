/* Laboratório 9 (01/12/2026): com todos os filtros em produção, sobra algum corte consistente por ativo, dia da semana
   ou setup? Regra definida antes: só corta o que perde no treino E no teste, com pelo menos 20 operações em cada. */
const { raw, f2, f6, fA, fB, fJ, CUT } = require('./lab8.js');
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const prod = (s) => s.status === 'ENTRADA' && f2(s) && f6(s) && fA(24)(s) && fB(s) && fJ(s);
const sel = []; { const busy = {}; for (const s of [...raw].sort((a, b) => a.t - b.t)) { if (!prod(s) || !s.out.tp3) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; busy[s.asset] = s.out.tp3.exitT; sel.push(s); } }
const g = (arr) => { const r = arr.map((s) => s.out.tp3.r); return String(r.length).padStart(3) + ' ' + fx(r.reduce((a, b) => a + b, 0) / (r.length || 1)); };
const linha = (nome, f) => { const a = sel.filter(f); const tr = a.filter((s) => s.t < CUT), te = a.filter((s) => s.t >= CUT);
  const corta = tr.length >= 20 && te.length >= 20 && g(tr).endsWith('') && tr.reduce((x, s) => x + s.out.tp3.r, 0) < 0 && te.reduce((x, s) => x + s.out.tp3.r, 0) < 0;
  console.log(nome.padEnd(16), 'TREINO', g(tr), '| TESTE', g(te), corta ? '  <- CORTAR' : ''); };
console.log('produção:', sel.length, 'operações');
console.log('== ativo =='); for (const a of [...new Set(sel.map((s) => s.asset))].sort()) linha(a, (s) => s.asset === a);
console.log('== dia (UTC) =='); ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].forEach((d, i) => linha(d, (s) => new Date(s.t * 1000).getUTCDay() === i));
console.log('== setup =='); for (const k of ['Pull', 'Romp']) for (const d of ['compra', 'venda']) linha(k + ' ' + d, (s) => s.setup.startsWith(k) && s.dir === d);
console.log('== score =='); for (const [a, b] of [[75, 80], [80, 85], [85, 90], [90, 101]]) linha(a + '–' + (b - 1), (s) => s.score >= a && s.score < b);
console.log('== caminho livre (R) =='); for (const [a, b] of [[1, 1.5], [1.5, 2], [2, 3], [3, 99]]) linha(a + '–' + b, (s) => s.rrNext >= a && s.rrNext < b);
