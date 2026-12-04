/* MODO NOTÍCIA (pedido do usuário em 04/12/2026, depois do payroll em que o USD caiu forte e nada avisou):
   depois de cada notícia de ALTO impacto, a nuvem olha os preços A CADA 1 MIN, dos 5 aos 15 min depois do anúncio.
   Se a moeda da notícia disparou junto em quase todos os pares, avisa no celular "COMPRAR/VENDER" em cada par que foi junto.
   NÃO VALIDADO: no histórico (scripts/lab23.js, 331 anúncios das 08:30 de NY em ~15 meses) entrar a favor do salto perdeu
   ~0,1–0,2R por operação (o primeiro salto costuma voltar). O usuário pediu mesmo assim, ciente.

   Regra (a variante do lab23 "após 5–15 min, movimento médio ≥ 2 ATR, stop na abertura, alvo 1R, até 60 min"):
     referência = último preço antes do anúncio; ATR = mediana da faixa das velas M5 das 4 h antes;
     moeda C da notícia (USD primeiro): força em cada par que tem C = (preço agora − referência) / ATR, com o sinal de C;
     sinal se ≥ 75% dos pares concordam e a força média ≥ 2 ATR. Entra a mercado em cada par que foi na direção;
     stop = preço de antes da notícia (o salto voltar todo), alvo = 1R, sair em até 60 min.
   Preços: câmbio do Yahoo (1 min, grátis, ~1 min de atraso, preço médio), ouro da Twelve Data (o do Yahoo vem 10 min atrasado):
   ~1 consulta por minuto só na janela da notícia. Sem estado salvo: confere no tópico do ntfy se o aviso já saiu.
   Roda junto com comandos.js, na espera entre varreduras. Só das 08:00 às 17:59 de Brasília (como o aviso de 30 min antes). */
'use strict';
const fs = require('fs');
const path = require('path');
const { horarioAviso } = require('./noticias.js');

const PARES = [
  { name: 'EURUSD', y: 'EURUSD=X', base: 'EUR', quote: 'USD', digits: 5, pip: 0.0001 },
  { name: 'GBPUSD', y: 'GBPUSD=X', base: 'GBP', quote: 'USD', digits: 5, pip: 0.0001 },
  { name: 'AUDUSD', y: 'AUDUSD=X', base: 'AUD', quote: 'USD', digits: 5, pip: 0.0001 },
  { name: 'USDJPY', y: 'JPY=X', base: 'USD', quote: 'JPY', digits: 3, pip: 0.01 },
  { name: 'USDCAD', y: 'CAD=X', base: 'USD', quote: 'CAD', digits: 5, pip: 0.0001 },
  { name: 'XAUUSD', td: 'XAU/USD', base: 'XAU', quote: 'USD', digits: 2, pip: 0.1 },
];
const INI = 5 * 60, FIM = 15 * 60;   // olha dos 5 aos 15 min depois do anúncio
const FORCA_MIN = 2, CONCORDA = 0.75, ALVO_R = 1, MAX_MIN = 60;
const SITE = process.env.SITE_URL || 'https://bryanbarbosabb.github.io/Trade-Analyser/';
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const fmt = (x, d) => x.toFixed(d);

/* Velas de 1 min: Yahoo (chart v8) e Twelve Data (time_series 1min). Só as completas e sem buraco. */
function parseYahoo(json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r || !r.timestamp) return [];
  const q = r.indicators.quote[0], out = [];
  r.timestamp.forEach((t, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].every((x) => x > 0)) out.push({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] }); });
  return out;
}
function parseTD(json) {
  if (!json || !Array.isArray(json.values)) return [];
  return json.values.map((v) => ({ t: Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000, o: +v.open, h: +v.high, l: +v.low, c: +v.close }))
    .filter((c) => Number.isFinite(c.t) && c.c > 0).sort((a, b) => a.t - b.t);
}

/* Referência (último preço antes do anúncio), ATR (mediana da faixa M5 das 4 h antes) e o preço agora (última vela fechada). */
function medida(velas, tEv, now) {
  const antes = velas.filter((c) => c.t < tEv && c.t >= tEv - 4 * 3600);
  const ult = antes[antes.length - 1];
  if (!ult || tEv - ult.t > 10 * 60) return null;
  const m5 = new Map();
  for (const c of antes) { const k = Math.floor(c.t / 300); const b = m5.get(k); if (b) { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.n++; } else m5.set(k, { h: c.h, l: c.l, n: 1 }); }
  const fx = [...m5.values()].filter((b) => b.n >= 3).map((b) => b.h - b.l).sort((a, b) => a - b);
  if (fx.length < 24) return null;
  const atr = fx[Math.floor(fx.length / 2)], depois = velas.filter((c) => c.t >= tEv && c.t + 60 <= now);
  const agora = depois[depois.length - 1];
  if (!(atr > 0) || !agora) return null;
  return { ref: ult.c, atr, preco: agora.c, tPreco: agora.t + 60, max: Math.max(...depois.map((c) => c.h)), min: Math.min(...depois.map((c) => c.l)) };
}

