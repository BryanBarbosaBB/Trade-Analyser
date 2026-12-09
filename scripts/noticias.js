/* Aviso no celular 30 min antes de cada notícia de ALTO impacto das moedas dos ativos acompanhados.
   Roda junto com comandos.js, na espera entre uma varredura e outra, então o aviso sai na hora certa e não só às :01/:31.
   Só das 07:00 às 18:00 de Brasília (o horário da varredura; de madrugada e à noite não há ENTRADA para proteger).
   Calendário: scan.json → calendario (baixado pela varredura, js/news.js).
   Sem estado salvo: antes de mandar, confere no próprio tópico do ntfy (últimas 3 h) se o aviso já saiu.
   Assim, se uma rodada perdeu o horário (troca de rodada), a seguinte manda atrasado, sem repetir. */
'use strict';
const fs = require('fs');
const path = require('path');
globalThis.MA = globalThis.MA || {};
if (!globalThis.MA.DEFAULT_ASSETS) require('../js/config.js');
if (!globalThis.MA.news) require('../js/news.js');
const MA = globalThis.MA;

const ANTES = 30 * 60;      // avisa 30 min antes
const ATRASO_MAX = 40 * 60; // horário de aviso perdido há até 40 min ainda manda (se a notícia não saiu)
const horarioAviso = (t) => { const h = new Date(t * 1000).getUTCHours(); return h >= 10 && h < 21; }; // 07:00–17:59 Brasília
/* Melhor ativo para operar cada moeda na hora da notícia (o que mais anda com ela; MODO NOTÍCIA RÁPIDO de scripts/reacao.js).
   A ordem é a prioridade quando duas moedas saem no mesmo horário. pip: o stop vai em pips (sem pip: em dólares). */
const ATIVO_NOTICIA = {
  USD: { name: 'XAUUSD', td: 'XAU/USD', digits: 2 },
  EUR: { name: 'EURUSD', td: 'EUR/USD', digits: 5, pip: 0.0001 },
  GBP: { name: 'GBPUSD', td: 'GBP/USD', digits: 5, pip: 0.0001 },
  JPY: { name: 'USDJPY', td: 'USD/JPY', digits: 3, pip: 0.01 },
  CAD: { name: 'USDCAD', td: 'USD/CAD', digits: 5, pip: 0.0001 },
  AUD: { name: 'AUDUSD', td: 'AUD/USD', digits: 5, pip: 0.0001 },
  NZD: { name: 'NZDUSD', td: 'NZD/USD', digits: 5, pip: 0.0001 },
  CHF: { name: 'USDCHF', td: 'USD/CHF', digits: 5, pip: 0.0001 },
};
const FALA_NOTICIA = /Press Conference|Speaks|Speech|Testifies|Testimony/i;
const SITE = process.env.SITE_URL || 'https://bryanbarbosabb.github.io/Trade-Analyser/';
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

/* Notícias fortes agrupadas por horário + moeda, com os ativos afetados, cujo aviso cai em [ini, fim). */
function pendentes(eventos, assets, ini, fim) {
  const grupos = new Map();
  for (const e of eventos || []) {
    const [t, moeda, imp, titulo] = e;
    if (imp !== 'H' || t - ANTES < ini || t - ANTES >= fim) continue;
    const afeta = assets.filter((a) => MA.news.currencies(a).includes(moeda)).map((a) => a.name);
    if (!afeta.length) continue;
    const k = t + '|' + moeda;
    if (!grupos.has(k)) grupos.set(k, { t, moeda, titulos: [], afeta });
    grupos.get(k).titulos.push(titulo);
  }
  return [...grupos.values()].sort((a, b) => a.t - b.t);
}

