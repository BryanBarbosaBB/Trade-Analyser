/* Setups, score e classificação. Tudo determinístico: mesmas velas -> mesmo resultado.
   Setups do MVP: (1) Pullback na tendência  (2) Rompimento com reteste.
   Score 0-100: alinhamento 30 | zona/nível 20 | momento 15 | R:R 15 | volatilidade 10 | sessão 10. */
(function (MA) {
  'use strict';
  const { lastValid } = MA.an;
  const last = (a) => a[a.length - 1];
  const sgn = (dir) => (dir === 'compra' ? 1 : -1);
  const opposite = (b) => (b === 'alta' ? 'baixa' : 'alta');
  const want = (dir) => (dir === 'compra' ? 'alta' : 'baixa');

  /* Travas da pesquisa de 01/12/2026 (scripts/lab7.js, histórico MT5 3,5 anos, melhoraram treino E teste):
     - fixing de Londres (16:00 em Londres; Krohn, Mueller & Whelan, J. Finance 2024): pares com USD e ouro sem ENTRADA
       das 15:30 às 16:30 de Londres;
     - VIX (Brunnermeier, Nagel & Pedersen 2008): VIX do último fechamento > 1,10 × média de 20 dias = aversão a risco →
       sem COMPRA em cruzes de JPY (exceto USDJPY), AUDUSD e índices. */
  const minLondres = (t) => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t * 1000));
    const g = (k) => +p.find((x) => x.type === k).value;
    return (g('hour') % 24) * 60 + g('minute');
  };
  const horaBR = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  function fixingBlock(asset, nowSec) {
    if (!nowSec || !/USD/.test(asset.name)) return null;
    const m = minLondres(nowSec);
    if (m < 930 || m >= 990) return null;
    const ini = nowSec - (m - 930) * 60;
    return 'fixing de Londres (16:00 em Londres): sem ENTRADA das ' + horaBR(ini) + ' às ' + horaBR(ini + 3600) + ' (Brasília), o dólar costuma virar nesse horário';
  }
  const RISCO = /^(AUD|CAD|EUR|GBP)JPY$|^AUDUSD$|^NAS100$|^US30$/;
  function vixBlock(asset, dir, vix) {
    if (!vix || !vix.riskOff || dir !== 'compra' || !RISCO.test(asset.name)) return null;
    return 'VIX em alta (' + vix.valor.toFixed(1) + ', média de 20 dias ' + vix.media.toFixed(1) + '): mercado com medo, sem compra em ' + asset.name;
  }

  function alignment(dir, tf) {
    const w = want(dir), b = [tf.D1.bias.dir, tf.H4.bias.dir];
    if (b.includes(opposite(w))) return { pts: 0, text: 'D1/H4 contra a direção' };
    const n = b.filter((x) => x === w).length;
    if (n === 2) return { pts: 30, text: 'D1 e H4 alinhados (' + w + ')' };
    if (n === 1) return { pts: 18, text: 'Um de D1/H4 em ' + w + ', outro neutro' };
    return { pts: 8, text: 'D1 e H4 neutros' };
  }

  function rsiTrigger(dir, rsi) {
    const n = rsi.length, now = rsi[n - 1], prev = rsi[n - 2];
    const win = rsi.slice(-9, -1);
    if (dir === 'compra') return Math.min(...win) < 30 && now > 30 && now > prev;
    return Math.max(...win) > 70 && now < 70 && now < prev;
  }

  /* Texto do que falta no gatilho do RSI, conforme o ponto em que ele está (mesma regra de rsiTrigger). */
  function rsiFalta(dir, rsi) {
    const n = rsi.length, now = rsi[n - 1], win = rsi.slice(-9, -1), x = ' (está em ' + now.toFixed(1) + ')';
    if (dir === 'compra') {
      if (!(Math.min(...win) < 30)) return 'RSI M15 cair abaixo de 30 e depois voltar a subir' + x;
      return now <= 30 ? 'RSI M15 voltar acima de 30' + x : 'RSI M15 voltar a subir: já saiu da sobrevenda, mas caiu na última vela' + x;
    }
    if (!(Math.max(...win) > 70)) return 'RSI M15 passar de 70 e depois voltar a cair' + x;
    return now >= 70 ? 'RSI M15 voltar abaixo de 70' + x : 'RSI M15 voltar a cair: já saiu da sobrecompra, mas subiu na última vela' + x;
  }

  function momentum(dir, m15, triggerOk) {
    const s = sgn(dir), h = m15.ind.macdHist, n = h.length;
    let pts = triggerOk ? 8 : 0;
    const txt = [];
    if (triggerOk) txt.push('RSI M15 saindo de ' + (dir === 'compra' ? 'sobrevenda' : 'sobrecompra'));
    if (s * h[n - 1] > 0 && s * (h[n - 1] - h[n - 2]) > 0) { pts += 7; txt.push('MACD M15 a favor e acelerando'); }
    else if (s * (h[n - 1] - h[n - 2]) > 0) { pts += 4; txt.push('Histograma MACD M15 virando a favor'); }
    return { pts, txt };
  }

  function rrPts(rr) { return rr >= 3 ? 15 : rr >= 2 ? 11 : rr >= 1.5 ? 7 : rr >= 1 ? 3 : 0; }

  function volatility(h1) {
    const a = h1.ind.atr.filter((x) => !Number.isNaN(x)).slice(-100).sort((x, y) => x - y);
    const med = a[Math.floor(a.length / 2)], ratio = h1.atr / med;
    if (ratio >= 0.7 && ratio <= 1.8) return { pts: 10, ratio, text: 'Volatilidade normal (ATR H1 ' + ratio.toFixed(2) + '× a mediana)' };
    if (ratio >= 0.5 && ratio <= 2.5) return { pts: 5, ratio, text: 'Volatilidade ' + (ratio < 1 ? 'baixa' : 'alta') + ' (' + ratio.toFixed(2) + '×)' };
    return { pts: 0, ratio, text: 'Volatilidade fora do normal (' + ratio.toFixed(2) + '×)' };
  }

  function sessionPts(asset, ses) {
    if (ses.good) return { pts: 10, text: 'Sessão ' + ses.label };
    if (ses.active.includes('Ásia') && /JPY|AUD|XAU/.test(asset.name)) return { pts: 5, text: 'Sessão asiática (ativo ligado à Ásia)' };
    return { pts: 0, text: ses.label + ' — evitar gatilho em M15' };
  }

  function zoneQuality(area) {
    if (area.kind === 'zona') {
      const t = area.tests;
      return t === 0 ? 20 : t === 1 ? 16 : t === 2 ? 11 : 6;
    }
    const t = area.touches;
    return t >= 4 ? 18 : t === 3 ? 15 : t === 2 ? 11 : 6;
  }

  /* Áreas candidatas para pullback: zonas de demanda/oferta e S/R de H1 do lado certo do preço. */
  function pullbackAreas(dir, h1, price) {
    const s = sgn(dir), a = h1.atr, out = [];
    for (const z of h1.zones) {
      if (z.type !== (dir === 'compra' ? 'demanda' : 'oferta')) continue;
      const proximal = dir === 'compra' ? z.high : z.low, distal = dir === 'compra' ? z.low : z.high;
      if (s * (price - distal) < 0) continue; // preço já além da zona
      out.push({ kind: 'zona', low: z.low, high: z.high, proximal, distal, tests: z.tests, t: z.t,
        desc: 'Zona de ' + z.type + ' H1 (' + (z.tests === 0 ? 'nunca testada' : z.tests + ' teste(s)') + ')' });
    }
    for (const l of h1.levels) {
      if (l.touches < 2) continue;
      if (s * (price - l.price) < -0.25 * a) continue;
      const low = l.price - 0.25 * a, high = l.price + 0.25 * a;
      out.push({ kind: 'nivel', low, high, proximal: dir === 'compra' ? high : low, distal: dir === 'compra' ? low : high,
        touches: l.touches, price: l.price, desc: (dir === 'compra' ? 'Suporte' : 'Resistência') + ' H1 (' + l.touches + ' toques)' });
    }
    for (const ar of out) ar.distAtr = Math.max(0, s * (price - ar.proximal)) / a;
    return out.sort((x, y) => x.distAtr - y.distAtr);
  }

  function setupPullback(dir, ctx) {
    const { tf, price } = ctx, h1 = tf.H1, m15 = tf.M15, a = h1.atr, s = sgn(dir);
    const al = alignment(dir, tf);
    if (al.pts < 18) return null; // pullback exige tendência
    const area = pullbackAreas(dir, h1, price)[0];
    if (!area || area.distAtr > 3) return null;
    const recent = m15.candles.slice(-8);
    const touched = dir === 'compra'
      ? Math.min(...recent.map((k) => k.l)) <= area.high + 0.1 * a
      : Math.max(...recent.map((k) => k.h)) >= area.low - 0.1 * a;
    const held = s * (price - area.distal) > 0;
    const trig = rsiTrigger(dir, m15.ind.rsi);
    const conf = [al.text, area.desc];
    if (touched && held) conf.push('Preço testou a área e segue acima/abaixo do lado distal');
    return {
      name: 'Pullback na tendência', dir, area, align: al,
      inArea: touched && held, rsiOk: trig,
      triggered: touched && held && trig,
      entryWatch: area.proximal, invalidation: area.distal, conf,
    };
  }

  function setupBreakout(dir, ctx) {
    const { tf, price } = ctx, h1 = tf.H1, m15 = tf.M15, c = h1.candles, s = sgn(dir);
    const atrArr = h1.ind.atr, a = h1.atr;
    let best = null;
    for (const l of h1.levels) {
      if (l.touches < 2) continue;
      const L = l.price;
      for (let j = c.length - 1; j >= Math.max(1, c.length - 24); j--) {
        const k = c[j], p = c[j - 1], rng = k.h - k.l, body = Math.abs(k.c - k.o);
        const crossed = s * (p.c - L) <= 0 && s * (k.c - L) > 0;
        if (!crossed || body < 0.6 * rng || rng < 1.0 * atrArr[j] || s * (k.c - k.o) <= 0) continue;
        const failed = c.slice(j + 1).some((x) => s * (x.c - L) < -0.3 * a);
        if (failed) break;
        if (!best || j > best.j) best = { j, L, touches: l.touches, t: k.t };
        break;
      }
    }
    if (!best) return null;
    const L = best.L;
    if (s * (price - L) < -0.3 * a) return null;
    const recent = m15.candles.slice(-4), lk = last(m15.candles);
    const retested = dir === 'compra' ? Math.min(...recent.map((k) => k.l)) <= L + 0.25 * a : Math.max(...recent.map((k) => k.h)) >= L - 0.25 * a;
    const confirm = s * (lk.c - L) > 0 && s * (lk.c - lk.o) > 0;
    const al = alignment(dir, tf);
    const area = { kind: 'nivel', low: L - 0.25 * a, high: L + 0.25 * a, price: L, touches: best.touches,
      proximal: L, distal: L - s * 0.3 * a, distAtr: Math.max(0, s * (price - L)) / a,
      desc: 'Nível H1 rompido (' + best.touches + ' toques) com vela forte' };
    return {
      name: 'Rompimento com reteste', dir, area, align: al, breakT: best.t,
      inArea: retested, rsiOk: s * (last(m15.ind.rsi) - 50) > 0,
      triggered: retested && confirm,
      entryWatch: L, invalidation: L - s * 0.3 * a,
      conf: [al.text, area.desc].concat(retested ? ['Reteste em M15' + (confirm ? ' com vela de confirmação' : ' (aguardando confirmação)')] : []),
    };
  }

  function levelsAhead(dir, ctx, entry, htf) {
    const s = sgn(dir), { tf, period } = ctx, out = [];
    const src = htf ? [tf.H4, tf.D1] : [tf.H1];
    for (const t of src) {
      for (const l of t.levels) out.push(l.price);
      for (const z of t.zones) if (z.type === (dir === 'compra' ? 'oferta' : 'demanda')) out.push(dir === 'compra' ? z.low : z.high);
    }
    if (!htf) for (const k of ['pdh', 'pdl', 'pwh', 'pwl']) if (period[k] != null) out.push(period[k]);
    return out.filter((p) => s * (p - entry) > 0);
  }

  /* Níveis fortes contrários à operação: S/R H1 com 4+ toques, S/R H4 com 3+ toques, máx/mín do dia e da semana. */
  function strongObstacles(dir, ctx, entry, digits) {
    const s = sgn(dir), out = [];
    for (const l of ctx.tf.H1.levels) if (l.touches >= 4) out.push({ price: l.price, desc: 'H1 ' + l.price.toFixed(digits) + ', ' + l.touches + ' toques' });
    for (const l of ctx.tf.H4.levels) if (l.touches >= 3) out.push({ price: l.price, desc: 'H4 ' + l.price.toFixed(digits) + ', ' + l.touches + ' toques' });
    const names = { pdh: 'máxima de ontem', pdl: 'mínima de ontem', pwh: 'máxima da semana passada', pwl: 'mínima da semana passada' };
    for (const k in names) if (ctx.period[k] != null) out.push({ price: ctx.period[k], desc: names[k] + ' ' + ctx.period[k].toFixed(digits) });
    return out.filter((o) => s * (o.price - entry) > 0);
  }

  /* O que ainda falta para o setup virar ENTRADA, em português (vazio quando já é ENTRADA).
     Sem gatilho, o score supõe a entrada na área: ele alto NÃO quer dizer "entrar agora no preço atual". */
  function missingFor(setup, ctx, asset, entryScore, entryMin, blocks) {
    const out = [], d = asset.digits, f = (x) => x.toFixed(d), buy = setup.dir === 'compra';
    if (!setup.triggered) {
      const far = ' (faltam ' + (Math.abs(ctx.price - setup.entryWatch) / asset.pip).toFixed(1) + (asset.proxy ? ' pontos)' : ' pips)');
      const vela = 'vela M15 de ' + (buy ? 'alta fechar acima de ' : 'baixa fechar abaixo de ') + f(setup.entryWatch);
      if (setup.name.startsWith('Pullback')) {
        if (!setup.inArea) out.push('preço ' + (buy ? 'cair' : 'subir') + ' até ' + f(setup.entryWatch) + far);
        if (!setup.rsiOk) out.push(rsiFalta(setup.dir, ctx.tf.M15.ind.rsi));
      } else out.push(setup.inArea ? vela : 'preço ' + (buy ? 'cair' : 'subir') + ' até ' + f(setup.entryWatch) + far + ' e, depois disso, ' + vela);
    }
    if (entryScore < entryMin) out.push('score ' + entryScore + ' (mínimo ' + entryMin + ')');
    return out.concat(blocks);
  }

  function evaluate(setup, ctx, asset, settings) {
    const { tf, price, session } = ctx;
    const entry = setup.triggered ? price : setup.entryWatch;
    const plan = MA.risk.sltp({
      dir: setup.dir, entry, invalidation: setup.invalidation, atr: tf.H1.atr,
      levelsAhead: levelsAhead(setup.dir, ctx, entry, false),
      htfLevelsAhead: levelsAhead(setup.dir, ctx, entry, true),
      risk: settings.risk,
    });
    const mom = momentum(setup.dir, tf.M15, setup.name.startsWith('Pullback') ? setup.rsiOk : false);
    if (setup.name.startsWith('Rompimento') && setup.rsiOk) { mom.pts = Math.min(15, mom.pts + 8); mom.txt.unshift('RSI M15 do lado do rompimento'); }
    const vol = volatility(tf.H1), ses = sessionPts(asset, session);
    const zq = zoneQuality(setup.area);
    const breakdown = {
      alinhamento: setup.align.pts, zona: zq, momento: Math.min(15, mom.pts), rr: rrPts(plan.rrNext), volatilidade: vol.pts, sessao: ses.pts,
    };
    const score = Object.values(breakdown).reduce((a, b) => a + b, 0);
    const sc = settings.score;
    // Travas de ENTRADA: score alto não basta. Sem espaço até o alvo, fora de Londres/NY ou operando
    // contra um nível forte logo à frente, o sinal fica no máximo em OBSERVAR.
    const s = sgn(setup.dir);
    const strong = strongObstacles(setup.dir, ctx, entry, asset.digits)
      .map((o) => ({ ...o, r: s * (o.price - entry) / plan.R }))
      .filter((o) => o.r > 0 && o.r < 1.5)
      .sort((a, b) => a.r - b.r);
    const blocks = [];
    // backtest (46 dias, 12 ativos): sem D1 e H4 a favor, os gatilhos tiveram resultado médio negativo
    if (setup.align.pts < 30) blocks.push('D1 e H4 não estão os dois a favor da operação');
    // Sinais da Ásia (opcional, settings.asiaSignals): usado pela varredura e pelo site.
    // Backtest MT5 (mesmas travas, TP3): treino −0,20R/trade, teste +0,15R → NÃO validado.
    const asia = !!settings.asiaSignals && !session.good && session.active.includes('Ásia');
    if (!session.good && !asia) blocks.push('fora das sessões de Londres/Nova York (' + session.label + ')');
    if (plan.rrNext < 1) blocks.push('o próximo nível contrário está a só ' + plan.rrNext.toFixed(2) + 'R (o risco é maior que o caminho livre)');
    if (strong.length) blocks.push((setup.dir === 'venda' ? 'suporte' : 'resistência') + ' forte (' + strong[0].desc + ') a ' + strong[0].r.toFixed(2) + 'R da entrada');
    // calendário econômico (js/news.js): notícia de alto impacto da moeda do ativo de 30 min antes até 30 min depois
    const newsBlock = ctx.news && ctx.news.block;
    if (newsBlock) blocks.push(newsBlock.texto + ' (sem ENTRADA de 30 min antes até 30 min depois)');
    const fixTxt = fixingBlock(asset, ctx.now), vixTxt = vixBlock(asset, setup.dir, settings.vix);
    if (fixTxt) blocks.push(fixTxt);
    if (vixTxt) blocks.push(vixTxt);
    // contra o fluxo (js/macro.js, lab8 e lab11): força das moedas 24 h ou dólar (DXY) contra a operação. Também impede
    // POSSÍVEL ENTRADA: no histórico essas perderam nos dois períodos (−0,087R treino / −0,094R teste por operação).
    const fluxoTxt = MA.macro ? [MA.macro.forcaBlock(asset, setup.dir, settings.forca), MA.macro.dxyBlock(asset, setup.dir, settings.dxy)].filter(Boolean) : [];
    blocks.push(...fluxoTxt);
    // lab12: preço esticado no D1 e stop dentro do ruído do M15 (também sem POSSÍVEL: são operações ruins de saída)
    const qualTxt = MA.macro && ctx.data ? [MA.macro.extBlock(ctx.data.D1, setup.dir), setup.triggered ? MA.macro.stopBlock(ctx.data.M15, plan.R) : null].filter(Boolean) : [];
    blocks.push(...qualTxt);
    const hardBlock = newsBlock || fixTxt || vixTxt || fluxoTxt.length || qualTxt.length; // travas que também impedem POSSÍVEL ENTRADA
    // trava leve (lab8): horário de cada moeda; o gatilho pode virar POSSÍVEL ENTRADA
    const horaTxt = MA.macro && MA.macro.horarioBlock(asset, setup.dir, ctx.now);
    if (horaTxt) blocks.push(horaTxt);
    let status = 'SEM SETUP';
    // na Ásia a sessão vale como se fosse Londres/NY para o score mínimo (igual ao teste do backtest)
    const entryScore = asia ? score + 10 - ses.pts : score;
    if (setup.triggered && entryScore >= sc.entryMin && !blocks.length) status = 'ENTRADA';
    // POSSÍVEL ENTRADA (escolha do usuário, 30/11/2026): gatilho com D1 e H4 a favor, em Londres/NY (não na Ásia), mas faltou
    // score ou alguma trava. NÃO validada: no histórico MT5 (3,5 anos, 12 ativos, TP3) perdeu ~0,1R por trade (scripts/lab5.js).
    else if (setup.triggered && setup.align.pts >= 30 && session.good && !hardBlock) status = 'POSSÍVEL ENTRADA';
    else if (score >= sc.watchMin || setup.area.distAtr <= 1.5) status = 'OBSERVAR';
    if (setup.align.pts === 0 && status !== 'SEM SETUP' && score < sc.watchMin) status = 'SEM SETUP';
    const size = MA.risk.positionSize({ entry: plan.entry, sl: plan.sl, pip: asset.pip, pipValue: asset.pipValue, accountSize: settings.accountSize, riskPct: settings.riskPct });
    const warnings = [...plan.notes];
    if (setup.triggered && blocks.length) warnings.unshift('Gatilho ocorreu, mas ENTRADA bloqueada: ' + blocks.join('; ') + '.');
    if (status === 'POSSÍVEL ENTRADA') warnings.unshift('POSSÍVEL ENTRADA não validada: no histórico de 3,5 anos, gatilhos assim (D1/H4 a favor, mas sem passar em tudo) perderam em média 0,1R por operação.');
    if (asia && status === 'ENTRADA') warnings.unshift('Sinal da sessão da Ásia: NÃO validado no backtest (perdeu no treino, −0,20R por trade). Use com cautela.');
    if (ses.pts === 0) warnings.push(ses.text);
    if (vol.pts === 0) warnings.push(vol.text);
    if (plan.rrNext < 1.5) warnings.push('Pouco espaço até o próximo nível contrário (R:R ' + plan.rrNext.toFixed(2) + ').');
    return {
      ...setup, entry, plan, size, score, breakdown, status, blocks,
      missing: status === 'ENTRADA' ? [] : missingFor(setup, ctx, asset, entryScore, sc.entryMin, blocks),
      asia: asia && status !== 'OBSERVAR' && status !== 'SEM SETUP',
      confirmations: setup.conf.concat(mom.txt, vol.pts > 0 ? [vol.text] : [], ses.pts > 0 ? [ses.text] : []),
      warnings,
    };
  }

  /* Análise completa de um ativo a partir das velas {M15,H1,H4,D1}. */
  function analyzeAsset(asset, data, settings, nowSec = Date.now() / 1000) {
    const cfg = settings.indicators, tf = {};
    for (const k of ['D1', 'H4', 'H1', 'M15']) {
      if (!data[k] || data[k].length < 60) throw new Error('Poucas velas em ' + k + ' para ' + asset.name);
      tf[k] = MA.an.analyzeTF(data[k], cfg);
    }
    return analyzeFromTF(asset, tf, data, settings, nowSec);
  }

  /* Igual a analyzeAsset, mas recebe as análises por timeframe já prontas (o backtest reaproveita H1/H4/D1). */
  function analyzeFromTF(asset, tf, data, settings, nowSec) {
    const news = MA.news && settings.news ? MA.news.forAsset(settings.news, asset, nowSec) : null;
    const ctx = { tf, price: tf.M15.price, period: MA.an.periodLevels(data.D1, nowSec), session: MA.an.sessions(nowSec), news, now: nowSec, data };
    const candidates = [];
    for (const dir of ['compra', 'venda']) {
      for (const fn of [setupPullback, setupBreakout]) {
        const s = fn(dir, ctx);
        if (s) candidates.push(evaluate(s, ctx, asset, settings));
      }
    }
    const rank = { ENTRADA: 3, 'POSSÍVEL ENTRADA': 2, OBSERVAR: 1, 'SEM SETUP': 0 };
    candidates.sort((a, b) => rank[b.status] - rank[a.status] || b.score - a.score);
    const best = candidates[0] || null;
    return {
      asset: asset.name, digits: asset.digits, price: ctx.price, updated: last(data.M15).t,
      bias: { D1: tf.D1.bias, H4: tf.H4.bias, H1: tf.H1.bias, M15: tf.M15.bias },
      rsi: { H1: lastValid(tf.H1.ind.rsi), M15: lastValid(tf.M15.ind.rsi) },
      atr: { H1: tf.H1.atr, M15: tf.M15.atr },
      divergence: { H1: tf.H1.divergence, H4: tf.H4.divergence },
      session: ctx.session, period: ctx.period, tf, best, candidates, news, vix: settings.vix || null, forca: settings.forca || null, dxy: settings.dxy || null,
      status: best ? best.status : 'SEM SETUP', score: best ? best.score : 0,
    };
  }

  /* "Calcular SL/TP para minha entrada": invalidação = swing H1 mais próximo além da entrada. */
  function planForEntry(result, asset, settings, dir, entry) {
    const s = sgn(dir), h1 = result.tf.H1;
    const sw = h1.swings.filter((x) => x.type === (dir === 'compra' ? 'L' : 'H') && s * (entry - x.price) > 0.2 * h1.atr);
    sw.sort((a, b) => s * (b.price - a.price));
    const inval = sw.length ? sw[0].price : null;
    const ctx = { tf: result.tf, period: result.period };
    const plan = MA.risk.sltp({ dir, entry, invalidation: inval, atr: h1.atr,
      levelsAhead: levelsAhead(dir, ctx, entry, false), htfLevelsAhead: levelsAhead(dir, ctx, entry, true), risk: settings.risk });
    const size = MA.risk.positionSize({ entry, sl: plan.sl, pip: asset.pip, pipValue: asset.pipValue, accountSize: settings.accountSize, riskPct: settings.riskPct });
    return { plan, size, invalidation: inval };
  }

  const round = (x, d) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(d));

  /* Notícia para a lista: a que trava agora ou a próxima de alto impacto nas próximas 24 h. */
  function newsSummary(r) {
    const n = r.news;
    if (!n) return null;
    if (n.block) return { block: true, texto: n.block.moeda + ' ' + n.block.titulo + ' ' + MA.news.fmtBR(n.block.t, n.agora) };
    const p = n.proximas.find((e) => e.impacto === 'alto' && e.t > n.agora);
    return p ? { block: false, t: p.t, texto: p.moeda + ' ' + p.titulo + ' ' + p.hora } : null;
  }

  /* Resumo de um ativo para a lista do painel (o detalhe completo o site recalcula com as velas). */
  function summarize(asset, r) {
    const b = r.best, d = r.digits;
    return {
      name: asset.name, td: asset.td, proxy: asset.proxy || null, price: round(r.price, d), digits: d,
      score: r.score, status: r.status, updated: r.updated, session: r.session.label,
      news: newsSummary(r),
      bias: Object.fromEntries(['D1', 'H4', 'H1', 'M15'].map((k) => [k, r.bias[k].dir])),
      best: b ? {
        name: b.name, dir: b.dir, status: b.status, score: b.score, triggered: b.triggered, distAtr: round(b.area.distAtr, 2), asia: !!b.asia, missing: b.missing,
        entry: round(b.plan.entry, d), sl: round(b.plan.sl, d), tp1: round(b.plan.tp1, d), tp2: round(b.plan.tp2, d), tp3: round(b.plan.tp3, d),
      } : null,
    };
  }

  MA.setups = { fixingBlock, vixBlock, summarize, analyzeAsset, analyzeFromTF, planForEntry, alignment, rsiTrigger, rsiFalta, pullbackAreas };
})(globalThis.MA = globalThis.MA || {});
