/* MODO NOTÍCIA (scripts/reacao.js): reação à notícia forte, com relógio, Yahoo, Twelve Data e ntfy falsos. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('../scripts/reacao.js');

const TEV = Date.UTC(2026, 11, 4, 13, 30) / 1000; // payroll, 10:30 Brasília

/* Velas de 1 min: 4 h calmas (faixa ~a) em torno de p0; depois do anúncio, o preço anda `salto` em `rampa` min e fica lá. */
function velas(p0, a, salto, ate, rampa = 2) {
  const out = [];
  for (let t = TEV - 4 * 3600; t < ate; t += 60) {
    const k = t < TEV ? 0 : Math.min(1, (t - TEV + 60) / (rampa * 60)), c = p0 + salto * k;
    out.push({ t, o: c, h: c + a / 2, l: c - a / 2, c });
  }
  return out;
}
const yahoo = (v) => ({ chart: { result: [{ timestamp: v.map((c) => c.t), indicators: { quote: [{ open: v.map((c) => c.o), high: v.map((c) => c.h), low: v.map((c) => c.l), close: v.map((c) => c.c) }] } }] } });
const td = (v) => ({ values: v.map((c) => ({ datetime: new Date(c.t * 1000).toISOString().slice(0, 19).replace('T', ' '), open: c.o, high: c.h, low: c.l, close: c.c })) });

// USD caiu: EUR/GBP/AUD/ouro sobem, USDJPY/USDCAD caem (~10 ATR do M5)
const CENARIO = {
  EURUSD: [1.08, 0.0001, 0.0045], GBPUSD: [1.295, 0.00012, 0.005], AUDUSD: [0.657, 0.00008, 0.0026],
  USDJPY: [161, 0.02, -0.5], USDCAD: [1.4265, 0.00012, -0.0075], XAUUSD: [3660, 0.8, 68],
};
const SIM = { EURUSD: 'EURUSD=X', GBPUSD: 'GBPUSD=X', AUDUSD: 'AUDUSD=X', USDJPY: 'JPY=X', USDCAD: 'CAD=X' };

test('modo notícia: USD caiu forte em todos os pares -> COMPRAR EURUSD, VENDER USDCAD… com stop no preço de antes', () => {
  const now = TEV + 5 * 60 + 20, med = {};
  for (const [n, [p0, a, s]] of Object.entries(CENARIO)) med[n] = R.medida(velas(p0, a, s, now), TEV, now);
  const s = R.decide(['USD', 'CAD'], med);
  assert.equal(s.moeda, 'USD');
  assert.equal(s.dir, 'caiu');
  assert.equal(s.concordam, 6);
  const op = Object.fromEntries(s.ops.map((o) => [o.par, o]));
  assert.equal(op.EURUSD.acao, 'COMPRAR');
  assert.equal(op.USDCAD.acao, 'VENDER');
  assert.equal(op.USDJPY.acao, 'VENDER');
  assert.equal(op.XAUUSD.acao, 'COMPRAR');
  assert.equal(op.USDCAD.sl, 1.4265, 'stop = preço de antes da notícia');
  assert.equal(op.USDCAD.tp, +(op.USDCAD.entry - (op.USDCAD.sl - op.USDCAD.entry)).toFixed(5), 'alvo 1R');
  assert.equal(op.USDCAD.pips, 75);
  const m = R.mensagem({ t: TEV, titulos: ['USD Non-Farm Employment Change'] }, s);
  assert.match(m.title, /^NOTÍCIA: .*VENDER USDCAD/);
  assert.equal(m.chave, 'NOTÍCIA 10:30 (Brasília): USD caiu forte');
  assert.match(m.message, /NÃO VALIDADO/);
});

