/* Laboratório 6 (30/11/2026): entrar a mercado no gatilho OU esperar o preço recuar um pouco (ordem limite)?
   Pedido do usuário: a entrada do sinal às vezes fica "no pico" (ex.: USDCAD compra em 1.42891).
   Para cada gatilho do histórico MT5 (backtest-result-mt5.json + velas em .bt-data-mt5), simula uma ordem limite em
   entrada − f·R (compra; + na venda), válida por W velas M15. Mesmo SL e mesmo TP3 do sinal. Resultado em R da
   própria operação (risco fixo por operação: o stop fica mais curto, o lote maior). Sinal sem execução = 0.
   Conservador: vela que toca a ordem e o SL ao mesmo tempo conta como SL; sem saída em 24 h fecha a mercado.
   Uso: node scripts/lab6.js */
const fs = require('fs'); globalThis.localStorage = { getItem: () => null, setItem() {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'setups', 'backtest']) require('../js/' + f + '.js');
const MA = globalThis.MA, all = JSON.parse(fs.readFileSync(__dirname + '/../backtest-result-mt5.json'));
const CUT = Date.UTC(2025, 6, 1) / 1000, MAX = 96;
const velas = {}, spread = {};
for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) {
  const f = JSON.parse(fs.readFileSync(__dirname + '/../.bt-data-mt5/' + a.name + '.json'));
  velas[a.name] = f.M15; spread[a.name] = Math.max(f.spread || 0, a.spread || 0);
}

/* f = recuo em R (0 = a mercado), W = velas de espera. */
function sim(sig, f, W) {
  const m = velas[sig.asset], s = sig.dir === 'compra' ? 1 : -1, R0 = sig.R;
  const L = sig.entry - s * f * R0, R = Math.abs(L - sig.sl), cost = spread[sig.asset] / R;
  let j = sig.i + 1, filled = f === 0;
  const end = Math.min(m.length - 1, sig.i + MAX);
  if (!filled) {
    for (; j <= Math.min(end, sig.i + W); j++) {
      const k = m[j];
      if (s > 0 ? k.h >= sig.tp3 : k.l <= sig.tp3) return null;        // foi embora sem recuar: perdeu o sinal
      if (s > 0 ? k.l <= L : k.h >= L) {
        filled = true;
        if (s > 0 ? k.l <= sig.sl : k.h >= sig.sl) return { r: -1 - cost }; // mesma vela tocou o SL
        j++; break;
      }
    }
    if (!filled) return null;
  }
  for (; j <= end; j++) {
    const k = m[j];
    if (s > 0 ? k.l <= sig.sl : k.h >= sig.sl) return { r: -1 - cost };
    if (s > 0 ? k.h >= sig.tp3 : k.l <= sig.tp3) return { r: s * (sig.tp3 - L) / R - cost };
  }
  return { r: s * (m[end].c - L) / R - cost };
}

const E = (s) => s.status === 'ENTRADA';
const P = (s) => !E(s) && s.sessionGood && s.align >= 30;
const fmt = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
for (const [nome, filtro] of [['ENTRADA', E], ['POSSÍVEL ENTRADA', P]]) {
  console.log('\n== ' + nome + ' ==   (por sinal = média com os não executados valendo 0)');
  for (const [f, W] of [[0, 0], [0.15, 8], [0.25, 4], [0.25, 8], [0.25, 16], [0.33, 8], [0.33, 16], [0.5, 8], [0.5, 16]]) {
    const out = ['tr', 'te'].map((p) => {
      const sigs = all.filter((s) => filtro(s) && (p === 'tr' ? s.t < CUT : s.t >= CUT));
      const rs = sigs.map((s) => sim(s, f, W)), ok = rs.filter(Boolean);
      const soma = ok.reduce((a, x) => a + x.r, 0), win = ok.filter((x) => x.r > 0).length;
      return `n ${String(sigs.length).padStart(4)} exec ${String(Math.round(100 * ok.length / sigs.length)).padStart(3)}% acerto ${String(Math.round(100 * win / (ok.length || 1))).padStart(2)}% por trade ${fmt(soma / (ok.length || 1))}R por sinal ${fmt(soma / sigs.length)}R total ${soma.toFixed(0).padStart(4)}R`;
    });
    console.log((f === 0 ? 'a mercado' : 'limite −' + f + 'R ' + W + ' velas').padEnd(22), 'TREINO', out[0], '| TESTE', out[1]);
  }
}
