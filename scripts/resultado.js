/* RESULTADO INSTANTÂNEO (pedido do usuário em 09/12/2026: "qual a forma mais rápida de ver as notícias… resultado instantâneo").
   O Forex Factory só mostra o número segundos ou dezenas de segundos depois; a fonte mais rápida é o próprio órgão que publica.
   Hoje só o Fed (FOMC) é lido: o comunicado sai num endereço previsível do site oficial no segundo do anúncio
   (federalreserve.gov/newsevents/pressreleases/monetaryAAAAMMDDa.htm) e diz "decided to lower/raise/maintain the target range
   … to X to Y percent". BLS (CPI, payroll) e Banco do Canadá bloqueiam acesso automático (403), por isso ficam de fora.
   A nuvem consulta o endereço a cada 1 s desde 5 s antes, lê a decisão, compara com o esperado (forecast do Forex Factory,
   que usa o teto da faixa) e manda no celular: "FED: SUBIU os juros para 4–4,25% (esperado 4,25%): como esperado…".
   Roda junto com comandos.js, na espera entre varreduras (a rodada segura a vez na notícia: scripts/agenda.js). */
'use strict';
const fs = require('fs');
const path = require('path');
const { horarioAviso } = require('./noticias.js');

const SITE = process.env.SITE_URL || 'https://bryanbarbosabb.github.io/Trade-Analyser/';
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const ANTES = 5, ATE = 240; // consulta de 5 s antes até 4 min depois

/* Endereço do comunicado do FOMC no dia (data de Nova York). */
function urlFed(t) {
  const d = new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
  return 'https://www.federalreserve.gov/newsevents/pressreleases/monetary' + d + 'a.htm';
}

/* "3-1/2" ou "3‑3/4" (hífen inseparável) ou "4" -> número. */
function num(s) {
  const m = /^(\d+)(?:[-‑‐–\s]+(\d+)\/(\d+))?$/.exec(String(s).trim());
  return m ? +m[1] + (m[2] ? +m[2] / +m[3] : 0) : null;
}

/* Texto do comunicado -> { acao: 'lower'|'raise'|'maintain', de, ate } ou null. */
function lerFed(html) {
  const txt = String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = /decided to (lower|raise|maintain) the target range for the federal funds rate[^.]*?(?:to|at) (\d+(?:[-‑‐–]\d+\/\d+)?) to (\d+(?:[-‑‐–]\d+\/\d+)?) percent/i.exec(txt);
  if (!m) return null;
  const de = num(m[2]), ate = num(m[3]);
  return de == null || ate == null ? null : { acao: m[1].toLowerCase(), de, ate };
}

const pct = (x) => (Math.round(x * 100) / 100).toString().replace('.', ',') + '%';

/* Mensagem com a AÇÃO na frente (pedido do usuário: "COMPRAR ou VENDER já de cara", para agir no MT5 pela notificação).
   esperado/anterior: teto da faixa (número) ou null. Como esperado (ou sem esperado): AGUARDE o aviso de preço do XAUUSD.
   A chave (usada para não repetir) vai na última linha. */
function mensagemFed(tEv, r, esperado, anterior) {
  const verbo = { lower: 'CORTOU', raise: 'SUBIU', maintain: 'MANTEVE' }[r.acao];
  const faixa = pct(r.de).replace('%', '') + '–' + pct(r.ate);
  const fato = 'Fed ' + verbo + ' os juros ' + (r.acao === 'maintain' ? 'em ' : 'para ') + faixa + ' (esperado ' + (esperado == null ? '?' : pct(esperado)) + (anterior == null ? '' : ', antes ' + pct(anterior)) + ').';
  let title, faca, porque;
  if (esperado == null || Math.abs(r.ate - esperado) < 0.01) {
    title = 'AGUARDE: Fed ' + (esperado == null ? verbo + ' os juros' : 'veio como esperado');
    faca = 'NÃO ENTRE AINDA. Espere o próximo aviso "COMPRAR/VENDER XAUUSD" (o preço decide nos próximos minutos).';
    porque = esperado == null ? 'Sem o valor esperado para comparar.' : 'A decisão já estava no preço: o mercado vai reagir às projeções e, às 16:30, à entrevista.';
  } else if (r.ate > esperado) {
    title = 'VENDER XAUUSD: Fed mais duro que o esperado';
    faca = 'VENDER XAUUSD agora (dólar tende a subir, ouro a cair).';
    porque = 'Juros acima do esperado.';
  } else {
    title = 'COMPRAR XAUUSD: Fed mais brando que o esperado';
    faca = 'COMPRAR XAUUSD agora (dólar tende a cair, ouro a subir).';
    porque = 'Juros abaixo do esperado.';
  }
  const chave = 'RESULTADO ' + hora(tEv) + ' (Brasília): FED ' + verbo + ' ' + faixa;
  return {
    chave, title,
    message: [faca, fato, porque,
      'Antes de clicar: linhas verde e vermelha do MT5 juntas (spread normal). Os robôs reagem antes do aviso.',
      chave].join('\n'),
  };
}