/* Decide o sinal de um grupo de notícias (mesmo horário). medidas: nome do par -> medida(). Devolve null ou
   { moeda, dir: 'subiu'|'caiu', forca, concordam, n, ops: [{par, acao, entry, sl, tp, pips}] }. */
function decide(moedas, medidas) {
  const ordem = [...moedas].sort((a, b) => (b === 'USD') - (a === 'USD'));
  for (const C of ordem) {
    const lst = PARES.filter((p) => (p.base === C || p.quote === C) && medidas[p.name]).map((p) => {
      const m = medidas[p.name], lado = p.base === C ? 1 : -1;
      return { p, m, s: lado * (m.preco - m.ref) / m.atr, lado };
    });
    if (!lst.length) continue;
    const media = lst.reduce((a, x) => a + x.s, 0) / lst.length, dir = Math.sign(media);
    const concordam = lst.filter((x) => Math.sign(x.s) === dir).length;
    if (Math.abs(media) < FORCA_MIN || concordam < Math.ceil(CONCORDA * lst.length)) continue;
    const ops = [];
    for (const x of lst) {
      if (Math.sign(x.s) !== dir) continue;
      const k = x.lado * dir, entry = x.m.preco, sl = x.m.ref, R = k * (entry - sl); // k: +1 compra o par
      if (!(R > 0)) continue;
      ops.push({ par: x.p.name, acao: k > 0 ? 'COMPRAR' : 'VENDER', entry: +fmt(entry, x.p.digits), sl: +fmt(sl, x.p.digits),
        tp: +fmt(entry + k * ALVO_R * R, x.p.digits), pips: Math.round(R / x.p.pip), digits: x.p.digits });
    }
    if (ops.length) return { moeda: C, dir: dir > 0 ? 'subiu' : 'caiu', forca: +Math.abs(media).toFixed(1), concordam, n: lst.length, ops };
  }
  return null;
}

/* Notícias de alto impacto agrupadas por horário, cuja janela (5–15 min depois) cruza [ini, fim). */
function grupos(eventos, ini, fim) {
  const moedasPares = new Set(PARES.flatMap((p) => [p.base, p.quote]));
  const g = new Map();
  for (const [t, moeda, imp, titulo] of eventos || []) {
    if (imp !== 'H' || !moedasPares.has(moeda) || t + FIM <= ini || t + INI >= fim || !horarioAviso(t)) continue;
    if (!g.has(t)) g.set(t, { t, moedas: [], titulos: [] });
    const x = g.get(t);
    if (!x.moedas.includes(moeda)) x.moedas.push(moeda);
    x.titulos.push(moeda + ' ' + titulo);
  }
  return [...g.values()].sort((a, b) => a.t - b.t);
}

/* Primeira linha é fixa (usada para não repetir o aviso). */
function mensagem(g, s) {
  const chave = 'NOTÍCIA ' + hora(g.t) + ' (Brasília): ' + s.moeda + ' ' + s.dir + ' forte';
  const title = 'NOTÍCIA: ' + s.ops.map((o) => o.acao + ' ' + o.par).join(', ');
  const linhas = s.ops.map((o) => o.acao + ' ' + o.par + ' ~' + fmt(o.entry, o.digits) + ' | SL ' + fmt(o.sl, o.digits) + ' (' + o.pips + ' pips) | alvo 1R ' + fmt(o.tp, o.digits));
  return {
    chave, title,
    message: [chave, ...linhas,
      s.moeda + ' ' + s.dir + ' ' + s.forca.toString().replace('.', ',') + ' ATR em média, junto em ' + s.concordam + ' de ' + s.n + ' pares, depois de: ' + g.titulos.join('; ') + '.',
      'Stop = preço de antes da notícia. Sair em até ' + MAX_MIN + ' min se não bater stop nem alvo. Preço aproximado: confira na corretora (spread abre na notícia).',
      'NÃO VALIDADO: no histórico, entrar a favor do salto perdeu ~0,1–0,2R por operação (scripts/lab23.js).'].join('\n'),
  };
}

