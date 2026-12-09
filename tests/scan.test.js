/* Testes da varredura automática (rodar: node --test tests/) com uma Twelve Data falsa. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runScan, needsFetch, aindaVale, resultado } = require('../scripts/scan.js');
const MA = globalThis.MA;

const STEP = { '15min': 900, '1h': 3600, '1day': 86400 };
const NOW = Date.UTC(2026, 10, 18, 14, 0, 0) / 1000; // quarta, 14:00 UTC (Londres + NY)

/* Passeio aleatório determinístico por símbolo, com vela ainda aberta no fim (deve ser descartada). */
function fakeSeries(symbol, interval, size, now) {
  let seed = [...symbol + interval].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const step = STEP[interval], last = Math.floor(now / step) * step;
  let p = 100;
  const values = [];
  // horários sem fim de semana (o mercado real e o MT5 não têm; MA.data.parse tira os que a Twelve Data manda)
  const fds = (t) => { const d = new Date(t * 1000), w = d.getUTCDay(), h = d.getUTCHours(); return w === 6 || (w === 0 && h < 21) || (w === 5 && h >= 21); };
  const tempos = [];
  for (let t = last; tempos.length < size; t -= step) if (interval === '1day' ? ![0, 6].includes(new Date(t * 1000).getUTCDay()) : !fds(t)) tempos.unshift(t);
  for (let i = size - 1; i >= 0; i--) {
    const t = tempos[size - 1 - i], o = p;
    p = Math.max(1, p * (1 + (rnd() - 0.48) * 0.004 * Math.sqrt(step / 900)));
    const iso = new Date(t * 1000).toISOString();
    values.push({ datetime: interval === '1day' ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' '),
      open: String(o), high: String(Math.max(o, p) * 1.0005), low: String(Math.min(o, p) * 0.9995), close: String(p) });
  }
  return { status: 'ok', values };
}

/* Yahoo falso: fechamentos diários com índice = ETF × 41 (^NDX) ou × 100 (^DJI); o de hoje vale outra proporção (não pode ser usado). */
function fakeYahoo(url, now) {
  const sym = decodeURIComponent(url.split('/chart/')[1].split('?')[0]), k = { '^NDX': 41, '^DJI': 100 }[sym] || 1;
  const d0 = Math.floor(now / 86400) * 86400, ts = [3, 2, 1, 0].map((i) => d0 - i * 86400 + 14.5 * 3600);
  return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ close: ts.map((t, i) => 100 * k * (i === 3 && k > 1 ? 1.1 : 1)) }] } }] } };
}

function fakeFetch(log, now) {
  return async (url, opts) => {
    if (url.startsWith('https://ntfy.sh')) { log.ntfy.push(JSON.parse(opts.body)); return { ok: true }; }
    if (url.startsWith('https://api.telegram.org/')) { (log.tg = log.tg || []).push({ url, ...JSON.parse(opts.body) }); return { ok: true }; }
    if (url.includes('faireconomy.media')) { log.ffCalls = (log.ffCalls || 0) + 1; return { ok: true, json: async () => log.ff || [] }; }
    if (url.includes('finance.yahoo.com')) { (log.yahoo = log.yahoo || []).push(url); return { json: async () => fakeYahoo(url, now) }; }
    const q = new URL(url).searchParams;
    log.td.push(q.get('symbol') + ' ' + q.get('interval'));
    return { json: async () => fakeSeries(q.get('symbol'), q.get('interval'), +q.get('outputsize'), now) };
  };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
const quiet = process.env.DBG ? console.log : () => {};
const noThrottle = async () => {};

test('needsFetch: só busca quando uma vela nova pode ter fechado', () => {
  const c = [{ t: 1000 * 900 }];
  assert.equal(needsFetch([], 'M15', 0), true);
  assert.equal(needsFetch(c, 'M15', 1000 * 900 + 1799), false);
  assert.equal(needsFetch(c, 'M15', 1000 * 900 + 1800), true);
});

test('varredura: grava resumo e velas, e o site reproduz a mesma análise', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const out = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  const enabled = MA.DEFAULT_ASSETS.filter((a) => a.enabled), soForca = MA.DEFAULT_ASSETS.filter((a) => !a.enabled && a.forca).length;
  assert.equal(out.assets.length, enabled.length);
  assert.equal(out.requests, enabled.length * 3 + soForca, 'M15/H1/D1 dos ativos + H1 dos pares só da força');
  assert.equal(soForca, 4);
  assert.ok(!out.assets.some((a) => ['GBPJPY', 'CADJPY', 'GBPUSD', 'AUDUSD'].includes(a.name)), 'pares que perderam no histórico saíram');
  assert.deepEqual(out.errors, {});
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8'));
  assert.equal(saved.t, NOW);
  assert.deepEqual(Object.keys(saved.forca.EURUSD).sort(), ['AUD', 'CAD', 'EUR', 'GBP', 'JPY', 'USD'], 'força das moedas guardada por ativo');

  // o que o site faz (js/app.js fullResult): refaz a análise com as velas salvas e o horário da varredura
  for (const s of saved.assets) {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'velas', s.name + '.json'), 'utf8'));
    const un = (a) => a.map(([t, o, h, l, c]) => ({ t, o, h, l, c }));
    const data = { M15: un(v.M15), H1: un(v.H1), D1: un(v.D1) };
    assert.ok(data.M15.at(-1).t + 900 <= NOW, 'vela aberta descartada');
    data.H4 = MA.data.resample(data.H1, 14400, 3600, saved.t);
    const site = Object.assign({}, MA.DEFAULT_SETTINGS, { forca: saved.forca[s.name], dxy: saved.dxy, vix: saved.vix }); // como em js/app.js
    const r = MA.setups.analyzeAsset(MA.DEFAULT_ASSETS.find((a) => a.name === s.name), data, site, saved.t);
    if (!s.proxy) assert.deepEqual(r.best ? r.best.missing : null, s.best ? s.best.missing : null, s.name); // NAS100/US30: escala testada à parte
    assert.equal(r.score, s.score, s.name);
    assert.equal(r.status, s.status, s.name);
    assert.equal(r.best ? r.best.name + r.best.dir : null, s.best ? s.best.name + s.best.dir : null, s.name);
  }

  // mesma hora de novo: nada para buscar
  const again = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  assert.equal(again.requests, 0);
  // 30 min depois: só M15 (o H1 ainda não fechou outra vela, o D1 é do mesmo dia)
  const later = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW + 1800), now: NOW + 1800, throttle: noThrottle, log: quiet });
  assert.equal(later.requests, enabled.length);
  // 1 h depois: M15 + H1
  const hour = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW + 3600), now: NOW + 3600, throttle: noThrottle, log: quiet });
  assert.equal(hour.requests, enabled.length * 2 + soForca);
});

test('varredura: ENTRADA avisa uma vez, guarda no histórico e só rearma quando o sinal some', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const real = MA.setups.analyzeAsset;
  let force = true;
  // força uma ENTRADA no EURUSD, sem mexer no resto do motor
  MA.setups.analyzeAsset = (asset, data, s, now) => {
    const r = real(asset, data, s, now);
    if (force && asset.name === 'EURUSD' && r.best) { r.best.status = 'ENTRADA'; r.status = 'ENTRADA'; }
    if (!force && asset.name === 'EURUSD' && r.best) { r.best.status = 'OBSERVAR'; r.status = 'OBSERVAR'; }
    return r;
  };
  try {
    const run = (now) => runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    const a = await run(NOW);
    assert.ok(a.assets.find((x) => x.name === 'EURUSD').best, 'dados sintéticos precisam ter setup no EURUSD');
    assert.equal(log.ntfy.length, 1);
    assert.match(log.ntfy[0].title, /^ENTRADA .* EURUSD/);
    assert.equal(log.ntfy[0].topic, 't');
    assert.equal(a.history.length, 1);
    await run(NOW + 1800);
    await run(NOW + 6 * 3600);
    assert.equal(log.ntfy.length, 1, 'o mesmo sinal ainda ativo não repete, nem depois de horas');
    force = false;
    const b = await run(NOW + 6 * 3600 + 1800);
    assert.equal(log.ntfy.length, 1, 'sinal sumiu: não avisa');
    assert.deepEqual(Object.keys(b.alerted).filter((k) => k.startsWith('EURUSD|')), [], 'sinal sumiu: aviso rearmado');
    force = true;
    const c = await run(NOW + 7 * 3600);
    assert.equal(log.ntfy.length, 2, 'gatilho novo depois de rearmar: avisa de novo');
    assert.equal(c.history.length, 2);
  } finally { MA.setups.analyzeAsset = real; }
});

