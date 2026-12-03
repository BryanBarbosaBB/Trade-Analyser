/* Lab 15 (03/12/2026): quinta rodada sobre a ENTRADA de produção (8 ativos, todos os filtros, agenda real:
   04–08 Brasília em toda vela M15, depois só velas :00/:30; TP3; uma posição por ativo).
   Regra fixada ANTES de rodar (igual ao lab12): filtro aprovado só se melhora a média em R no treino E no teste,
   mantém ≥ 50% dos sinais e melhora em ≥ 4 dos 7 semestres. Saídas: aprovada só se melhora treino E teste.
   Uso: node scripts/lab15.js */
const L = require('./lab8.js');
const { fA, fB, fJ, CUT, V, SPREAD, MAX } = L;
const { ext, stopOk } = require('./lab12.js');
const MA = globalThis.MA;
const ON = new Set(MA.DEFAULT_ASSETS.filter((a) => a.enabled).map((a) => a.name));
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
const sem = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? 'a' : 'b'); };
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const agenda = (s) => { const d = new Date(s.t * 1000), h = d.getUTCHours(), m = d.getUTCMinutes(); return h >= 7 && h <= 20 && (h < 11 || m % 30 === 0); };
const prod = L.base.filter((s) => ON.has(s.asset) && agenda(s) && fA(24)(s) && fB(s) && fJ(s) && ext(s) && stopOk(s));
function pick(f, res = (s) => s.out.tp3) { const busy = {}, out = []; for (const s of [...prod].sort((a, b) => a.t - b.t)) { if (!f(s)) continue; if (busy[s.asset] && s.t < busy[s.asset]) continue; const o = res(s); busy[s.asset] = o.exitT; out.push({ s, r: o.r }); } return out; }
const avg = (a) => a.reduce((x, o) => x + o.r, 0) / (a.length || 1);
const ref = pick(() => true), SEMS = [...new Set(ref.map((o) => sem(o.s.t)))].sort();
const part = (a) => [a.filter((o) => o.s.t < CUT), a.filter((o) => o.s.t >= CUT)];
const [rTr, rTe] = part(ref), refSem = Object.fromEntries(SEMS.map((k) => [k, avg(ref.filter((o) => sem(o.s.t) === k))]));
const hit = (a) => Math.round(100 * a.filter((o) => o.r > 0).length / (a.length || 1)) + '%';
console.log('PRODUÇÃO', ref.length, 'sinais, acerto', hit(ref), '| treino', rTr.length, fx(avg(rTr)), '| teste', rTe.length, fx(avg(rTe)), '| total', fx(ref.reduce((x, o) => x + o.r, 0)) + 'R');
function linha(nome, f, res, saida) {
  const sel = pick(f, res), [tr, te] = part(sel);
  const mel = SEMS.filter((k) => { const x = sel.filter((o) => sem(o.s.t) === k); return x.length && avg(x) > refSem[k]; }).length;
  const ok = avg(tr) > avg(rTr) && avg(te) > avg(rTe) && (saida || (sel.length >= ref.length / 2 && mel >= 4));
  console.log((ok ? 'APROVA ' : '       ') + nome.padEnd(30), 'n', String(sel.length).padStart(3), 'acerto', hit(sel).padStart(4), '| treino', String(tr.length).padStart(3), fx(avg(tr)), '| teste', String(te.length).padStart(3), fx(avg(te)), '| total', fx(sel.reduce((x, o) => x + o.r, 0)).padStart(7), '| sem', mel + '/7');
  return ok;
}
console.log('\n-- recortes (só leitura) --');
const grupos = {
  setup: (s) => s.setup, direção: (s) => s.dir, 'score': (s) => (s.score >= 90 ? '90+' : s.score >= 85 ? '85-89' : '75-84'),
  'dia da semana': (s) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(s.t * 1000).getUTCDay()],
  'hora UTC': (s) => { const h = new Date(s.t * 1000).getUTCHours(); return h < 11 ? '07-10' : h < 14 ? '11-13' : h < 17 ? '14-16' : '17-20'; },
  'caminho livre (rrNext)': (s) => (s.rrNext >= 2 ? '>=2' : s.rrNext >= 1.5 ? '1.5-2' : '<1.5'),
};
for (const [g, f] of Object.entries(grupos)) { const b = {}; for (const o of ref) (b[f(o.s)] = b[f(o.s)] || []).push(o);
  for (const k of Object.keys(b).sort()) { const [tr, te] = part(b[k]); console.log(g.padEnd(22), k.padEnd(24), 'n', String(b[k].length).padStart(3), 'acerto', hit(b[k]).padStart(4), '| treino', fx(avg(tr)), '| teste', fx(avg(te)), '| total', fx(b[k].reduce((x, o) => x + o.r, 0))); } }
console.log('\n-- filtros --');
linha('só Rompimento com reteste', (s) => s.setup === 'Rompimento com reteste');
linha('só Pullback na tendência', (s) => s.setup === 'Pullback na tendência');
linha('score >= 85', (s) => s.score >= 85);
linha('caminho livre >= 1,5R', (s) => s.rrNext >= 1.5);
linha('caminho livre >= 2R', (s) => s.rrNext >= 2);
linha('sem segunda-feira', (s) => new Date(s.t * 1000).getUTCDay() !== 1);
linha('sem sexta-feira', (s) => new Date(s.t * 1000).getUTCDay() !== 5);
linha('sem 17-20 UTC (14-17h BR)', (s) => new Date(s.t * 1000).getUTCHours() < 17);
// ---- saídas: alvo fixo em xR, stop móvel tardio ----
function sim(s, alvoR, beEm) {
  const m = V[s.asset].M15, k = sgn(s), R = s.R, e = s.entry, cost = SPREAD[s.asset] / R, tgt = e + k * alvoR * R;
  let stop = s.sl; const end = Math.min(m.length - 1, s.i + MAX);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= stop : c.h >= stop) return { r: k * (stop - e) / R - cost, exitT: c.t };
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return { r: alvoR - cost, exitT: c.t };
    const fav = k > 0 ? c.h - e : e - c.l; if (beEm && fav >= beEm * R) stop = k > 0 ? Math.max(stop, e + 0.1 * R) : Math.min(stop, e - 0.1 * R);
  }
  return { r: k * (m[end].c - e) / R - cost, exitT: m[end].t };
}
console.log('\n-- saídas --');
for (const a of [2, 2.5, 3, 4, 5]) linha('alvo fixo ' + a + 'R', () => true, (s) => sim(s, a), true);
linha('TP3 do motor + stop no +0,1R ao chegar a 2R', () => true, (s) => sim(s, Math.abs(s.tp3 - s.entry) / s.R, 2), true);
linha('alvo 4R + stop no +0,1R ao chegar a 2R', () => true, (s) => sim(s, 4, 2), true);
module.exports = { prod, pick, linha, sim };
