/* Calendário econômico (notícias de alto impacto) como trava de ENTRADA.
   Fonte: calendário semanal grátis do Forex Factory (nfs.faireconomy.media/ff_calendar_thisweek.json),
   baixado pela varredura no máximo a cada 3 h e guardado em scan.json → calendario.
   Evento guardado: [t (epoch s), moeda, 'H' (alto) | 'M' (médio), título].
   Regra: notícia de ALTO impacto de uma moeda do ativo entre 30 min antes e 30 min depois → sem ENTRADA e sem
   POSSÍVEL ENTRADA (o preço salta e bate stop sem o gráfico ter mudado). Não há histórico de notícias para
   backtest: é uma trava de risco, não um filtro validado. */
(function (MA) {
  'use strict';

  const ANTES = 30 * 60, DEPOIS = 30 * 60;
  const MOEDAS = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNY'];

  /* Moedas que movem o ativo: pares de moedas pelos dois lados; ouro, índices americanos e BTC pelo USD. */
  function currencies(asset) {
    const m = /^([A-Z]{3})\/([A-Z]{3})$/.exec(asset.td || '');
    if (m && MOEDAS.includes(m[1]) && MOEDAS.includes(m[2])) return [m[1], m[2]];
    return ['USD'];
  }

  /* Feed do Forex Factory → eventos compactos (só alto e médio impacto), em ordem de horário. */
  function parseFF(feed) {
    const out = [];
    for (const e of Array.isArray(feed) ? feed : []) {
      const imp = e.impact === 'High' ? 'H' : e.impact === 'Medium' ? 'M' : null;
      const t = Math.floor(Date.parse(e.date) / 1000);
      if (!imp || !Number.isFinite(t) || !e.country) continue;
      out.push([t, String(e.country).toUpperCase(), imp, String(e.title || '').slice(0, 80)]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  const fmtBR = (t, nowSec) => {
    const o = { timeZone: 'America/Sao_Paulo' };
    const dia = (x) => new Date(x * 1000).toLocaleDateString('pt-BR', o);
    const hora = new Date(t * 1000).toLocaleTimeString('pt-BR', Object.assign({ hour: '2-digit', minute: '2-digit' }, o));
    if (nowSec == null || dia(t) === dia(nowSec)) return hora;
    if (dia(t) === dia(nowSec + 86400)) return 'amanhã ' + hora;
    return new Date(t * 1000).toLocaleDateString('pt-BR', Object.assign({ weekday: 'short' }, o)).replace('.', '') + ' ' + hora;
  };
  const quando = (t, nowSec) => {
    const min = Math.round((t - nowSec) / 60);
    return min > 0 ? 'em ' + min + ' min' : min === 0 ? 'agora' : 'há ' + -min + ' min';
  };
  const desc = (e, nowSec) => e[1] + ' ' + e[3] + ' às ' + fmtBR(e[0], nowSec) + ' (Brasília, ' + quando(e[0], nowSec) + ')';

  /* Para um ativo: notícia que trava agora (alto impacto na janela) e as próximas 24 h (alto e médio). */
  function forAsset(events, asset, nowSec) {
    if (!Array.isArray(events) || !events.length) return null;
    const cur = currencies(asset);
    const mine = events.filter((e) => cur.includes(e[1]));
    const block = mine.find((e) => e[2] === 'H' && e[0] >= nowSec - DEPOIS && e[0] <= nowSec + ANTES) || null;
    const proximas = mine.filter((e) => e[0] > nowSec - DEPOIS && e[0] <= nowSec + 86400);
    return {
      moedas: cur, agora: nowSec,
      block: block ? { t: block[0], moeda: block[1], titulo: block[3], texto: 'notícia forte: ' + desc(block, nowSec) } : null,
      proximas: proximas.map((e) => ({ t: e[0], moeda: e[1], impacto: e[2] === 'H' ? 'alto' : 'médio', titulo: e[3], hora: fmtBR(e[0], nowSec) })),
    };
  }

  MA.news = { currencies, parseFF, forAsset, fmtBR, desc, ANTES, DEPOIS };
})(globalThis.MA = globalThis.MA || {});