test('varredura: erro de um ativo usa as velas anteriores e não derruba os outros', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  const ok = fakeFetch(log, NOW + 1800);
  const flaky = async (url, o) => (url.includes('XAU') ? { json: async () => ({ status: 'error', code: 400, message: 'falhou' }) } : ok(url, o));
  const out = await runScan({ dir, key: 'k', topic: '', fetchFn: flaky, now: NOW + 1800, throttle: noThrottle, log: quiet });
  assert.match(out.errors.XAUUSD, /falhou/);
  assert.equal(out.assets.length, MA.DEFAULT_ASSETS.filter((a) => a.enabled).length);
});

test('POSSÍVEL ENTRADA: só no site (sem ntfy nem Telegram), no histórico com motivo; depois a ENTRADA avisa', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const real = MA.setups.analyzeAsset;
  let st = 'POSSÍVEL ENTRADA';
  MA.setups.analyzeAsset = (asset, data, s, now) => {
    const r = real(asset, data, s, now);
    if (asset.name === 'EURUSD' && r.best) { r.best.status = st; r.status = st; if (st === 'ENTRADA') r.best.missing = []; }
    return r;
  };
  try {
    const tg = { token: 'TOK', chat: '123' };
    const run = (now) => runScan({ dir, key: 'k', topic: 't', tg, fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    const a = await run(NOW);
    assert.equal(log.ntfy.length, 0, 'POSSÍVEL não vai para o celular');
    assert.equal((log.tg || []).length, 0, 'nem para o Telegram');
    assert.equal(a.history[0].possivel, true); assert.ok(a.history[0].motivo.length);
    await run(NOW + 1800);
    assert.equal(a.history.filter((h) => h.possivel).length, 1);
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8'));
    assert.equal(c.history.filter((h) => h.possivel).length, 1, 'POSSÍVEL ainda ativa não repete no histórico');
    st = 'ENTRADA';
    const b = await run(NOW + 2400);
    assert.equal(log.ntfy.length, 1); assert.match(log.ntfy[0].title, /^ENTRADA /); assert.equal(log.ntfy[0].priority, 5);
    assert.ok(log.ntfy[0].message.includes('alvo (TP3, 5R)')); assert.match(log.ntfy[0].message, /24 h, fechar/);
    assert.equal(b.history[0].possivel, undefined);
  } finally { MA.setups.analyzeAsset = real; }
});

test('motor: POSSÍVEL ENTRADA = gatilho com D1/H4 a favor na sessão que não passou em tudo', () => {
  const { DEFAULT_SETTINGS } = MA, s = structuredClone(DEFAULT_SETTINGS);
  let seen = 0;
  for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) for (let k = 0; k < 6; k++) {
    const now = NOW + k * 86400 * 7, mk = (iv, n) => MA.data.parse(fakeSeries(a.td + k, iv, n, now), { '15min': 'M15', '1h': 'H1', '1day': 'D1' }[iv], now);
    const data = { M15: mk('15min', 500), H1: mk('1h', 1200), D1: mk('1day', 400) };
    data.H4 = MA.data.resample(data.H1, MA.data.TF_SEC.H4, MA.data.TF_SEC.H1, now);
    let r; try { r = MA.setups.analyzeAsset(a, data, s, now); } catch (e) { continue; }
    for (const c of r.candidates) {
      const pos = c.triggered && c.align.pts >= 30 && c.status !== 'ENTRADA' && r.session.good;
      assert.equal(c.status === 'POSSÍVEL ENTRADA', pos, a.name + ' ' + c.name);
      if (pos) { seen++; assert.ok(c.missing.length); assert.match(c.warnings[0], /não validada/); }
    }
  }
  console.log('POSSÍVEL ENTRADA nos dados sintéticos:', seen);
});

test('motor: gatilho contra o fluxo (força das moedas) não vira nem POSSÍVEL ENTRADA (lab11)', () => {
  const s = structuredClone(MA.DEFAULT_SETTINGS);
  let seen = 0;
  for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled && MA.macro.FXP.includes(x.name))) for (let k = 0; k < 6; k++) {
    const now = NOW + k * 86400 * 7, mk = (iv, n) => MA.data.parse(fakeSeries(a.td + k, iv, n, now), { '15min': 'M15', '1h': 'H1', '1day': 'D1' }[iv], now);
    const data = { M15: mk('15min', 500), H1: mk('1h', 1200), D1: mk('1day', 400) };
    data.H4 = MA.data.resample(data.H1, MA.data.TF_SEC.H4, MA.data.TF_SEC.H1, now);
    let r; try { r = MA.setups.analyzeAsset(a, data, s, now); } catch (e) { continue; }
    for (const c of r.candidates) {
      const contra = c.dir === 'compra' ? -0.01 : 0.01, s2 = Object.assign({}, s, { forca: { [a.name.slice(0, 3)]: contra, [a.name.slice(3)]: -contra } });
      const c2 = MA.setups.analyzeAsset(a, data, s2, now).candidates.find((x) => x.name === c.name && x.dir === c.dir);
      seen++; assert.ok(!['ENTRADA', 'POSSÍVEL ENTRADA'].includes(c2.status), a.name + ' ' + c.name + ' ' + c2.status);
      assert.ok(c2.missing.some((m) => /força das moedas/.test(m)));
    }
  }
  assert.ok(seen > 0);
});

/* Evento no formato do feed do Forex Factory, `min` minutos depois de NOW. */
const ffEv = (min, country, impact, title) => ({ title, country, impact, date: new Date((NOW + min * 60) * 1000).toISOString().replace('.000Z', '+00:00'), forecast: '', previous: '' });

test('notícias: moedas de cada ativo, leitura do feed e janela de 30 min', () => {
  const by = (n) => MA.DEFAULT_ASSETS.find((a) => a.name === n);
  assert.deepEqual(MA.news.currencies(by('EURUSD')), ['EUR', 'USD']);
  assert.deepEqual(MA.news.currencies(by('GBPJPY')), ['GBP', 'JPY']);
  for (const n of ['XAUUSD', 'NAS100', 'US30']) assert.deepEqual(MA.news.currencies(by(n)), ['USD']);
  const ev = MA.news.parseFF([ffEv(20, 'USD', 'High', 'CPI m/m'), ffEv(-50, 'EUR', 'High', 'ECB'), ffEv(5, 'JPY', 'Low', 'x'), ffEv(120, 'GBP', 'Medium', 'PMI')]);
  assert.equal(ev.length, 3, 'impacto baixo fica de fora');
  const eu = MA.news.forAsset(ev, by('EURUSD'), NOW);
  assert.ok(eu.block && eu.block.moeda === 'USD' && /CPI m\/m às .*em 20 min/.test(eu.block.texto));
  assert.equal(MA.news.forAsset(ev, by('GBPJPY'), NOW).block, null, 'GBP só médio impacto: não trava');
  assert.equal(MA.news.forAsset(ev, by('EURUSD'), NOW + 3600).block, null, '40 min depois da notícia já não trava');
  assert.equal(MA.news.forAsset([], by('EURUSD'), NOW), null);
});

test('motor: notícia forte trava ENTRADA e POSSÍVEL ENTRADA (e o motivo aparece no que falta)', () => {
  const s = structuredClone(MA.DEFAULT_SETTINGS);

  for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) for (let k = 0; k < 6; k++) {
    const now = NOW + k * 86400 * 7, mk = (iv, n) => MA.data.parse(fakeSeries(a.td + k, iv, n, now), { '15min': 'M15', '1h': 'H1', '1day': 'D1' }[iv], now);
    const data = { M15: mk('15min', 500), H1: mk('1h', 1200), D1: mk('1day', 400) };
    data.H4 = MA.data.resample(data.H1, MA.data.TF_SEC.H4, MA.data.TF_SEC.H1, now);
    const moeda = MA.news.currencies(a)[0];
    let r0, r1;
    try {
      r0 = MA.setups.analyzeAsset(a, data, Object.assign({}, s, { news: null }), now);
      r1 = MA.setups.analyzeAsset(a, data, Object.assign({}, s, { news: [[now + 600, moeda, 'H', 'Teste']] }), now);
    } catch (e) { continue; }
    assert.ok(r1.news.block);
    for (const c of r1.candidates) {
      assert.ok(c.status !== 'ENTRADA' && c.status !== 'POSSÍVEL ENTRADA', a.name);
      assert.ok(c.missing.some((m) => m.startsWith('notícia forte: ' + moeda + ' Teste')), a.name);
    }
    const r2 = MA.setups.analyzeAsset(a, data, Object.assign({}, s, { news: [[now + 3 * 3600, moeda, 'H', 'Teste']] }), now);
    assert.deepEqual(r2.candidates.map((c) => c.status), r0.candidates.map((c) => c.status), 'notícia daqui a 3 h não muda o status');
  }
});

