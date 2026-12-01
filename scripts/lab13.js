/* Lab 13 (01/12/2026): quais velas a agenda deve olhar? ENTRADA de produção (todos os filtros, inclusive EXT e STOP do lab12)
   separada pela vela do gatilho: :00/:30 das 11–21 UTC (o que a agenda antiga via), :15/:45 das 11–21 UTC e 07–11 UTC.
   Regra: a agenda passa a olhar um grupo só se ele for positivo no treino E no teste. Uso: node scripts/lab13.js */
const { pick, ext, stopOk } = require('./lab12.js');
const { fA, fB, fJ, CUT } = require('./lab8.js');
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const all = pick((s) => ext(s) && stopOk(s));
const grupo = (s) => { const d = new Date(s.t * 1000), h = d.getUTCHours(), m = d.getUTCMinutes(); if (h < 11) return '07–11 UTC (04–08 Brasília)'; return m % 30 === 0 ? ':00/:30 11–21 UTC (agenda antiga)' : ':15/:45 11–21 UTC'; };
const g = {}; for (const s of all) (g[grupo(s)] = g[grupo(s)] || []).push(s);
const st = (a) => String(a.length).padStart(4) + ' ' + fx(a.reduce((x, s) => x + s.out.tp3.r, 0) / (a.length || 1));
console.log('todas'.padEnd(34), 'TREINO', st(all.filter((s) => s.t < CUT)), '| TESTE', st(all.filter((s) => s.t >= CUT)));
for (const k of Object.keys(g).sort()) console.log(k.padEnd(34), 'TREINO', st(g[k].filter((s) => s.t < CUT)), '| TESTE', st(g[k].filter((s) => s.t >= CUT)));
