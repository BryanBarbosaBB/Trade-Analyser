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
  assert.deepStrictEqual(P.plano(a, null), { dist: 10, sl: 20, tp: 40, medido: false });
  assert.strictEqual(P.plano(a, 0.0002).dist, 10);
  assert.strictEqual(P.plano(a, 0.0006).dist, 15);
  assert.strictEqual(P.plano(P.ATIVOS.USD, 3.55).dist, 89);
  const n = P.niveis(a, P.plano(a, null), 0.64, 0.6401);
  assert.deepStrictEqual(n, { buy: { entra: '0.64110', sl: '0.63910', tp: '0.64510' }, sell: { entra: '0.63900', sl: '0.64100', tp: '0.63500' } });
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
  const g = P.grupos([ev({})])[0], m = A.mensagem(g, 5, { preco: 0.64, atr: 0.0002 }, T - 300);
  assert.strictEqual(m.title, 'AUDUSD: COLOQUE AS ORDENS, 5 min (AUD 21:30)');
  assert.match(m.message, /BUY STOP 100 pontos acima ~0\.64100/);
  assert.strictEqual(m.priority, 5);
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
test('botão Atualizar: mede uma vez por pedido', async () => {
  let now = T - 5000, n = 0;
  const fetchFn = async (u) => { if (u.includes('ntfy')) return { text: async () => '{"id":"a","event":"message"}\n' }; n++; return { json: async () => ({ values: velas(now).map((v) => ({ datetime: new Date(v.t * 1000).toISOString().slice(0, 19).replace('T', ' '), high: v.h, low: v.l, close: v.c })) }) }; };
  const cx = { fetchFn, now: () => now, log() {}, vistos: new Set(), key: 'k' }, ag = { eventos: [ev({})], medidas: {} };
  assert.strictEqual(await A.pedido(ag, cx), true); assert.strictEqual(ag.medidas.AUDUSD.preco, 0.6402); assert.strictEqual(ag.t, now);
  now += 60; assert.strictEqual(await A.pedido(ag, cx), false); assert.strictEqual(n, 1);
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