test('varredura: guarda o calendário (no máximo a cada 3 h) e o aviso cita notícia forte próxima', async () => {
  const dir = tmp(), log = { td: [], ntfy: [], ff: [ffEv(150, 'USD', 'High', 'Non-Farm Employment Change'), ffEv(60, 'JPY', 'Medium', 'BOJ')] };
  const real = MA.setups.analyzeAsset;
  MA.setups.analyzeAsset = (asset, data, s, now) => {
    const r = real(asset, data, s, now);
    if (asset.name === 'EURUSD' && r.best) { r.best.status = 'ENTRADA'; r.status = 'ENTRADA'; r.best.missing = []; }
    return r;
  };
  try {
    const a = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
    assert.equal(log.ffCalls, 1);
    assert.equal(a.calendario.eventos.length, 2);
    const eu = a.assets.find((x) => x.name === 'EURUSD');
    assert.equal(eu.news.block, false); assert.match(eu.news.texto, /^USD Non-Farm/);
    const msg = log.ntfy.find((n) => /EURUSD/.test(n.title)).message;
    assert.match(msg, /Atenção: notícia forte USD \(Non-Farm Employment Change\) às .*, em 150 min\./);
    await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW + 1800), now: NOW + 1800, throttle: noThrottle, log: quiet });
    assert.equal(log.ffCalls, 1, 'menos de 3 h: não baixa de novo');
    log.ff = 'quebrado';
    const c = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, NOW + 4 * 3600), now: NOW + 4 * 3600, throttle: noThrottle, log: quiet });
    assert.equal(log.ffCalls, 2); assert.equal(c.calendario.t, NOW, 'falhou: fica com o anterior');
  } finally { MA.setups.analyzeAsset = real; }
});

test('VIX: último fechamento antes de hoje contra a média de 20; trava só compra arriscada', () => {
  const { vixRegime } = require('../scripts/scan.js');
  const closes = {}; for (let i = 1; i <= 25; i++) closes['2026-11-' + String(i).padStart(2, '0')] = 20;
  closes['2026-11-25'] = 25; closes['2026-11-26'] = 99; // 26 = "hoje": não pode ser usado
  const r = vixRegime(closes, '2026-11-26');
  assert.equal(r.fech, '2026-11-25'); assert.equal(r.valor, 25); assert.equal(r.media, 20.25); assert.equal(r.riskOff, true);
  assert.equal(vixRegime({ '2026-11-01': 20 }, '2026-11-26'), null, 'poucos dias');
  const by = (n) => MA.DEFAULT_ASSETS.find((a) => a.name === n), v = { riskOff: true, valor: 25, media: 20 };
  assert.match(MA.setups.vixBlock(by('AUDJPY'), 'compra', v), /^VIX em alta \(25.0, média de 20 dias 20.0\)/);
  assert.equal(MA.setups.vixBlock(by('AUDJPY'), 'venda', v), null, 'venda não trava');
  assert.equal(MA.setups.vixBlock(by('USDJPY'), 'compra', v), null, 'USDJPY fora');
  assert.equal(MA.setups.vixBlock(by('NAS100'), 'compra', { ...v, riskOff: false }), null);
});

test('fixing de Londres: pares com USD e ouro sem ENTRADA das 15:30 às 16:30 de Londres (horário de verão incluso)', () => {
  const by = (n) => MA.DEFAULT_ASSETS.find((a) => a.name === n);
  const inv = Date.UTC(2026, 0, 14, 15, 45) / 1000, ver = Date.UTC(2026, 6, 14, 14, 45) / 1000; // 15:45 em Londres
  assert.match(MA.setups.fixingBlock(by('EURUSD'), inv), /fixing de Londres .* das 12:30 às 13:30 \(Brasília\)/);
  assert.match(MA.setups.fixingBlock(by('XAUUSD'), ver), /das 11:30 às 12:30/);
  assert.equal(MA.setups.fixingBlock(by('EURJPY'), inv), null, 'sem USD');
  assert.equal(MA.setups.fixingBlock(by('EURUSD'), inv + 3600), null, '16:45 já liberou');
  assert.equal(MA.setups.fixingBlock(by('EURUSD'), inv - 1800), null, '15:15 ainda não');
});

test('macro: força das moedas, dólar (DXY) e horário viram travas leves com o motivo', () => {
  const by = (n) => MA.DEFAULT_ASSETS.find((a) => a.name === n);
  const serie = (a, b) => Array.from({ length: 30 }, (_, i) => ({ t: 1e9 + i * 3600, c: i < 6 ? a : b })); // a vela de 24 h atrás (índice 5) ainda no valor antigo
  // EUR subiu contra todos, JPY caiu contra todos
  const h1 = { EURUSD: serie(1, 1.01), EURJPY: serie(100, 102), USDJPY: serie(100, 101), GBPUSD: serie(1, 1), AUDUSD: serie(1, 1), USDCAD: serie(1, 1), GBPJPY: serie(100, 101), AUDJPY: serie(100, 101), CADJPY: serie(100, 101) };
  const f = MA.macro.strength(h1, 24);
  assert.ok(f.EUR > f.USD && f.USD > f.JPY);
  assert.equal(MA.macro.forcaBlock(by('EURUSD'), 'compra', f), null);
  assert.match(MA.macro.forcaBlock(by('EURUSD'), 'venda', f), /^força das moedas em 24 h contra a operação \(EUR \+.*: EUR mais forte\)/);
  assert.equal(MA.macro.forcaBlock(by('XAUUSD'), 'venda', f), null, 'ouro não usa');
  const alta = { valor: 101, media: 100 };
  assert.equal(MA.macro.dxyBlock(by('USDJPY'), 'compra', alta), null);
  assert.match(MA.macro.dxyBlock(by('EURUSD'), 'compra', alta), /vende dólar contra a tendência/);
  assert.match(MA.macro.dxyBlock(by('XAUUSD'), 'compra', alta), /vende dólar/);
  assert.equal(MA.macro.dxyBlock(by('NAS100'), 'compra', alta), null);
  const t9 = Date.UTC(2026, 10, 18, 9) / 1000, t14 = Date.UTC(2026, 10, 18, 14) / 1000;
  assert.match(MA.macro.horarioBlock(by('GBPJPY'), 'compra', t9), /compra de GBP costuma perder/);
  assert.equal(MA.macro.horarioBlock(by('GBPJPY'), 'venda', t9), null);
  assert.match(MA.macro.horarioBlock(by('XAUUSD'), 'venda', t14), /compra de dólar/);
  assert.equal(MA.macro.horarioBlock(by('USDCAD'), 'compra', t9), null);
});

test('ETFs só gastam consulta no pregão americano', () => {
  const { marketOpen } = require('../scripts/scan.js');
  const qqq = MA.DEFAULT_ASSETS.find((a) => a.name === 'NAS100'), eur = MA.DEFAULT_ASSETS.find((a) => a.name === 'EURUSD');
  const at = (h, m = 0) => Date.UTC(2026, 10, 18, h, m) / 1000; // quarta
  assert.equal(marketOpen(qqq, at(3)), false);
  assert.equal(marketOpen(qqq, at(15)), true);
  assert.equal(marketOpen(eur, at(3)), true);
});

