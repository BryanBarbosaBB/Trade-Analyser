/* A nuvem: guarda o calendário, mede os ativos e avisa no celular 15 e 5 min antes de cada notícia forte.
   Uso no workflow: node scripts/avisos.js <pasta> <segundos>   (TD_KEY, NTFY_TOPIC, TELEGRAM_* no ambiente)
   Tudo fica em <pasta>/agenda.json: { t, tCal, eventos, medidas: {ATIVO: {t, preco, atr}}, enviados: {chave: t} }.
   Calendário: Forex Factory (só a semana atual). Preços: Twelve Data; plano B, Yahoo (câmbio). */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const P = require('../js/plano.js');

const CAL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const SITE = 'https://bryanbarbosabb.github.io/Trade-Analyser/';
const AVISOS = [{ min: 15, ate: 5 }, { min: 5, ate: 0 }]; // atrasou: ainda vale até `ate` min antes
const CAL_CADA = 3600, MEDE_CADA = 1800, MEDE_ANTES = 12 * 3600, TROCA = 12 * 60;
const IMP = { High: 'H', Medium: 'M', Low: 'L' };
const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const horaBR = (t) => new Date((t - 3 * 3600) * 1000).getUTCHours();

function parseFF(feed) {
  if (!Array.isArray(feed)) throw new Error('calendário em formato inesperado');
  return feed.map((e) => ({ t: Math.floor(Date.parse(e.date) / 1000), moeda: String(e.country || '').toUpperCase(), imp: IMP[e.impact],
    titulo: String(e.title || '').slice(0, 80), prev: String(e.forecast || ''), ant: String(e.previous || '') }))
    .filter((e) => Number.isFinite(e.t) && e.imp && e.moeda).sort((a, b) => a.t - b.t);
}

/* Velas M5 ({t,h,l,c}) -> preço e ATR (mediana da faixa das últimas 4 h). Dados parados ou poucos: null. */
function medida(velas, now) {
  const v = velas.filter((c) => c.h >= c.l && c.l > 0 && c.t >= now - 4 * 3600 - 300 && c.t <= now).sort((a, b) => a.t - b.t);
  if (v.length < 24 || now - v[v.length - 1].t > 1200) return null;
  const fx = v.filter((c) => c.t + 300 <= now).map((c) => c.h - c.l).sort((a, b) => a - b), atr = fx[Math.floor(fx.length / 2)];
  return atr > 0 ? { t: now, preco: v[v.length - 1].c, atr } : null;
}