/* Esperado e anterior do Forex Factory (o calendário da varredura não guarda esses campos). */
async function esperadoFF(fetchFn, tEv) {
  try {
    const res = await fetchFn('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
    const e = (await res.json()).find((x) => x.country === 'USD' && /Federal Funds Rate/i.test(x.title) && Math.abs(Date.parse(x.date) / 1000 - tEv) < 120);
    const p = (s) => (s && /^-?[\d.]+%?$/.test(String(s).trim()) ? parseFloat(s) : null);
    return e ? { esperado: p(e.forecast), anterior: p(e.previous) } : {};
  } catch (e) { return {}; }
}

async function jaAvisados(fetchFn, topic) {
  try {
    const res = await fetchFn('https://ntfy.sh/' + encodeURIComponent(topic) + '/json?poll=1&since=3h', { signal: AbortSignal.timeout(15000) });
    const out = new Set();
    for (const l of (await res.text()).split('\n')) { try { const m = JSON.parse(l); if (m && m.message) for (const x of String(m.message).split('\n')) out.add(x); } catch (e) { /* vazia */ } }
    return out;
  } catch (e) { return new Set(); }
}

async function envia(fetchFn, topic, tg, m) {
  let ok = false;
  if (topic) {
    try {
      const res = await fetchFn('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: m.title, message: m.message, priority: 5, tags: ['bank'], click: SITE }) });
      ok = res.ok;
    } catch (e) { /* tenta o Telegram */ }
  }
  if (tg && tg.token && tg.chat) {
    try {
      const r = await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tg.chat, text: m.title + '\n' + m.message, disable_web_page_preview: true }) });
      ok = ok || r.ok;
    } catch (e) { /* opcional */ }
  }
  return ok;
}

/* Decisões do Fed (Federal Funds Rate, 07:00–17:59 de Brasília) cuja janela cruza a rodada. */
function decisoesFed(eventos, ini, fim) {
  const ts = new Set();
  for (const [t, moeda, imp, titulo] of eventos || []) {
    if (moeda === 'USD' && imp === 'H' && /Federal Funds Rate/i.test(titulo) && horarioAviso(t) && t + ATE > ini && t - ANTES - 60 < fim) ts.add(t);
  }
  return [...ts].sort((a, b) => a - b);
}

async function vigiaResultado({ dir, segundos, topic, tg, fetchFn = fetch, now = () => Math.floor(Date.now() / 1000), sleep = sleepReal, log = console.log }) {
  if (!topic && !(tg && tg.token)) return [];
  let scan = {};
  try { scan = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8')); } catch (e) { return []; }
  const t0 = now(), fim = t0 + segundos, enviados = [];
  const lista = decisoesFed(scan.calendario && scan.calendario.eventos, t0, fim);
  if (lista.length) log('Resultado instantâneo do Fed nesta rodada:', lista.map(hora).join(', '));
  for (const tEv of lista) {
    const e1 = tEv - 60 - now(); if (e1 > 0) await sleep(e1 * 1000);
    const { esperado = null, anterior = null } = await esperadoFF(fetchFn, tEv);
    log('Fed', hora(tEv), ': esperado', esperado, 'anterior', anterior);
    const e2 = tEv - ANTES - now(); if (e2 > 0) await sleep(e2 * 1000);
    const url = urlFed(tEv);
    let r = null, n = 0;
    while (!r && now() < tEv + ATE && now() < fim + 30) {
      n++;
      try {
        const res = await fetchFn(url + '?t=' + Date.now(), { headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(5000) });
        if (res.ok) r = lerFed(await res.text());
      } catch (e) { /* tenta de novo */ }
      if (!r) await sleep(1000);
    }
    if (!r) { log('Fed', hora(tEv), ': comunicado não encontrado em', n, 'consultas'); continue; }
    const m = mensagemFed(tEv, r, esperado, anterior);
    log('Fed', hora(tEv), ': lido em', now() - tEv, 's (' + n + ' consultas) -', m.title);
    if ((await jaAvisados(fetchFn, topic)).has(m.chave)) { log('Fed: já avisado'); continue; }
    const ok = await envia(fetchFn, topic, tg, m);
    log('Fed: aviso', ok ? 'enviado' : 'NÃO enviado');
    enviados.push(m);
  }
  return enviados;
}

module.exports = { urlFed, num, lerFed, mensagemFed, decisoesFed, vigiaResultado };