test('US30 na escala do índice: proporção do último fechamento antes de hoje, guardada no dia e usada pelo site', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const out = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  assert.equal(out.fator.US30.k, 100); assert.equal(out.fator.NAS100, undefined, 'NAS100 desligado');
  assert.equal(out.fator.US30.fech, new Date((NOW - 86400) * 1000).toISOString().slice(0, 10));
  const nas = out.assets.find((a) => a.name === 'US30'), raw = JSON.parse(fs.readFileSync(path.join(dir, 'velas', 'US30.json')));
  assert.ok(Math.abs(nas.price - raw.M15[raw.M15.length - 1][4] * 100) < 0.01, 'preço do resumo = último DIA × 100');
  // velas salvas continuam do ETF; o site converte com a mesma proporção e chega ao mesmo resultado
  const un = (a) => a.map(([t, o, h, l, c]) => ({ t, o, h, l, c })), data = { M15: un(raw.M15), H1: un(raw.H1), D1: un(raw.D1) };
  data.H4 = MA.data.resample(data.H1, MA.data.TF_SEC.H4, MA.data.TF_SEC.H1, NOW);
  const conv = MA.data.toIndex(MA.DEFAULT_ASSETS.find((a) => a.name === 'US30'), data, out.fator.US30.k);
  const r = MA.setups.summarize(conv.asset, MA.setups.analyzeAsset(conv.asset, conv.data, structuredClone(MA.DEFAULT_SETTINGS), NOW));
  assert.deepEqual({ ...r, scanT: nas.scanT }, nas);
  // mesma data: não consulta o Yahoo de novo; Yahoo fora do ar: fica com a anterior
  const semVix = () => log.yahoo.filter((u) => !u.includes('VIX') && !u.includes('DX-Y')).length, n = semVix();
  await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW + 1800), now: NOW + 1800, throttle: noThrottle, log: quiet });
  assert.equal(semVix(), n);
  const { fatores } = require('../scripts/scan.js'), fora = async () => { throw new Error('fora do ar'); };
  assert.deepEqual((await fatores(fora, MA.DEFAULT_ASSETS, out.fator, NOW + 86400, quiet)).US30, out.fator.US30);
  assert.equal((await fatores(fora, MA.DEFAULT_ASSETS, undefined, NOW, quiet)).US30.k, 100.11);
  assert.equal(MA.data.toIndex(MA.DEFAULT_ASSETS[0], data, 100).k, 1, 'ouro não muda');
});

test('falta do gatilho RSI: diz exatamente o que precisa acontecer', () => {
  const f = MA.setups.rsiFalta, base = Array(20).fill(55);
  assert.match(f('venda', base), /passar de 70 e depois voltar a cair/);
  assert.match(f('venda', [...base, 74.7, 74.6]), /voltar abaixo de 70/);
  assert.match(f('venda', [...base, 74.7, 68.1, 68.6]), /voltar a cair: já saiu da sobrecompra, mas subiu/);
  assert.equal(MA.setups.rsiTrigger('venda', [...base, 74.7, 68.6, 68.1]), true);
  assert.match(f('compra', [...base, 25, 31, 30.5]), /voltar a subir: já saiu da sobrevenda/);
});

test('orçamento: um dia inteiro no agendamento do workflow cabe nas 800 consultas da Twelve Data', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const day = Date.UTC(2026, 10, 18) / 1000; // quarta 00:00 UTC
  const { isSlot, custoRestante } = require('../scripts/agenda.js');
  // véspera às 20:45 UTC (última rodada do dia anterior) para começar com velas salvas; depois, os horários da agenda
  const runs = [day - 3 * 3600 - 900];
  for (let t = day; t < day + 86400; t += 1800) if (isSlot(t)) runs.push(t + 90);
  let total = 0;
  for (const [i, now] of runs.entries()) {
    const o = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    if (i > 0) total += o.requests;
  }
  console.log('consultas no dia:', total, '| varreduras:', runs.length - 1, '| reserva estimada:', custoRestante(day));
  assert.ok(total < 400, 'consultas no dia: ' + total);
  assert.ok(custoRestante(day) >= total && custoRestante(day) <= 400, 'estimativa de custo cobre o real: ' + custoRestante(day));
  assert.equal(runs.length - 1, 22, '07:00–17:30 a cada 30 min');
});

test('orçamento: dia com vigia de 3 ativos a cada 5 min cabe na cota (a vigia para quando a cota aperta)', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const day = Date.UTC(2026, 10, 18) / 1000;
  const { isSlot, isVigia, deveVarrer, custoRestante } = require('../scripts/agenda.js');
  await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, day - 3 * 3600 - 900), now: day - 3 * 3600 - 900, throttle: noThrottle, log: quiet });
  const tres = MA.DEFAULT_ASSETS.filter((a) => a.enabled).slice(0, 3).map((a) => a.name);
  let total = 0, ultima = 0, qualquer = 0, vigias = 0;
  for (let s = day; s < day + 86400; s += 300) {
    const now = s + 90;
    if (!deveVarrer(now, ultima, qualquer, 3, total)) continue;
    const completa = isSlot(s);
    const o = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet, so: completa ? null : tres });
    total += o.requests; qualquer = now; if (completa) ultima = now; else vigias++;
    assert.ok(total + custoRestante(now) <= 790, 'sobra para as completas às ' + new Date(now * 1000).toISOString());
  }
  console.log('dia com vigia: consultas', total, '| vigias', vigias);
  assert.ok(total <= 790 - 40 + 4, 'total ' + total);
  assert.ok(vigias >= 60, 'vigias feitas: ' + vigias);
});

test('agenda: só das 07:00 às 18:00 de Brasília (pedido de 04/12/2026), completa a cada 30 min e vigia a cada 5 min', () => {
  const { isSlot, isVigia } = require('../scripts/agenda.js');
  const brt = (dia, h, m = 0) => Date.UTC(2026, 10, dia, h + 3, m) / 1000; // dia 22/11/2026 = domingo
  assert.equal(isSlot(brt(22, 18)), false, 'domingo à noite não');
  assert.equal(isSlot(brt(23, 4)), false, 'madrugada não');
  assert.equal(isSlot(brt(23, 6, 30)), false);
  assert.equal(isVigia(brt(23, 6, 55)), false);
  assert.equal(isSlot(brt(23, 7)), true, 'começa 07:00');
  assert.equal(isSlot(brt(23, 7, 15)), false, 'completa só :00 e :30');
  assert.equal(isVigia(brt(23, 7, 5)), true, 'vigia a cada 5 min');
  assert.equal(isVigia(brt(23, 7, 15)), true);
  assert.equal(isVigia(brt(23, 7, 30)), false, ':30 é completa');
  assert.equal(isVigia(brt(23, 7, 7)), false);
  assert.equal(isSlot(brt(27, 17, 30)), true, 'sexta 17:30');
  assert.equal(isVigia(brt(27, 17, 55)), true, 'vigia até 17:55');
  assert.equal(isSlot(brt(27, 18)), false, '18:00 já não');
  assert.equal(isVigia(brt(27, 18, 5)), false);
  assert.equal(isSlot(brt(28, 12)), false, 'sábado não');
  let n = 0, v = 0; for (let t = brt(22, 0); t < brt(29, 0); t += 300) { n += isSlot(t); v += isVigia(t); } // semana inteira
  assert.equal(n, 5 * 22, '22 varreduras completas por dia útil');
  assert.equal(v, 5 * 22 * 5, '5 vigias entre uma completa e outra');
});

test('agenda: a vigia nunca come a cota das varreduras completas que faltam', () => {
  const { deveVarrer, cabeVigia, custoRestante, COTA } = require('../scripts/agenda.js');
  const t = Date.UTC(2026, 10, 23, 13, 5) / 1000; // 10:05 Brasília, vigia
  assert.equal(deveVarrer(t + 90, t - 300, t - 300, 2, 100), true);
  const limite = COTA - 40 - custoRestante(t + 90) - 2 * 2;
  assert.equal(cabeVigia(t + 90, limite, 2), true);
  assert.equal(cabeVigia(t + 90, limite + 1, 2), false);
  assert.equal(deveVarrer(t + 90, t - 300, t - 300, 2, limite + 1), false, 'sem cota: pula a vigia');
  assert.equal(deveVarrer(Date.UTC(2026, 10, 23, 13, 0, 90) / 1000, t - 1800, t - 1800, 0, 780), true, 'a completa roda sempre');
});