/* Primeira linha é fixa (usada para não repetir o aviso). */
function mensagem(g, now) {
  const min = Math.max(0, Math.round((g.t - now) / 60));
  const chave = hora(g.t) + ' (Brasília) · ' + g.moeda + ': ' + g.titulos.join('; ');
  const rapido = ATIVO_NOTICIA[g.moeda] && g.titulos.some((x) => !FALA_NOTICIA.test(x)) && horarioAviso(g.t);
  return {
    chave,
    title: 'Notícia forte em ' + min + ' min: ' + g.moeda + ' às ' + hora(g.t) + (rapido ? ' → operar ' + ATIVO_NOTICIA[g.moeda].name : ''),
    message: [chave, 'Ativos afetados: ' + g.afeta.join(', '),
      'ENTRADA e POSSÍVEL ENTRADA ficam travadas nesses ativos das ' + hora(g.t - 1800) + ' às ' + hora(g.t + 1800) + '.',
      'Se tiver operação aberta neles, o preço pode saltar e bater o stop.',
      ...(rapido
        ? ['MELHOR ATIVO PARA OPERAR: ' + ATIVO_NOTICIA[g.moeda].name + '. Na hora da notícia a nuvem olha ele ao vivo a cada 20 s (2 primeiros min) e a cada 1 min até o 7º, e avisa COMPRAR/VENDER se disparar (não validado).']
        : ['É fala/entrevista (sem número na hora): sem modo rápido. Depois, a nuvem olha os pares a cada 1 min (dos 5 aos 15 min).'])].join('\n'),
  };
}

/* Avisos que já estão no tópico (últimas 3 h): primeira linha de cada mensagem. */
async function jaAvisados(fetchFn, topic) {
  try {
    const res = await fetchFn('https://ntfy.sh/' + encodeURIComponent(topic) + '/json?poll=1&since=3h', { signal: AbortSignal.timeout(15000) });
    const txt = await res.text(), out = new Set();
    for (const l of txt.split('\n')) { try { const m = JSON.parse(l); if (m && m.message) out.add(String(m.message).split('\n')[0]); } catch (e) { /* linha vazia */ } }
    return out;
  } catch (e) { return new Set(); } // sem conferir: melhor arriscar repetir do que não avisar
}

async function envia(fetchFn, topic, tg, m) {
  let ok = false;
  try {
    const res = await fetchFn('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: m.title, message: m.message, priority: 4, tags: ['newspaper'], click: SITE }) });
    ok = res.ok;
  } catch (e) { /* tenta o Telegram mesmo assim */ }
  if (tg && tg.token && tg.chat) {
    try {
      await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tg.chat, text: m.title + '\n' + m.message, disable_web_page_preview: true }) });
    } catch (e) { /* opcional */ }
  }
  return ok;
}

/* Espera cada horário de aviso dentro da janela da rodada e manda. */
async function avisaNoticias({ dir, segundos, topic, tg, fetchFn = fetch, now = () => Math.floor(Date.now() / 1000), sleep = sleepReal, log = console.log }) {
  if (!topic) return [];
  let scan = {};
  try { scan = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8')); } catch (e) { return []; }
  const ev = scan.calendario && scan.calendario.eventos;
  if (!ev) return [];
  const t0 = now(), fim = t0 + segundos, enviados = [];
  const assets = MA.DEFAULT_ASSETS.filter((a) => a.enabled);
  const lista = pendentes(ev, assets, t0 - ATRASO_MAX, fim).filter((g) => g.t > t0 && horarioAviso(g.t - ANTES));
  if (lista.length) log('Avisos de notícia nesta rodada:', lista.map((g) => hora(g.t - ANTES) + ' ' + g.moeda).join(', '));
  for (const g of lista) {
    const espera = g.t - ANTES - now();
    if (espera > 0) await sleep(espera * 1000);
    const agora = now();
    if (agora >= fim || agora >= g.t) continue;
    const m = mensagem(g, agora);
    if ((await jaAvisados(fetchFn, topic)).has(m.chave)) { log('Notícia já avisada:', m.chave); continue; }
    const ok = await envia(fetchFn, topic, tg, m);
    log('Aviso de notícia', ok ? 'enviado' : 'NÃO enviado', ':', m.chave);
    enviados.push(m);
  }
  return enviados;
}

module.exports = { pendentes, mensagem, avisaNoticias, horarioAviso, ANTES, ATIVO_NOTICIA };
