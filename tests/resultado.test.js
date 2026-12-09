/* RESULTADO INSTANTÂNEO do Fed (scripts/resultado.js): lê a decisão no site oficial, compara com o esperado e avisa uma vez. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('../scripts/resultado.js');

const T = Date.UTC(2026, 11, 9, 19) / 1000; // FOMC 16:00 Brasília
const COMUNICADO = (acao, a, b) => '<html><p>In support of its goals, the Committee decided to ' + acao + ' the target range for the federal funds rate ' +
  (acao === 'maintain' ? 'at ' : 'by 1/4 percentage point to ') + a + ' to ' + b + ' percent. In considering…</p></html>';

test('Fed: endereço do dia e leitura da decisão (frações e hífen inseparável)', () => {
  assert.equal(F.urlFed(T), 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm');
  assert.deepEqual(F.lerFed(COMUNICADO('lower', '3-1/2', '3‑3/4')), { acao: 'lower', de: 3.5, ate: 3.75 });
  assert.deepEqual(F.lerFed(COMUNICADO('maintain', '4-1/4', '4-1/2')), { acao: 'maintain', de: 4.25, ate: 4.5 });
  assert.deepEqual(F.lerFed(COMUNICADO('raise', '4', '4-1/4')), { acao: 'raise', de: 4, ate: 4.25 });
  assert.equal(F.lerFed('<html>Page not found</html>'), null);
});

test('Fed: compara com o esperado e diz o lado do ouro', () => {
  const r = { acao: 'raise', de: 4, ate: 4.25 };
  assert.equal(F.mensagemFed(T, r, 4.25, 4).title, 'AGUARDE: Fed veio como esperado');
  assert.match(F.mensagemFed(T, r, 4.25, 4).message, /^NÃO ENTRE AINDA/);
  assert.equal(F.mensagemFed(T, r, 4.5, 4).title, 'COMPRAR XAUUSD: Fed mais brando que o esperado');
  assert.equal(F.mensagemFed(T, r, 4.0, 4).title, 'VENDER XAUUSD: Fed mais duro que o esperado');
  assert.match(F.mensagemFed(T, r, 4.0, 4).message, /^VENDER XAUUSD agora/);
  assert.equal(F.mensagemFed(T, r, 4.25, 4).chave, 'RESULTADO 16:00 (Brasília): FED SUBIU 4–4,25%');
});

test('Fed: consulta o site a cada 1 s desde 5 s antes, avisa assim que sai e não repete', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fed-'));
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ calendario: { eventos: [[T, 'USD', 'H', 'Federal Funds Rate'], [T + 1800, 'USD', 'H', 'FOMC Press Conference']] } }));
  let relogio = T - 1200;
  const avisos = [], topico = [], fed = [];
  const fetchFn = async (url, opts) => {
    if (url.includes('faireconomy')) return { json: async () => [{ title: 'Federal Funds Rate', country: 'USD', date: '2026-12-09T14:00:00-05:00', forecast: '4.25%', previous: '4.00%' }] };
    if (url.includes('/json?poll=1')) return { text: async () => topico.map((m) => JSON.stringify({ message: m })).join('\n') };
    if (url.startsWith('https://ntfy.sh/')) { const b = JSON.parse(opts.body); avisos.push({ ...b, em: relogio }); topico.push(b.message); return { ok: true }; }
    fed.push(relogio - T);
    return relogio - T >= 3 ? { ok: true, text: async () => COMUNICADO('raise', '4', '4-1/4') } : { ok: false, text: async () => 'not found' };
  };
  const roda = () => F.vigiaResultado({ dir, segundos: 3600, topic: 'meu', fetchFn, now: () => relogio, sleep: async (ms) => { relogio += ms / 1000; }, log: () => {} });
  assert.equal((await roda()).length, 1);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].em, T + 3, 'avisou 3 s depois do anúncio');
  assert.equal(avisos[0].title, 'AGUARDE: Fed veio como esperado');
  assert.deepEqual(fed, [-5, -4, -3, -2, -1, 0, 1, 2, 3]);
  relogio = T - 1200; await roda();
  assert.equal(avisos.length, 1, 'não repete');
});
