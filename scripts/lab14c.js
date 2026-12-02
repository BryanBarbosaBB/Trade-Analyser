/* Lab 14c (02/12/2026): ENTRADA à noite (18:00–20:59 Brasília = 21–24 UTC, entre o fim de Nova York e a Ásia) dá lucro?
   Roda o motor no histórico MT5 tratando 21–24 UTC como sessão boa (fora isso igual à produção) e grava .bt-data-mt5/noite.json.
   Depois: BT_FILE=.bt-data-mt5/noite.json node scripts/lab14c.js resumo */
const fs = require('fs'), path = require('path');
if (process.argv[2] !== 'resumo') {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'setups', 'backtest']) require('../js/' + f + '.js');
  const MA = globalThis.MA, orig = MA.an.sessions;
  MA.an.sessions = (t) => { const s = orig(t), h = new Date(t * 1000).getUTCHours(); return h >= 21 && s.label !== 'Mercado fechado' ? { active: ['Noite'], label: 'Noite', good: true } : s; };
  const s = structuredClone(MA.DEFAULT_SETTINGS), all = [];
  for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) {
    const full = JSON.parse(fs.readFileSync(path.join(__dirname, '../.bt-data-mt5', a.name + '.json')));
    const asset = Object.assign({}, a, { spread: Math.max(full.spread || 0, a.spread || 0) });
    const t0 = Date.now(); const sig = MA.backtest.run(asset, full, s, () => {}); all.push(...sig);
    console.log(a.name, sig.length, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  fs.writeFileSync(path.join(__dirname, '../.bt-data-mt5/noite.json'), JSON.stringify(all));
} else {
  const { pick, ext, stopOk } = require('./lab12.js'); const { CUT } = require('./lab8.js');
  const fx = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
  const st = (a) => { const n = a.length, r = a.reduce((x, s) => x + s.out.tp3.r, 0); return String(n).padStart(4) + ' ' + fx(r / (n || 1)) + ' tot ' + r.toFixed(1); };
  const sel = pick((s) => ext(s) && stopOk(s)), noite = sel.filter((s) => new Date(s.t * 1000).getUTCHours() >= 21), dia = sel.filter((s) => new Date(s.t * 1000).getUTCHours() < 21);
  console.log('NOITE 18–21 Brasília TREINO', st(noite.filter((s) => s.t < CUT)), '| TESTE', st(noite.filter((s) => s.t >= CUT)));
  console.log('dia (conferência)    TREINO', st(dia.filter((s) => s.t < CUT)), '| TESTE', st(dia.filter((s) => s.t >= CUT)));
}
