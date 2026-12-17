/* Site: próxima notícia forte, distância das ordens e a agenda por dia. Lê agenda.json do ramo `agenda` (gravado por scripts/avisos.js).
   Para testar no PC: index.html?dados=<pasta> lê <pasta>/agenda.json. */
(function () {
  'use strict';
  const P = window.PLANO, $ = (id) => document.getElementById(id), TZ = { timeZone: 'America/Sao_Paulo' };
  const RAW = 'https://raw.githubusercontent.com/BryanBarbosaBB/Trade-Analyser/', STATUS = 'https://ntfy.sh/trade-analyser-status-k7q2xw/json?poll=1&since=12h';
  const LOCAL = new URLSearchParams(location.search).get('dados');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const agora = () => Math.floor(Date.now() / 1000);
  const dia = (t) => new Date(t * 1000).toLocaleDateString('en-CA', TZ);
  const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { ...TZ, hour: '2-digit', minute: '2-digit' });
  const nomeDia = (t) => dia(t) === dia(agora()) ? 'Hoje' : dia(t) === dia(agora() + 86400) ? 'Amanhã' : new Date(t * 1000).toLocaleDateString('pt-BR', { ...TZ, weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  const pontos = (x) => x * 10 + ' pontos'; // a unidade do MT5 (1 pip = 10 pontos)
  const le = (x) => { const v = parseFloat(String(x || '').replace(',', '.')); return v > 0 ? v : null; };
  let risco = { ...P.RISCO };
  let ag = null, escolhido = null, chave = '', digitado = {};

  async function carrega(direto) {
    let ok = false;
    try {
      let nova = null;
      if (LOCAL) nova = await (await fetch(LOCAL.replace(/\/$/, '') + '/agenda.json', { cache: 'no-store' })).json();
      else if (direto) { // direto do GitHub, sem cache (limite de 60 por hora); se não der, o caminho normal
        try { const r = await fetch('https://api.github.com/repos/BryanBarbosaBB/Trade-Analyser/contents/agenda.json?ref=agenda', { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json' }, signal: AbortSignal.timeout(10000) }); if (r.ok) nova = await r.json(); } catch (e) { /* caminho normal */ }
      }
      if (!nova) {
        let sha = null;
        try { for (const l of (await (await fetch(STATUS, { cache: 'no-store', signal: AbortSignal.timeout(6000) })).text()).split('\n')) { if (!l) continue; let m = null; try { m = JSON.parse(JSON.parse(l).message); } catch (e) { /* outra mensagem */ } if (m && /^[0-9a-f]{40}$/.test(m.agenda)) sha = m.agenda; } } catch (e) { /* usa o ramo */ }
        for (const ref of sha ? [sha, 'agenda'] : ['agenda']) { const r = await fetch(RAW + ref + '/agenda.json', { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (r.ok) { nova = await r.json(); break; } }
      }
      if (!nova || !Array.isArray(nova.eventos)) throw new Error('sem agenda');
      if (!ag || nova.t >= ag.t) ag = nova;
      ok = true;
      const velho = agora() - ag.tCal > 3 * 3600;
      $('estado').textContent = velho ? 'Calendário parado desde ' + nomeDia(ag.tCal).toLowerCase() + ' às ' + hora(ag.tCal) : '';
    } catch (e) { $('estado').textContent = 'Não consegui carregar a agenda.'; }
    // não redesenha enquanto o preço está sendo digitado
    if (!['bid', 'ask'].includes((document.activeElement || {}).id)) chave = '';
    desenha();
    return ok;
  }

  const caixa = (cls, nome, lado, n, p) => '<div class="ordem ' + cls + '"><b>' + nome + '</b><span class="pips">' + pontos(p.dist) + '</span><br><span class="muted">' + lado + '</span>' +
    '<dl><dt>Entrada</dt><dd>' + (n ? n.entra : '–') + '</dd><dt>SL ' + pontos(p.sl) + '</dt><dd>' + (n ? n.sl : '–') + '</dd><dt>TP ' + pontos(p.tp) + '</dt><dd>' + (n ? n.tp : '–') + '</dd></dl></div>';

  function ordens(g) {
    const a = g.ativo, med = ag.medidas && ag.medidas[a.name], p = P.plano(a, med && med.atr, risco);
    let bid = le(digitado.bid), ask = le(digitado.ask);
    const meu = bid || ask;
    if (!meu && med) bid = med.preco;
    bid = bid || ask; ask = ask || bid;
    const trocado = ask < bid, n = bid && !trocado ? P.niveis(a, p, bid, ask) : null;
    const l = P.lote(a, p, risco, bid), us = (x) => 'US$ ' + x.toFixed(0);
    return '<p class="lote">' + (!l ? 'Lote –' : l.lote ? 'Lote ' + l.lote.toFixed(2) : 'Risco menor que o lote mínimo (0.01)') + '</p>' + (l && l.lote ? '<p class="muted">SL ' + us(l.sl) + ' · TP ' + us(l.tp) + '</p>' : '') + '<div class="ordens">' + caixa('buy', 'BUY STOP', 'acima', n && n.buy, p) + caixa('sell', 'SELL STOP', 'abaixo', n && n.sell, p) + '</div>' +
      '<p class="muted">' + (trocado ? 'A compra (ask) precisa ser maior que a venda (bid).' : meu ? '' : med ? 'Preço ' + med.preco.toFixed(a.digits) + ' às ' + hora(med.t) : 'Sem preço ainda') + '</p>';
  }

  function proxima() {
    const now = agora(), g = ag && P.grupos(ag.eventos).find((x) => x.t > now - 60);
    if (!g) { chave = ''; $('proxima').innerHTML = ag ? '<p>Não há mais notícia forte nesta semana.</p><p class="muted">O calendário da próxima semana aparece no fim de semana.</p>' : '<p>Aguardando a agenda…</p>'; return; }
    if (chave !== g.k) {
      if (chave) digitado = {};
      chave = g.k;
      const sem = g.fala;
      $('proxima').innerHTML = '<p class="muted">Próxima notícia forte: ' + esc(nomeDia(g.t).toLowerCase()) + ' às ' + hora(g.t) + '</p><div class="relogio" id="relogio"></div>' +
        '<p>' + esc(g.moeda) + ' · ' + g.itens.map((e) => esc(e.titulo) + (e.prev ? ' <span class="muted">(esperado ' + esc(e.prev) + ', anterior ' + esc(e.ant || '?') + ')</span>' : '')).join('<br>') + '</p>' +
        (sem ? '<p class="aviso">É discurso ou entrevista, sem número numa hora exata. Não arme as ordens.</p>'
          : '<h2>' + g.ativo.name + '</h2>' + (g.incerto ? '<p class="aviso">O Japão não tem hora exata: pode sair antes ou bem depois.</p>' : '') + '<div id="ordens"></div>' +
            '<div class="precos"><label>Venda (bid) no MT5<input id="bid" inputmode="decimal" autocomplete="off"></label><label>Compra (ask) no MT5<input id="ask" inputmode="decimal" autocomplete="off"></label></div>');
      if (!sem) {
        for (const k of ['bid', 'ask']) { $(k).value = digitado[k] || ''; $(k).oninput = (e) => { digitado[k] = e.target.value; $('ordens').innerHTML = ordens(g); }; }
        $('ordens').innerHTML = ordens(g);
      }
    }
    const s = g.t - now, d2 = (x) => String(x).padStart(2, '0'), r = $('relogio');
    r.textContent = s <= 0 ? 'Saindo agora' : (s >= 86400 ? Math.floor(s / 86400) + 'd ' : '') + d2(Math.floor(s % 86400 / 3600)) + ':' + d2(Math.floor(s % 3600 / 60)) + ':' + d2(s % 60);
    r.className = 'relogio' + (s <= 900 ? ' ja' : '');
  }

  function lista() {
    if (!ag) return;
    const now = agora(), hoje = dia(now), todas = $('todas').checked, dias = new Map([[hoje, now]]);
    for (const e of ag.eventos) if (dia(e.t) > hoje && !dias.has(dia(e.t))) dias.set(dia(e.t), e.t);
    if (!dias.has(escolhido)) escolhido = hoje;
    $('dias').innerHTML = [...dias].map(([d, t]) => { const n = ag.eventos.filter((e) => dia(e.t) === d && e.imp === 'H').length; return '<button data-d="' + d + '" aria-pressed="' + (d === escolhido) + '">' + esc(nomeDia(t)) + (n ? ' · ' + n + (n > 1 ? ' fortes' : ' forte') : '') + '</button>'; }).join('');
    const ev = ag.eventos.filter((e) => dia(e.t) === escolhido && (todas || e.imp === 'H'));
    $('lista').innerHTML = ev.map((e) => '<div class="linha' + (e.t < now ? ' passou' : '') + '"><time>' + hora(e.t) + '</time><b>' + esc(e.moeda) + '</b><div class="t"><span>' + esc(e.titulo) + '</span><span class="muted"><span class="' + e.imp + '">' + { H: 'Forte', M: 'Média', L: 'Fraca' }[e.imp] + '</span>' +
      (e.imp === 'H' && P.ATIVOS[e.moeda] ? ' · ' + (P.FALA.test(e.titulo) ? 'discurso, não operar' : 'operar ' + P.ATIVOS[e.moeda].name) : '') + (e.prev ? ' · esperado ' + esc(e.prev) : '') + (e.ant ? ' · anterior ' + esc(e.ant) : '') + '</span></div></div>').join('') ||
      '<p class="muted">Nenhuma notícia ' + (todas ? '' : 'forte ') + 'neste dia.</p>';
  }

  function desenha() { proxima(); lista(); }
  $('dias').onclick = (e) => { const b = e.target.closest('button'); if (b) { escolhido = b.dataset.d; lista(); } };
  $('todas').onchange = lista;
  /* Atualizar: busca a última medida da nuvem (a cada 5 min na última hora antes da notícia). */
  $('atualizar').onclick = async () => {
    const b = $('atualizar'), nome = b.querySelector('span');
    b.disabled = true; b.className = ''; nome.textContent = 'Atualizando';
    digitado = {}; for (const k of ['bid', 'ask']) if ($(k)) $(k).value = '';
    const [ok] = await Promise.all([carrega(true), new Promise((r) => setTimeout(r, 600))]);
    b.disabled = false; b.className = ok ? 'ok' : ''; nome.textContent = ok ? 'Atualizado' : 'Atualizar';
    if (ok) setTimeout(() => { if (!b.disabled) { b.className = ''; nome.textContent = 'Atualizar'; } }, 2500);
  };
  /* Risco em US$: fica guardado neste aparelho; sem nada guardado, vale o risco.json. */
  function mostraRisco() { $('rsl').value = risco.sl; $('rtp').value = risco.tp; }
  async function leRisco() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem('risco')); } catch (e) { /* sem acesso */ }
    if (!r) try { r = await (await fetch('risco.json', { cache: 'no-store' })).json(); } catch (e) { /* fica o padrão */ }
    if (r && r.sl > 0 && r.tp > 0) risco = { sl: r.sl, tp: r.tp };
    mostraRisco(); chave = ''; desenha();
  }
  for (const [id, k] of [['rsl', 'sl'], ['rtp', 'tp']]) {
    $(id).oninput = (e) => {
      const v = le(e.target.value);
      if (!v) return;
      risco[k] = v;
      try { localStorage.setItem('risco', JSON.stringify(risco)); } catch (e2) { /* vale só agora */ }
      chave = ''; desenha();
    };
    $(id).onblur = mostraRisco;
  }
  leRisco();
  setInterval(proxima, 1000);
  setInterval(() => carrega(), 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) carrega(); });
  carrega();
})();