async function jaAvisados(fetchFn, topic) {
  try {
    const res = await fetchFn('https://ntfy.sh/' + encodeURIComponent(topic) + '/json?poll=1&since=3h', { signal: AbortSignal.timeout(15000) });
    const out = new Set();
    for (const l of (await res.text()).split('\n')) { try { const m = JSON.parse(l); if (m && m.message) out.add(String(m.message).split('\n')[0]); } catch (e) { /* vazia */ } }
    return out;
  } catch (e) { return new Set(); }
}

async function envia(fetchFn, topic, tg, m) {
  let ok = false;
  try {
    const res = await fetchFn('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: m.title, message: m.message, priority: 5, tags: ['zap'], click: SITE }) });
    ok = res.ok;
  } catch (e) { /* tenta o Telegram */ }
  if (tg && tg.token && tg.chat) {
    try {
      const r = await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tg.chat, text: m.title + '\n' + m.message, disable_web_page_preview: true }) });
      ok = ok || r.ok;
    } catch (e) { /* opcional */ }
  }
  return ok;
}

/* Busca as velas de 1 min de todos os pares (Yahoo; ouro na Twelve Data se houver chave). */
async function buscaVelas(fetchFn, key, log) {
  const out = {};
  await Promise.all(PARES.map(async (p) => {
    try {
      if (p.y) {
        const res = await fetchFn('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(p.y) + '?range=1d&interval=1m',
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
        out[p.name] = parseYahoo(await res.json());
      } else if (key) {
        const res = await fetchFn('https://api.twelvedata.com/time_series?symbol=' + encodeURIComponent(p.td) + '&interval=1min&outputsize=300&timezone=UTC&order=asc&apikey=' + encodeURIComponent(key),
          { signal: AbortSignal.timeout(15000) });
        out[p.name] = parseTD(await res.json());
      }
    } catch (e) { log('Modo notícia:', p.name, e.message); }
  }));
  return out;
}

/* Espera cada notícia forte dentro da janela da rodada e, dos 5 aos 15 min depois, olha a cada minuto até sair um sinal. */
async function vigiaReacao({ dir, segundos, topic, tg, key, fetchFn = fetch, now = () => Math.floor(Date.now() / 1000), sleep = sleepReal, log = console.log }) {
  if (!topic && !(tg && tg.token)) return [];
  let scan = {};
  try { scan = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8')); } catch (e) { return []; }
  const ev = scan.calendario && scan.calendario.eventos;
  if (!ev) return [];
  const t0 = now(), fim = t0 + segundos, enviados = [];
  const lista = grupos(ev, t0, fim);
  if (lista.length) log('Modo notícia nesta rodada:', lista.map((g) => hora(g.t) + ' ' + g.moedas.join('+')).join(', '));
  for (const g of lista) {
    let feito = false;
    while (!feito) {
      const espera = g.t + INI + 20 - now(); // 20 s para a vela de 1 min fechar na fonte
      if (espera > 0) await sleep(espera * 1000);
      const agora = now();
      if (agora >= fim || agora > g.t + FIM + 60) break;
      const velas = await buscaVelas(fetchFn, key, log), medidas = {};
      for (const p of PARES) { const m = velas[p.name] && medida(velas[p.name], g.t, agora); if (m && m.tPreco >= g.t + INI) medidas[p.name] = m; }
      const s = decide(g.moedas, medidas);
      log('Modo notícia', hora(g.t), '+' + Math.round((agora - g.t) / 60) + ' min:', s ? s.moeda + ' ' + s.dir + ' ' + s.forca + ' ATR' : 'sem sinal (' + Object.keys(medidas).length + ' pares medidos)');
      if (s) {
        feito = true;
        const m = mensagem(g, s);
        if ((await jaAvisados(fetchFn, topic)).has(m.chave)) { log('Modo notícia: já avisado'); break; }
        const ok = await envia(fetchFn, topic, tg, m);
        log('Modo notícia: aviso', ok ? 'enviado' : 'NÃO enviado', '-', m.title);
        enviados.push(m);
      } else if (now() + 60 > Math.min(fim, g.t + FIM + 60)) break;
      else await sleep(60000);
    }
  }
  return enviados;
}

module.exports = { PARES, parseYahoo, parseTD, medida, decide, grupos, mensagem, vigiaReacao, INI, FIM };