test('agenda: a corrente varre cada horário uma vez e nunca para', () => {
  const { deveVarrer, espera, isSlot, isVigia } = require('../scripts/agenda.js');
  const brt = (dia, h, m = 0) => Date.UTC(2026, 10, dia, h + 3, m) / 1000;
  // vigia do SCALPING/PICO: a cada 5 min das 07:05 às 17:55 de Brasília, só com ativo perto e uma vez por horário
  assert.equal(isVigia(brt(23, 8, 15)), true); assert.equal(isVigia(brt(23, 9, 0)), false);
  assert.equal(deveVarrer(brt(23, 8, 16), brt(23, 8, 1), brt(23, 8, 1), 2), true);
  assert.equal(deveVarrer(brt(23, 8, 16), brt(23, 8, 1), brt(23, 8, 1), 0), false, 'ninguém perto');
  assert.equal(deveVarrer(brt(23, 8, 19), brt(23, 8, 1), brt(23, 8, 17), 2), false, 'vigia já feita');
  assert.equal(deveVarrer(brt(23, 8, 21), brt(23, 8, 1), brt(23, 8, 17), 2), true, 'a próxima vela M5');
  assert.equal(deveVarrer(brt(23, 8, 1), brt(23, 7, 47)), true);
  assert.equal(deveVarrer(brt(23, 8, 4), brt(23, 8, 2)), false, 'já varrido');
  assert.equal(deveVarrer(brt(23, 3), 0), false, 'fora do horário');
  // simula a corrente por 2 semanas, sem ativo perto: cada rodada espera e dispara a próxima (com até 60 s de fila no GitHub)
  let t = brt(22, 12, 7), ultima = 0, varridos = new Set(), rodadas = 0;
  const fim = brt(22, 0) + 14 * 86400;
  while (t < fim) {
    if (deveVarrer(t, ultima)) { varridos.add(Math.floor(t / 300) * 300); ultima = t + 200; t += 200; }
    const s = espera(t, 0);
    assert.ok(s > 0 && s <= 5.5 * 3600, 'espera dentro do limite do job: ' + s);
    t += s + 45; rodadas++;
  }
  let esperado = 0;
  for (let s = brt(22, 12, 30); s < fim - 900; s += 1800) if (isSlot(s)) { esperado++; assert.ok(varridos.has(s), 'faltou ' + new Date(s * 1000).toISOString()); }
  assert.equal(varridos.size, esperado, 'nenhuma varredura extra');
  assert.ok(rodadas < esperado + 60, 'sem ninguém perto, a corrente pula as vigias: ' + rodadas);
  // com ativo perto: a próxima rodada é a próxima vela M5
  assert.equal(espera(brt(23, 8, 1) + 30, 2), 5 * 60);
  assert.equal(espera(brt(23, 8, 1) + 30, 0), 30 * 60);
  assert.ok(isSlot(brt(23, 8, 30)));
});

test('missing: todo setup que não é ENTRADA diz o que falta; ENTRADA não tem pendência', () => {
  let seen = 0;
  const s = MA.DEFAULT_SETTINGS;
  for (const h of [2, 10, 14, 22]) for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) {
    const at = Date.UTC(2026, 10, 18, h, 0) / 1000, data = {};
    for (const [tf, iv, n] of [['M15', '15min', 500], ['H1', '1h', 1200], ['D1', '1day', 400]]) data[tf] = MA.data.parse(fakeSeries(a.td, iv, n, at), tf, at);
    data.H4 = MA.data.resample(data.H1, 14400, 3600, at);
    for (const c of MA.setups.analyzeAsset(a, data, s, at).candidates) {
      seen++;
      assert.equal(c.missing.length === 0, c.status === 'ENTRADA', a.name + ' ' + c.name + ' ' + c.status);
      if (!c.triggered) assert.ok(c.missing.some((m) => /preço|vela M15|RSI M15/.test(m)), 'sem gatilho explica o gatilho: ' + c.missing);
    }
  }
  assert.ok(seen > 5);
});

test('scanOrder: D1/H4 alinhados e score alto primeiro', () => {
  const { scanOrder } = require('../scripts/scan.js');
  const L = ['A', 'B', 'C', 'D'].map((name) => ({ name }));
  const prev = [{ name: 'A', score: 90, bias: { D1: 'alta', H4: 'neutro' } }, { name: 'B', score: 60, bias: { D1: 'baixa', H4: 'baixa' } },
    { name: 'C', score: 80, bias: { D1: 'alta', H4: 'alta' } }];
  assert.deepEqual(scanOrder(L, prev).map((a) => a.name), ['C', 'B', 'A', 'D']);
  assert.deepEqual(scanOrder(L, undefined).map((a) => a.name), ['A', 'B', 'C', 'D']);
});

test('cota do dia esgotada: erro na hora, sem esperar', async () => {
  const dir = tmp();
  const f = async () => ({ json: async () => ({ status: 'error', code: 429, message: 'You have run out of API credits for the day.' }) });
  const t0 = Date.now();
  const o = await runScan({ dir, key: 'k', topic: '', fetchFn: f, now: NOW, throttle: noThrottle, log: quiet });
  assert.equal(o.assets.length, 0);
  assert.ok(Date.now() - t0 < 5000);
});

test('contador de consultas do dia', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const run = (now) => runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
  const a = await run(NOW), b = await run(NOW + 1800);
  assert.equal(a.uso.n, a.requests);
  assert.equal(b.uso.n, a.requests + b.requests);
  const c = await run(NOW + 86400);
  assert.equal(c.uso.n, c.requests, 'zera no dia seguinte');
});

const C = require('../scripts/comandos.js');

test('pedidos: só os três textos conhecidos', () => {
  assert.deepEqual(C.parsePedido('varrer'), { tipo: 'varrer' });
  assert.deepEqual(C.parsePedido(' ia '), { tipo: 'ia', alvo: 'rank' });
  assert.deepEqual(C.parsePedido('ia:EURJPY'), { tipo: 'ia', alvo: 'EURJPY' });
  assert.deepEqual(C.parsePedido('varrer:XAUUSD'), { tipo: 'varrer', alvo: 'XAUUSD' });
  for (const x of ['', null, 'varrer:GBPUSD', 'varrer:XAU;ls', 'ia:XXXXXX', 'ia:../../x', 'ia:EURJPY;ls', 'varrer tudo', 'ia:__proto__', 'ia:rank', {}]) assert.equal(C.parsePedido(x), null, String(x));
});

test('pedidos: cota reservada para a varredura automática, limites e pedidos velhos', () => {
  const v = { tipo: 'varrer' }, dia = '2026-11-18', sab = Date.UTC(2026, 10, 21, 15) / 1000;
  const scan = (n, t = NOW - 600) => ({ t, uso: { dia, n } });
  assert.equal(C.decide(v, NOW - 5, NOW, scan(370), {}).acao, 'executa');
  assert.equal(C.decide(v, NOW - 5, NOW, scan(700), {}).acao, 'nega', 'não pode comer a cota da automática');
  assert.equal(C.decide(v, NOW - 5, NOW, scan(100, NOW - 2), {}).acao, 'pronto', 'já varreu depois do pedido');
  assert.equal(C.decide(v, NOW - 5, NOW, scan(100, NOW - 30), {}).acao, 'pronto', 'no máximo uma por minuto');
  assert.equal(C.decide(v, NOW - 3600, NOW, scan(0), {}).acao, 'ignora', 'pedido velho');
  assert.equal(C.decide(v, sab - 5, sab, { t: sab - 9e4, uso: { dia: '2026-11-20', n: 790 } }, {}).acao, 'executa', 'fim de semana: cota livre');
  // um ativo só: olha quando AQUELE ativo foi analisado; gasta menos cota
  const um = { tipo: 'varrer', alvo: 'XAUUSD' }, s1 = (n, xau) => ({ t: NOW - 2, tCompleta: NOW - 600, uso: { dia, n }, assets: [{ name: 'XAUUSD', scanT: xau }, { name: 'EURUSD', scanT: NOW - 2 }] });
  assert.equal(C.decide(um, NOW - 5, NOW, s1(100, NOW - 600), {}).acao, 'executa', 'outro ativo varrido agora não conta');
  assert.equal(C.decide(um, NOW - 5, NOW, s1(100, NOW - 2), {}).acao, 'pronto');
  assert.equal(C.decide(v, NOW - 5, NOW, s1(100, NOW - 2), {}).acao, 'executa', 'varredura geral olha a última de todos (tCompleta)');
  assert.equal(C.decide(um, NOW - 5, NOW, s1(C.COTA - 9 - require('../scripts/agenda.js').custoRestante(NOW), NOW - 600), {}).acao, 'executa', 'um ativo cabe onde a geral não cabe');
  const ia = { tipo: 'ia', alvo: 'rank' };
  assert.equal(C.decide(ia, NOW - 5, NOW, {}, { uso: { dia, n: C.IA_DIA } }).acao, 'nega');
  assert.equal(C.decide(ia, NOW - 5, NOW, {}, { uso: { dia, n: 1 } }).acao, 'executa');
  assert.equal(C.decide(ia, NOW - 5, NOW, {}, { rank: { t: NOW } }).acao, 'pronto');
});

