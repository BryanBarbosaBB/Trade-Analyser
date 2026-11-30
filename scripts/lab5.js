/* Laboratório 5 (30/11/2026): qual "POSSÍVEL ENTRADA" (gatilho que não virou ENTRADA) vale avisar?
   Usa backtest-result-mt5.json (todo gatilho de 3,5 anos, 12 ativos). Treino até 06/2025, teste depois. */
const fs = require('fs'); globalThis.localStorage = { getItem: () => null, setItem() {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'setups', 'backtest']) require('../js/' + f + '.js');
const MA = globalThis.MA, all = JSON.parse(fs.readFileSync(__dirname + '/../backtest-result-mt5.json'));
const CUT = Date.UTC(2025, 6, 1) / 1000, TOP = ['XAUUSD', 'NAS100', 'US30', 'EURJPY', 'EURUSD'];
const days = (p) => { const ts = all.filter((s) => (p === 'tr' ? s.t < CUT : s.t >= CUT)).map((s) => s.t); return (Math.max(...ts) - Math.min(...ts)) / 86400 * 5 / 7; };
const D = { tr: days('tr'), te: days('te') };
console.log('gatilhos', all.length, 'align valores', [...new Set(all.map((s) => s.align))].sort((a, b) => a - b).join(','));
const row = (nm, f, vs = ['tp3', 'tp2', 'tp1']) => {
  for (const v of vs) {
    const o = ['tr', 'te'].map((p) => { const st = MA.backtest.stats(all, v, (s) => f(s) && (p === 'tr' ? s.t < CUT : s.t >= CUT));
      return `${st.n.toString().padStart(5)} (${(st.n / D[p]).toFixed(1)}/dia) ${(100 * st.winRate).toFixed(0)}% ${st.avgR >= 0 ? '+' : ''}${st.avgR.toFixed(3)}R dd ${st.maxDD.toFixed(0)}`; });
    console.log(nm.padEnd(46), v.padEnd(4), 'TREINO', o[0], '| TESTE', o[1]);
  }
};
const E = (s) => s.status === 'ENTRADA', base = (s) => !E(s) && s.sessionGood;
row('ENTRADA (regra atual)', E);
row('ENTRADA ou possível: D1/H4 a favor, sessão, qualquer', (s) => s.sessionGood && s.align >= 30);
row('P1 possível: D1/H4 a favor, sessão', (s) => base(s) && s.align >= 30);
row('P2 P1 + score>=65', (s) => base(s) && s.align >= 30 && s.score >= 65);
row('P3 P1 + score<75 (só faltou score)', (s) => base(s) && s.align >= 30 && s.score < 75 && s.rrNext >= 1);
row('P4 P1 + score>=75 (bloqueado por nível)', (s) => base(s) && s.align >= 30 && s.score >= 75);
row('P5 P1 + caminho livre >=1R', (s) => base(s) && s.align >= 30 && s.rrNext >= 1);
row('P6 P1 + caminho livre >=1.5R', (s) => base(s) && s.align >= 30 && s.rrNext >= 1.5);
row('P7 só um de D1/H4 a favor, sessão, score>=65', (s) => base(s) && s.align > 0 && s.align < 30 && s.score >= 65);
row('P8 qualquer gatilho na sessão', base);
row('P1 nos 5 ativos', (s) => base(s) && s.align >= 30 && TOP.includes(s.asset));
row('P5 nos 5 ativos', (s) => base(s) && s.align >= 30 && s.rrNext >= 1 && TOP.includes(s.asset));
console.log('--- cortes extras ---');
const P1 = (s) => base(s) && s.align >= 30;
row('P1 pullback', (s) => P1(s) && s.setup.startsWith('Pull'), ['tp3']);
row('P1 rompimento', (s) => P1(s) && s.setup.startsWith('Romp'), ['tp3']);
row('P1 score>=85', (s) => P1(s) && s.score >= 85, ['tp3']);
row('P1 score>=90', (s) => P1(s) && s.score >= 90, ['tp3']);
for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) row('P1 ' + a.name, (s) => P1(s) && s.asset === a.name, ['tp3']);
