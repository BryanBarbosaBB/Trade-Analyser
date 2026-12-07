/* Varredura automática (GitHub Actions, dias úteis das 07:00 às 18:00 de Brasília; horários em agenda.js).
   Uso: TD_KEY=... NTFY_TOPIC=... node scripts/scan.js <pasta-de-dados> [ATIVO]
   Com ATIVO (botão "Atualizar" no detalhe do ativo no site): só esse ativo; os outros ficam com o resultado anterior.

   A pasta de dados é o ramo `dados` do repositório. O script lê o que já estava lá, busca na Twelve Data
   só as velas que podem ter mudado, roda o MESMO motor do site e grava:
     scan.json          resumo de todos os ativos, histórico de sinais e controle de alertas
     velas/<ATIVO>.json velas M15/H1/D1 usadas na análise (o site refaz a análise com elas e mostra o gráfico)
   Para cada ENTRADA nova, manda notificação no celular (ntfy).
   Madrugada (antes das 07:00 de Brasília) é silenciosa: desde 04/12/2026 a agenda nem varre nesse horário. Se uma varredura manual
   achar ENTRADA, ela fica guardada e a primeira das 07:00 avisa só se o preço ainda não tocou o stop nem o TP1 (scripts/lab14b.js). */
'use strict';
const fs = require('fs');
const path = require('path');

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
for (const f of ['config', 'indicators', 'data', 'analysis', 'risk', 'news', 'macro', 'pico', 'scalp', 'zonah1', 'setups']) require('../js/' + f + '.js');
const MA = globalThis.MA;

const INTERVAL = { M5: '5min', M15: '15min', H1: '1h', D1: '1day' };
const TF_SEC = MA.data.TF_SEC;
const PER_MIN = 7;                    // plano grátis: 8 requisições por minuto
const HISTORY_MAX = 100, HISTORY_DIAS = 7; // histórico: só os sinais dos últimos 7 dias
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
async function telegram(fetchFn, tg, text, silencioso = false) {
  if (!tg || !tg.token || !tg.chat) return false;
  try {
    const res = await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: tg.chat, text, disable_web_page_preview: true, ...(silencioso ? { disable_notification: true } : {}) }),
    });
    return res.ok;
  } catch (e) { return false; }
}

const horaBR = (t) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/* Chave do controle de avisos: ATIVO|setup|direção (ENTRADA) ou P|ATIVO|setup|direção (POSSÍVEL ENTRADA). */
/* Madrugada: antes das 07:00 de Brasília (10:00 UTC) nada é avisado (pedido do usuário, 04/12/2026). */
const madrugada = (t) => new Date(t * 1000).getUTCHours() < 10;
const PENDENTE_MAX = 8 * 3600; // ENTRADA da madrugada guardada por no máximo 8 h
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

/* ENTRADA da madrugada ainda vale às 08:00? Velas M15 fechadas depois do gatilho sem tocar o stop nem o TP1. */
function aindaVale(p, m15, now) {
  const k = p.dir === 'compra' ? 1 : -1;
  for (const c of m15) {
    if (c.t <= p.candle || c.t + TF_SEC.M15 > now) continue;
    if (k > 0 ? c.l <= p.sl || c.h >= p.tp1 : c.h >= p.sl || c.l <= p.tp1) return false;
  }
  return true;
}

/* Resultado de um sinal do histórico com as velas M15 fechadas depois dele, como no backtest: stop (−1R), alvo (TP3) ou,
   sem nenhum dos dois em 24 h (96 velas), o fechamento da 96ª vela. fim null = ainda aberto (r = onde está agora). */