test('modo notícia: sem sinal se o movimento é pequeno, se os pares não concordam ou antes de 5 min', () => {
  const now = TEV + 6 * 60, fraco = {}, misto = {};
  for (const [n, [p0, a, s]] of Object.entries(CENARIO)) {
    fraco[n] = R.medida(velas(p0, a, s / 100, now), TEV, now); // ~0,5 ATR (o salto todo é ~45–60 ATR)
    misto[n] = R.medida(velas(p0, a, ['EURUSD', 'USDCAD', 'XAUUSD'].includes(n) ? s : -s, now), TEV, now); // metade de cada lado
  }
  assert.equal(R.decide(['USD'], fraco), null);
  assert.equal(R.decide(['USD'], misto), null);
  // notícia só do CAD: decide pelo único par com CAD
  const cad = R.decide(['CAD'], { USDCAD: misto.USDCAD });
  assert.equal(cad.moeda, 'CAD');
  assert.deepEqual(cad.ops.map((o) => o.acao + ' ' + o.par), ['VENDER USDCAD']);
  // sem preço de antes da notícia (buraco de mais de 10 min) não mede
  const v = velas(1.08, 0.0001, 0.0045, now).filter((c) => c.t < TEV - 15 * 60 || c.t >= TEV);
  assert.equal(R.medida(v, TEV, now), null);
});

test('modo notícia: só notícia forte, das 08:00 às 17:59 de Brasília, com moeda dos pares', () => {
  const ev = [[TEV, 'USD', 'H', 'NFP'], [TEV, 'CAD', 'H', 'Emprego'], [TEV, 'USD', 'M', 'Médio'], [TEV + 3600, 'NZD', 'H', 'Fora'],
    [Date.UTC(2026, 11, 4, 9, 0) / 1000, 'EUR', 'H', 'Madrugada']];
  const g = R.grupos(ev, TEV - 3600, TEV + 3 * 3600);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].moedas, ['USD', 'CAD']);
  assert.equal(R.grupos(ev, TEV + R.FIM, TEV + 7200).length, 0, 'janela já passou');
});

test('modo notícia: espera 5 min, olha a cada minuto até sair o sinal, avisa uma vez e não repete', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reac-'));
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ calendario: { eventos: [[TEV, 'USD', 'H', 'Non-Farm Employment Change']] } }));
  let relogio = TEV - 600;
  const avisos = [], noTopico = [], buscas = [];
  const fetchFn = async (url, opts) => {
    if (url.includes('/json?poll=1')) return { text: async () => noTopico.map((m) => JSON.stringify({ message: m })).join('\n') };
    if (url.startsWith('https://ntfy.sh/')) { const b = JSON.parse(opts.body); avisos.push({ ...b, em: relogio }); noTopico.push(b.message); return { ok: true }; }
    buscas.push(relogio);
    // rampa lenta (300 min): ~1 ATR aos 5 min, passa de 2 ATR só por volta do 10º minuto
    const n = Object.keys(SIM).find((k) => url.includes(encodeURIComponent(SIM[k])));
    const [p0, a, s] = CENARIO[n || 'XAUUSD'], v = velas(p0, a, s, relogio, 300);
    return { json: async () => (n ? yahoo(v) : td(v)) };
  };
  const roda = (segundos) => R.vigiaReacao({ dir, segundos, topic: 'meu', key: 'K', fetchFn, now: () => relogio,
    sleep: async (ms) => { relogio += ms / 1000; }, log: () => {} });
  const enviados = await roda(3600);
  assert.equal(enviados.length, 1);
  assert.equal(avisos.length, 1);
  assert.ok(avisos[0].em > TEV + 5 * 60 && avisos[0].em <= TEV + 15 * 60, 'aviso entre 5 e 15 min depois');
  const olhadas = buscas.length / 6; // 6 pares por olhada
  assert.ok(olhadas >= 3 && olhadas <= 11, 'olhou a cada minuto até o sinal (' + olhadas + ')');
  assert.match(avisos[0].title, /COMPRAR EURUSD/);
  assert.ok(avisos[0].em >= TEV + 7 * 60, 'não avisou nos primeiros minutos (ainda fraco)');
  // outra rodada na mesma janela: já está no tópico, não repete
  relogio = TEV + 10 * 60;
  await roda(3600);
  assert.equal(avisos.length, 1);
});
