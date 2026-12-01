/* Varredura automática (GitHub Actions, a cada 30 min das 08:00 às 03:00 de Brasília; horários em agenda.js).
   Uso: TD_KEY=... NTFY_TOPIC=... node scripts/scan.js <pasta-de-dados>

   A pasta de dados é o ramo `dados` do repositório. O script lê o que já estava lá, busca na Twelve Data
   só as velas que podem ter mudado, roda o MESMO motor do site e grava:
     scan.json          resumo de todos os ativos, histórico de sinais e controle de alertas
     velas/<ATIVO>.json velas M15/H1/D1 usadas na análise (o site refaz a análise com elas e mostra o gráfico)
   Para cada ENTRADA nova, manda notificação no celular (ntfy). */
'use strict';
const fs = require('fs');
const path = require('path');

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'news', 'macro', 'setups']) require('../js/' + f + '.js');
const MA = globalThis.MA;

const INTERVAL = { M15: '15min', H1: '1h', D1: '1day' };
const TF_SEC = MA.data.TF_SEC;
const PER_MIN = 7;                    // plano grátis: 8 requisições por minuto
const HISTORY_MAX = 300;              // sinais guardados no histórico
const SITE = process.env.SITE_URL || 'https://bryanbarbosabb.github.io/Trade-Analyser/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (file, dflt) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return dflt; } };
const pack = (c) => c.map((k) => [k.t, k.o, k.h, k.l, k.c]);
const unpack = (a) => (a || []).map(([t, o, h, l, c]) => ({ t, o, h, l, c }));

const { needsFetch, marketOpen, isDayLimit } = MA.data;

function makeThrottle(perMin = PER_MIN) {
  const calls = [];
  return async () => {
    for (;;) {
      const t = Date.now();
      while (calls.length && t - calls[0] > 60000) calls.shift();
      if (calls.length < perMin) { calls.push(t); return; }
      await sleep(60000 - (t - calls[0]) + 250);
    }
  };
}

async function fetchTD(fetchFn, throttle, key, symbol, tf, size, now) {
  const url = 'https://api.twelvedata.com/time_series?symbol=' + encodeURIComponent(symbol) + '&interval=' + INTERVAL[tf] +
    '&outputsize=' + size + '&timezone=UTC&order=asc&apikey=' + encodeURIComponent(key);
  for (let attempt = 0; ; attempt++) {
    await throttle();
    const json = await (await fetchFn(url)).json();
    if (json && json.code === 429 && attempt === 0 && !isDayLimit(json)) { await sleep(61000); continue; } // limite por minuto: tenta uma vez
    return MA.data.parse(json, tf, now);
  }
}

async function notify(fetchFn, topic, title, message, click, priority = 5) {
  if (!topic) return false;
  try {
    const res = await fetchFn('https://ntfy.sh/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title, message, priority, tags: ['chart_with_upwards_trend'], click }),
    });
    return res.ok;
  } catch (e) { return false; }
}

/* Segundo canal (opcional): Telegram, secrets TELEGRAM_TOKEN (do @BotFather) e TELEGRAM_CHAT (o seu chat id). */
async function telegram(fetchFn, tg, text) {
  if (!tg || !tg.token || !tg.chat) return false;
  try {
    const res = await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: tg.chat, text, disable_web_page_preview: true }),
    });
    return res.ok;
  } catch (e) { return false; }
}

const horaBR = (t) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/* Chave do controle de avisos: ATIVO|setup|direção (ENTRADA) ou P|ATIVO|setup|direção (POSSÍVEL ENTRADA). */
const RAPIDA_MAX = 6; // ativos na varredura rápida (cota da Twelve Data: scripts/agenda.js)
const POSS_PAUSA = 2 * 3600; // POSSÍVEL ENTRADA do mesmo ativo/setup/direção: no máximo um aviso a cada 2 h (o gatilho pisca)
const assetOfKey = (k) => (k.startsWith('P|') ? k.split('|')[1] : k.split('|')[0]);

/* NAS100/US30: proporção índice/ETF (^NDX ÷ QQQ, ^DJI ÷ DIA) no último fechamento comum antes de hoje, do Yahoo Finance
   (grátis, sem chave). Uma vez por dia; se falhar, fica com a anterior (e tenta de novo na próxima rodada) ou com a de config.js. */