const VELAS_24H = 96;
function resultado(h, m15, now) {
  const k = h.dir === 'compra' ? 1 : -1, R = Math.abs(h.entry - h.sl);
  if (!(R > 0) || !m15 || !m15.length) return null;
  const ini = h.atrasada ? h.t - TF_SEC.M15 : (h.candle || h.t) + TF_SEC.M15; // primeira vela depois da entrada
  const v = m15.filter((c) => c.t >= ini && c.t + TF_SEC.M15 <= now);
  if (!v.length) return { r: 0, fim: null, n: 0 };
  if (v[0].t - ini > 2 * 3600) return null; // as velas não cobrem o começo do sinal
  const max = h.maxVelas || VELAS_24H; // PICO: 16 velas (4 h)
  for (let i = 0; i < v.length && i < max; i++) {
    const c = v[i];
    if (k > 0 ? c.l <= h.sl : c.h >= h.sl) return { r: -1, fim: 'stop', t: c.t + TF_SEC.M15 };
    if (k > 0 ? c.h >= h.tp3 : c.l <= h.tp3) return { r: +(k * (h.tp3 - h.entry) / R).toFixed(2), fim: 'alvo', t: c.t + TF_SEC.M15 };
  }
  const u = v[Math.min(v.length, max) - 1], r = +(k * (u.c - h.entry) / R).toFixed(2);
  return v.length >= max ? { r, fim: max === VELAS_24H ? '24h' : 'tempo', t: u.t + TF_SEC.M15 } : { r, fim: null, n: v.length };
}

