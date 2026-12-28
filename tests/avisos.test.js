'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/plano.js');
const A = require('../scripts/avisos.js');
const T = Date.parse('2026-12-17T00:30:00Z') / 1000; // 16/12 21:30 de Brasília
const ev = (o) => ({ t: T, moeda: 'AUD', imp: 'H', titulo: 'Employment Change', prev: '21.5K', ant: '-43.5K', ...o });
const velas = (now, f = 0.0004) => Array.from({ length: 50 }, (_, i) => ({ t: now - (50 - i) * 300, l: 0.64, h: 0.64 + f, c: 0.6402 }));

test('calendário: fuso e impacto', () => {
  const [e] = A.parseFF([{ title: 'Employment Change', country: 'AUD', date: '2026-12-16T19:30:00-05:00', impact: 'High', forecast: '21.5K', previous: '-43.5K' }, { title: 'x', country: 'AUD', date: '2026-12-16T19:30:00-05:00', impact: 'Holiday' }]);
  assert.deepStrictEqual(e, ev({}));
  assert.throws(() => A.parseFF({}));
});
test('plano: mínimo, ATR e preços', () => {
  const a = P.ATIVOS.AUD;
  assert.deepStrictEqual(P.plano(a, null), { dist: 10, sl: 15, tp: 22.5, medido: false });
  assert.strictEqual(P.plano(a, 0.0002).dist, 10);
  assert.strictEqual(P.plano(a, 0.0006).dist, 15);
  assert.strictEqual(P.plano(P.ATIVOS.USD, 3.55).dist, 89);
  const n = P.niveis(a, P.plano(a, null), 0.64, 0.6401);
  assert.deepStrictEqual(n, { buy: { entra: '0.64110', sl: '0.63960', tp: '0.64335' }, sell: { entra: '0.63900', sl: '0.64050', tp: '0.63675' } });
});
test('lote: o SL custa o risco escolhido em cada ativo', () => {
  const R = { sl: 100, tp: 150 }, f = (m, atr, preco, r = R) => { const a = P.ATIVOS[m], l = P.lote(a, P.plano(a, atr, r), r, preco); return l && [l.lote, Math.round(l.sl), Math.round(l.tp), Math.round(l.pior)]; };
  assert.deepStrictEqual(f('AUD', null), [0.47, 71, 106, 99]);      // 15 pips x US$ 10
  assert.deepStrictEqual(f('USD', 3.55, 4000), [0.06, 80, 120, 90]); // ouro: 133,5 + 30 pips
  assert.deepStrictEqual(f('JPY', null, 160), [0.88, 66, 99, 99]); // 12 + 8 pips
  assert.deepStrictEqual(f('CAD', null, 1.45), [0.63, 65, 98, 100]); // USDCAD: distância mínima sobe para 15 (spread de notícia)
  assert.strictEqual(f('JPY', null, null), null);
  assert.strictEqual(f('AUD', null, null, { sl: 1, tp: 2 })[0], 0);
  // o spread da notícia manda: emprego/inflação/juros = 8 × o normal, o resto 4 ×; a distância nunca fica abaixo de 0,75 × ele
  const cad = P.ATIVOS.CAD, forte = P.spreadNoticia(cad, [{ titulo: 'Employment Change' }], 0);
  assert.strictEqual(forte, 16); assert.strictEqual(P.spreadNoticia(cad, [{ titulo: 'Retail Sales' }], 0), 8);
  assert.strictEqual(P.spreadNoticia(cad, [{ titulo: 'Retail Sales' }], 5), 20); // o MT5 mostra 5 pips agora
  assert.strictEqual(P.plano(cad, null, undefined, forte).dist, 12); // spread >= 2 x dist abre as duas ordens sozinho
  assert.deepStrictEqual(f('AUD', null, null, { sl: 50, tp: 100 }), [0.23, 35, 69, 48]);
});
test('histórico: payroll tem vantagem possível, FOMC e Canadá não', () => {
  const h = (moeda, titulo) => P.historico({ moeda, itens: [{ titulo }] }).ok;
  assert.strictEqual(h('USD', 'Non-Farm Employment Change'), true);
  assert.strictEqual(h('USD', 'FOMC Meeting Minutes'), false);
  assert.strictEqual(h('CAD', 'Employment Change'), false);
  assert.strictEqual(h('AUD', 'Employment Change'), null);
});
test('avisos: 15 e 5 min, uma vez só, sem juntar os dois', () => {
  const E = [ev({}), ev({ titulo: 'Unemployment Rate' }), ev({ imp: 'M', moeda: 'USD' })];
  const q = (s, env) => A.devidos(E, T - s, env).map((x) => x.min);
  assert.deepStrictEqual(q(901), []);
  assert.deepStrictEqual(q(900), [15]);
  assert.deepStrictEqual(q(301), [15]);
  assert.deepStrictEqual(q(300), [5]);
  assert.deepStrictEqual(q(0), []);
  assert.deepStrictEqual(q(200, { [T + '|AUD|5']: 1 }), []);
});
test('mensagem: ativo na frente, discurso não arma ordem, madrugada sem som', () => {
  const g = P.grupos([ev({})])[0], m = A.mensagem(g, 5, { preco: 0.64, atr: 0.0002 }, T - 300, { sl: 100, tp: 150 });
  assert.strictEqual(m.title, 'AUDUSD: COLOQUE AS ORDENS, 5 min (AUD 21:30)');
  assert.match(m.message, /BUY STOP 100 pontos acima ~0\.64100/);
  assert.strictEqual(m.priority, 5);
  assert.match(m.message, /SL 150 pontos \| TP 225 pontos\nLOTE 0\.37 \(SL US\$ 56, TP US\$ 83; pior caso com spread US\$ 100\)/);
  assert.match(A.mensagem(P.grupos([ev({ titulo: 'RBA Press Conference' })])[0], 5, null, T - 300).message, /Não arme/);
  const boj = P.grupos([ev({ moeda: 'JPY', titulo: 'BOJ Policy Rate', t: T + 3 * 3600 })])[0], s = A.mensagem(boj, 5, null, boj.t - 300);
  assert.strictEqual(s.priority, 2); assert.match(s.message, /não tem hora exata/);
});
test('medida recusa preço parado', () => {
  assert.ok(Math.abs(A.medida(velas(T), T).atr - 0.0004) < 1e-9);
  assert.strictEqual(A.medida(velas(T - 3600), T), null);
});
test('troca de rodada espera os avisos', () => {
  assert.strictEqual(A.podeTrocar([ev({})], T - 15 * 60 - 800), true);
  assert.strictEqual(A.podeTrocar([ev({})], T - 15 * 60 - 600), false);
  assert.strictEqual(A.podeTrocar([ev({})], T - 60), false);
  assert.strictEqual(A.podeTrocar([ev({})], T), true);
});
test('mede a cada 15 min, 5 min na última hora e 1 min nos últimos 20', async () => {
  let now = T - 2 * 3600, n = 0;
  const fetchFn = async () => { n++; return { json: async () => ({ values: velas(now).map((v) => ({ datetime: new Date(v.t * 1000).toISOString().slice(0, 19).replace('T', ' '), high: v.h, low: v.l, close: v.c })) }) }; };
  const cx = { fetchFn, now: () => now, log() {}, tentou: {}, key: 'k' }, ag = { eventos: [ev({})], tCal: T };
  const ate = async (s) => { n = 0; for (; now < T - s; now += 10) await A.passo(ag, cx); return n; };
  assert.strictEqual(await ate(3600), 4);
  assert.strictEqual(await ate(1800), 6);
  await ate(1200);
  assert.ok(await ate(910) >= 4);
});
test('passo: manda os 2 avisos mesmo sem preço; ntfy fora do ar tenta de novo', async () => {
  let now = T - 1000, cai = true; const env = [];
  const fetchFn = async (u, o) => {
    if (u.startsWith('https://ntfy.sh')) { if (cai) { cai = false; throw new Error('fora'); } env.push(JSON.parse(o.body)); return { ok: true }; }
    throw new Error('sem rede');
  };
  const cx = { fetchFn, now: () => now, log() {}, tentou: {}, topic: 'x' }, ag = { eventos: [ev({})], tCal: T };
  for (; now < T + 60; now += 10) await A.passo(ag, cx);
  assert.strictEqual(env.length, 2);
  assert.match(env[0].title, /15 min/); assert.match(env[1].title, /COLOQUE AS ORDENS, 5 min/);
});
