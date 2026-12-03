/* Horários da varredura e a "corrente" que garante que ela rode (o cron do GitHub atrasa e pula horários).
   Cada rodada da corrente: varre se o horário atual ainda não foi varrido, espera o próximo horário e dispara a próxima.

   Horários (UTC; Brasília = UTC−3), seg–sex:
     07:00–10:45 a cada 15 min = 04:00–07:45 Brasília (abertura de Londres: toda vela M15)
     11:00–20:30 a cada 30 min = 08:00–17:30 Brasília
   Escolha do scripts/lab13.js (ENTRADA com todos os filtros, por vela do gatilho): 07–11 UTC +0,514R treino / +0,841R teste
   (antes nenhuma varredura olhava); :00/:30 das 11–21 +0,097R / +0,316R; :15/:45 das 11–21 −0,037R / −0,446R (fica de fora).
   A Ásia foi desligada (01/12/2026) e não gasta mais cota.

   Uso no workflow:
     node scripts/agenda.js deve-varrer <pasta-dados>   -> "varrer=true|false"
     node scripts/agenda.js espera                      -> segundos até a próxima rodada */
'use strict';
const fs = require('fs');
const path = require('path');

const SLOT = 900;           // 15 min
const ATRASO = 90;          // dispara 90 s depois do horário, com a vela de 15 min já fechada na Twelve Data
const SALTO_MAX = 5.5 * 3600; // a espera máxima por rodada (o GitHub encerra jobs com 6 h)

function isSlot(t) {
  if (t % SLOT !== 0) return false;
  const d = new Date(t * 1000), dow = d.getUTCDay(), h = d.getUTCHours();
  if (dow < 1 || dow > 5) return false;
  return (h >= 7 && h < 11) || (h >= 11 && h <= 20 && t % 1800 === 0);
}

/* Vigia do PICO (js/pico.js, 03/12/2026): às :15/:45 das 11:15 às 20:45 UTC (08:15–17:45 Brasília) varre SÓ os ativos que a
   varredura anterior marcou perto do PICO (scan.json -> perto). Custa ~1 consulta por ativo (só a M15 nova). */
function isVigia(t) {
  if (t % SLOT !== 0 || t % 1800 === 0) return false;
  const d = new Date(t * 1000), dow = d.getUTCDay(), h = d.getUTCHours();
  return dow >= 1 && dow <= 5 && h >= 11 && h <= 20;
}
const CUSTO_VIGIA = 6; // reserva por horário de vigia (até 3 ativos perto, M15 + M5 de cada)

/* Consultas da Twelve Data por horário (estimativa para reservar a cota): ~12 em média com 8 ativos (H1 só nas horas cheias, ETFs só no pregão). */
const custo = () => 16; // M15/H1/D1 + M5 dos ativos com tendência firme no H1 (SCALPING)

/* Varre se o horário mais recente é de varredura completa e ainda não foi varrido; no horário de vigia, só se há ativo perto do PICO. */
function deveVarrer(now, ultima, ultimaQualquer = ultima, perto = 0) {
  const s = Math.floor(now / SLOT) * SLOT;
  if (isSlot(s)) return !(ultima >= s);
  return isVigia(s) && perto > 0 && !(ultimaQualquer >= s);
}

/* Segundos até a próxima rodada: o próximo horário + 90 s, ou um "salto" de 5h30 se ele estiver longe
   (madrugada e fim de semana; a rodada do salto não varre, só espera de novo). */
function espera(now) {
  for (let s = Math.floor(now / SLOT) * SLOT; s + ATRASO - now <= SALTO_MAX; s += SLOT) {
    if ((isSlot(s) || isVigia(s)) && s + ATRASO - now > 60) return s + ATRASO - now;
  }
  return SALTO_MAX;
}

/* Horários de varredura que ainda faltam / já passaram no dia UTC (quando a cota da Twelve Data zera). */
const slotsDoDia = (now) => { const d0 = Math.floor(now / 86400) * 86400, out = []; for (let s = d0; s < d0 + 86400; s += SLOT) if (isSlot(s)) out.push(s); return out; };
const slotsRestantes = (now) => slotsDoDia(now).filter((s) => s > now).length;
const slotsPassados = (now) => slotsDoDia(now).filter((s) => s <= now).length;
const vigiasDoDia = (now) => { const d0 = Math.floor(now / 86400) * 86400, out = []; for (let s = d0; s < d0 + 86400; s += SLOT) if (isVigia(s)) out.push(s); return out; };
const custoRestante = (now) => slotsDoDia(now).filter((s) => s > now).reduce((a, s) => a + custo(s), 0) + vigiasDoDia(now).filter((s) => s > now).length * CUSTO_VIGIA;
const custoPassado = (now) => slotsDoDia(now).filter((s) => s <= now).reduce((a, s) => a + custo(s), 0) + vigiasDoDia(now).filter((s) => s <= now).length * CUSTO_VIGIA;

module.exports = { slotsRestantes, slotsPassados, custoRestante, custoPassado, isSlot, isVigia, deveVarrer, espera, SLOT, ATRASO };

if (require.main === module) {
  const now = Math.floor(Date.now() / 1000);
  const [cmd, dir] = process.argv.slice(2);
  if (cmd === 'deve-varrer') {
    let ultima = 0, qualquer = 0, perto = 0;
    try { const s = JSON.parse(fs.readFileSync(path.join(dir || 'dados', 'scan.json'), 'utf8')); ultima = s.tCompleta || s.t || 0; qualquer = s.t || 0; perto = (s.perto || []).length; } catch (e) {} // pedido de um ativo só não conta
    console.log('varrer=' + deveVarrer(now, ultima, qualquer, perto));
  } else if (cmd === 'espera') {
    console.log(Math.round(espera(now)));
  } else {
    console.error('uso: agenda.js deve-varrer <pasta> | espera');
    process.exit(2);
  }
}