test('pedidos: baixa, executa, salva e avisa o site; erro também avisa', async () => {
  const dir = tmp(), passos = [], st = [];
  const fetchFn = async (u, o) => { assert.ok(u.endsWith(C.STATUS)); st.push(JSON.parse(o.body)); return { ok: true }; };
  const deps = { baixa: async () => passos.push('baixa'), salva: async () => passos.push('salva'), varre: async () => passos.push('varre'), ia: async (a) => { throw new Error('sem ' + a); } };
  const at = (message, time = NOW) => C.atende({ id: 'x1', time, message }, { dir, now: () => NOW, fetchFn, deps, log: quiet });
  await at('varrer');
  assert.deepEqual(passos, ['baixa', 'varre', 'salva']);
  passos.length = 0; deps.varre = async (a) => passos.push('varre ' + a); st.length = 0;
  await at('varrer:XAUUSD');
  assert.deepEqual(passos, ['baixa', 'varre XAUUSD', 'salva']);
  assert.deepEqual(st.map((s) => s.st), ['recebido', 'pronto']);
  st.length = 0; await at('ia:EURJPY');
  assert.deepEqual(st.map((s) => s.st + s.txt), ['recebido', 'errosem EURJPY']);
  st.length = 0; assert.equal(await at('qualquer coisa'), 'ignora');
  assert.equal(st.length, 0);
});

test('pedidos: escuta o ntfy, não repete pedido ao reconectar e termina no prazo', async () => {
  const dir = tmp(); let varridas = 0, conexoes = 0;
  const linha = (o) => JSON.stringify(o) + '\n', t = Math.floor(Date.now() / 1000);
  const fetchFn = async (u) => {
    if (u.endsWith(C.STATUS)) return { ok: true };
    conexoes++;
    const enc = new TextEncoder(), txt = linha({ event: 'open' }) + linha({ id: 'a', event: 'message', time: t, message: 'varrer' }) + 'lixo\n';
    return { ok: true, body: (async function* () { yield enc.encode(txt.slice(0, 30)); yield enc.encode(txt.slice(30)); })() };
  };
  const t0 = Date.now();
  await C.escuta({ dir, segundos: 12, fetchFn, log: quiet, deps: { baixa: async () => {}, salva: async () => {}, varre: async () => { varridas++; } } });
  assert.equal(varridas, 1);
  assert.ok(conexoes >= 2 && Date.now() - t0 < 14000);
});

test('IA na nuvem: grava ia.json; sem chave explica o que falta', async () => {
  const { runIA } = require('../scripts/ia.js');
  const dir = tmp(), log = { td: [], ntfy: [] }, real = globalThis.fetch;
  await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  await assert.rejects(runIA({ dir, alvo: 'rank', key: '' }), /GEMINI_KEY/);
  try {
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ranking":[],"resumo":"ok"}' }] } }] }) });
    await runIA({ dir, alvo: 'EURUSD', key: 'k', now: NOW });
    const ia = await runIA({ dir, alvo: 'rank', key: 'k', now: NOW + 5 });
    assert.equal(ia.ativos.EURUSD.out.resumo, 'ok'); assert.equal(ia.rank.scan, NOW); assert.equal(ia.uso.n, 2);
  } finally { globalThis.fetch = real; }
});

test('pedidos: segredo nunca sai no aviso público', () => {
  const env = { TD_KEY: 'segredoTD', GH_TOKEN: 'ghs_abc', GEMINI_KEY: 'AIzaX', NTFY_TOPIC: 'topico-privado' };
  const s = C.limpa("fatal: unable to access 'https://x-access-token:ghs_abc@github.com/a/b.git/': segredoTD AIzaX topico-privado", env);
  assert.doesNotMatch(s, /ghs_abc|segredoTD|AIzaX|topico-privado|x-access-token/);
});

test('pedidos: cópia do resultado em p/<id>/, só a última e com id seguro', () => {
  const fs = require('fs'), path = require('path'), dir = tmp();
  fs.mkdirSync(path.join(dir, 'velas'));
  fs.writeFileSync(path.join(dir, 'scan.json'), '{"t":1}'); fs.writeFileSync(path.join(dir, 'velas', 'EURJPY.json'), '{}');
  C.copia(dir, 'abc123'); C.copia(dir, 'def456');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'p')), ['def456']);
  assert.ok(fs.existsSync(path.join(dir, 'p', 'def456', 'velas', 'EURJPY.json')));
  for (const ruim of ['../x', 'a/b', '', null]) { C.copia(dir, ruim); assert.ok(!fs.existsSync(path.join(dir, 'p')), String(ruim)); }
});

test('missing: longe do reteste, o texto pede o preço E a vela de confirmação', () => {
  let vistos = 0;
  for (const h of [2, 10, 14, 22]) for (const a of MA.DEFAULT_ASSETS.filter((x) => x.enabled)) {
    const at = Date.UTC(2026, 10, 18, h, 0) / 1000, data = {};
    for (const [tf, iv, n] of [['M15', '15min', 500], ['H1', '1h', 1200], ['D1', '1day', 400]]) data[tf] = MA.data.parse(fakeSeries(a.td, iv, n, at), tf, at);
    data.H4 = MA.data.resample(data.H1, 14400, 3600, at);
    for (const c of MA.setups.analyzeAsset(a, data, MA.DEFAULT_SETTINGS, at).candidates) for (const m of c.missing) {
      assert.doesNotMatch(m, /agora/);
      if (c.name.startsWith('Rompimento') && /preço/.test(m)) { vistos++; assert.match(m, /depois disso, vela M15/); }
    }
  }
  console.log('rompimentos longe do reteste:', vistos);
});

test('lab12: preço esticado no D1 e stop dentro do ruído do M15 travam ENTRADA', () => {
  const vela = (t, c, amp) => ({ t, o: c, h: c + amp, l: c - amp, c });
  const plano = Array.from({ length: 80 }, (_, i) => vela(i * 86400, 100, 1));
  assert.equal(MA.macro.extBlock(plano, 'compra'), null, 'preço na média');
  const alto = plano.slice(0, 79).concat([vela(79 * 86400, 110, 1)]); // 10 acima da EMA com ATR ~2,2
  assert.match(MA.macro.extBlock(alto, 'compra'), /^esticado: o D1 fechou .* acima/);
  assert.equal(MA.macro.extBlock(alto, 'venda'), null, 'esticado para cima não trava a venda');
  const m15 = Array.from({ length: 40 }, (_, i) => vela(i * 900, 1.1, 0.001)); // ATR 0,002
  assert.match(MA.macro.stopBlock(m15, 0.0015), /^stop curto demais/);
  assert.equal(MA.macro.stopBlock(m15, 0.003), null);
});

test('velas de fim de semana da Twelve Data saem (o MT5 do backtest não tem)', () => {
  const v = (iso) => ({ datetime: iso, open: '1', high: '1', low: '1', close: '1' });
  const c = MA.data.parse({ values: [v('2026-11-27 20:00:00'), v('2026-11-27 21:00:00'), v('2026-11-28 10:00:00'), v('2026-11-29 20:00:00'), v('2026-11-29 21:00:00'), v('2026-11-30 08:00:00')] }, 'H1', Date.UTC(2026, 11, 1) / 1000);
  assert.deepEqual(c.map((k) => new Date(k.t * 1000).toISOString().slice(5, 13)), ['11-27T20', '11-29T21', '11-30T08']);
  const d = MA.data.parse({ values: [v('2026-11-27'), v('2026-11-28'), v('2026-11-29'), v('2026-11-30')] }, 'D1', Date.UTC(2026, 11, 2) / 1000);
  assert.deepEqual(d.map((k) => new Date(k.t * 1000).getUTCDay()), [5, 1], 'D1 de sábado e domingo saem');
});

test('alertas: só marca como avisado se o ntfy respondeu; velas velhas não avisam; ENTRADA que cai para POSSÍVEL não avisa de novo', async () => {
  const real = MA.setups.analyzeAsset;
  let st = 'ENTRADA', velha = false;
  MA.setups.analyzeAsset = (asset, data, s, now) => {
    const r = real(asset, data, s, now);
    if (asset.name === 'EURUSD' && r.best) { r.best.status = st; r.status = st; if (st === 'ENTRADA') r.best.missing = []; if (velha) r.updated -= 3600; }
    return r;
  };
  try {
    // 1) ntfy fora do ar: não marca, não guarda no histórico; na próxima varredura avisa
    let dir = tmp(), log = { td: [], ntfy: [] }, fora = true;
    const ff = (now) => { const ok = fakeFetch(log, now); return async (u, o) => (u.startsWith('https://ntfy.sh') && fora ? { ok: false } : ok(u, o)); };
    const run = (now, extra = {}) => runScan({ dir, key: 'k', topic: 't', fetchFn: ff(now), now, throttle: noThrottle, log: quiet, ...extra });
    let o = await run(NOW);
    assert.ok(o.assets.find((x) => x.name === 'EURUSD').best, 'dados sintéticos precisam ter setup no EURUSD');
    assert.deepEqual(Object.keys(o.alerted).filter((k) => k.includes('EURUSD')), [], 'falhou: não marca');
    assert.equal(o.history.length, 0);
    fora = false; o = await run(NOW + 1800);
    assert.equal(log.ntfy.length, 1); assert.equal(o.history.length, 1, 'avisou na próxima');
    // 2) ENTRADA avisada que vira POSSÍVEL (ex.: trava de horário) e volta: nenhum aviso a mais
    st = 'POSSÍVEL ENTRADA'; await run(NOW + 2700);
    st = 'ENTRADA'; await run(NOW + 3600);
    assert.equal(log.ntfy.length, 1, 'sem aviso repetido no pisca-pisca ENTRADA/POSSÍVEL');
    // 3) velas velhas (última M15 de mais de 30 min): sem aviso
    dir = tmp(); log = { td: [], ntfy: [] }; velha = true;
    o = await run(NOW);
    assert.equal(log.ntfy.length, 0, 'velas velhas não avisam');
    assert.equal(o.assets.find((x) => x.name === 'EURUSD').velho, true);
  } finally { MA.setups.analyzeAsset = real; }
});


