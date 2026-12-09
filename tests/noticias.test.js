/* Aviso 30 min antes das notícias fortes (scripts/noticias.js), com relógio e ntfy falsos. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pendentes, mensagem, avisaNoticias, horarioAviso } = require('../scripts/noticias.js');
const MA = globalThis.MA;

const T0 = Date.UTC(2026, 11, 4, 12, 0, 0) / 1000; // sexta 09:00 Brasília
const ATIVOS = MA.DEFAULT_ASSETS.filter((a) => a.enabled);
const EV = [
  [T0 + 5400, 'USD', 'H', 'Non-Farm Employment Change'], // 10:30: avisa às 10:00
  [T0 + 5400, 'USD', 'H', 'Unemployment Rate'],
  [T0 + 5400, 'CAD', 'H', 'Employment Change'],
  [T0 + 5400, 'USD', 'M', 'Algo médio'],                 // médio: não avisa
  [T0 + 7200, 'NZD', 'H', 'Fora da lista'],              // moeda sem ativo
  [T0 + 900, 'EUR', 'H', 'ECB'],                         // aviso perdido (08:45), notícia ainda não saiu: avisa atrasado
  [T0 - 600, 'GBP', 'H', 'Já saiu'],                     // já aconteceu: não avisa
];

test('notícias: agrupa por horário e moeda, só alto impacto e só moedas dos ativos', () => {
  const g = pendentes(EV, ATIVOS, T0 - 2400, T0 + 3 * 3600);
  assert.deepEqual(g.map((x) => x.moeda), ['EUR', 'USD', 'CAD'], 'GBP: nenhum ativo ligado usa mais');
  const usd = g.find((x) => x.moeda === 'USD');
  assert.deepEqual(usd.titulos, ['Non-Farm Employment Change', 'Unemployment Rate']);
  for (const n of ['XAUUSD', 'US30', 'EURUSD', 'USDJPY']) assert.ok(usd.afeta.includes(n), n);
  assert.ok(!usd.afeta.includes('NAS100'), 'NAS100 desligado');
  assert.ok(!usd.afeta.includes('GBPJPY'));
  const m = mensagem(usd, T0 + 3600);
  assert.equal(m.title, 'Notícia forte em 30 min: USD às 10:30 → operar XAUUSD');
  assert.match(m.message, /MELHOR ATIVO PARA OPERAR: XAUUSD. Na hora da notícia a nuvem olha ele ao vivo a cada 20 s/);
  const fala = mensagem({ ...usd, titulos: ['Fed Chair Powell Speaks'] }, T0 + 3600);
  assert.ok(!/operar/.test(fala.title), 'discurso: sem modo rápido');
  assert.equal(m.chave, '10:30 (Brasília) · USD: Non-Farm Employment Change; Unemployment Rate');
  assert.match(m.message, /travadas nesses ativos das 10:00 às 11:00/);
});

test('notícias: aviso só das 07:00 às 17:59 de Brasília (nada de madrugada)', () => {
  const brt = (h, m = 0) => Date.UTC(2026, 11, 2, h + 3, m) / 1000;
  assert.equal(horarioAviso(brt(4, 45)), false);
  assert.equal(horarioAviso(brt(6, 59)), false);
  assert.equal(horarioAviso(brt(7)), true);
  assert.equal(horarioAviso(brt(17, 59)), true);
  assert.equal(horarioAviso(brt(18)), false);
});

test('notícias: espera o horário, manda uma vez por notícia e não repete o que já está no tópico', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'not-'));
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ t: T0, calendario: { t: T0, eventos: EV } }));
  let relogio = T0;
  const enviados = [], tg = [], noTopico = [];
  const fetchFn = async (url, opts) => {
    if (url.includes('/json?poll=1')) return { text: async () => noTopico.map((m) => JSON.stringify({ event: 'message', message: m })).join('\n') };
    if (url.startsWith('https://api.telegram.org/')) { tg.push(JSON.parse(opts.body)); return { ok: true }; }
    const b = JSON.parse(opts.body); enviados.push({ ...b, em: relogio }); noTopico.push(b.message); return { ok: true };
  };
  const run = (segundos) => avisaNoticias({ dir, segundos, topic: 'meu', tg: { token: 'T', chat: '1' }, fetchFn,
    now: () => relogio, sleep: async (ms) => { relogio += ms / 1000; }, log: () => {} });
  const a = await run(5.5 * 3600);
  assert.deepEqual(a.map((m) => m.title), ['Notícia forte em 15 min: EUR às 09:15 → operar EURUSD', 'Notícia forte em 30 min: USD às 10:30 → operar XAUUSD', 'Notícia forte em 30 min: CAD às 10:30 → operar USDCAD']);
  assert.equal(enviados[0].em, T0, 'o atrasado sai na hora');
  assert.equal(enviados[1].em, T0 + 3600, 'o do payroll sai 30 min antes');
  assert.equal(enviados[1].priority, 4); assert.equal(enviados[1].topic, 'meu');
  assert.equal(tg.length, 3);
  relogio = T0; // outra rodada cobrindo a mesma janela (troca de rodada): nada repete
  const b = await run(5.5 * 3600);
  assert.equal(b.length, 0); assert.equal(enviados.length, 3);
});

test('notícias: sem tópico ou sem calendário não faz nada; aviso fora da janela fica para a próxima rodada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'not-'));
  const fetchFn = async () => { throw new Error('não deveria chamar'); };
  assert.deepEqual(await avisaNoticias({ dir, segundos: 3600, topic: 'x', fetchFn, log: () => {} }), []);
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ t: T0, calendario: { t: T0, eventos: EV } }));
  assert.deepEqual(await avisaNoticias({ dir, segundos: 3600, topic: '', fetchFn, log: () => {} }), []);
  const env = [];
  const r = await avisaNoticias({ dir, segundos: 1800, topic: 'x', now: () => T0 + 1, sleep: async () => {}, log: () => {},
    fetchFn: async (url, o) => (url.includes('poll') ? { text: async () => '' } : (env.push(o), { ok: true })) });
  assert.deepEqual(r.map((m) => m.title.split(': ')[1]), ['EUR às 09:15 → operar EURUSD'], 'payroll (aviso às 10:00) fica para a rodada seguinte');
});
