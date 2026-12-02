/* Lab 14 (02/12/2026): quais ativos e horários dão lucro? ENTRADA de produção (todos os filtros, inclusive EXT e STOP),
   uma posição por ativo, saída TP3, custo do spread. Treino até 06/2025, teste depois.
   Também: sinais da madrugada (04–08 Brasília) entrando só às 08:00 se ainda valerem (preço sem tocar stop nem TP1).
   Uso: node scripts/lab14.js */
const { pick, ext, stopOk } = require('./lab12.js');
const L = require('./lab8.js');
const { CUT, V } = L;
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const all = pick((s) => ext(s) && stopOk(s));
const st = (a) => { const n = a.length, r = a.reduce((x, s) => x + s.out.tp3.r, 0); const w = a.filter((s) => s.out.tp3.r > 0).length; return String(n).padStart(4) + ' ' + fx(r / (n || 1)) + ' tot ' + (r >= 0 ? '+' : '') + r.toFixed(1).padStart(5) + ' acerto ' + (n ? Math.round(100 * w / n) : 0) + '%'; };
const linha = (k, a) => console.log(k.padEnd(12), 'TREINO', st(a.filter((s) => s.t < CUT)), '| TESTE', st(a.filter((s) => s.t >= CUT)));
console.log('\n=== TODOS ==='); linha('todos', all);
console.log('\n=== POR ATIVO ===');
const atv = [...new Set(all.map((s) => s.asset))].sort();
for (const a of atv) {
  const d = V[a].D1, n = d.length; let m = 0; for (let i = n - 250; i < n; i++) m += (d[i].h - d[i].l) / d[i].c; // amplitude diária média (1 ano)
  linha(a, all.filter((s) => s.asset === a)); console.log('             amplitude diária média ' + (100 * m / 250).toFixed(2) + '%');
}
console.log('\n=== POR HORA DE BRASÍLIA (vela do gatilho) ===');
for (let h = 0; h < 24; h++) { const a = all.filter((s) => (new Date(s.t * 1000).getUTCHours() + 21) % 24 === h); if (a.length) linha(String(h).padStart(2) + 'h', a); }
console.log('\n=== JPY × resto ===');
linha('pares JPY', all.filter((s) => /JPY$/.test(s.asset))); linha('outros', all.filter((s) => !/JPY$/.test(s.asset)));
module.exports = { all };