async function runScan({ dir, key, topic, tg, fetchFn = fetch, now = Math.floor(Date.now() / 1000), throttle = makeThrottle(), log = console.log, so = null }) {
  if (!key) throw new Error('Falta a chave da Twelve Data (secret TD_KEY).');
  fs.mkdirSync(path.join(dir, 'velas'), { recursive: true });
  const prev = readJson(path.join(dir, 'scan.json'), {});
  const settings = structuredClone(MA.DEFAULT_SETTINGS);
  const assets = scanOrder(MA.DEFAULT_ASSETS.filter((a) => a.enabled), prev.assets);
  // so: um ativo (botão Atualizar) ou lista (vigia dos ativos perto do SCALPING/PICO, a cada 5 min)
  const lista = so ? (Array.isArray(so) ? so : [so]) : null;
  for (const n of lista || []) if (!assets.some((a) => a.name === n)) throw new Error('ativo desconhecido: ' + n);
  const out = {
    t: now, source: 'Twelve Data', assets: [], errors: {}, requests: 0,
    history: prev.history || [], alerted: Object.assign({}, prev.alerted), ultimoP: {}, pendentes: (prev.pendentes || []).filter((p) => now - p.t < PENDENTE_MAX),
    tCompleta: lista ? prev.tCompleta || prev.t || 0 : now, // última varredura de todos os ativos (a agenda olha esta)
    fator: await fatores(fetchFn, assets, prev.fator, now, log),
    calendario: await calendario(fetchFn, prev.calendario, now, log),
    vix: await vixHoje(fetchFn, prev.vix, now, log),
    dxy: await dxyHoje(fetchFn, prev.dxy, now, log),
    forca: {},
    picoVisto: Object.fromEntries(Object.entries(prev.picoVisto || {}).filter(([, t]) => now - t < 86400)), // PICO já avisado (ponta do pico)
    scalpVisto: Object.fromEntries(Object.entries(prev.scalpVisto || {}).filter(([, t]) => now - t < 86400)), // SCALPING já avisado (ativo|zona)
    zonaVista: Object.fromEntries(Object.entries(prev.zonaVista || {}).filter(([, t]) => now - t < 6 * 86400)), // ZONA H1 já avisada (ativo|lado|nível)
  };
  settings.dxy = out.dxy;
  out.modo = !lista ? 'completa' : Array.isArray(so) ? 'vigia:' + lista.join(',') : 'ativo:' + so;
  settings.vix = out.vix; // trava de compra arriscada com VIX em alta (js/setups.js)
  settings.news = out.calendario && out.calendario.eventos; // trava de notícia forte (js/news.js)
  const lidas = {}; // ativo -> velas salvas (sem fim de semana)
  const salvas = (asset) => {
    if (!lidas[asset.name]) {
      const st = readJson(path.join(dir, 'velas', asset.name + '.json'), {});
      lidas[asset.name] = {};
      for (const tf of ['M5', 'M15', 'H1', 'D1']) lidas[asset.name][tf] = MA.data.semFimDeSemana(unpack(st[tf]));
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
  /* força das moedas (js/macro.js): primeiro o H1 de todos os pares (inclusive os desligados com forca: true, só para
     este cálculo), depois a força uma vez só, com todos na mesma hora fechada (igual ao scripts/lab8.js).
     Guarda a usada em cada ativo para o site refazer a mesma análise. */
  const h1 = {};
  for (const asset of MA.DEFAULT_ASSETS.filter((a) => (a.enabled || a.forca) && MA.macro.FXP.includes(a.name))) {
    try {
      h1[asset.name] = await velasDe(asset, 'H1', true);
      if (!asset.enabled) fs.writeFileSync(path.join(dir, 'velas', asset.name + '.json'), JSON.stringify({ t: now, H1: pack(h1[asset.name]) }));
    } catch (e) { if (!asset.enabled) log(asset.name, 'H1 (força das moedas):', e.message); }
  }
  settings.forca = MA.macro.strength(h1, 24);
  /* Controle de alertas ("rearmar"): o mesmo ativo/setup/direção fica em silêncio só enquanto continua ENTRADA.
     Se numa varredura ele deixa de ser ENTRADA, o aviso rearma e o próximo gatilho notifica de novo. */
  const active = new Set(), analyzed = new Set(), m15De = {};

  for (const asset of assets) {
    if (lista && !lista.includes(asset.name)) { // pedido de um ativo só (ou da vigia): os outros ficam com o resultado anterior
      const old = (prev.assets || []).find((a) => a.name === asset.name);
      if (old) out.assets.push(old);
      if (prev.forca && prev.forca[asset.name]) out.forca[asset.name] = prev.forca[asset.name];
      continue;
    }
    const file = path.join(dir, 'velas', asset.name + '.json');
    const data = {};
    try {
      data.M15 = await velasDe(asset, 'M15', true);
      data.H1 = await velasDe(asset, 'H1', true);
      data.D1 = await velasDe(asset, 'D1', true);
      // SCALPING (js/scalp.js): o M5 só dos ativos com tendência firme no H1 (poupa consultas)
      if (MA.scalp && MA.scalp.tendencia(data.H1, now)) {
        try { data.M5 = await velasDe(asset, 'M5', true); } catch (e) { log(asset.name, 'M5:', e.message); }
      }
      fs.writeFileSync(file, JSON.stringify({ t: now, M15: pack(data.M15), H1: pack(data.H1), D1: pack(data.D1), ...(data.M5 ? { M5: pack(data.M5) } : {}) }));
      data.H4 = MA.data.resample(data.H1, TF_SEC.H4, TF_SEC.H1, now);
      out.forca[asset.name] = settings.forca;
      const conv = MA.data.toIndex(asset, data, (out.fator[asset.name] || {}).k); // NAS100/US30 na escala do índice
      // ZONA H1: conta as velas M15 que fecharam desde a última análise deste ativo (no máximo 1 h atrás)
      const antes = (prev.assets || []).find((x) => x.name === asset.name);
      settings.zonaDesde = Math.max(now - 3600, (antes && antes.scanT) || 0);
      const r = MA.setups.analyzeAsset(conv.asset, conv.data, settings, now);
      const s = summarize(conv.asset, r);
      // velas velhas (ETF fora do pregão, falha na busca): a última M15 fechou há mais de 30 min. Sem aviso: o preço é antigo.
      const velho = now - (s.updated + TF_SEC.M15) > 1800;
      if (velho) s.velho = true;
      s.scanT = now; // quando este ativo foi analisado (no pedido de um ativo só, os outros ficam com o horário anterior)
      out.assets.push(s);
      analyzed.add(asset.name);
      m15De[asset.name] = conv.data.M15;
      log(asset.name.padEnd(7), String(s.score).padStart(3), s.status, s.best ? s.best.name + ' ' + s.best.dir : '', velho ? '(velas velhas)' : '');

      const b = s.best, pos = b && b.status === 'POSSÍVEL ENTRADA', fx = (x) => (x == null ? '—' : x.toFixed(s.digits));
      const quieto = madrugada(now);
      // ENTRADA guardada da madrugada: às 08:00 avisa se ainda vale (sem tocar stop nem TP1), com o preço de agora
      if (!quieto && !velho) for (const p of out.pendentes.filter((x) => x.asset === asset.name)) {
        out.pendentes = out.pendentes.filter((x) => x !== p);
        const k = p.dir === 'compra' ? 1 : -1, R = k * (s.price - p.sl);
        if (!aindaVale(p, conv.data.M15, now) || R <= 0 || k * (p.tp3 - s.price) <= 0) { log('  -> ENTRADA da madrugada (' + horaBR(p.t).slice(-5) + ') já resolvida: sem aviso'); continue; }
        const rr = k * (p.tp3 - s.price) / R;
        const title = 'ENTRADA ' + p.dir.toUpperCase() + ' ' + asset.name + ' (sinal das ' + horaBR(p.t).slice(-5) + ', ainda vale)';
        const msg = [p.dir.toUpperCase() + ' ' + asset.name + ' a mercado ~' + fx(s.price) + ' (o sinal saiu às ' + horaBR(p.t).slice(-5) + ' em ' + fx(p.entry) + ')',
          'SL ' + fx(p.sl) + ' | TP1 ' + fx(p.tp1) + ' | TP3 ' + fx(p.tp3) + ' (' + rr.toFixed(1).replace('.', ',') + 'R a partir de agora)', p.setup,
          'Ainda não tocou o stop nem o TP1. No histórico, entrar às 08:00 nesses sinais deu lucro (+0,19R treino / +0,68R teste).'].join('\n');
        const sent = await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, 5);
        await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
        log('  -> ENTRADA da madrugada ainda vale: alerta', sent ? 'enviado' : 'NÃO enviado');
        out.history.unshift({ ...p, t: now, entry: s.price, sinal: p.t, sinalEntry: p.entry, madrugada: false, atrasada: true });
      }
      if (b && (b.status === 'ENTRADA' || pos) && quieto && !velho) {
        // madrugada: POSSÍVEL ENTRADA não avisa; ENTRADA fica guardada para as 08:00
        const kE = asset.name + '|' + b.name + '|' + b.dir;
        if (!pos) {
          active.add(kE);
          if (!out.alerted[kE]) {
            const item = { t: now, candle: s.updated, asset: asset.name, setup: b.name, dir: b.dir, score: b.score, digits: s.digits,
              entry: b.entry, sl: b.sl, tp1: b.tp1, tp2: b.tp2, tp3: b.tp3, triggered: b.triggered, madrugada: true };
            out.alerted[kE] = now; out.history.unshift(item);
            if (!out.pendentes.some((x) => x.asset === item.asset && x.setup === item.setup && x.dir === item.dir)) out.pendentes.push(item);
            log('  -> ENTRADA na madrugada: sem aviso agora, confere às 08:00');
          }
        }
      } else if (b && (b.status === 'ENTRADA' || pos)) {
        const kE = asset.name + '|' + b.name + '|' + b.dir, k = (pos ? 'P|' : '') + kE;
        active.add(k);
        const ultimo = pos && prev.ultimoP && prev.ultimoP[k];
        if (!out.alerted[k] && ultimo && now - ultimo < POSS_PAUSA) out.alerted[k] = ultimo; // avisada há pouco: fica quieta
        if (pos && out.alerted[kE]) active.add(kE); // ENTRADA já avisada que caiu para POSSÍVEL: não avisa de novo nem rearma
        else if (velho) { /* sem aviso */ }
        else if (!out.alerted[k]) {
          const item = { t: now, candle: s.updated, asset: asset.name, setup: b.name, dir: b.dir, score: b.score, digits: s.digits,
            entry: b.entry, sl: b.sl, tp1: b.tp1, tp2: b.tp2, tp3: b.tp3, triggered: b.triggered, ...(pos ? { possivel: true, motivo: b.missing } : {}) };
          const title = (pos ? 'POSSÍVEL ENTRADA ' : 'ENTRADA ') + b.dir.toUpperCase() + ' ' + asset.name + ' (score ' + b.score + ')';
          const msg = [b.dir.toUpperCase() + ' ' + asset.name + ' @ ' + fx(b.entry) + (asset.proxy ? ' (estimado pelo ' + asset.td + ')' : ''),
            'SL ' + fx(b.sl) + ' | alvo (TP3, 5R) ' + fx(b.tp3) + ' | TP1 ' + fx(b.tp1) + ' só referência', b.name,
            'Saída do teste: stop ou alvo; se nenhum dos dois em 24 h, fechar.',
            ...(pos ? ['Não é ENTRADA: ' + b.missing.join('; ') + '.', 'Não validada: no histórico perdeu em média 0,1R por operação.'] : []),
            ...(noticiaLinha(r, now) ? [noticiaLinha(r, now)] : []),
            'Sinal das ' + horaBR(now) + ' (Brasília), vela M15 fechada às ' + horaBR(s.updated + TF_SEC.M15).slice(-5)].join('\n');
          // POSSÍVEL ENTRADA não vai mais para o celular (03/12/2026): perdeu no histórico (−0,1R) e na semana real; fica só no site
          const sent = pos ? false : await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, 5); // ?s = varredura esperada
          const sentTg = pos ? false : await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
          log('  ->', pos ? 'POSSÍVEL ENTRADA (só no site, sem aviso)' : 'ENTRADA alerta ' + (sent ? 'enviado' : 'NÃO enviado') + (tg && tg.token ? ' | Telegram ' + (sentTg ? 'enviado' : 'NÃO enviado') : ''));
          // só marca como avisado se chegou em algum canal (sem canal configurado, como nos testes, marca igual)
          if (pos || sent || sentTg || !(topic || (tg && tg.token))) { out.alerted[k] = now; if (pos) out.ultimoP[k] = now; out.history.unshift(item); }
          else log('  -> nenhum canal respondeu: tenta de novo na próxima varredura');
        }
      }
      // PICO (js/pico.js, pedido do usuário): aviso próprio, scalping, NÃO validado (lab18). Um aviso por pico.
      const pk = s.pico;
      if (pk && pk.status === 'PICO' && !quieto && !velho && out.picoVisto[asset.name + '|' + pk.dir] !== pk.pontaT) {
        const kk = pk.dir === 'compra' ? 1 : -1, R = Math.abs(pk.entry - pk.sl);
        const item = { t: now, candle: s.updated, asset: asset.name, setup: 'Pico contra a tendência', dir: pk.dir, score: '—', digits: s.digits,
          entry: pk.entry, sl: pk.sl, tp1: +(pk.entry + kk * R).toFixed(s.digits), tp3: pk.tp, pico: true, maxVelas: pk.maxHoras * 4, nivel: pk.nivel };
        const title = 'PICO ' + pk.dir.toUpperCase() + ' ' + asset.name + ' (scalping, não validado)';
        const msg = [pk.dir.toUpperCase() + ' ' + asset.name + ' @ ' + fx(pk.entry) + (asset.proxy ? ' (estimado pelo ' + asset.td + ')' : ''),
          'SL ' + fx(pk.sl) + ' | alvo (' + pk.alvoR + 'R) ' + fx(pk.tp), 'Sair em até ' + pk.maxHoras + ' h se não bater stop nem alvo.',
          pk.texto[0].toUpperCase() + pk.texto.slice(1) + '.',
          'Não validado: no histórico de 3,5 anos esse padrão perdeu ~0,1R por operação (scripts/lab18.js).',
          ...(noticiaLinha(r, now) ? [noticiaLinha(r, now)] : []),
          'Sinal das ' + horaBR(now) + ' (Brasília), vela M15 fechada às ' + horaBR(s.updated + TF_SEC.M15).slice(-5)].join('\n');
        const sent = await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, 4);
        const sentTg = await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
        log('  -> PICO alerta ' + (sent ? 'enviado' : 'NÃO enviado') + (tg && tg.token ? ' | Telegram ' + (sentTg ? 'enviado' : 'NÃO enviado') : ''));
        if (sent || sentTg || !(topic || (tg && tg.token))) { out.picoVisto[asset.name + '|' + pk.dir] = pk.pontaT; out.history.unshift(item); }
      }
      // SCALPING no M5 (js/scalp.js, pedido do usuário): aviso só na hora de entrar, dizendo COMPRAR ou VENDER. NÃO validado
      // (lab21/lab22). Um aviso por gatilho. O de olho e o na zona ficam só no site.
      const sc = s.scalp, sk = sc && asset.name + '|' + sc.gatilhoT;
      if (sc && sc.status === 'ENTRAR' && !quieto && !velho && !out.scalpVisto[sk] && !(pk && pk.status === 'PICO')) {
        const kk = sc.dir === 'compra' ? 1 : -1, R = Math.abs(sc.entry - sc.sl), acao = kk > 0 ? 'COMPRAR' : 'VENDER';
        const item = { t: now, candle: s.updated, asset: asset.name, setup: 'Scalping M5', dir: sc.dir, score: '—', digits: s.digits,
          entry: sc.entry, sl: sc.sl, tp1: sc.tp, tp3: sc.tp, scalp: true, maxVelas: Math.max(1, Math.round(sc.maxMin / 15)), nivel: sc.nivel };
        const title = 'SCALPING: ' + acao + ' ' + asset.name + ' agora';
        const msg = [acao + ' ' + asset.name + ' @ ' + fx(sc.entry) + (asset.proxy ? ' (estimado pelo ' + asset.td + ')' : ''),
          'SL ' + fx(sc.sl) + ' | alvo (' + sc.alvoR + 'R) ' + fx(sc.tp), 'Sair em até ' + sc.maxMin + ' min se não bater stop nem alvo.',
          sc.texto[0].toUpperCase() + sc.texto.slice(1) + '.',
          'Não validado: no histórico esse scalping perdeu ~0,2R por operação com o spread (scripts/lab22.js).',
          ...(noticiaLinha(r, now) ? [noticiaLinha(r, now)] : []),
          'Sinal das ' + horaBR(now) + ' (Brasília)'].join('\n');
        const sent = await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, 5);
        const sentTg = await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
        log('  -> SCALPING alerta ' + (sent ? 'enviado' : 'NÃO enviado') + (tg && tg.token ? ' | Telegram ' + (sentTg ? 'enviado' : 'NÃO enviado') : ''));
        if (sent || sentTg || !(topic || (tg && tg.token))) { out.scalpVisto[sk] = now; out.history.unshift(item); }
      }
      // ZONA H1 (js/zonah1.js, pedido do usuário): "fique de olho", sem COMPRAR/VENDER (lab25: ~0 antes do spread). Um aviso por nível.
      const zn = s.zona, zk = zn && asset.name + '|' + zn.lado + '|' + zn.nivelT;
      if (zn && zn.status === 'NA ZONA' && !quieto && !velho && !out.zonaVista[zk]) {
        const title = 'ZONA H1: ' + asset.name + ' no ' + zn.lado + ' do H1 (' + fx(zn.nivel) + ')';
        const ctx = s.scalp && s.scalp.status ? 'SCALPING: ' + s.scalp.status + ' (' + s.scalp.dir + ')' : b ? 'Painel: ' + b.status + ' ' + b.dir + ' (score ' + b.score + ')' : null;
        const msg = [asset.name + ' ' + zn.texto + '.', 'Preço agora ~' + fx(s.price) + (asset.proxy ? ' (estimado pelo ' + asset.td + ')' : '') + '.', ...(ctx ? [ctx + '.'] : []),
          'Não é sinal de COMPRAR/VENDER: no histórico, operar a virada nesses níveis (ou no Fibonacci 50–61,8%) deu ~0 antes do spread (scripts/lab25.js). Olhe o gráfico e decida.',
          'Aviso das ' + horaBR(now) + ' (Brasília)'].join('\n');
        const sent = await notify(fetchFn, topic, title, msg, SITE + '?s=' + now + '#' + asset.name, 3);
        const sentTg = await telegram(fetchFn, tg, title + '\n' + msg + '\n' + SITE + '#' + asset.name);
        log('  -> ZONA H1 aviso ' + (sent ? 'enviado' : 'NÃO enviado') + (tg && tg.token ? ' | Telegram ' + (sentTg ? 'enviado' : 'NÃO enviado') : ''));
        if (sent || sentTg || !(topic || (tg && tg.token))) out.zonaVista[zk] = now;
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
  const ligados = new Set(assets.map((a) => a.name));
  // ativos perto do PICO, do SCALPING (na zona ou a até 1,5 ATR do M5 do nível) ou de um topo/fundo do H1: a agenda varre só eles a cada 5 min
  // (scripts/agenda.js). No máximo 3, para caber na reserva de consultas; o PICO vem primeiro, depois quem está na zona.
  const prio = (a) => (a.pico && (a.pico.status === 'PERTO' || a.pico.status === 'PICO') ? 0
    : a.scalp && (a.scalp.status === 'ZONA' || a.scalp.status === 'ENTRAR') ? 1
    : a.scalp && a.scalp.status === 'OLHO' && a.scalp.faltaATR <= 1.5 ? 2 + a.scalp.faltaATR
    : a.zona && a.zona.status === 'PERTO' ? 4 + a.zona.faltaATR : null); // ZONA H1 perto: por último (a vigia avisa quando chegar)
  out.perto = out.assets.filter((a) => prio(a) != null).sort((a, b) => prio(a) - prio(b)).slice(0, 3).map((a) => a.name);
  // resultado de cada sinal do histórico (coluna Resultado do site); o que já fechou não muda
  for (const h of out.history) if (m15De[h.asset] && !(h.res && h.res.fim)) { const r = resultado(h, m15De[h.asset], now); if (r) h.res = r; }
  out.history = out.history.filter((h) => ligados.has(h.asset) && now - h.t < HISTORY_DIAS * 86400).slice(0, HISTORY_MAX);
  out.pendentes = out.pendentes.filter((p) => ligados.has(p.asset));
  // consultas gastas no dia UTC (os botões do site usam só o que sobra da varredura automática)
  const hoje = new Date(now * 1000).toISOString().slice(0, 10);
  if (prev.uso && prev.uso.dia === hoje) out.uso = { dia: hoje, n: prev.uso.n + out.requests };
  else out.uso = { dia: hoje, n: out.requests };
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify(out));
  log('Requisições Twelve Data:', out.requests, '| erros:', Object.keys(out.errors).length);
  return out;
}

