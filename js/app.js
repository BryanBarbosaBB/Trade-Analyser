/* Interface: painel e detalhe do ativo. Sem login.
   A varredura roda sozinha no GitHub Actions (horários em scripts/agenda.js; scripts/scan.js) e salva no ramo `dados`.
   O site lê esses dados, então PC e celular mostram o mesmo resultado.
   "Varrer agora" e a IA pedem à nuvem para rodar na hora: nenhuma chave fica no site, e o resultado vale para todos os aparelhos. */
(function (MA) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  const REPO = 'BryanBarbosaBB/Trade-Analyser', BRANCH = 'dados';
  const RELOAD_MS = 5 * 60 * 1000;
  const SCHEDULE = 'automática nos dias úteis, das 07:00 às 18:00 de Brasília: todos os ativos a cada 30 min e, a cada 5 min, os que estão perto do SCALPING/PICO';

  const settings = structuredClone(MA.DEFAULT_SETTINGS);
  const state = { scan: null, ref: BRANCH, full: {}, errors: {}, current: null, tf: 'M15', userPlan: null, loading: false,
    note: '', scanning: false, ia: null, aiBusy: {}, aiErr: {}, showRank: false, umBusy: null, umNote: {} };
  const assetBy = (name) => settings.assets.find((a) => a.name === name && a.enabled);
  const fmt = (x, d) => (x == null || Number.isNaN(x) ? '—' : Number(x).toFixed(d));
  const arrow = (dir) => dir === 'alta' ? '<span class="up" title="alta">▲</span>' : dir === 'baixa' ? '<span class="down" title="baixa">▼</span>' : '<span class="neutral" title="neutro">▬</span>';
  const badge = (st) => '<span class="badge b-' + ({ 'SEM SETUP': 'SEM', 'POSSÍVEL ENTRADA': 'POSSIVEL' }[st] || st) + '">' + esc(st) + '</span>';
  const POSSIVEL_TXT = 'não validada: no histórico perdeu em média 0,1R por operação';
  const when = (sec) => new Date(sec * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const LABELS = { alinhamento: 'Alinhamento D1/H4', zona: 'Qualidade da zona/nível', momento: 'Momento (RSI/MACD)', rr: 'R:R até nível contrário', volatilidade: 'Volatilidade (ATR)', sessao: 'Sessão' };
  const MAXP = { alinhamento: 30, zona: 20, momento: 15, rr: 15, volatilidade: 10, sessao: 10 };

  /* Versões antigas guardavam chaves e cache no navegador: apaga tudo. */
  function forgetOldStorage() {
    try { ['td', 'gemini'].forEach((k) => localStorage.removeItem('analisador.' + k)); } catch (e) { /* ignore */ }
    try { Object.keys(localStorage).filter((k) => k.startsWith('ma.')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
    try { sessionStorage.removeItem('ma.admin'); } catch (e) { /* ignore */ }
  }

  // ---------------- dados salvos (ramo `dados` no GitHub) ----------------
  async function getJson(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  /* Fixa o commit atual do ramo para que resumo e velas venham da mesma varredura. Primeiro pergunta ao tópico de status
     do ntfy (sem cache e sem limite: scripts/dados.sh publica lá o commit de cada gravação); depois à API do GitHub
     (60 consultas por hora por IP; no celular o IP é dividido com muita gente e esgota). */
  async function ponteiro() {
    try {
      const res = await fetch('https://ntfy.sh/' + STATUS + '/json?poll=1&since=6h', { cache: 'no-store' });
      if (!res.ok) return null;
      let best = null;
      for (const l of (await res.text()).split(/\r?\n/)) {
        try { const m = JSON.parse(JSON.parse(l).message); if (m && m.st === 'novo' && /^[0-9a-f]{40}$/.test(m.sha) && (!best || m.t >= best.t)) best = m; } catch (e) { /* outra mensagem */ }
      }
      return best;
    } catch (e) { return null; }
  }
  async function latestRef() {
    const p = await ponteiro();
    if (p && (!state.scan || p.t >= state.scan.t)) return p.sha;
    try {
      const res = await fetch('https://api.github.com/repos/' + REPO + '/commits/' + BRANCH, { headers: { Accept: 'application/vnd.github.sha' }, cache: 'no-store' });
      if (res.ok) { const sha = (await res.text()).trim(); if (/^[0-9a-f]{40}$/.test(sha)) return sha; }
    } catch (e) { /* limite da API: usa o nome do ramo (cache de até 5 min) */ }
    return BRANCH;
  }
  // teste local: ?dados=pasta lê os arquivos dessa pasta em vez do GitHub
  const LOCAL = new URLSearchParams(location.search).get('dados');
  const rawUrl = (ref, file) => (LOCAL ? LOCAL.replace(/\/$/, '') + '/' : 'https://raw.githubusercontent.com/' + REPO + '/' + ref + '/') + file;

  /* id = pedido que a nuvem acabou de atender: ela guarda uma cópia em p/<id>/, um endereço nunca visto, sem cache nem limite da API. */
  async function load(quiet, id) {
    if (state.loading) return;
    state.loading = true; $('btn-reload').disabled = true;
    if (quiet !== true) setStatus('Carregando a última varredura…');
    try {
      let ref = LOCAL ? 'local' : null, scan = null;
      if (id && !LOCAL) {
        try { scan = await getJson(rawUrl(BRANCH + '/p/' + id, 'scan.json')); ref = BRANCH + '/p/' + id; } catch (e) { /* cai no caminho normal */ }
      }
      if (!scan) { ref = ref || await latestRef(); scan = await getJson(rawUrl(ref, 'scan.json')); }
      // cache atrasado do GitHub: nunca troca por uma varredura mais velha que a da tela
      if (state.scan && scan.t < state.scan.t) { state.loading = false; $('btn-reload').disabled = false; statusLine(); return; }
      if (!state.scan || scan.t !== state.scan.t) {
        state.full = {}; state.errors = {}; if (!state.scanning) state.note = '';
      }
      state.scan = scan; state.ref = ref;
      try { state.ia = novaIA(state.ia, await getJson(rawUrl(ref, 'ia.json'))); } catch (e) { /* ainda sem leitura da IA */ }
      renderList(); try { renderNews(); } catch (e) { $('news-box').innerHTML = '<p class="err">Erro ao mostrar notícias: ' + esc(e.message) + '</p>'; } renderHistory(); statusLine(); renderRank();
      if (state.current && !$('v-detalhe').classList.contains('hidden')) await openAsset(state.current, true);
    } catch (e) {
      setStatus(state.scan ? 'Não foi possível atualizar (' + e.message + '). Mostrando os dados anteriores.' : '');
      if (!state.scan) {
        $('setup-hint').classList.remove('hidden');
        $('setup-hint').innerHTML = 'Ainda não há varredura salva (' + esc(e.message) + '). A primeira roda sozinha no próximo horário (' + SCHEDULE + ').';
      }
    }
    state.loading = false; $('btn-reload').disabled = false;
  }

  // ---------------- pedidos à nuvem (botões) ----------------
  /* O botão publica um pedido curto num tópico do ntfy; a rodada do GitHub Actions que está sempre esperando executa com as
     chaves guardadas lá (scripts/comandos.js) e salva no ramo `dados`. O site não tem nenhuma chave. */
  const PEDIDOS = 'trade-analyser-pedidos-k7q2xw', STATUS = 'trade-analyser-status-k7q2xw'; // iguais em scripts/comandos.js
  const DESISTE_MS = 12 * 60 * 1000;

  /* Envia o pedido e espera a nuvem terminar. progress(texto) mostra o andamento. Devolve {txt, id} ou lança erro. */
  function pedir(texto, progress) {
    return new Promise((resolve, reject) => {
      const desde = Math.floor(Date.now() / 1000) - 5, fila = [];
      let id = null, timers = [];
      const es = new EventSource('https://ntfy.sh/' + STATUS + '/sse?since=' + desde);
      const fim = (fn, v) => { es.close(); timers.forEach(clearTimeout); fn(v); };
      const ver = (m) => {
        if (id == null) { fila.push(m); return; }
        if (!m || m.id !== id) return;
        if (m.st === 'recebido') { timers.forEach(clearTimeout); timers = [timers[0]]; progress('A nuvem está executando…'); }
        else if (m.st === 'pronto') fim(resolve, { txt: m.txt || '', id: /^[A-Za-z0-9]{1,20}$/.test(id) ? id : null });
        else if (m.st === 'negado' || m.st === 'erro') fim(reject, new Error(m.txt || 'falhou'));
      };
      es.onmessage = (e) => { try { ver(JSON.parse(JSON.parse(e.data).message)); } catch (x) { /* mensagem de outro formato */ } };
      timers.push(setTimeout(() => fim(reject, new Error('A nuvem não respondeu. Confira em GitHub → Actions se a Varredura está em andamento.')), DESISTE_MS));
      timers.push(setTimeout(() => progress('Pedido na fila: a nuvem está ocupada ou trocando de rodada, começa em até 5 min…'), 25000));
      progress('Pedido enviado…');
      fetch('https://ntfy.sh/' + PEDIDOS, { method: 'POST', body: texto })
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((r) => { id = r.id; fila.forEach(ver); })
        .catch((e) => fim(reject, new Error('Não consegui enviar o pedido (' + e.message + ').')));
    });
  }

  /* Recarrega até aparecer o resultado novo (o GitHub pode demorar a servir o commit novo). */
  async function recarrega(pronto, id) {
    for (let i = 0; i < 20; i++) {
      await load(true, i < 3 ? id : null);
      if (pronto()) return true;
      await new Promise((r) => setTimeout(r, i < 3 ? 4000 : 20000));
    }
    return false;
  }

  async function scanNow() {
    if (state.scanning) return;
    const antes = state.scan ? state.scan.t : 0;
    state.scanning = true; scanButtons();
    const show = (t) => { state.note = t; statusLine(); };
    try {
      const { txt, id } = await pedir('varrer', (t) => show('Varredura: ' + t + (t.includes('executando') ? ' (leva de 1 a 4 min)' : '')));
      if (txt) { await load(true); show(txt); }
      else {
        show('Varredura pronta, carregando…');
        const ok = await recarrega(() => state.scan && state.scan.t > antes, id);
        const entr = ok ? state.scan.assets.filter((a) => a.status === 'ENTRADA').map((a) => a.name) : [];
        const poss = ok ? state.scan.assets.filter((a) => a.status === 'POSSÍVEL ENTRADA').map((a) => a.name) : [];
        const scal = ok ? state.scan.assets.filter((a) => a.scalp && (a.scalp.status === 'ZONA' || a.scalp.status === 'ENTRAR')).map((a) => a.name) : [];
        const ses = MA.an.sessions();
        show(!ok ? 'A varredura terminou, mas o GitHub ainda não entregou os dados novos. Clique em Atualizar em alguns minutos.'
          : 'Varredura feita agora: ' + (entr.length ? 'ENTRADA em ' + entr.join(', ') : 'nenhuma ENTRADA') + (poss.length ? ' · POSSÍVEL ENTRADA em ' + poss.join(', ') : '') + (scal.length ? ' · SCALPING em ' + scal.join(', ') : '') +
          (ses.good ? '' : ' · ' + ses.label.toLowerCase() + ': neste horário nunca sai ENTRADA'));
      }
    } catch (e) { show(e.message); }
    state.scanning = false; scanButtons();
  }

  function scanButtons() {
    $('btn-scan').disabled = state.scanning;
    $('btn-scan').textContent = state.scanning ? 'Varrendo…' : 'Varrer agora';
    const um = $('btn-scan-one'), nome = state.current;
    um.disabled = !!state.umBusy || state.scanning;
    um.textContent = state.umBusy ? 'Atualizando ' + state.umBusy + '…' : 'Atualizar ' + (nome || '');
    $('d-scan').textContent = (nome && state.umNote[nome]) || '';
  }

  /* Botão "Atualizar <ATIVO>" no detalhe: a nuvem varre só esse ativo (gasta ~3 consultas em vez de ~20). */
  const scanTDe = (name) => { const a = state.scan && (state.scan.assets || []).find((x) => x.name === name); return (a && a.scanT) || (state.scan && state.scan.t) || 0; };
  async function scanOne() {
    const name = state.current;
    if (!name || state.umBusy || state.scanning) return;
    const antes = scanTDe(name);
    state.umBusy = name; delete state.umNote[name]; scanButtons();
    const show = (t) => { state.umNote[name] = t; scanButtons(); };
    try {
      const { txt, id } = await pedir('varrer:' + name, show);
      show('Pronto, carregando…');
      const ok = txt ? (await load(true), true) : await recarrega(() => scanTDe(name) > antes, id);
      const a = (state.scan.assets || []).find((x) => x.name === name);
      show(!ok ? 'A nuvem terminou, mas o GitHub ainda não entregou. Toque em Atualizar daqui a pouco.' : txt || (name + ' atualizado às ' + when(scanTDe(name)).slice(-5) + ': ' + (a ? a.status : '')));
    } catch (e) { show(e.message); }
    state.umBusy = null; scanButtons();
    if (state.current === name) await openAsset(name, true);
  }

  // ---------------- IA (Gemini, roda na nuvem; resultado em ia.json) ----------------
  /* Junta as leituras da IA ficando com a mais nova de cada uma (o cache do GitHub pode entregar um arquivo antigo). */
  function novaIA(a, b) {
    if (!a || !b) return b || a;
    const maior = (x, y) => (!x || (y && y.t >= x.t) ? y || x : x), at = { ...a.ativos, ...b.ativos };
    for (const k in at) at[k] = maior((a.ativos || {})[k], (b.ativos || {})[k]);
    return { ...b, rank: maior(a.rank, b.rank), ativos: at };
  }
  const iaDe = (alvo) => (state.ia ? (alvo === 'rank' ? state.ia.rank : (state.ia.ativos || {})[alvo]) : null);
  const iaQuando = (x) => '<p class="muted">Feita às ' + when(x.t) + ' sobre a varredura de ' + when(x.scan) +
    (state.scan && x.scan < state.scan.t ? ' <span class="warn-txt">(já há varredura mais nova)</span>' : '') + '</p>';

  async function pedirIA(alvo) {
    if (state.aiBusy[alvo]) return;
    const antes = (iaDe(alvo) || {}).t || 0;
    const show = (t) => { state.aiBusy[alvo] = t; renderIA(alvo); };
    delete state.aiErr[alvo];
    try {
      const { txt, id } = await pedir(alvo === 'rank' ? 'ia' : 'ia:' + alvo, (t) => show('IA: ' + t));
      show('IA: resposta pronta, carregando…');
      if (txt) await load(true);
      else if (!(await recarrega(() => ((iaDe(alvo) || {}).t || 0) > antes, id))) throw new Error('A IA respondeu, mas o GitHub ainda não entregou. Clique em Atualizar em alguns minutos.');
    } catch (e) { state.aiErr[alvo] = e.message; }
    delete state.aiBusy[alvo];
    renderIA(alvo);
  }

  function renderIA(alvo) {
    if (alvo === 'rank') renderRank();
    else if (state.current === alvo && state.full[alvo]) renderAI();
  }

  function renderRank() {
    const box = $('rank-box'), x = iaDe('rank'), busy = state.aiBusy.rank, err = state.aiErr.rank;
    $('btn-rank').disabled = !!busy;
    box.classList.toggle('hidden', !state.showRank);
    if (!state.showRank) return;
    const o = (x && x.out) || {};
    box.innerHTML = '<h2>Ranking da IA</h2>' + (busy ? '<p class="muted">' + esc(busy) + '</p>' : '') + (err ? '<p class="err">' + esc(err) + '</p>' : '') +
      (x ? (Array.isArray(o.ranking) && o.ranking.length ? '<ol class="tight">' + o.ranking.map((r) => '<li><b>' + esc(r.ativo) + '</b> — ' + esc(r.motivo) + '</li>').join('') + '</ol>' : '') +
        '<p>' + esc(o.comentario_geral || '') + '</p>' + iaQuando(x) : '');
  }

  function renderAI() {
    const alvo = state.current, x = iaDe(alvo), busy = state.aiBusy[alvo], err = state.aiErr[alvo];
    let html = '<h2>Leitura da IA</h2>' + (err ? '<p class="err">' + esc(err) + '</p>' : '');
    if (x) {
      const out = x.out || {}, q = Math.max(0, Math.min(5, out.qualidade | 0));
      html += '<div class="ai-out"><p><span class="stars">' + '★'.repeat(q) + '☆'.repeat(5 - q) + '</span> · confirma setup: <b>' + esc(out.confirma_setup) + '</b></p>' +
        '<p>' + esc(out.resumo) + '</p><h3>O que esperar</h3><p>' + esc(out.o_que_esperar) + '</p>' +
        (Array.isArray(out.riscos) && out.riscos.length ? '<h3>Riscos</h3><ul class="tight">' + out.riscos.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '') + iaQuando(x) + '</div>';
    }
    html += busy ? '<p class="muted">' + esc(busy) + '</p>' : '<button id="btn-ai" class="primary">' + (x ? 'Analisar de novo' : 'Analisar com IA') + '</button>';
    $('c-ai').innerHTML = html;
  }

  function rowsNow() { return ((state.scan && state.scan.assets) || []).slice().sort((x, y) => y.score - x.score); }

  function setStatus(t) { $('scan-status').textContent = t; }

  function statusLine() {
    const s = state.scan;
    if (!s) { if (state.note) setStatus(state.note); return; }
    // varredura de um ativo só (botão Atualizar <ATIVO>) não conta como varredura de todos
    const tc = s.tCompleta || s.t, so = /^ativo:/.test(s.modo || '') ? s.modo.slice(6) : null;
    const ago = Math.round((Date.now() / 1000 - tc) / 60);
    const agoTxt = ago < 1 ? 'agora' : ago < 120 ? 'há ' + ago + ' min' : 'há ' + Math.round(ago / 60) + ' h';
    const n = Object.keys(s.errors || {}).length;
    const unicos = (s.assets || []).filter((a) => a.scanT && a.scanT > tc).map((a) => a.name + ' às ' + when(a.scanT).slice(-5));
    setStatus((state.note ? state.note + ' — ' : '') + 'Última varredura de todos: ' + when(tc) + ' (' + agoTxt + ')' +
      (unicos.length ? ' · só ' + unicos.join(', ') + ' depois disso' : so ? ' · ' + so + ' atualizado às ' + when(s.t).slice(-5) : '') +
      (n ? ' · ' + n + ' com erro' : ''));
    $('setup-hint').classList.add('hidden');
  }

  // ---------------- painel ----------------
  function renderList() {
    const s = state.scan, errs = (s && s.errors) || {};
    const rows = rowsNow();
    $('list').innerHTML = rows.map((r) => {
      const b = r.best, e = errs[r.name];
      const setup = b ? esc(b.name) + ' — <b class="' + (b.dir === 'compra' ? 'up' : 'down') + '">' + b.dir + '</b><small>' +
        (b.status === 'POSSÍVEL ENTRADA' ? '<b class="possible">POSSÍVEL ENTRADA</b> (não validada). <b>Falta:</b> ' + b.missing.map(esc).join(' · ') + ' · <b>preço atual ' + fmt(r.price, r.digits) + '</b>'
          : b.status !== 'ENTRADA' && b.missing && b.missing.length ? '<b class="no-entry">NÃO ENTRAR.</b> <b>Falta:</b> ' + b.missing.map(esc).join(' · ') + ' · <b>preço atual ' + fmt(r.price, r.digits) + '</b>'
          : b.triggered ? 'Gatilho confirmado' : 'Área a ' + fmt(b.distAtr, 1) + ' ATR(H1)') + '</small>' : '<span class="muted">Nenhum setup</span>';
      return '<div class="row" data-asset="' + esc(r.name) + '">' +
        '<div class="c-name"><div class="name">' + esc(r.name) + '</div><div class="price">' + fmt(r.price, r.digits) + (r.proxy ? ' <small title="' + esc(proxyInfo(r.name)) + '">' + (fatorDe(r.name) ? 'estimado' : esc(r.td)) + '</small>' : '') + '</div></div>' +
        '<div class="c-arrows arrows">' + ['D1', 'H4', 'H1', 'M15'].map((k) => arrow(r.bias[k])).join('') + '</div>' +
        '<div class="c-setup setup-txt">' + setup + picoLinha(r.pico, r.digits) + scalpLinha(r.scalp, r.digits) + zonaLinha(r.zona, r.digits) + (r.news ? '<small class="' + (r.news.block ? 'err' : 'warn-txt') + '">📰 ' + (r.news.block ? 'Notícia forte agora (sem ENTRADA): ' : 'Próxima notícia forte: ') + esc(r.news.texto) + '</small>' : '') +
          (e ? '<small class="err">' + esc(e) + '</small>' : '') + '</div>' +
        '<div class="c-score score">' + r.score + '<span class="bar"><i style="width:' + r.score + '%"></i></span></div>' +
        '<div class="c-status">' + badge(r.status) + scalpBadge(r.scalp) + '</div>' +
        '<div class="c-time time">' + MA.chart.fmtTime(r.updated + MA.data.TF_SEC.M15) + (r.stale || r.velho ? ' <span class="err">(antigo)</span>' : '') + '</div></div>';
    }).join('');
    renderScalpBox(rows);
  }
  /* Quadro do topo: todos os ativos com SCALPING (ENTRAR, na zona, de olho), o mais urgente primeiro. */
  function renderScalpBox(rows) {
    const ord = { ENTRAR: 0, ZONA: 1, OLHO: 2 }, l = rows.filter((r) => r.scalp && r.scalp.status).sort((a, b) => ord[a.scalp.status] - ord[b.scalp.status] || (a.scalp.faltaATR || 0) - (b.scalp.faltaATR || 0));
    const box = $('scalp-box');
    box.classList.remove('hidden');
    box.innerHTML = '<h3>SCALPING agora <small class="muted">(M5, não validado)</small></h3>' + (l.length
      ? l.map((r) => '<div class="scalp-item s-' + r.scalp.status + '" data-asset="' + esc(r.name) + '"><b>' + esc(r.name) + '</b> <span class="muted">' + fmt(r.price, r.digits) + '</span>' + scalpBadge(r.scalp) + scalpLinha(r.scalp, r.digits) + '</div>').join('')
      : '<p class="muted">Nenhum agora.</p>');
  }

  const fatorDe = (name) => (state.scan && state.scan.fator && state.scan.fator[name]) || null;
  /* Explica o preço do NAS100/US30: vem do ETF convertido para a escala do índice. */
  function proxyInfo(name) {
    const a = assetBy(name), f = fatorDe(name);
    if (!f) return 'Preço do ' + a.proxy + ', não do índice.';
    return 'Índice estimado: ' + a.td + ' × ' + f.k.toFixed(2) + (f.fech ? ' (proporção do fechamento de ' + f.fech.split('-').reverse().slice(0, 2).join('/') + ')' : '') +
      '. Pode diferir alguns pontos da corretora. Fora do pregão americano (por volta de 11:30–18:00 de Brasília) o ' + a.td + ' não negocia e o preço fica parado.';
  }

  /* Calendário econômico das próximas 24 h (alto e médio impacto) das moedas dos ativos acompanhados. */
  function renderNews() {
    const cal = state.scan && state.scan.calendario, box = $('news-box');
    if (!cal || !MA.news) { box.innerHTML = '<h2>Notícias (calendário econômico)</h2><p class="muted">Calendário ainda não carregado: aparece depois da próxima varredura.</p>'; return; }
    const now = Date.now() / 1000, A = MA.news.ANTES, D = MA.news.DEPOIS;
    const ativos = settings.assets.filter((a) => a.enabled);
    const ev = cal.eventos.filter((e) => e[0] > now - D && e[0] <= now + 86400)
      .map((e) => ({ e, afeta: ativos.filter((a) => MA.news.currencies(a).includes(e[1])).map((a) => a.name) }))
      .filter((x) => x.afeta.length);
    const vx = state.scan.vix;
    box.innerHTML = '<h2>Notícias das próximas 24 h</h2>' +
      (vx ? '<p class="' + (vx.riskOff ? 'down' : 'muted') + '"><b>VIX ' + vx.valor.toFixed(1) + '</b> (média de 20 dias ' + vx.media.toFixed(1) + '): ' +
        (vx.riskOff ? 'mercado com medo, sem COMPRA em cruzes de JPY, AUDUSD, NAS100 e US30.' : 'normal.') + '</p>' : '') +
      (state.scan.dxy ? '<p class="muted"><b>Dólar (DXY) ' + state.scan.dxy.valor.toFixed(2) + '</b> (média de 20 dias ' + state.scan.dxy.media.toFixed(2) + '): ' +
        (state.scan.dxy.valor > state.scan.dxy.media ? 'em alta, sem ENTRADA que venda dólar.' : 'em baixa, sem ENTRADA que compre dólar.') + '</p>' : '') +
      forcaHtml() + (ev.length
      ? '<div class="hist-wrap"><table><tr><th>Horário</th><th>Moeda</th><th>Impacto</th><th>Evento</th><th>Ativos</th></tr>' + ev.map(({ e, afeta }) => {
        const trava = e[2] === 'H' && e[0] >= now - D && e[0] <= now + A;
        return '<tr' + (trava ? ' class="news-now"' : '') + '><td>' + esc(MA.news.fmtBR(e[0], now)) + '</td><td><b>' + esc(e[1]) + '</b></td><td class="' + (e[2] === 'H' ? 'down' : 'warn-txt') + '">' +
          (e[2] === 'H' ? 'alto' : 'médio') + '</td><td>' + esc(e[3]) + (trava ? ' <b class="down">· travando ENTRADA</b>' : '') + '</td><td><small>' + esc(afeta.join(', ')) + '</small></td></tr>';
      }).join('') + '</table></div>'
      : '<p class="muted">Nenhuma notícia de impacto alto ou médio nas próximas 24 h para as moedas acompanhadas.</p>');
  }

  /* Ranking da força das moedas (24 h) da última varredura. */
  function forcaHtml() {
    const all = state.scan.forca || {}, nomes = Object.keys(all);
    if (!nomes.length) return '';
    const f = all[nomes[nomes.length - 1]], lista = Object.entries(f).sort((a, b) => b[1] - a[1]);
    const max = Math.max(...lista.map((x) => Math.abs(x[1]))) || 1;
    return '<h3>Força das moedas (24 h)</h3><div class="forca">' + lista.map(([m, v]) =>
      '<span class="fz-row"><b>' + m + '</b><i class="fz-bar"><i class="' + (v >= 0 ? 'fz-up' : 'fz-down') + '" style="width:' + Math.round(50 * Math.abs(v) / max) + '%;' + (v >= 0 ? 'left:50%' : 'right:50%') + '"></i></i><small>' +
      (v >= 0 ? '+' : '−') + Math.abs(100 * v).toFixed(2).replace('.', ',') + '%</small></span>').join('') +
      '</div>';
  }

  /* Onde o preço está hoje em relação ao sinal, em R (1R = distância entrada→SL). Só para sinais das últimas 24 h. */
  function agoraR(x) {
    const a = state.scan && (state.scan.assets || []).find((y) => y.name === x.asset);
    if (!a || a.price == null || !x.sl || x.entry === x.sl || state.scan.t - x.t > 86400) return '';
    const v = (x.dir === 'compra' ? 1 : -1) * (a.price - x.entry) / Math.abs(x.entry - x.sl);
    return '<span class="' + (v >= 0 ? 'up' : 'down') + '" title="preço da última varredura: ' + fmt(a.price, x.digits) + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + 'R</span>';
  }

  /* Resultado do sinal (calculado na varredura com as velas M15, como no backtest): alvo, stop, 24 h ou aberto. */
  const rTxt = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + 'R';
  function resTxt(x) {
    const r = x.res;
    if (!r) return agoraR(x);
    if (r.fim === 'alvo') return '<span class="up res" title="bateu o alvo (TP3)">✓ alvo ' + rTxt(r.r) + '</span>';
    if (r.fim === 'stop') return '<span class="down res" title="bateu o stop">✗ stop −1R</span>';
    if (r.fim === 'tempo') return '<span class="' + (r.r >= 0 ? 'up' : 'down') + ' res" title="sem stop nem alvo no tempo máximo: fechado no preço">' + (x.maxVelas || 96) / 4 + ' h ' + rTxt(r.r) + '</span>';
    if (r.fim === '24h') return '<span class="' + (r.r >= 0 ? 'up' : 'down') + ' res" title="sem stop nem alvo em 24 h: fechado no preço">24 h ' + rTxt(r.r) + '</span>';
    return '<span class="' + (r.r >= 0 ? 'up' : 'down') + '" title="ainda aberto: onde o preço está agora">aberto ' + rTxt(r.r) + '</span>';
  }
  /* Placar dos últimos 7 dias: ENTRADAs avisadas (a da madrugada conta só quando avisada às 08:00) e, à parte, as POSSÍVEIS. */
  function placar(h) {
    const conta = (a) => { const f = a.filter((x) => x.res && x.res.fim), g = f.filter((x) => x.res.r > 0).length;
      return { n: a.length, f: f.length, g, p: f.length - g, ab: a.length - f.length, soma: f.reduce((s, x) => s + x.res.r, 0) }; };
    const e = conta(h.filter((x) => !x.possivel && !x.madrugada && !x.pico && !x.scalp)), p = conta(h.filter((x) => x.possivel)), k = conta(h.filter((x) => x.pico)), sc = conta(h.filter((x) => x.scalp));
    const linha = (nome, c, cls) => '<div class="placar-item ' + cls + '"><b>' + nome + '</b><span class="big ' + (c.soma >= 0 ? 'up' : 'down') + '">' + rTxt(c.soma) + '</span><small>' +
      c.n + ' sinais · ' + c.g + ' ganharam · ' + c.p + ' perderam' + (c.ab ? ' · ' + c.ab + ' abertos' : '') + '</small></div>';
    return '<div class="placar">' + linha('ENTRADA (avisadas)', e, '') + linha('PICO (scalping, avisado)', k, '') + linha('SCALPING M5 (avisado)', sc, '') + linha('POSSÍVEL (só no site, sem aviso)', p, 'muted') + '</div>';
  }

  function renderHistory() {
    const h = (state.scan && state.scan.history) || [];
    $('history').innerHTML = '<h2>Sinais dos últimos 7 dias e resultado</h2>' + (h.length ? placar(h) : '') + (h.length
      ? '<div class="hist-wrap"><table><tr><th>Quando</th><th>Ativo</th><th>Direção</th><th>Setup</th><th class="num">Score</th><th>Entrada</th><th>SL</th><th>TP1</th><th>Alvo (TP3)</th><th title="Como o sinal terminou: alvo, stop ou, sem nenhum dos dois em 24 h, o preço de então. Aberto = onde está agora.">Resultado</th></tr>' +
        h.map((x) => '<tr class="hist-row" data-asset="' + esc(x.asset) + '"><td>' + when(x.t) + '</td><td><b>' + esc(x.asset) + '</b>' + (x.madrugada ? ' <small class="muted" title="Saiu antes das 08:00, sem aviso. Às 08:00 só avisa se ainda não tocou o stop nem o TP1.">madrugada</small>' : '') + (x.atrasada ? ' <small class="possible" title="' + esc('Sinal das ' + when(x.sinal).slice(-5) + ' em ' + fmt(x.sinalEntry, x.digits) + '; avisado às 08:00 com o preço de então') + '">das ' + when(x.sinal).slice(-5) + '</small>' : '') + (x.pico ? ' <small class="pico" title="' + esc('Pico contra a tendência: ' + PICO_TXT) + '">pico</small>' : '') + (x.scalp ? ' <small class="pico" title="' + esc('SCALPING M5: ' + SCALP_TXT) + '">scalping</small>' : '') + (x.possivel ? ' <small class="possible" title="' + esc('Não era ENTRADA: ' + (x.motivo || []).join('; ')) + '">possível</small>' : '') + '</td><td class="' + (x.dir === 'compra' ? 'up' : 'down') + '">' + esc(x.dir) +
          '</td><td>' + esc(x.setup) + '</td><td class="num">' + x.score + '</td><td>' + fmt(x.entry, x.digits) + '</td><td class="down">' + fmt(x.sl, x.digits) +
          '</td><td class="up">' + fmt(x.tp1, x.digits) + '</td><td class="up">' + fmt(x.tp3, x.digits) + '</td><td class="num">' + resTxt(x) + '</td></tr>').join('') + '</table></div>' +
        ''
      : '<p class="muted">Nenhum sinal de ENTRADA ainda. Quando aparecer, ele fica guardado aqui e chega no celular.</p>');
  }

  // ---------------- detalhe ----------------
  function show(view) {
    for (const v of ['painel', 'detalhe']) $('v-' + v).classList.toggle('hidden', v !== view);
    if (view !== 'detalhe') MA.chart.destroy();
    window.scrollTo(0, 0);
  }

  /* Refaz a análise com as mesmas velas e o mesmo horário da varredura: resultado idêntico ao salvo. */
  async function fullResult(name) {
    if (state.full[name]) return state.full[name];
    const v = await getJson(rawUrl(state.ref, 'velas/' + encodeURIComponent(name) + '.json'));
    const un = (a) => a.map(([t, o, h, l, c]) => ({ t, o, h, l, c }));
    const now = scanTDe(name); // horário em que este ativo foi analisado (no botão de um ativo só, os outros ficam com o anterior)
    const data = { M15: un(v.M15), H1: un(v.H1), D1: un(v.D1), ...(v.M5 ? { M5: un(v.M5) } : {}) }; // M5: SCALPING (js/scalp.js)
    data.H4 = MA.data.resample(data.H1, MA.data.TF_SEC.H4, MA.data.TF_SEC.H1, now);
    // NAS100/US30: mesma conversão ETF -> índice da varredura (varredura antiga, sem proporção salva, fica no ETF)
    const f = state.scan.fator, conv = f && MA.data.toIndex ? MA.data.toIndex(assetBy(name), data, (f[name] || {}).k) : { asset: assetBy(name), data, k: 1 };
    settings.news = state.scan.calendario && state.scan.calendario.eventos; // mesma trava de notícia da varredura
    settings.vix = state.scan.vix || null; // mesma trava do VIX
    settings.dxy = state.scan.dxy || null; // e do dólar
    settings.forca = (state.scan.forca || {})[name] || null; // e a força das moedas usada pela varredura neste ativo
    const r = MA.setups.analyzeAsset(conv.asset, conv.data, settings, now);
    r.conv = conv.asset; r.k = conv.k;
    state.full[name] = r;
    return r;
  }

  async function openAsset(name, keepView) {
    if (!assetBy(name)) return;
    state.current = name; scanButtons();
    if (!keepView) { state.userPlan = null; show('detalhe'); }
    // nova entrada no histórico: o voltar do celular/navegador volta para o painel em vez de sair do site
    if (location.hash !== '#' + name) history.pushState({ ativo: name }, '', '#' + name);
    $('d-title').textContent = name;
    if (!state.scan) { $('d-status').innerHTML = '<span class="muted">Carregando…</span>'; return; }
    if (!state.full[name]) $('d-status').innerHTML = '<span class="muted">Carregando…</span>';
    try { await fullResult(name); delete state.errors[name]; } catch (e) { state.errors[name] = 'Sem velas salvas para ' + name + ' (' + e.message + ')'; }
    if (state.current === name) renderDetail();
  }

  /* Botão "← Painel": se o detalhe foi aberto pelo site, volta no histórico (o mesmo que o voltar do celular); senão só troca a tela. */
  function back() {
    if (history.state && history.state.ativo) { history.back(); return; }
    painel();
  }
  function painel() {
    state.current = null;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    show('painel'); renderList();
  }

  function newsHtml(r) {
    if (!r.news) return '<h3>Notícias</h3><p class="muted">Calendário econômico indisponível nesta varredura.</p>';
    const p = r.news.proximas;
    return '<h3>Notícias ' + esc(r.news.moedas.join('/')) + ' (próximas 24 h, Brasília)</h3>' + (p.length
      ? '<ul class="tight">' + p.map((e) => '<li class="' + (e.impacto === 'alto' ? 'down' : '') + '">' + esc(e.hora + ' · ' + e.moeda + ' · ' + e.titulo + ' (impacto ' + e.impacto + ')') + '</li>').join('') + '</ul>'
      : '<p class="muted">Nenhuma notícia de impacto alto ou médio.</p>');
  }

  /* ZONA H1 (js/zonah1.js): preço chegando num topo/fundo do H1. Só "fique de olho" (lab25: ~0 antes do spread). */
  const ZONA_TXT = 'não diz comprar nem vender: no histórico, operar a virada nesses níveis deu ~0 antes do spread (lab25)';
  function zonaLinha(z, digits) {
    if (!z || !z.status) return '';
    return '<small class="pico-perto" title="' + esc(ZONA_TXT) + '">📍 <b>ZONA H1</b>: ' + (z.status === 'NA ZONA' ? 'chegou no ' : 'perto do ') + z.lado + ' do H1 <b>' + fmt(z.nivel, digits) + '</b>' + (z.status === 'PERTO' ? ' (falta ' + fmt(z.falta, digits) + ')' : '') + '</small>';
  }
  function zonaHtml(z, d) {
    if (!z || !z.status) return '';
    return '<div class="pico-box"><h3>📍 ZONA H1 — ' + esc(z.lado) + ' <span class="muted">' + (z.status === 'NA ZONA' ? 'chegou' : 'perto') + '</span></h3><p>' + esc(z.texto[0].toUpperCase() + z.texto.slice(1)) + '.</p><p class="muted">' + ZONA_TXT + '.</p></div>';
  }

  /* SCALPING (js/scalp.js): tendência de venda -> se subir até o topo anterior, esperar a leve reversão e vender. NÃO validado. */
  const SCALP_TXT = 'não validado: no histórico perdeu ~0,2R por operação com o spread (lab22)';
  function scalpBadge(sc) {
    if (!sc || !sc.status) return '';
    const t = { ENTRAR: 'Entrar agora: a vela M5 virou no nível', ZONA: 'Chegou na zona: esperando a leve reversão', OLHO: 'Fique de olho: zona à frente' }[sc.status];
    return ' <span class="badge b-SCALP s-' + sc.status + '" title="' + esc(t + ' (' + SCALP_TXT + ')') + '">SCALPING' + (sc.status === 'OLHO' ? ' 👀' : sc.status === 'ZONA' ? ' ⏳' : '') + '</span>';
  }
  function scalpLinha(sc, digits) {
    if (!sc || !sc.status) return '';
    const cls = sc.dir === 'compra' ? 'up' : 'down', D = sc.dir.toUpperCase(), sobe = sc.dir === 'venda' ? 'subir' : 'cair';
    if (sc.status === 'ENTRAR') return '<small class="pico"><b>SCALPING: ' + (sc.dir === 'venda' ? 'VENDER' : 'COMPRAR') + ' agora</b> @ ' + fmt(sc.entry, digits) + ' · SL ' + fmt(sc.sl, digits) + ' · alvo ' + fmt(sc.tp, digits) + ' (' + sc.alvoR + 'R, até ' + sc.maxMin + ' min)</small>';
    if (sc.status === 'ZONA') return '<small class="pico-perto">⏳ <b>SCALPING <span class="' + cls + '">' + D + '</span></b>: chegou no ' + (sc.dir === 'venda' ? 'topo' : 'fundo') + ' do M5 ' + fmt(sc.nivel, digits) + '. ' + (sc.dir === 'venda' ? 'Vender' : 'Comprar') + ' se uma vela M5 fechar ' + (sc.dir === 'venda' ? 'abaixo' : 'acima') + ' de <b>' + fmt(sc.gatilho, digits) + '</b></small>';
    return '<small class="pico-perto">👀 <b>SCALPING <span class="' + cls + '">' + D + '</span></b> (tendência de ' + esc(sc.tendencia) + ' no H1): se ' + sobe + ' até <b>' + fmt(sc.nivel, digits) + '</b> (topo/fundo do M5, falta ' + fmt(sc.falta, digits) + '), esperar a vela M5 virar e ' + (sc.dir === 'venda' ? 'vender' : 'comprar') + (sc.nivelH1 != null ? ' · zona maior no H1: ' + fmt(sc.nivelH1, digits) : '') + '</small>';
  }
  function scalpHtml(sc, d) {
    if (!sc || !sc.status) return '';
    const st = { ENTRAR: '<span class="badge b-SCALP s-ENTRAR">' + (sc.dir === 'venda' ? 'VENDER' : 'COMPRAR') + '</span>', ZONA: '<span class="muted">na zona, esperando a reversão</span>', OLHO: '<span class="muted">de olho</span>' }[sc.status];
    return '<div class="pico-box"><h3>SCALPING — <span class="' + (sc.dir === 'compra' ? 'up' : 'down') + '">' + sc.dir + '</span> ' + st + '</h3>' +
      '<p>' + esc(sc.texto[0].toUpperCase() + sc.texto.slice(1)) + '.</p>' +
      (sc.status === 'ENTRAR'
        ? '<table><tr><td>Entrada</td><td>' + fmt(sc.entry, d) + '</td></tr><tr><td class="down">SL</td><td>' + fmt(sc.sl, d) + '</td></tr><tr><td class="up">Alvo (' + sc.alvoR + 'R)</td><td>' + fmt(sc.tp, d) + '</td></tr></table><p class="muted">Sair em até ' + sc.maxMin + ' min se não bater stop nem alvo.</p>'
        : sc.status === 'ZONA'
          ? '<p class="muted">Ponta: ' + fmt(sc.ponta, d) + ' · alvo 1R · até 1 h.</p>'
          : '<p class="muted">Nível do M5: ' + fmt(sc.nivel, d) + ' · falta ' + fmt(sc.falta, d) + ' (' + fmt(sc.faltaATR, 2) + ' ATR do M5)' + (sc.nivelH1 != null ? ' · zona maior no H1: ' + fmt(sc.nivelH1, d) : '') + '</p>') +
      '<p class="muted">' + SCALP_TXT + '.</p></div>';
  }

  /* Setup PICO (js/pico.js): pico contra a tendência até o topo/fundo anterior, scalping, NÃO validado (lab18). */
  const PICO_TXT = 'scalping, não validado: no histórico perdeu ~0,1R por operação (lab18)';
  function picoLinha(pk, digits) {
    if (!pk || !pk.status) return '';
    const cls = pk.dir === 'compra' ? 'up' : 'down';
    return pk.status === 'PICO'
      ? '<small class="pico"><b>PICO ' + pk.dir.toUpperCase() + '</b> @ ' + fmt(pk.entry, digits) + ' · SL ' + fmt(pk.sl, digits) + ' · alvo ' + fmt(pk.tp, digits) + ' (' + pk.alvoR + 'R, até ' + pk.maxHoras + ' h)</small>'
      : '<small class="pico-perto">⏳ perto do PICO (<b class="' + cls + '">' + pk.dir + '</b> a favor da ' + esc(pk.tendencia) + '): falta ' + (pk.falta || []).map(esc).join(' · ') + ' · varrido a cada 5 min</small>';
  }
  function picoHtml(pk, d) {
    if (!pk || !pk.status) return '';
    return '<div class="pico-box"><h3>Pico contra a tendência — <span class="' + (pk.dir === 'compra' ? 'up' : 'down') + '">' + pk.dir + '</span> ' +
      (pk.status === 'PICO' ? '<span class="badge pico-badge">PICO</span>' : '<span class="muted">perto</span>') + '</h3>' +
      '<p>' + esc(pk.texto[0].toUpperCase() + pk.texto.slice(1)) + '.</p>' +
      (pk.status === 'PICO'
        ? '<table><tr><td>Entrada</td><td>' + fmt(pk.entry, d) + '</td></tr><tr><td class="down">SL</td><td>' + fmt(pk.sl, d) + '</td></tr><tr><td class="up">Alvo (' + pk.alvoR + 'R)</td><td>' + fmt(pk.tp, d) + '</td></tr></table><p class="muted">Sair em até ' + pk.maxHoras + ' h se não bater stop nem alvo.</p>'
        : '<p><b>Falta:</b></p><ul class="tight">' + (pk.falta || []).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul><p class="muted">Nível: ' + fmt(pk.nivel, d) + ' · ponta do movimento: ' + fmt(pk.ponta, d) + '. Enquanto estiver perto, a nuvem varre este ativo a cada 5 min.</p>') +
      '<p class="muted">' + PICO_TXT + '.</p></div>';
  }

  function renderDetail() {
    const name = state.current, r = state.full[name], asset = (r && r.conv) || assetBy(name), un = asset.proxy ? 'pontos' : 'pips';
    if (!r) {
      $('d-status').innerHTML = '<span class="err">' + esc(state.errors[name] || 'Sem dados') + '</span>';
      MA.chart.destroy();
      ['c-setup', 'c-ai', 'c-trend', 'c-calc'].forEach((id) => { $(id).innerHTML = ''; });
      return;
    }
    const d = r.digits, b = r.best;
    $('d-status').innerHTML = badge(r.status) + ' <span class="muted">score ' + r.score + ' · ' + fmt(r.price, d) + ' · ' + esc(r.session.label) + ' · analisado ' + when(scanTDe(name)) + '</span>';
    document.querySelectorAll('#tf-tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tf === state.tf));
    const plan = state.userPlan ? state.userPlan.plan : b && b.status !== 'SEM SETUP' ? b.plan : null;
    MA.chart.render(r, state.tf, plan, { zones: $('opt-zones').checked, levels: $('opt-levels').checked, ema: $('opt-ema').checked });

    if (b) {
      const p = b.plan, pips = (x) => fmt(Math.abs(x - p.entry) / asset.pip, 1);
      $('c-setup').innerHTML = picoHtml(r.pico, d) + scalpHtml(r.scalp, d) + zonaHtml(r.zona, d) + '<h2>' + esc(b.name) + ' — <span class="' + (b.dir === 'compra' ? 'up' : 'down') + '">' + b.dir + '</span> ' + badge(b.status) + '</h2>' +
        '<p class="muted">' + (b.triggered ? 'Gatilho confirmado.' : 'Sem gatilho: não é sinal.') + '</p>' +
        (b.missing.length ? '<div class="missing">' + (b.status === 'POSSÍVEL ENTRADA'
          ? '<b class="possible">POSSÍVEL ENTRADA</b> · preço atual ' + fmt(r.price, d) + '<br><small>Gatilho com D1 e H4 a favor, mas ' + POSSIVEL_TXT + '. A decisão é sua.</small><br><b>Por que não é ENTRADA:</b>'
          : '<b class="no-entry">NÃO ENTRAR AINDA</b> · preço atual ' + fmt(r.price, d) + '<br><b>Falta para ENTRADA:</b>') + '<ul class="tight">' + b.missing.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
          (b.triggered ? '' : '<small>O score ' + b.score + ' supõe a entrada em ' + fmt(p.entry, d) + ', não no preço atual.</small>') + '</div>' : '') +
        '<table><tr><th></th><th>Preço</th><th class="num">' + un + '</th><th class="num">R:R</th></tr>' +
        '<tr><td>Entrada</td><td>' + fmt(p.entry, d) + '</td><td></td><td></td></tr>' +
        '<tr><td class="down">SL</td><td>' + fmt(p.sl, d) + '</td><td class="num">' + pips(p.sl) + '</td><td class="num">−1</td></tr>' +
        '<tr><td class="up">TP1</td><td>' + fmt(p.tp1, d) + '</td><td class="num">' + pips(p.tp1) + '</td><td class="num">1.0</td></tr>' +
        '<tr><td class="up">TP2</td><td>' + fmt(p.tp2, d) + '</td><td class="num">' + pips(p.tp2) + '</td><td class="num">' + fmt(p.rr.tp2, 2) + '</td></tr>' +
        '<tr><td class="up">TP3 ★</td><td>' + fmt(p.tp3, d) + '</td><td class="num">' + pips(p.tp3) + '</td><td class="num">' + fmt(p.rr.tp3, 2) + '</td></tr></table>' +
        '<p class="muted">★ Saída: alvo TP3 (5R) ou 24 h.</p>' +
        (asset.proxy
          ? '<p class="muted"><b>Lote:</b> não calculado (depende do contrato da corretora). ' + esc(proxyInfo(name)) + '</p>'
          : '<p><b>Lote:</b> ' + fmt(b.size.lots, 2) + ' (risco US$ ' + fmt(b.size.riskUsd, 0) + ' = ' + settings.riskPct + '% de US$ ' + settings.accountSize + ')</p>') +
        '<h3>Score ' + b.score + '/100</h3><div class="kv">' + Object.entries(b.breakdown).map(([k, v]) => '<span>' + (LABELS[k] || k) + '</span><span>' + v + ' / ' + MAXP[k] + '</span>').join('') + '</div>' +
        '<h3>Confirmações</h3><ul class="tight">' + b.confirmations.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        (b.warnings.length ? '<h3>Atenção</h3><ul class="tight">' + b.warnings.map((x) => '<li class="down">' + esc(x) + '</li>').join('') + '</ul>' : '') +
        newsHtml(r) +
        (r.candidates.length > 1 ? '<h3>Outros setups</h3><ul class="tight">' + r.candidates.slice(1).map((c) => '<li>' + esc(c.name) + ' — ' + c.dir + ' · score ' + c.score + ' · ' + c.status + '</li>').join('') + '</ul>' : '');
    } else {
      $('c-setup').innerHTML = picoHtml(r.pico, d) + scalpHtml(r.scalp, d) + zonaHtml(r.zona, d) + '<h2>Sem setup</h2><p class="muted">Nenhuma área de pullback ou rompimento relevante perto do preço. Use a calculadora abaixo se tiver uma entrada própria.</p>';
    }

    $('c-trend').innerHTML = '<h2>Tendência e níveis</h2><table><tr><th>TF</th><th>Viés</th><th>Estrutura</th><th class="num">ADX</th><th class="num">RSI</th></tr>' +
      ['D1', 'H4', 'H1', 'M15'].map((k) => '<tr><td>' + k + '</td><td>' + arrow(r.bias[k].dir) + ' ' + r.bias[k].dir + '</td><td>' + r.bias[k].structure + '</td><td class="num">' + fmt(r.bias[k].adx, 0) +
        '</td><td class="num">' + fmt(MA.an.lastValid(r.tf[k].ind.rsi), 0) + '</td></tr>').join('') + '</table>' +
      '<h3>Máx/mín</h3><div class="kv"><span>Dia anterior</span><span>' + fmt(r.period.pdh, d) + ' / ' + fmt(r.period.pdl, d) + '</span>' +
      '<span>Semana anterior</span><span>' + fmt(r.period.pwh, d) + ' / ' + fmt(r.period.pwl, d) + '</span>' +
      '<span>ATR H1 / M15</span><span>' + fmt(r.atr.H1, d) + ' / ' + fmt(r.atr.M15, d) + '</span>' +
      '<span>Divergência RSI</span><span>H1: ' + (r.divergence.H1 || '—') + ' · H4: ' + (r.divergence.H4 || '—') + '</span></div>' +
      '<h3>Zonas H1</h3><ul class="tight">' + (r.tf.H1.zones.length ? r.tf.H1.zones.map((z) => '<li class="' + (z.type === 'demanda' ? 'up' : 'down') + '">' + z.type + ' ' + fmt(z.low, d) + ' – ' + fmt(z.high, d) + ' <span class="muted">(' + z.tests + ' teste(s))</span></li>').join('') : '<li class="muted">nenhuma ativa</li>') + '</ul>';

    renderAI();
    renderCalc();
  }

  function renderCalc() {
    const r = state.full[state.current], up = state.userPlan, d = r.digits, asset = r.conv || assetBy(state.current);
    let html = '<h2>SL/TP para minha entrada</h2><div class="calc-form">' +
      '<label>Direção<select id="calc-dir"><option value="compra">Compra</option><option value="venda">Venda</option></select></label>' +
      '<label>Entrada<input id="calc-entry" type="number" step="any" value="' + fmt(up ? up.plan.entry : r.price, d) + '"></label>' +
      '<button id="btn-calc" class="primary">Calcular</button></div>';
    if (up) {
      const p = up.plan;
      html += '<table style="margin-top:10px"><tr><td class="down">SL</td><td>' + fmt(p.sl, d) + '</td><td class="up">TP1</td><td>' + fmt(p.tp1, d) + '</td></tr>' +
        '<tr><td class="up">TP2</td><td>' + fmt(p.tp2, d) + ' (' + fmt(p.rr.tp2, 2) + 'R)</td><td class="up">TP3</td><td>' + fmt(p.tp3, d) + ' (' + fmt(p.rr.tp3, 2) + 'R)</td></tr></table>' +
        '<p><b>Lote:</b> ' + (asset.proxy ? '—' : fmt(up.size.lots, 2)) + ' · SL ' + fmt(up.size.pips, 1) + (asset.proxy ? ' pontos' : ' pips') + ' · invalidação: ' + (up.invalidation != null ? 'swing H1 em ' + fmt(up.invalidation, d) : 'nenhum swing — SL mínimo') + '</p>' +
        (p.notes.length ? '<ul class="tight">' + p.notes.map((x) => '<li class="muted">' + esc(x) + '</li>').join('') + '</ul>' : '') +
        '<button id="btn-calc-clear">Voltar ao plano do setup</button>';
    }
    $('c-calc').innerHTML = html;
    if (up) $('calc-dir').value = up.plan.dir;
  }

  // ---------------- eventos ----------------
  function bind() {
    $('btn-reload').addEventListener('click', load);
    $('btn-scan').addEventListener('click', scanNow);
    $('btn-scan-one').addEventListener('click', scanOne);
    $('btn-rank').addEventListener('click', () => { state.showRank = true; pedirIA('rank'); });
    $('c-ai').addEventListener('click', (e) => { if (e.target.id === 'btn-ai') pedirIA(state.current); });
    $('list').addEventListener('click', (e) => { const row = e.target.closest('.row'); if (row) openAsset(row.dataset.asset); });
    $('scalp-box').addEventListener('click', (e) => { const it = e.target.closest('.scalp-item'); if (it) openAsset(it.dataset.asset); });
    $('history').addEventListener('click', (e) => { const row = e.target.closest('.hist-row'); if (row) openAsset(row.dataset.asset); });
    $('btn-back').addEventListener('click', back);
    $('tf-tabs').addEventListener('click', (e) => { const tf = e.target.dataset && e.target.dataset.tf; if (tf && state.full[state.current]) { state.tf = tf; renderDetail(); } });
    ['opt-zones', 'opt-levels', 'opt-ema'].forEach((id) => $(id).addEventListener('change', () => { if (state.full[state.current]) renderDetail(); }));
    $('c-calc').addEventListener('click', (e) => {
      if (e.target.id === 'btn-calc') {
        const entry = parseFloat($('calc-entry').value);
        if (!Number.isFinite(entry)) return;
        const r = state.full[state.current];
        state.userPlan = MA.setups.planForEntry(r, r.conv || assetBy(state.current), settings, $('calc-dir').value, entry);
        renderDetail();
      } else if (e.target.id === 'btn-calc-clear') { state.userPlan = null; renderDetail(); }
    });
    // celular: ao voltar para a aba, busca a varredura mais nova
    // celular: ao voltar para a aba (ou a notificação reabrir a aba antiga) busca de novo; não confia na página guardada
    let ultimaVez = Date.now();
    const busca = () => { if (Date.now() - ultimaVez > 30000) { ultimaVez = Date.now(); load(true); } };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) busca(); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) { ultimaVez = 0; busca(); } });
    window.addEventListener('focus', busca);
    // voltar/avançar do navegador ou do celular: o endereço manda (#ATIVO = detalhe, sem # = painel)
    const segueEndereco = () => { const a = decodeURIComponent(location.hash.slice(1)); if (assetBy(a)) { if (a !== state.current) openAsset(a); } else if (state.current) painel(); };
    window.addEventListener('popstate', segueEndereco);
    window.addEventListener('hashchange', segueEndereco);
    setInterval(() => { if (!document.hidden) load(); }, RELOAD_MS);
    setInterval(statusLine, 60000);
  }

  async function init() {
    forgetOldStorage();
    bind();
    if (!window.LightweightCharts) setStatus('Biblioteca de gráficos não carregou (sem internet?).');
    const target = decodeURIComponent(location.hash.slice(1));
    if (assetBy(target)) {
      // veio direto num ativo (link da notificação): põe o painel embaixo no histórico, para o voltar cair nele
      history.replaceState(null, '', location.pathname + location.search);
      history.pushState({ ativo: target }, '', '#' + target);
      state.current = target; show('detalhe'); $('d-title').textContent = target;
    }
    await load();
    if (state.current) await openAsset(state.current, true);
    // veio de uma notificação (?s=horário da varredura): se o GitHub ainda serve a anterior, insiste até a nova chegar
    const s = +new URLSearchParams(location.search).get('s');
    if (s && state.scan && state.scan.t < s) {
      state.note = 'Buscando a varredura das ' + when(s).slice(-5) + ' (a do alerta)…'; statusLine();
      for (let i = 0; i < 24 && state.scan.t < s; i++) { await new Promise((r) => setTimeout(r, 10000)); await load(true); }
      state.note = state.scan.t < s ? 'A varredura do alerta ainda não chegou; toque em Atualizar daqui a pouco.' : ''; statusLine();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(globalThis.MA = globalThis.MA || {});
