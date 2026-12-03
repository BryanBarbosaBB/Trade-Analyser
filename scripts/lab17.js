/* Lab 17 (03/12/2026): scalping. Stop MENOR (fração f do stop do motor) e alvo curto, saída em até 1–2 h.
   Pergunta do usuário: "reduza o TP e o SL, talvez dê bom". Spread descontado (com stop curto ele pesa mais).
   Grupos: ENTRADA de produção (8 ativos) e TODOS os gatilhos com D1/H4 a favor em Londres/NY (muitos por dia).
   Treino até 06/2025, teste depois. Uma posição por ativo. Uso: node scripts/lab17.js */
const L = require('./lab8.js');
const { V, SPREAD, CUT } = L;
const ON = new Set(['XAUUSD', 'NAS100', 'US30', 'AUDJPY', 'EURJPY', 'USDJPY', 'EURUSD', 'USDCAD']);
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
function sim(s, f, alvo, tempo) {
  const m = V[s.asset].M15, k = sgn(s), R = s.R * f, e = s.entry, sl = e - k * R, tgt = e + k * alvo * R, cost = SPREAD[s.asset] / R;
  const end = Math.min(m.length - 1, s.i + tempo);
  for (let j = s.i + 1; j <= end; j++) { const c = m[j];
    if (k > 0 ? c.l <= sl : c.h >= sl) return { r: -1 - cost, fim: c.t + 900 };
    if (k > 0 ? c.h >= tgt : c.l <= tgt) return { r: alvo - cost, fim: c.t + 900 };
  }
  return { r: k * (m[end].c - e) / R - cost, fim: m[end].t + 900 };
}
const grupos = {
  'ENTRADA (produção)': L.base.filter((s) => ON.has(s.asset) && L.fA(24)(s) && L.fB(s) && L.fJ(s)),
  'todos os gatilhos D1/H4 a favor, Londres/NY': L.raw.filter((s) => ON.has(s.asset) && s.align >= 30 && s.sessionGood),
};
const dias = (a, b) => { let n = 0; for (let t = a; t < b; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) n++; } return n; };
const T0 = Math.min(...L.raw.map((s) => s.t)), T1 = Math.max(...L.raw.map((s) => s.t));
const D = [dias(T0, CUT), dias(CUT, T1)];
const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
for (const [g, sinais] of Object.entries(grupos)) {
  console.log('\n== ' + g + ' (' + sinais.length + ' gatilhos)');
  const ord = [...sinais].sort((a, b) => a.t - b.t);
  for (const f of [1, 0.5, 0.33]) for (const alvo of [0.5, 1, 1.5, 2]) for (const tempo of [4, 8]) {
    const busy = {}, n = [0, 0], soma = [0, 0], gan = [0, 0];
    for (const s of ord) { if (busy[s.asset] && s.t < busy[s.asset]) continue; const o = sim(s, f, alvo, tempo); busy[s.asset] = o.fim; const p = s.t < CUT ? 0 : 1; n[p]++; soma[p] += o.r; if (o.r > 0) gan[p]++; }
    console.log(('stop ' + (f === 1 ? 'normal' : Math.round(f * 100) + '%')).padEnd(11), ('alvo ' + alvo + 'R').padEnd(9), ('máx ' + tempo / 4 + 'h').padEnd(7),
      '| treino', (n[0] / D[0]).toFixed(2) + '/dia', 'acerto', Math.round(100 * gan[0] / n[0]) + '%', fx(soma[0] / n[0]) + 'R/op',
      '| teste', (n[1] / D[1]).toFixed(2) + '/dia', 'acerto', Math.round(100 * gan[1] / n[1]) + '%', fx(soma[1] / n[1]) + 'R/op');
  }
}
