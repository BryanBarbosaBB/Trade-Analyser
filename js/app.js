/* Site: próxima notícia forte, lote e distância das ordens, e a agenda por dia. Lê agenda.json do ramo `agenda` (scripts/avisos.js).
   Para testar no PC: index.html?dados=<pasta> lê <pasta>/agenda.json. */
(function () {
  'use strict';
  const P = window.PLANO, $ = (id) => document.getElementById(id), TZ = { timeZone: 'America/Sao_Paulo' };
  const LOCAL = new URLSearchParams(location.search).get('dados');
  const API = 'https://api.github.com/repos/BryanBarbosaBB/Trade-Analyser/contents/agenda.json?ref=agenda'; // na hora; 60 por hora
  const RAW = 'https://raw.githubusercontent.com/BryanBarbosaBB/Trade-Analyser/agenda/agenda.json';         // até 5 min de atraso
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const agora = () => Math.floor(Date.now() / 1000);
  const dia = (t) => new Date(t * 1000).toLocaleDateString('en-CA', TZ);
  const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { ...TZ, hour: '2-digit', minute: '2-digit' });
  const nomeDia = (t) => dia(t) === dia(agora()) ? 'Hoje' : dia(t) === dia(agora() + 86400) ? 'Amanhã' : new Date(t * 1000).toLocaleDateString('pt-BR', { ...TZ, weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  const pontos = (x) => Math.round(x * 10) + ' pontos'; // a unidade do MT5 (1 pip = 10 pontos)
  const num = (x) => { const v = parseFloat(String(x || '').replace(',', '.')); return v > 0 ? v : null; };
  const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem espaço ou sem acesso */ } };
  const guardado = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  let ag = null, risco = { ...P.RISCO }, escolhido = null, foco = null, mostrado = '';

  const vale = (a) => a && Array.isArray(a.eventos) && a.eventos.length > 0;
  const grupos = () => ag ? P.grupos(ag.eventos).filter((g) => g.t > agora() - 60) : [];
  const atual = () => { const g = grupos(); return g.find((x) => x.k === foco) || g[0]; };

  /* direto = pela API (sem atraso). Perto da notícia a nuvem mede a cada 1 min, então lê sempre direto. */
  async function carrega(direto) {
    const g = grupos()[0], urls = LOCAL ? [LOCAL.replace(/\/$/, '') + '/agenda.json'] : direto || (g && g.t - agora() < 1260) ? [API, RAW] : [RAW];
    let nova = null;
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: 'no-store', headers: u === API ? { Accept: 'application/vnd.github.raw+json' } : {}, signal: AbortSignal.timeout(8000) });
        const j = r.ok ? await r.json() : null;
        if (vale(j)) { nova = j; break; }
      } catch (e) { /* tenta o próximo */ }
    }
    if (nova && (!ag || nova.t >= ag.t)) { ag = nova; guarda('agenda', ag); }
    const velho = ag && agora() - ag.tCal > 3 * 3600;
    $('estado').textContent = !nova ? 'Sem conexão com a agenda.' : velho ? 'Calendário parado desde ' + nomeDia(ag.tCal).toLowerCase() + ' às ' + hora(ag.tCal) : '';
    desenha();
    return !!nova;
  }

  function ordens() {
    const g = atual();
    $('operar').hidden = !g || g.fala;
    if (!g || g.fala) return;
    const a = g.ativo, m = ag.medidas && ag.medidas[a.name], med = m && agora() - m.t < 12 * 3600 ? m : null;
    const b0 = num($('bid').value), a0 = num($('ask').value), bid = b0 || a0 || (med && med.preco), ask = a0 || bid;
    // spread de notícia: o normal (padrão do ativo ou o que o MT5 mostra agora, o maior) × 8 ou × 4 conforme a notícia
    const sp = P.spreadNoticia(a, g.itens, b0 && a0 && a0 > b0 ? (a0 - b0) / a.pip : 0), p = P.plano(a, med && med.atr, risco, sp);
    const trocado = ask < bid, n = bid && !trocado ? P.niveis(a, p, bid, ask) : null, l = P.lote(a, p, risco, bid, sp);
    const preco = (x) => x ? '<button class="copia" data-v="' + x + '" title="Copiar">' + x + '</button>' : '–';
    const caixa = (cls, nome, lado, x) => '<div class="ordem ' + cls + '"><b>' + nome + '</b><span class="pips">' + pontos(p.dist) + '</span><br><span class="muted">' + lado + '</span><dl><dt>Entrada</dt><dd>' + preco(x && x.entra) +
      '</dd><dt>SL ' + pontos(p.sl) + '</dt><dd>' + preco(x && x.sl) + '</dd><dt>TP ' + pontos(p.tp) + '</dt><dd>' + preco(x && x.tp) + '</dd></dl></div>';
    const velho = med && agora() - med.t > 1500;
    $('ordens').innerHTML = '<p class="lote">' + (!l ? 'Lote: falta o preço' : l.lote ? 'Lote ' + preco(l.lote.toFixed(2)) : 'Risco menor que o lote mínimo (0.01)') + '</p>' +
      (l && l.lote ? '<p class="muted">SL US$ ' + l.sl.toFixed(0) + ' · TP US$ ' + l.tp.toFixed(0) + '</p>' : '') +
      '<div class="ordens">' + caixa('buy', 'BUY STOP', 'acima', n && n.buy) + caixa('sell', 'SELL STOP', 'abaixo', n && n.sell) + '</div>' +
      '<p class="' + (P.historico(g).ok === false ? 'aviso' : 'muted') + '">' + esc(P.historico(g).texto) + '</p><p class="' + (trocado || velho && !b0 && !a0 ? 'aviso' : 'muted') + '">' + (trocado ? 'A compra (ask) precisa ser maior que a venda (bid).' : b0 || a0 ? 'Usando o preço digitado' : med ? 'Preço ' + med.preco.toFixed(a.digits) + ' às ' + hora(med.t) : 'Sem preço ainda: digite o do MT5') + '</p>';
  }

  function proxima() {
    const g = atual();
    if (!g) { mostrado = ''; $('proxima').innerHTML = ag ? '<p>Não há mais notícia forte nesta semana.</p>' : '<p>Carregando…</p>'; $('operar').hidden = true; return; }
    const primeira = grupos()[0];
    if (mostrado !== g.k) {
      if (mostrado) $('bid').value = $('ask').value = ''; // outro ativo: o preço digitado não serve
      mostrado = g.k;
      ordens(); lista();
    }
    const juntas = grupos().filter((x) => x.t === g.t && x.k !== g.k);
    const html = '<p class="muted">' + (g.k === primeira.k ? 'Próxima notícia forte' : 'Notícia escolhida') + ': ' + esc(nomeDia(g.t).toLowerCase()) + ' às ' + hora(g.t) + '</p><div class="relogio" id="relogio"></div>' +
      '<p>' + esc(g.moeda) + ' · ' + g.itens.map((e) => esc(e.titulo) + (e.prev ? ' <span class="muted">(esperado ' + esc(e.prev) + ', anterior ' + esc(e.ant || '?') + ')</span>' : '')).join('<br>') + '</p>' +
      (g.k !== primeira.k ? '<button class="link" data-k="">Voltar para a próxima</button>' : '') +
      juntas.map((x) => '<button class="link" data-k="' + esc(x.k) + '">No mesmo horário: ' + esc(x.moeda) + ', ' + x.ativo.name + '</button>').join('') +
      (g.fala ? '<p class="aviso">Discurso, sem hora exata. Não arme as ordens.</p>' : '<h2>' + g.ativo.name + '</h2>' + (g.incerto ? '<p class="aviso">O Japão não tem hora exata: pode sair antes ou bem depois.</p>' : ''));
    if ($('proxima').dataset.h !== html) { $('proxima').innerHTML = html; $('proxima').dataset.h = html; }
    const s = g.t - agora(), d2 = (x) => String(x).padStart(2, '0'), r = $('relogio');
    r.textContent = s <= 0 ? 'Saindo agora' : (s >= 86400 ? Math.floor(s / 86400) + 'd ' : '') + d2(Math.floor(s % 86400 / 3600)) + ':' + d2(Math.floor(s % 3600 / 60)) + ':' + d2(s % 60);
    r.className = 'relogio' + (s <= 900 ? ' ja' : '');
  }

  function lista() {
    if (!ag) return;
    const now = agora(), hoje = dia(now), todas = $('todas').checked, dias = new Map([[hoje, now]]), sel = (atual() || {}).k;
    for (const e of ag.eventos) if (dia(e.t) > hoje && !dias.has(dia(e.t))) dias.set(dia(e.t), e.t);
    if (!dias.has(escolhido)) escolhido = hoje;
    $('dias').innerHTML = [...dias].map(([d, t]) => { const n = ag.eventos.filter((e) => dia(e.t) === d && e.imp === 'H').length; return '<button data-d="' + d + '" aria-pressed="' + (d === escolhido) + '">' + esc(nomeDia(t)) + (n ? ' · ' + n + (n > 1 ? ' fortes' : ' forte') : '') + '</button>'; }).join('');
    $('lista').innerHTML = ag.eventos.filter((e) => dia(e.t) === escolhido && (todas || e.imp === 'H')).map((e) => {
      const ativo = e.imp === 'H' && P.ATIVOS[e.moeda], k = e.t + '|' + e.moeda, clica = ativo && e.t > now, tag = clica ? 'button' : 'div';
      return '<' + tag + ' class="linha' + (e.t < now ? ' passou' : '') + '"' + (clica ? ' data-k="' + esc(k) + '" aria-pressed="' + (k === sel) + '"' : '') + '><time>' + hora(e.t) + '</time><b>' + esc(e.moeda) + '</b><span class="t"><span>' + esc(e.titulo) + '</span><span class="muted"><span class="' + e.imp + '">' + { H: 'Forte', M: 'Média', L: 'Fraca' }[e.imp] + '</span>' +
        (ativo ? ' · ' + (P.FALA.test(e.titulo) ? 'discurso, não operar' : ativo.name) : '') + (e.prev ? ' · esperado ' + esc(e.prev) : '') + (e.ant ? ' · anterior ' + esc(e.ant) : '') + '</span></span></' + tag + '>';
    }).join('') || '<p class="muted">Nenhuma notícia ' + (todas ? '' : 'forte ') + 'neste dia.</p>';
  }

  function desenha() { proxima(); ordens(); lista(); }

  // toques: dia, notícia (mostra as ordens dela), copiar número
  $('dias').onclick = (e) => { const b = e.target.closest('button'); if (b) { escolhido = b.dataset.d; lista(); } };
  document.addEventListener('click', async (e) => {
    const k = e.target.closest('[data-k]'), c = e.target.closest('.copia');
    if (k) { foco = k.dataset.k || null; desenha(); if (k.classList.contains('linha')) scrollTo({ top: 0, behavior: 'smooth' }); }
    if (c) try { await navigator.clipboard.writeText(c.dataset.v); c.textContent = 'Copiado'; setTimeout(() => { if (c.isConnected) c.textContent = c.dataset.v; }, 900); } catch (er) { /* sem permissão para copiar */ }
  });
  $('todas').onchange = lista;
  $('bid').oninput = $('ask').oninput = ordens;

  // risco em US$: vale na hora e fica neste aparelho; sem nada guardado, vale o risco.json
  // risco.prop = TP ÷ SL travado ao marcar a caixa: mudar um valor recalcula o outro (sem arredondar, para a distância do TP não mudar)
  const mostraRisco = (menos) => {
    for (const [id, k] of [['rsl', 'sl'], ['rtp', 'tp']]) if (id !== menos) $(id).value = +risco[k].toFixed(2);
    $('prop').checked = !!risco.prop;
    $('propTxt').textContent = 'Manter a proporção (TP = ' + String(+(risco.prop || risco.tp / risco.sl).toFixed(2)).replace('.', ',') + ' × SL)';
  };
  for (const [id, k] of [['rsl', 'sl'], ['rtp', 'tp']]) {
    $(id).oninput = () => {
      const v = num($(id).value);
      if (!v) return;
      risco[k] = v;
      if (risco.prop) { if (k === 'sl') risco.tp = v * risco.prop; else risco.sl = v / risco.prop; }
      guarda('risco', risco); mostraRisco(id); ordens();
    };
    $(id).onblur = () => mostraRisco();
  }
  $('prop').onchange = () => { risco.prop = $('prop').checked ? risco.tp / risco.sl : 0; guarda('risco', risco); mostraRisco(); };
  const usaRisco = (r) => { if (r && r.sl > 0 && r.tp > 0) risco = { sl: r.sl, tp: r.tp, prop: r.prop > 0 ? r.prop : 0 }; mostraRisco(); };
  usaRisco(guardado('risco'));
  if (!guardado('risco')) fetch('risco.json', { cache: 'no-store' }).then((r) => r.json()).then((r) => { if (!guardado('risco')) { usaRisco(r); ordens(); } }).catch(() => {});

  $('atualizar').onclick = async () => {
    const b = $('atualizar'), nome = b.querySelector('span');
    b.disabled = true; b.className = ''; nome.textContent = 'Atualizando';
    $('bid').value = $('ask').value = '';
    const ok = await carrega(true);
    b.disabled = false; b.className = ok ? 'ok' : ''; nome.textContent = ok ? 'Atualizado' : 'Atualizar';
    if (ok) setTimeout(() => { if (!b.disabled) { b.className = ''; nome.textContent = 'Atualizar'; } }, 2000);
  };

  // abre já com a última agenda vista e busca a nova em seguida
  const ult = guardado('agenda');
  if (!LOCAL && vale(ult)) { ag = ult; desenha(); }
  carrega(true);
  setInterval(proxima, 1000);
  setInterval(() => { if (!document.hidden) carrega(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) carrega(true); });
})();