async function mede(ativo, { fetchFn, key, now, log }) {
  const json = async (u, h) => (await fetchFn(u, { headers: h || {}, signal: AbortSignal.timeout(15000) })).json();
  if (key) try {
    const j = await json('https://api.twelvedata.com/time_series?symbol=' + encodeURIComponent(ativo.td) + '&interval=5min&outputsize=60&timezone=UTC&apikey=' + encodeURIComponent(key));
    const m = medida((j.values || []).map((v) => ({ t: Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000, h: +v.high, l: +v.low, c: +v.close })), now);
    if (m) return m;
    log(ativo.name + ': Twelve Data sem velas boas');
  } catch (e) { log(ativo.name + ': Twelve Data falhou'); }
  if (ativo.yahoo) try {
    const r = (await json('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(ativo.yahoo) + '?range=1d&interval=5m', { 'User-Agent': 'Mozilla/5.0' })).chart.result[0];
    const q = r.indicators.quote[0];
    return medida(r.timestamp.map((t, i) => ({ t, h: q.high[i], l: q.low[i], c: q.close[i] })), now);
  } catch (e) { log(ativo.name + ': Yahoo falhou'); }
  return null;
}

/* Avisos que devem sair agora (os que já saíram ficam em `enviados`). */
function devidos(eventos, now, enviados = {}) {
  const out = [];
  for (const g of P.grupos(eventos)) for (const a of AVISOS) {
    const k = g.k + '|' + a.min;
    if (now >= g.t - a.min * 60 && now < g.t - a.ate * 60 && !enviados[k]) out.push({ k, g, min: a.min });
  }
  return out;
}

function mensagem(g, aviso, med, now) {
  const a = g.ativo, falta = Math.max(1, Math.round((g.t - now) / 60));
  const noticia = hora(g.t) + ' ' + g.moeda + ': ' + g.itens.map((e) => e.titulo + (e.prev ? ' (esperado ' + e.prev + ', anterior ' + (e.ant || '?') + ')' : '')).join('; ');
  const silencio = horaBR(now) < 7; // 00:00–06:59: chega sem som
  if (g.fala) return { title: a.name + ': fala em ' + falta + ' min (' + g.moeda + ' ' + hora(g.t) + ')', priority: silencio ? 2 : 3,
    message: noticia + '\nÉ discurso ou entrevista, sem número numa hora exata. Não arme as ordens.' };
  const p = P.plano(a, med && med.atr), n = med ? P.niveis(a, p, med.preco) : null;
  const d = (x) => x * 10 + ' pontos'; // a unidade do MT5
  return { title: a.name + (aviso === 5 ? ': COLOQUE AS ORDENS, ' : ': notícia em ') + falta + ' min' + ' (' + g.moeda + ' ' + hora(g.t) + ')',
    priority: silencio ? 2 : aviso === 5 ? 5 : 4,
    message: ['BUY STOP ' + d(p.dist) + ' acima' + (n ? ' ~' + n.buy.entra : ''), 'SELL STOP ' + d(p.dist) + ' abaixo' + (n ? ' ~' + n.sell.entra : ''),
      'SL ' + d(p.sl) + ' | TP ' + d(p.tp), noticia,
      ...(g.incerto ? ['ATENÇÃO: o Japão não tem hora exata, pode sair antes ou bem depois.'] : []),
      ...(p.medido ? [] : ['Sem preço ao vivo agora: distância mínima.'])].join('\n') };
}

async function envia(m, { fetchFn, topic, tg, log }) {
  let ok = false;
  if (topic) try {
    ok = (await fetchFn('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ topic, title: m.title, message: m.message, priority: m.priority, tags: ['newspaper'], click: SITE }) })).ok;
  } catch (e) { log('ntfy falhou'); }
  if (tg && tg.token && tg.chat) try {
    const r = await fetchFn('https://api.telegram.org/bot' + tg.token + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ chat_id: tg.chat, text: m.title + '\n' + m.message, disable_notification: m.priority < 3 }) });
    ok = ok || r.ok;
  } catch (e) { log('Telegram falhou'); }
  return ok;
}

/* Uma passada: atualiza o que venceu e manda os avisos da hora. Devolve true se algo mudou. */
async function passo(ag, cx) {
  const now = cx.now(), c = { ...cx, now };
  let mudou = false;
  ag.eventos = ag.eventos || []; ag.medidas = ag.medidas || {}; ag.enviados = ag.enviados || {};
  // avisos primeiro: nada pode atrasá-los
  for (const x of devidos(ag.eventos, now, ag.enviados)) {
    if (!x.g.fala) { const m = await mede(x.g.ativo, c); if (m) ag.medidas[x.g.ativo.name] = m; }
    const med = ag.medidas[x.g.ativo.name], fresca = med && now - med.t < 2400 ? med : null;
    const ok = await envia(mensagem(x.g, x.min, fresca, now), c);
    cx.log('Aviso', x.k, ok ? 'enviado' : 'NÃO enviado');
    if (ok) { ag.enviados[x.k] = now; mudou = true; }
  }
  if (now - (ag.tCal || 0) >= CAL_CADA && now - (ag.tTenta || 0) >= 600) {
    ag.tTenta = now;
    try {
      const novos = parseFF(await (await cx.fetchFn(CAL, { signal: AbortSignal.timeout(15000) })).json());
      if (novos.length) { ag.eventos = novos; ag.tCal = now; mudou = true; cx.log('Calendário:', novos.length, 'notícias'); }
    } catch (e) { cx.log('Calendário falhou:', e.message); }
  }
  const perto = new Map(P.grupos(ag.eventos).filter((g) => !g.fala && g.t > now && g.t - now < MEDE_ANTES).map((g) => [g.ativo.name, g.ativo]));
  for (const [nome, a] of perto) {
    if (now - ((ag.medidas[nome] || {}).t || 0) < MEDE_CADA || now - ((cx.tentou[nome]) || 0) < 600) continue;
    cx.tentou[nome] = now;
    const m = await mede(a, c);
    if (m) { ag.medidas[nome] = m; mudou = true; }
  }
  for (const k of Object.keys(ag.enviados)) if (now - ag.enviados[k] > 3 * 86400) delete ag.enviados[k];
  if (mudou) ag.t = now;
  return mudou;
}

/* Botão "Atualizar" do site: publica neste tópico público (só serve para pedir uma medida nova; o texto é ignorado). */
const PEDIDOS = 'https://ntfy.sh/trade-analyser-atualizar-k7q2xw/json?poll=1&since=30s', PEDIDO_CADA = 30, PEDIDOS_DIA = 200;
async function pedido(ag, cx) {
  const now = cx.now();
  let novo = false;
  try {
    const txt = await (await cx.fetchFn(PEDIDOS, { signal: AbortSignal.timeout(5000) })).text();
    for (const l of txt.split('\n')) { let m = null; try { m = JSON.parse(l); } catch (e) { continue; } if (m.event === 'message' && !cx.vistos.has(m.id)) { cx.vistos.add(m.id); novo = true; } }
  } catch (e) { return false; }
  const dia = new Date(now * 1000).toISOString().slice(0, 10);
  if (cx.dia !== dia) { cx.dia = dia; cx.pedidos = 0; }
  if (novo) cx.querem = true;
  if (!cx.querem || now - (cx.tPedido || 0) < PEDIDO_CADA || cx.pedidos >= PEDIDOS_DIA) return false;
  cx.querem = false; cx.tPedido = now; cx.pedidos++;
  const g = P.grupos(ag.eventos).find((x) => !x.fala && x.t > now - 60), m = g && await mede(g.ativo, { ...cx, now });
  if (m) ag.medidas[g.ativo.name] = m;
  ag.t = now; // o site espera este horário mudar
  cx.log('Pedido do site:', g ? g.ativo.name : 'sem notícia', m ? 'medido' : 'sem preço');
  return true;
}

/* A troca de rodada leva alguns minutos: não troca se há aviso para sair logo (ou saindo agora). */
const podeTrocar = (eventos, now) => !P.grupos(eventos).some((g) => g.t > now && g.t - 15 * 60 < now + TROCA);

module.exports = { parseFF, medida, devidos, mensagem, passo, podeTrocar, mede, pedido };

if (require.main === module) (async () => {
  const [dir, seg] = process.argv.slice(2), arq = path.join(dir, 'agenda.json'), env = (k) => (process.env[k] || '').trim();
  let ag = {};
  try { ag = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (e) { /* primeira vez */ }
  const cx = { fetchFn: fetch, now: () => Math.floor(Date.now() / 1000), log: console.log, tentou: {}, vistos: new Set(), key: env('TD_KEY'), topic: env('NTFY_TOPIC'), tg: { token: env('TELEGRAM_TOKEN'), chat: env('TELEGRAM_CHAT') } };
  const ini = cx.now(), fim = ini + (+seg || 0);
  let pendente = false;
  for (;;) {
    try { pendente = (await passo(ag, cx)) || pendente; pendente = (await pedido(ag, cx)) || pendente; } catch (e) { console.log('ERRO:', e.message); }
    if (pendente) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(arq, JSON.stringify(ag));
      pendente = !!process.env.GH_TOKEN && spawnSync('bash', [path.join(__dirname, 'agenda.sh'), 'salva', dir], { stdio: 'inherit', timeout: 60000 }).status !== 0;
    }
    const now = cx.now();
    if (now >= fim && (podeTrocar(ag.eventos || [], now) || now > fim + 1800)) break;
    await new Promise((r) => setTimeout(r, 10000));
  }
})();
