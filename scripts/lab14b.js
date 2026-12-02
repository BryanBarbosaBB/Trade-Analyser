/* Lab 14b (02/12/2026): o usuário acorda às 08:00 de Brasília. Sinais da madrugada (gatilho 04:00–07:59 Brasília = 07–11 UTC)
   ainda valem se entrar às 08:00? Simula entrar na abertura da vela das 11:00 UTC com o mesmo stop e TP3 do sinal, só se até
   lá o preço não tocou stop nem TP1. Variante: só se o preço ainda estiver a no máximo 0,5R / 1R além da entrada original.
   Saída vela a vela no M15 (SL e alvo na mesma vela = SL), 24 h sem saída fecha a mercado, custo do spread. */
const { all } = require('./lab14.js');
const L = require('./lab8.js'); const { CUT, V, SPREAD } = L;
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
const st = (a) => { const n = a.length, r = a.reduce((x, y) => x + y, 0); return String(n).padStart(3) + ' ' + fx(r / (n || 1)) + ' tot ' + r.toFixed(1); };
const mad = all.filter((s) => new Date(s.t * 1000).getUTCHours() < 11);
const res = { orig: [[], []], ok: [[], []], r05: [[], []], r1: [[], []] }; let mortos = 0;
for (const s of mad) {
  const m = V[s.asset].M15, k = s.dir === 'compra' ? 1 : -1, d = new Date(s.t * 1000);
  const t8 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11) / 1000;
  const p = s.t < CUT ? 0 : 1; res.orig[p].push(s.out.tp3.r);
  let j = s.i + 1, vivo = true;
  for (; j < m.length && m[j].t < t8; j++) { const c = m[j]; if ((k > 0 ? c.l <= s.sl : c.h >= s.sl) || (k > 0 ? c.h >= s.tp1 : c.l <= s.tp1)) { vivo = false; break; } }
  if (!vivo || j >= m.length) { mortos++; continue; }
  const e = m[j].o, R = k * (e - s.sl); if (R <= 0) { mortos++; continue; }
  let r = null; const end = Math.min(m.length - 1, j + 96);
  for (let q = j; q <= end; q++) { const c = m[q]; if (k > 0 ? c.l <= s.sl : c.h >= s.sl) { r = -1; break; } if (k > 0 ? c.h >= s.tp3 : c.l <= s.tp3) { r = k * (s.tp3 - e) / R; break; } }
  if (r == null) r = k * (m[end].c - e) / R;
  r -= SPREAD[s.asset] / R;
  const extra = k * (e - s.entry) / s.R; // quanto já andou a favor, em R original
  res.ok[p].push(r); if (extra <= 0.5) res.r05[p].push(r); if (extra <= 1) res.r1[p].push(r);
}
console.log('sinais da madrugada:', mad.length, '| já resolvidos (stop ou TP1) antes das 08:00:', mortos);
for (const k of Object.keys(res)) console.log(k.padEnd(5), 'TREINO', st(res[k][0]), '| TESTE', st(res[k][1]));
