/* ZONA H1 (js/zonah1.js): topo/fundo do H1 ainda valendo, PERTO e NA ZONA, sem COMPRAR/VENDER. */
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/zonah1.js');
const MA = globalThis.MA;

const T0 = Date.UTC(2026, 11, 7, 0) / 1000; // segunda 00:00 UTC
const ASSET = { name: 'EURUSD', digits: 5 };
/* H1 em ziguezague suave em torno de 1.1000 (faixa 0.0010), com um topo claro em 1.1050 na vela 30 e um fundo em 1.0950 na 40. */
function h1(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    let c = 1.1 + 0.0005 * Math.sin(i / 3);
    if (i === 30) c = 1.104; if (i === 40) c = 1.096;
    const h = i === 30 ? 1.105 : c + 0.0005, l = i === 40 ? 1.095 : c - 0.0005;
    out.push({ t: T0 - (n - i) * 3600, o: c, h, l, c });
  }
  return out;
}
/* M15 depois do último H1: preço em p, a última vela com máxima/mínima opcional. */
const m15 = (p, ext) => Array.from({ length: 24 }, (_, i) => i - 20).map((k) => ({ t: T0 + k * 900, o: p, h: k === 3 && ext && ext.h ? ext.h : p + 0.0002, l: k === 3 && ext && ext.l ? ext.l : p - 0.0002, c: k < 0 ? 1.1 : p }));

test('ZONA H1: acha o topo e o fundo do H1 ainda valendo', () => {
  const H = h1(60), lst = MA.zonah1.niveis(m15(1.1), H, T0 + 3600, 0.001);
  assert.ok(lst.some((z) => z.lado === 1 && z.p === 1.105), 'topo 1.1050');
  assert.ok(lst.some((z) => z.lado === -1 && z.p === 1.095), 'fundo 1.0950');
});

test('ZONA H1: PERTO quando o preço está a ≤ 0,5 ATR, NA ZONA quando uma vela nova chega no nível', () => {
  const H = h1(60), now = T0 + 3600;
  assert.equal(MA.zonah1.detect(ASSET, { M15: m15(1.1), H1: H }, now), null, 'longe dos dois');
  const perto = MA.zonah1.detect(ASSET, { M15: m15(1.1046), H1: H }, now);
  assert.equal(perto.status, 'PERTO'); assert.equal(perto.lado, 'topo'); assert.equal(perto.nivel, 1.105);
  const chegou = MA.zonah1.detect(ASSET, { M15: m15(1.1045, { h: 1.1049 }), H1: H }, now);
  assert.equal(chegou.status, 'NA ZONA');
  assert.match(chegou.texto, /chegou no topo do H1 em 1\.105.*pode virar para baixo ou romper para cima/);
  assert.ok(!/COMPRAR|VENDER/.test(chegou.texto));
  const fundo = MA.zonah1.detect(ASSET, { M15: m15(1.0955, { l: 1.0951 }), H1: H }, now);
  assert.equal(fundo.status, 'NA ZONA'); assert.equal(fundo.lado, 'fundo');
  // a vela que tocou já tinha sido vista na olhada anterior: só PERTO
  assert.equal(MA.zonah1.detect(ASSET, { M15: m15(1.1045, { h: 1.1049 }), H1: H }, now, now).status, 'PERTO');
});

test('ZONA H1: nível rompido (fechamento além dele) não vale mais', () => {
  const H = h1(60);
  H[50] = { ...H[50], h: 1.106, c: 1.1055 }; // H1 fechou acima do topo
  const lst = MA.zonah1.niveis(m15(1.1), H, T0 + 3600, 0.001);
  assert.ok(!lst.some((z) => z.lado === 1 && z.p === 1.105), 'topo rompido sai');
  assert.ok(lst.some((z) => z.lado === -1 && z.p === 1.095), 'fundo continua');
});