test('um ativo só (botão Atualizar do site): busca só ele; os outros e a hora da última varredura geral ficam iguais', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  const a = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  log.td.length = 0;
  const b = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW + 1800), now: NOW + 1800, throttle: noThrottle, log: quiet, so: 'XAUUSD' });
  assert.deepEqual(log.td.filter((x) => !/5min$/.test(x) || /15min$/.test(x)), ['XAU/USD 15min'], 'só o M15 do ouro (H1 e D1 ainda valem; o M5 do SCALPING se o H1 tiver tendência)');
  assert.ok(log.td.every((x) => x.startsWith('XAU/USD')), 'nada de outro ativo');
  assert.equal(b.modo, 'ativo:XAUUSD'); assert.equal(b.t, NOW + 1800); assert.equal(b.tCompleta, NOW, 'a agenda continua vendo a geral');
  assert.equal(b.assets.length, a.assets.length);
  for (const x of b.assets) assert.equal(x.scanT, x.name === 'XAUUSD' ? NOW + 1800 : NOW, x.name);
  await assert.rejects(runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet, so: 'GBPUSD' }), /desconhecido/);
});

test('madrugada (antes das 08:00 de Brasília): ENTRADA não avisa; às 08:00 avisa só se ainda não tocou stop nem TP1', async () => {
  const real = MA.setups.analyzeAsset, d = Date.UTC(2026, 10, 18) / 1000, madr = d + 9 * 3600, oito = d + 11 * 3600 + 90;
  let tp1Perto = false;
  MA.setups.analyzeAsset = (asset, data, s, now) => {
    const r = real(asset, data, s, now);
    if (asset.name === 'EURUSD' && r.best) {
      const p = r.price; r.best.status = r.status = 'ENTRADA'; r.best.missing = []; r.best.dir = 'compra'; r.best.triggered = true;
      Object.assign(r.best.plan, { entry: p, sl: p * 0.9, tp1: tp1Perto ? p * 1.0001 : p * 1.1, tp2: p * 1.2, tp3: p * 1.3 });
    }
    return r;
  };
  try {
    for (const [perto, avisos] of [[false, 1], [true, 0]]) {
      tp1Perto = perto;
      const dir = tmp(), log = { td: [], ntfy: [] };
      const o = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, madr), now: madr, throttle: noThrottle, log: quiet });
      assert.equal(log.ntfy.length, 0, 'madrugada: nenhum aviso');
      assert.equal(o.pendentes.length, 1); assert.equal(o.history[0].madrugada, true);
      await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, madr + 900), now: madr + 900, throttle: noThrottle, log: quiet });
      assert.equal(log.ntfy.length, 0);
      const p = await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, oito), now: oito, throttle: noThrottle, log: quiet });
      assert.equal(log.ntfy.length, avisos, perto ? 'TP1 já tocado: sem aviso' : 'ainda vale: avisa às 08:00');
      if (avisos) { assert.match(log.ntfy[0].title, /^ENTRADA COMPRA EURUSD \(sinal das 06:00, ainda vale\)/); assert.equal(p.history[0].atrasada, true); }
      assert.equal(p.pendentes.length, 0);
      await runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, oito + 1800), now: oito + 1800, throttle: noThrottle, log: quiet });
      assert.equal(log.ntfy.length, avisos, 'não repete');
    }
  } finally { MA.setups.analyzeAsset = real; }
  const p = { dir: 'venda', candle: 0, sl: 110, tp1: 90 }, v = (h, l) => [{ t: 900, h, l }];
  assert.equal(aindaVale(p, v(105, 95), 9999), true);
  assert.equal(aindaVale(p, v(110, 95), 9999), false, 'tocou o stop');
  assert.equal(aindaVale(p, v(105, 90), 9999), false, 'tocou o TP1');
  assert.equal(aindaVale(p, v(110, 90), 1000), true, 'vela ainda aberta não conta');
});

test('histórico: só os últimos 7 dias e só dos ativos ligados', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] };
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ t: NOW - 3600, history: [{ t: NOW - 3600, asset: 'EURUSD' }, { t: NOW - 3600, asset: 'GBPUSD' }, { t: NOW - 8 * 86400, asset: 'EURUSD' }] }));
  const o = await runScan({ dir, key: 'k', topic: '', fetchFn: fakeFetch(log, NOW), now: NOW, throttle: noThrottle, log: quiet });
  assert.deepEqual(o.history.map((h) => h.asset + (NOW - h.t)), ['EURUSD3600']);
});

test('lab15: alvo fixo de 5R, sem ENTRADA das 11:00 às 13:59 de Brasília e resultado de cada sinal do histórico', () => {
  const p = MA.risk.sltp({ dir: 'compra', entry: 100, invalidation: 99, atr: 1, htfLevelsAhead: [103.5], risk: MA.DEFAULT_SETTINGS.risk });
  assert.ok(Math.abs(p.tp3 - (100 + 5 * p.R)) < 1e-9, 'TP3 = 5R mesmo com nível do H4/D1 no caminho');
  const t = (h, m = 0) => Date.UTC(2026, 11, 3, h, m) / 1000;
  assert.equal(MA.macro.meioDiaBlock(t(13, 59)), null);
  assert.match(MA.macro.meioDiaBlock(t(14, 1)), /11h–14h Brasília/);
  assert.ok(MA.macro.meioDiaBlock(t(16, 59)));
  assert.equal(MA.macro.meioDiaBlock(t(17, 0)), null);
  const v = (t0, arr) => arr.map(([h, l, c], i) => ({ t: t0 + i * 900, o: c, h, l, c }));
  const h = { t: t(11, 1), candle: t(10, 45), dir: 'compra', entry: 100, sl: 99, tp3: 105 };
  assert.deepEqual(resultado(h, v(t(11), [[101, 99.5, 100.5], [105.2, 100, 105]]), t(12)).fim, 'alvo');
  assert.equal(resultado(h, v(t(11), [[101, 99.5, 100.5], [105.2, 100, 105]]), t(12)).r, 5);
  assert.deepEqual(resultado(h, v(t(11), [[104, 98.9, 99]]), t(12)), { r: -1, fim: 'stop', t: t(11, 15) });
  const aberto = resultado(h, v(t(11), [[101, 99.5, 100.5]]), t(12));
  assert.equal(aberto.fim, null); assert.equal(aberto.r, 0.5);
  const dia = resultado(h, v(t(11), Array.from({ length: 100 }, () => [101, 99.5, 101.2])), t(11) + 101 * 900);
  assert.equal(dia.fim, '24h'); assert.equal(dia.r, 1.2);
  assert.equal(resultado({ ...h, sl: 100 }, v(t(11), [[101, 99, 100]]), t(12)), null, 'sem risco: sem resultado');
});