module.exports = { runScan, fatores, calendario, vixRegime, telegram, horaBR, needsFetch, marketOpen, summarize, scanOrder, aindaVale, madrugada, resultado };

if (require.main === module) {
  const dir = process.argv[2] || 'dados';
  // terceiro argumento: nome de um ativo (botão "Atualizar" do site) ou 'auto' (workflow) = todos
  let so = /^[A-Z0-9]{3,10}$/.test(process.argv[3] || '') ? process.argv[3] : null;
  // 'auto' fora dos horários da varredura completa = vigia: só os ativos perto do PICO na varredura anterior
  if (process.argv[3] === 'auto') {
    const ag = require('./agenda.js'), t = Math.floor(Date.now() / 1000), s = Math.floor(t / ag.SLOT) * ag.SLOT;
    if (!ag.isSlot(s) && ag.isVigia(s)) {
      const lig = new Set(MA.DEFAULT_ASSETS.filter((a) => a.enabled).map((a) => a.name));
      so = (readJson(path.join(dir, 'scan.json'), {}).perto || []).filter((n) => lig.has(n));
      if (!so.length) { console.log('vigia: nenhum ativo perto do PICO/SCALPING'); process.exit(0); }
      console.log('vigia (PICO/SCALPING):', so.join(', '));
    }
  }
  runScan({ dir, key: process.env.TD_KEY, topic: (process.env.NTFY_TOPIC || '').trim(), so,
    tg: { token: (process.env.TELEGRAM_TOKEN || '').trim(), chat: (process.env.TELEGRAM_CHAT || '').trim() } })
    .then((o) => { if (o.assets.length === 0) process.exit(1); })
    .catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
}
