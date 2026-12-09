/* Horários da varredura e a "corrente" que garante que ela rode (o cron do GitHub atrasa e pula horários).
   Cada rodada da corrente: varre se o horário atual ainda não foi varrido, espera o próximo horário e dispara a próxima.

   Horários (pedido do usuário em 04/12/2026: nada de madrugada, só das 07:00 às 18:00 de Brasília; UTC = Brasília + 3), seg–sex:
     varredura completa  :00 e :30 das 10:00 às 20:30 UTC = 07:00–17:30 Brasília (todos os ativos)
     vigia               a cada 5 min (cada vela M5) das 10:05 às 20:55 UTC = 07:05–17:55 Brasília, SÓ dos ativos perto do
                         SCALPING/PICO na varredura anterior (scan.json -> perto, até 3), se sobrar cota.
   Antes (até 04/12): 04:00–07:45 a cada 15 min (abertura de Londres, a melhor faixa da ENTRADA no lab13) e vigia só às :15/:45.
   A cota que a madrugada gastava (~250 consultas) agora vai para a vigia de 5 min do SCALPING.

   Uso no workflow:
     node scripts/agenda.js deve-varrer <pasta-dados>   -> "varrer=true|false"
     node scripts/agenda.js espera [<pasta-dados>]      -> segundos até a próxima rodada (sem ativo perto, pula as vigias;
                                                          na notícia forte, segura a vez até 7 min depois dela) */
'use strict';
const fs = require('fs');
const path = require('path');

const SLOT = 300;           // 5 min
const ATRASO = 90;          // dispara 90 s depois do horário, com a vela já fechada na Twelve Data
const SALTO_MAX = 5.5 * 3600; // a espera máxima por rodada (o GitHub encerra jobs com 6 h)
const COTA = 790;           // Twelve Data grátis: 800 por dia UTC (igual a scripts/comandos.js)
const FOLGA_BOTOES = 40;    // a vigia deixa isso livre para os botões do site

const diaUtil = (t) => { const w = new Date(t * 1000).getUTCDay(); return w >= 1 && w <= 5; };
const hUTC = (t) => new Date(t * 1000).getUTCHours();

function isSlot(t) {
  return t % 1800 === 0 && diaUtil(t) && hUTC(t) >= 10 && hUTC(t) <= 20;
}

/* Vigia do SCALPING/PICO: a cada vela M5, só os ativos marcados perto. Custa ~1,4 consulta por ativo (M5; M15 a cada 15 min; H1 a cada hora). */
function isVigia(t) {
  return t % SLOT === 0 && t % 1800 !== 0 && diaUtil(t) && hUTC(t) >= 10 && hUTC(t) <= 20;
}
const CUSTO_ATIVO_VIGIA = 2; // reserva por ativo vigiado (arredondada para cima)

/* Consultas da Twelve Data por varredura completa (estimativa para reservar a cota): M15/H1/D1 + M5 dos ativos com tendência firme. */
const custo = () => 16;

/* A vigia só roda se, depois dela, ainda couberem as varreduras completas que faltam no dia e a folga dos botões. */
function cabeVigia(now, gasto, perto) {
  return gasto + perto * CUSTO_ATIVO_VIGIA + custoRestante(now) + FOLGA_BOTOES <= COTA;
}

/* Varre se o horário mais recente é de varredura completa e ainda não foi varrido; no horário de vigia, só se há ativo perto
   e sobra cota. gasto = consultas já gastas hoje (scan.json -> uso). */
function deveVarrer(now, ultima, ultimaQualquer = ultima, perto = 0, gasto = 0) {
  const s = Math.floor(now / SLOT) * SLOT, c = Math.floor(now / 1800) * 1800;
  if (isSlot(s)) return !(ultima >= s);
  if (isSlot(c) && !(ultima >= c)) return true; // a completa ficou para trás (rodada que segurou a vez na notícia): varre já
  return isVigia(s) && perto > 0 && !(ultimaQualquer >= s) && cabeVigia(now, gasto, perto);
}

/* Segundos até a próxima rodada: o próximo horário + 90 s (as vigias só contam se há ativo perto), ou um "salto" de 5h30 se ele
   estiver longe (noite e fim de semana; a rodada do salto não varre, só espera de novo). */
function espera(now, perto = 1, noticias = []) {
  let w = SALTO_MAX;
  for (let s = Math.floor(now / SLOT) * SLOT; s + ATRASO - now <= SALTO_MAX; s += SLOT) {
    if ((isSlot(s) || (perto > 0 && isVigia(s))) && s + ATRASO - now > 60) { w = s + ATRASO - now; break; }
  }
  // MODO NOTÍCIA RÁPIDO (scripts/reacao.js): se a troca de rodada cairia nos 10 min antes da notícia ou na janela de 7 min dela,
  // esta rodada segura a vez até a janela acabar (trocar de máquina leva 2–4 min e perderia os primeiros minutos)
  for (const t of noticias) if (now + w > t - SEGURA_ANTES && now + w < t + JANELA_NOTICIA + 30) w = t + JANELA_NOTICIA + 30 - now;
  return w;
}
const SEGURA_ANTES = 600, JANELA_NOTICIA = 420; // = RAPIDO_FIM de scripts/reacao.js

/* Horários de varredura completa que ainda faltam / já passaram no dia UTC (quando a cota da Twelve Data zera). */
const slotsDoDia = (now) => { const d0 = Math.floor(now / 86400) * 86400, out = []; for (let s = d0; s < d0 + 86400; s += 1800) if (isSlot(s)) out.push(s); return out; };
const slotsRestantes = (now) => slotsDoDia(now).filter((s) => s > now).length;
const slotsPassados = (now) => slotsDoDia(now).filter((s) => s <= now).length;
const custoRestante = (now) => slotsDoDia(now).filter((s) => s > now).reduce((a, s) => a + custo(s), 0);
const custoPassado = (now) => slotsDoDia(now).filter((s) => s <= now).reduce((a, s) => a + custo(s), 0);

module.exports = { slotsRestantes, slotsPassados, custoRestante, custoPassado, isSlot, isVigia, deveVarrer, espera, cabeVigia, SLOT, ATRASO, COTA };

if (require.main === module) {
  const now = Math.floor(Date.now() / 1000);
  const [cmd, dir] = process.argv.slice(2);
  let s = {};
  try { s = JSON.parse(fs.readFileSync(path.join(dir || 'dados', 'scan.json'), 'utf8')); } catch (e) { /* sem dados: varre */ }
  const perto = (s.perto || []).length, hoje = new Date(now * 1000).toISOString().slice(0, 10);
  const R = require('./reacao.js'), rap = R.rapidas(s.calendario && s.calendario.eventos);
  // o MODO NOTÍCIA RÁPIDO gasta ~13 consultas por notícia do dia, fora do contador da varredura: reserva todas
  const gasto = (s.uso && s.uso.dia === hoje ? s.uso.n : custoPassado(now)) + R.CUSTO_RAPIDO * rap.filter((g) => new Date(g.t * 1000).toISOString().slice(0, 10) === hoje).length;
  if (cmd === 'deve-varrer') {
    console.log('varrer=' + deveVarrer(now, s.tCompleta || s.t || 0, s.t || 0, perto, gasto)); // pedido de um ativo só não conta
  } else if (cmd === 'espera') {
    const ev = rap.map((g) => g.t);
    console.log(Math.round(espera(now, !dir ? 1 : perto > 0 && cabeVigia(now, gasto, perto) ? perto : 0, ev)));
  } else {
    console.error('uso: agenda.js deve-varrer <pasta> | espera [<pasta>]');
    process.exit(2);
  }
}