test('PICO: aviso próprio (scalping, não validado), um por pico, histórico com saída em 4 h e lista de ativos perto', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] }, real = MA.pico.detect;
  let pk = null;
  MA.pico.detect = (asset, data, now) => (asset.name === 'EURUSD' ? pk : null);
  try {
    const run = (now) => runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    pk = { status: 'PERTO', dir: 'venda', tendencia: 'baixa', texto: 'x', nivel: 1.1, ponta: 1.1, falta: ['y'] };
    const a = await run(NOW);
    assert.deepEqual(a.perto, ['EURUSD']); assert.equal(log.ntfy.filter((n) => /^PICO/.test(n.title)).length, 0, 'PERTO não avisa');
    pk = { status: 'PICO', dir: 'venda', tendencia: 'baixa', texto: 'tendência de baixa; subida de 3,2 ATR', entry: 1.1, sl: 1.101, tp: 1.098, nivel: 1.1005, ponta: 1.1008, pontaT: NOW - 1800, alvoR: 2, maxHoras: 4 };
    const b = await run(NOW + 1800);
    const av = log.ntfy.filter((n) => /^PICO/.test(n.title));
    assert.equal(av.length, 1); assert.match(av[0].title, /^PICO VENDA EURUSD \(scalping, não validado\)/); assert.match(av[0].message, /Sair em até 4 h/);
    const h = b.history.find((x) => x.pico); assert.ok(h); assert.equal(h.maxVelas, 16); assert.equal(h.tp3, 1.098);
    await run(NOW + 2700);
    assert.equal(log.ntfy.filter((n) => /^PICO/.test(n.title)).length, 1, 'mesmo pico não repete');
    pk = { ...pk, pontaT: NOW + 1800 };
    await run(NOW + 3600);
    assert.equal(log.ntfy.filter((n) => /^PICO/.test(n.title)).length, 2, 'pico novo avisa');
  } finally { MA.pico.detect = real; }
});

test('SCALPING M5: só a entrada vai ao celular (COMPRAR/VENDER), uma vez por gatilho, e vai ao histórico; OLHO/ZONA perto entram na vigia', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] }, real = MA.scalp.detect;
  let sc = null;
  MA.scalp.detect = (asset) => (asset.name === 'EURUSD' ? sc : null);
  try {
    const run = (now) => runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    const avisos = () => log.ntfy.filter((n) => /^SCALPING/.test(n.title));
    sc = { status: 'OLHO', dir: 'venda', tendencia: 'baixa', texto: 'x', nivel: 1.102, zonaT: NOW - 3600, falta: 0.002, faltaATR: 3, alvoR: 1, maxMin: 60 };
    const a = await run(NOW);
    assert.deepEqual(a.perto, [], 'nível longe: sem vigia'); assert.equal(avisos().length, 0, 'de olho não vai ao celular');
    assert.equal(a.assets.find((x) => x.name === 'EURUSD').scalp.status, 'OLHO', 'o site recebe o OLHO');
    sc = { ...sc, faltaATR: 1 };
    assert.deepEqual((await run(NOW + 900)).perto, ['EURUSD'], 'nível perto: vigia');
    sc = { ...sc, status: 'ZONA', gatilho: 1.1015, ponta: 1.1021 };
    assert.deepEqual((await run(NOW + 1800)).perto, ['EURUSD']); assert.equal(avisos().length, 0, 'na zona não vai ao celular');
    sc = { ...sc, status: 'ENTRAR', texto: 'tendência de baixa no H1; o preço subiu até o topo do M5 e a vela M5 virou: VENDER', entry: 1.1012, sl: 1.1024, tp: 1.1, gatilhoT: NOW + 2400 };
    const b = await run(NOW + 2700);
    assert.equal(avisos().length, 1); assert.match(avisos()[0].title, /^SCALPING: VENDER EURUSD agora/); assert.match(avisos()[0].message, /Sair em até 60 min/);
    assert.equal(avisos()[0].priority, 5);
    const h = b.history.find((x) => x.scalp); assert.ok(h); assert.equal(h.maxVelas, 4); assert.equal(h.tp3, 1.1);
    await run(NOW + 3600);
    assert.equal(avisos().length, 1, 'mesmo gatilho não repete');
    sc = { ...sc, dir: 'compra', gatilhoT: NOW + 4200, entry: 1.1, sl: 1.099, tp: 1.101 };
    await run(NOW + 4500);
    assert.equal(avisos().length, 2); assert.match(avisos()[1].title, /^SCALPING: COMPRAR EURUSD agora/);
  } finally { MA.scalp.detect = real; }
});

test('SCALPING M5: detector com velas reais do MT5 devolve OLHO/ZONA/ENTRAR coerentes', () => {
  const fs = require('fs'), D = __dirname + '/../.bt-data-mt5/';
  if (!fs.existsSync(D + 'M5/EURUSD.json')) return; // dados do MT5 só existem na máquina local
  const M5 = JSON.parse(fs.readFileSync(D + 'M5/EURUSD.json')), V = JSON.parse(fs.readFileSync(D + 'EURUSD.json'));
  const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
  const vistos = {};
  for (let i = 40000; i < 52000; i += 3) {
    const T = M5[i].t + 300, hi = idx(V.H1, T - 3600), di = idx(V.D1, T - 86400);
    const r = MA.scalp.detect({ name: 'EURUSD', digits: 5 }, { M5: M5.slice(i - 199, i + 1), H1: V.H1.slice(hi - 599, hi + 1), D1: V.D1.slice(di - 59, di + 1) }, T);
    if (!r || !r.status) continue;
    vistos[r.status] = (vistos[r.status] || 0) + 1;
    const k = r.dir === 'compra' ? 1 : -1;
    if (r.status === 'ENTRAR') { assert.ok(k * (r.entry - r.sl) > 0 && k * (r.tp - r.entry) > 0, 'stop e alvo dos lados certos'); assert.ok(Math.abs(Math.abs(r.tp - r.entry) - Math.abs(r.entry - r.sl)) < 3e-5, 'alvo 1R'); }
    if (r.status === 'OLHO') assert.ok(k * (M5[i].c - r.nivel) > 0, 'nível à frente do preço');
  }
  assert.ok(vistos.OLHO && vistos.ZONA && vistos.ENTRAR, JSON.stringify(vistos));
});

test('ZONA H1: aviso "fique de olho" sem COMPRAR/VENDER, um por nível; PERTO entra na vigia depois do SCALPING', async () => {
  const dir = tmp(), log = { td: [], ntfy: [] }, real = MA.zonah1.detect, realSc = MA.scalp.detect;
  let z = null;
  MA.zonah1.detect = (asset) => (asset.name === 'EURUSD' ? z : null);
  MA.scalp.detect = () => null;
  try {
    const run = (now) => runScan({ dir, key: 'k', topic: 't', fetchFn: fakeFetch(log, now), now, throttle: noThrottle, log: quiet });
    const avisos = () => log.ntfy.filter((n) => /^ZONA H1/.test(n.title));
    z = { status: 'PERTO', lado: 'topo', nivel: 1.105, nivelT: NOW - 7200, falta: 0.0004, faltaATR: 0.4, texto: 'perto do topo do H1 em 1.105 (seg 10:00). Fique de olho: pode virar para baixo ou romper para cima' };
    const a = await run(NOW);
    assert.equal(avisos().length, 0, 'perto não avisa');
    assert.deepEqual(a.perto, ['EURUSD'], 'perto: vigia');
    z = { ...z, status: 'NA ZONA', texto: 'chegou no topo do H1 em 1.105 (seg 10:00). Fique de olho: pode virar para baixo ou romper para cima' };
    await run(NOW + 300);
    assert.equal(avisos().length, 1);
    assert.match(avisos()[0].title, /^ZONA H1: EURUSD no topo do H1 \(1\.10500\)/);
    assert.match(avisos()[0].message, /Não é sinal de COMPRAR\/VENDER/);
    assert.equal(avisos()[0].priority, 3);
    await run(NOW + 600);
    assert.equal(avisos().length, 1, 'o mesmo nível não repete');
    z = { ...z, lado: 'fundo', nivel: 1.095, nivelT: NOW - 3600 };
    const b = await run(NOW + 900);
    assert.equal(avisos().length, 2, 'outro nível avisa');
    assert.ok(!b.history.some((h) => /ZONA/.test(h.setup || '')), 'não vai ao histórico de operações');
  } finally { MA.zonah1.detect = real; MA.scalp.detect = realSc; }
});

test('notícia forte do USD: a rodada segura a vez até 7 min depois dela e a completa atrasada roda em seguida', () => {
  const { espera, deveVarrer } = require('../scripts/agenda.js');
  const t = Date.UTC(2026, 11, 9, 19) / 1000; // FOMC 16:00 Brasília
  for (const m of [-25, -9, -2]) assert.equal(t + m * 60 + espera(t + m * 60, 0, [t]), t + 450, 'de ' + m + ' min: troca às 16:07:30');
  assert.equal(espera(t - 40 * 60, 0, [t]), 11.5 * 60, 'longe da notícia: normal');
  assert.equal(espera(t + 60, 0, [t]), 30.5 * 60, 'depois da janela: normal');
  assert.equal(deveVarrer(t + 8 * 60, t - 1800), true, 'a completa das 16:00 roda às 16:08');
  assert.equal(deveVarrer(t + 8 * 60, t + 7 * 60), false);
});