const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/';
async function fechamentos(fetchFn, sym, range = '10d') {
  const res = await fetchFn(YAHOO + encodeURIComponent(sym) + '?range=' + range + '&interval=1d',
    { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
  const r = (await res.json()).chart.result[0], c = r.indicators.quote[0].close, out = {};
  r.timestamp.forEach((t, i) => { if (c[i] > 0) out[new Date(t * 1000).toISOString().slice(0, 10)] = c[i]; });
  return out;
}
async function fatores(fetchFn, assets, prev, now, log) {
  const hoje = new Date(now * 1000).toISOString().slice(0, 10), out = {};
  for (const a of assets) {
    if (!a.proxy || !a.ratio) continue;
    const p = prev && prev[a.name];
    if (p && p.dia === hoje) { out[a.name] = p; continue; }
    try {
      const i = await fechamentos(fetchFn, a.index), e = await fechamentos(fetchFn, a.td);
      const d = Object.keys(i).filter((x) => e[x] && x < hoje).sort().pop(), k = d && i[d] / e[d];
      if (!(k > a.ratio * 0.8 && k < a.ratio * 1.25)) throw new Error('proporção fora do esperado (' + k + ')');
      out[a.name] = { k: +k.toFixed(4), dia: hoje, fech: d };
    } catch (err) {
      out[a.name] = p || { k: a.ratio, dia: null, fech: null };
      log('Proporção', a.name, 'não atualizada:', err.message);
    }
  }
  return out;
}

/* Calendário econômico (js/news.js): feed semanal grátis do Forex Factory, no máximo a cada 3 h (o site deles limita
   consultas frequentes). Se falhar, fica com o anterior e tenta de novo na próxima rodada. */
const FF = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const CAL_IDADE = 3 * 3600;
async function calendario(fetchFn, prev, now, log) {
  if (prev && prev.eventos && now - prev.t < CAL_IDADE) return prev;
  try {
    const res = await fetchFn(FF, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const eventos = MA.news.parseFF(await res.json());
    if (!eventos.length) throw new Error('calendário vazio');
    return { t: now, fonte: 'Forex Factory', eventos };
  } catch (e) {
    log('Calendário econômico não atualizado:', e.message);
    return prev && prev.eventos ? prev : null;
  }
}
/* Linha do aviso: notícia forte da moeda do ativo nas próximas 4 h. */
function noticiaLinha(r, now) {
  const p = r.news && r.news.proximas.find((e) => e.impacto === 'alto' && e.t > now && e.t - now < 4 * 3600);
  return p ? 'Atenção: notícia forte ' + p.moeda + ' (' + p.titulo + ') às ' + p.hora + ', em ' + Math.round((p.t - now) / 60) + ' min.' : null;
}

/* VIX (regime de risco, js/setups.js vixBlock): último fechamento antes de hoje contra a média dos 20 últimos.
   Uma vez por dia, do Yahoo; se falhar, fica com o anterior. */
function vixRegime(closes, hoje) {
  const dias = Object.keys(closes).filter((d) => d < hoje).sort().slice(-20);
  if (dias.length < 20) return null;
  const valor = closes[dias[19]], media = dias.reduce((a, d) => a + closes[d], 0) / 20;
  return { dia: hoje, fech: dias[19], valor: +valor.toFixed(2), media: +media.toFixed(2), riskOff: valor > 1.1 * media };
}
async function vixHoje(fetchFn, prev, now, log) {
  const hoje = new Date(now * 1000).toISOString().slice(0, 10);
  if (prev && prev.dia === hoje) return prev;
  try {
    const r = vixRegime(await fechamentos(fetchFn, '^VIX', '2mo'), hoje);
    if (!r) throw new Error('poucos fechamentos');
    return r;
  } catch (e) { log('VIX não atualizado:', e.message); return prev || null; }
}

/* DXY (js/macro.js dxyBlock): último fechamento antes de hoje contra a média de 20. Uma vez por dia, do Yahoo. */
async function dxyHoje(fetchFn, prev, now, log) {
  const hoje = new Date(now * 1000).toISOString().slice(0, 10);
  if (prev && prev.dia === hoje) return prev;
  try {
    const r = vixRegime(await fechamentos(fetchFn, 'DX-Y.NYB', '2mo'), hoje);
    if (!r) throw new Error('poucos fechamentos');
    return { dia: r.dia, fech: r.fech, valor: r.valor, media: r.media };
  } catch (e) { log('DXY não atualizado:', e.message); return prev || null; }
}

const { summarize } = MA.setups;

/* O limite de 8 consultas/min faz a varredura durar até ~3 min: começa por quem está mais perto de uma ENTRADA
   (D1 e H4 alinhados na última varredura, depois maior score), para o aviso dele sair primeiro. */
function scanOrder(assets, prevAssets) {
  const rank = (a) => {
    const p = (prevAssets || []).find((x) => x.name === a.name);
    if (!p) return 0;
    const aligned = p.bias && p.bias.D1 !== 'neutro' && p.bias.D1 === p.bias.H4;
    return (aligned ? 1000 : 0) + (p.score || 0);
  };
  return assets.map((a, i) => ({ a, i, k: rank(a) })).sort((x, y) => y.k - x.k || x.i - y.i).map((x) => x.a);
}

async function runScan({ dir, key, topic, tg, fetchFn = fetch, now = Math.floor(Date.now() / 1000), throttle = makeThrottle(), log = console.log, modo = 'completa' }) {
  if (!key) throw new Error('Falta a chave da Twelve Data (secret TD_KEY).');
  fs.mkdirSync(path.join(dir, 'velas'), { recursive: true });
  const prev = readJson(path.join(dir, 'scan.json'), {});
  const settings = structuredClone(MA.DEFAULT_SETTINGS);
  settings.asiaSignals = false; // Ásia desligada em 01/12/2026 a pedido do usuário (perdeu no backtest e na semana real)
  const assets = scanOrder(MA.DEFAULT_ASSETS.filter((a) => a.enabled), prev.assets);
  const out = {
    t: now, source: 'Twelve Data', assets: [], errors: {}, requests: 0,
    history: prev.history || [], alerted: Object.assign({}, prev.alerted), ultimoP: {},
    fator: await fatores(fetchFn, assets, prev.fator, now, log),
    calendario: await calendario(fetchFn, prev.calendario, now, log),
    vix: await vixHoje(fetchFn, prev.vix, now, log),
    dxy: await dxyHoje(fetchFn, prev.dxy, now, log),
    forca: {},
  };
  settings.dxy = out.dxy;
  /* Varredura rápida (:15 e :45, scripts/agenda.js): só M15 dos ativos mais perto de ENTRADA na última varredura
     (D1 e H4 alinhados, fora de SEM SETUP, maior score primeiro), para nenhuma vela M15 ficar sem análise sem estourar a cota. */
  const mini = modo === 'rapida';
  const quentes = new Set(mini ? assets.filter((a) => { const p = (prev.assets || []).find((x) => x.name === a.name);
    return p && p.status !== 'SEM SETUP' && p.bias && p.bias.D1 !== 'neutro' && p.bias.D1 === p.bias.H4; }).slice(0, RAPIDA_MAX).map((a) => a.name) : []);
  out.modo = mini ? 'rapida' : 'completa';
  settings.vix = out.vix; // trava de compra arriscada com VIX em alta (js/setups.js)
  settings.news = out.calendario && out.calendario.eventos; // trava de notícia forte (js/news.js)
  const lidas = {}; // ativo -> velas salvas (sem fim de semana)
  const salvas = (asset) => {
    if (!lidas[asset.name]) {
      const st = readJson(path.join(dir, 'velas', asset.name + '.json'), {});
      lidas[asset.name] = {};
      for (const tf of ['M15', 'H1', 'D1']) lidas[asset.name][tf] = MA.data.semFimDeSemana(unpack(st[tf]));
    }
    return lidas[asset.name];
  };
  async function velasDe(asset, tf, buscar) {
    let c = salvas(asset)[tf];
    if (buscar && needsFetch(c, tf, now) && (marketOpen(asset, now) || !c.length)) {
      try {
        c = await fetchTD(fetchFn, throttle, key, asset.td, tf, settings.candles[tf], now);
        out.requests++;
      } catch (e) {
        if (!c.length) throw e;
        out.errors[asset.name] = tf + ': ' + e.message + ' (usando velas anteriores)';
      }
    }
    if (!c.length) throw new Error('sem velas ' + tf);
    return (salvas(asset)[tf] = c);
  }
  /* força das moedas (js/macro.js): primeiro o H1 de todos os pares, depois a força uma vez só, com todos na mesma hora
     fechada (igual ao scripts/lab8.js). Guarda a usada em cada ativo para o site refazer a mesma análise. */
  const h1 = {};
  for (const asset of assets.filter((a) => MA.macro.FXP.includes(a.name))) {
    try { h1[asset.name] = await velasDe(asset, 'H1', !mini); } catch (e) { /* o erro aparece no ativo, abaixo */ }
  }
  settings.forca = MA.macro.strength(h1, 24);
  /* Controle de alertas ("rearmar"): o mesmo ativo/setup/direção fica em silêncio só enquanto continua ENTRADA.
     Se numa varredura ele deixa de ser ENTRADA, o aviso rearma e o próximo gatilho notifica de novo. */
  const active = new Set(), analyzed = new Set();

  for (const asset of assets) {
    if (mini && !quentes.has(asset.name)) { // fica com o resultado da última varredura completa
      const old = (prev.assets || []).find((a) => a.name === asset.name);
      if (old) out.assets.push(old);
      if (prev.forca && prev.forca[asset.name]) out.forca[asset.name] = prev.forca[asset.name];
      continue;
    }
    const file = path.join(dir, 'velas', asset.name + '.json');
    const data = {};
    try {
      data.M15 = await velasDe(asset, 'M15', true);
      data.H1 = await velasDe(asset, 'H1', !mini);
      data.D1 = await velasDe(asset, 'D1', !mini);
      fs.writeFileSync(file, JSON.stringify({ t: now, M15: pack(data.M15), H1: pack(data.H1), D1: pack(data.D1) }));
      data.H4 = MA.data.resample(data.H1, TF_SEC.H4, TF_SEC.H1, now);
      out.forca[asset.name] = settings.forca;
      const conv = MA.data.toIndex(asset, data, (out.fator[asset.name] || {}).k); // NAS100/US30 na escala do índice
      const r = MA.setups.analyzeAsset(conv.asset, conv.data, settings, now);
      const s = summarize(conv.asset, r);
      // velas velhas (ETF fora do pregão, falha na busca): a última M15 fechou há mais de 30 min. Sem aviso: o preço é antigo.
      const velho = now - (s.updated + TF_SEC.M15) > 1800;
      if (velho) s.velho = true;
      out.assets.push(s);
      analyzed.add(asset.name);
      log(asset.name.padEnd(7), String(s.score).padStart(3), s.status, s.best ? s.best.name + ' ' + s.best.dir : '', velho ? '(velas velhas)' : '');

      const b = s.best, pos = b && b.status === 'POSSÍVEL ENTRADA';
      if (b && (b.status === 'ENTRADA' || pos)) {
        const kE = asset.name + '|' + b.name + '|' + b.dir, k = (pos ? 'P|' : '') + kE;
        active.add(k);
        const ultimo = pos && prev.ultimoP && prev.ultimoP[k];
        if (!out.alerted[k] && ultimo && now - ultimo < POSS_PAUSA) out.alerted[k] = ultimo; // avisada há pouco: fica quieta
        if (pos && out.alerted[kE]) active.add(kE); // ENTRADA já avisada que caiu para POSSÍVEL: não avisa de novo nem rearma
        else if (velho) { /* sem aviso */ }
        else if (!out.alerted[k]) {
          const item = { t: now, candle: s.updated, asset: asset.name, setup: b.name, dir: b.dir, score: b.score, digits: s.digits, asia: b.asia,
            entry: b.entry, sl: b.sl, tp1: b.tp1, tp2: b.tp2, tp3: b.tp3, triggered: b.triggered, ...(pos ? { possivel: true, motivo: b.missing } : {}) };
          const fx = (x) => (x == null ? '—' : x.toFixed(s.digits));
          const title = (b.asia ? 'ÁSIA (não validado) ' : '') + (pos ? 'POSSÍVEL ENTRADA ' : 'ENTRADA ') + b.dir.toUpperCase() + ' ' + asset.name + ' (score ' + b.score + ')';
          const msg = [b.dir.toUpperCase() + ' ' + asset.name + ' @ ' + fx(b.entry) + (asset.proxy ? ' (estimado pelo ' + asset.td + ')' : ''),
            'SL ' + fx(b.sl) + ' | TP1 ' + fx(b.tp1) + ' | TP3 ' + fx(b.tp3), b.name,
            ...(pos ? ['Não é ENTRADA: ' + b.missing.join('; ') + '.', 'Não validada: no histórico perdeu em média 0,1R por operação.'] : []),
            ...(noticiaLinha(r, now) ? [noticiaLinha(r, now)] : []),
            'Sinal das ' + horaBR(now) + ' (Brasília), vela M15 fechada às ' + horaBR(s.updated + TF_SEC.M15).slice(-5)].join('\n');
          const sent = await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, pos ? 4 : 5); // ?s = varredura esperada
          const sentTg = await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
          log('  ->', pos ? 'POSSÍVEL ENTRADA' : 'ENTRADA', 'alerta', sent ? 'enviado' : 'NÃO enviado', tg && tg.token ? '| Telegram ' + (sentTg ? 'enviado' : 'NÃO enviado') : '');
          // só marca como avisado se chegou em algum canal (sem canal configurado, como nos testes, marca igual)
          if (sent || sentTg || !(topic || (tg && tg.token))) { out.alerted[k] = now; if (pos) out.ultimoP[k] = now; out.history.unshift(item); }
          else log('  -> nenhum canal respondeu: tenta de novo na próxima varredura');
        }
      }
    } catch (e) {
      out.errors[asset.name] = e.message;
      log(asset.name.padEnd(7), 'ERRO', e.message);
      const old = (prev.assets || []).find((a) => a.name === asset.name);
      if (old) out.assets.push(Object.assign({}, old, { stale: true }));
      if (prev.forca && prev.forca[asset.name]) out.forca[asset.name] = prev.forca[asset.name];
    }
  }
  // rearma: sinal avisado que não está mais em ENTRADA num ativo analisado nesta rodada (ativo com erro não rearma)
  for (const k of Object.keys(out.alerted)) if (analyzed.has(assetOfKey(k)) && !active.has(k)) delete out.alerted[k];
  for (const k in prev.ultimoP || {}) if (!out.ultimoP[k] && now - prev.ultimoP[k] < POSS_PAUSA) out.ultimoP[k] = prev.ultimoP[k];
  out.history = out.history.slice(0, HISTORY_MAX);
  // consultas gastas no dia UTC (os botões do site usam só o que sobra da varredura automática)
  const hoje = new Date(now * 1000).toISOString().slice(0, 10);
  if (prev.uso && prev.uso.dia === hoje) out.uso = { dia: hoje, n: prev.uso.n + out.requests };
  else out.uso = { dia: hoje, n: out.requests };
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify(out));
  log('Requisições Twelve Data:', out.requests, '| erros:', Object.keys(out.errors).length);
  return out;
}

module.exports = { runScan, fatores, calendario, vixRegime, telegram, horaBR, needsFetch, marketOpen, summarize, scanOrder };

if (require.main === module) {
  const dir = process.argv[2] || 'dados';
  // 'auto' (workflow): rápida ou completa conforme o horário (scripts/agenda.js); sem nada (pedido manual): completa
  const modo = process.argv[3] === 'auto' ? require('./agenda.js').modo(Math.floor(Date.now() / 1000)) : 'completa';
  runScan({ dir, key: process.env.TD_KEY, topic: (process.env.NTFY_TOPIC || '').trim(), modo,
    tg: { token: (process.env.TELEGRAM_TOKEN || '').trim(), chat: (process.env.TELEGRAM_CHAT || '').trim() } })
    .then((o) => { if (o.assets.length === 0) process.exit(1); })
    .catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
}
