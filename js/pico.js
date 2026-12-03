/* Setup PICO (pedido do usuário em 03/12/2026, scalping): tendência de baixa, o preço sobe forte até a região dos últimos
   topos e vira -> VENDA a favor da tendência (e o espelho na alta). Mesma detecção do scripts/lab18.js.
   NÃO VALIDADO: no histórico MT5 de 3,5 anos (lab18) perdeu −0,08R a −0,14R por operação com o spread; sem spread dá 50%.
   O usuário escolheu usar mesmo assim ("se não der certo voltamos").
     tendência  k = sinal(EMA50 − EMA200 do H1) e o D1 de ontem do mesmo lado da EMA20 do D1
     pico       nas últimas 8 velas M15 (2 h) o preço andou ≥ 3·ATR(M15) CONTRA a tendência, com a ponta nas últimas 3 velas
     nível      a ponta chegou a ≤ 0,3·ATR(H1) de um topo (baixa) / fundo (alta) de pivô do H1 dos últimos 5 dias,
                confirmado há mais de 6 h, sem passar dele mais que 1·ATR(H1)
     gatilho    a última vela M15 fecha a favor da tendência e além da mínima/máxima da anterior (rejeição)
     stop       além da ponta + 0,2·ATR(M15) (mínimo 0,5·ATR(M15)); alvo 2R; sair em até 4 h
   PERTO = pico já ≥ 2·ATR(M15) chegando a ≤ 1·ATR(H1) do nível, ainda sem gatilho (a varredura olha esse ativo a cada 15 min). */
(function (MA) {
  'use strict';
  const P = { N: 8, X: 3, XPerto: 2, alvo: 2, maxVelas: 16, h0: 7, h1: 20 };
  const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
  const atrAt = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
  const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
  const round = (x, d) => (x == null ? null : +x.toFixed(d));

  /* data: { M15, H1, D1 } com velas fechadas ({t,o,h,l,c}); nowSec: instante da análise. */
  function detect(asset, data, nowSec) {
    const M = data.M15, H = data.H1, D = data.D1, d = asset.digits;
    if (!M || !H || !D || M.length < 30 || H.length < 220 || D.length < 30) return null;
    const i = M.length - 1, T = M[i].t + 900, hUTC = new Date(M[i].t * 1000).getUTCHours();
    const hi = idx(H, T - 3600), di = idx(D, T - 86400);
    if (hi < 210 || di < 25) return null;
    const e50 = emaArr(H.slice(0, hi + 1), 50), e200 = emaArr(H.slice(0, hi + 1), 200), eD = emaArr(D.slice(0, di + 1), 20);
    const aH = atrAt(H, hi, 14), aM = atrAt(M, i, 14);
    if (!aH || !aM) return null;
    const k = e50[hi] > e200[hi] ? 1 : -1, dir = k > 0 ? 'compra' : 'venda', tend = k > 0 ? 'alta' : 'baixa';
    const base = { dir, tendencia: tend };
    if (Math.sign(D[di].c - eD[di]) !== k) return { ...base, status: null, texto: 'D1 e H1 em direções diferentes: sem tendência clara' };
    // pico contra a tendência nas últimas N velas
    let ponta = -k > 0 ? -Infinity : Infinity, ip = -1, origem = -k > 0 ? Infinity : -Infinity;
    for (let j = i - P.N + 1; j <= i; j++) { if (-k > 0) { if (M[j].h > ponta) { ponta = M[j].h; ip = j; } } else if (M[j].l < ponta) { ponta = M[j].l; ip = j; } }
    for (let j = i - P.N + 1; j <= ip; j++) origem = -k > 0 ? Math.min(origem, M[j].l) : Math.max(origem, M[j].h);
    const tamanho = Math.abs(ponta - origem) / aM;
    // pivôs do H1 já confirmados (3 velas de cada lado), dos últimos 5 dias e com mais de 6 h
    const niveis = [];
    for (let j = Math.max(3, hi - 130); j <= hi - 3; j++) {
      if (H[j].t < T - 5 * 86400 || H[j + 3].t + 3600 > T - 6 * 3600) continue;
      let ok = true;
      for (let q = 1; q <= 3; q++) { if (-k > 0 ? H[j].h <= H[j - q].h || H[j].h <= H[j + q].h : H[j].l >= H[j - q].l || H[j].l >= H[j + q].l) ok = false; }
      if (ok) niveis.push(-k > 0 ? H[j].h : H[j].l);
    }
    const dist = (p) => (-k > 0 ? p - ponta : ponta - p); // > 0: a ponta ainda não chegou ao nível
    const tol = 0.3 * aH;
    const toca = niveis.filter((p) => dist(p) <= tol && dist(p) >= -aH);
    const perto = niveis.filter((p) => dist(p) <= aH && dist(p) >= -aH);
    const nivel = (toca.length ? toca : perto).sort((a, b) => Math.abs(dist(a)) - Math.abs(dist(b)))[0];
    const horaOk = hUTC >= P.h0 && hUTC <= P.h1;
    const c = M[i], p = M[i - 1];
    const gatilho = k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l);
    const descr = 'tendência de ' + tend + '; ' + (k > 0 ? 'queda' : 'subida') + ' de ' + tamanho.toFixed(1).replace('.', ',') + ' ATR do M15 nas últimas 2 h';
    if (horaOk && i - ip <= 2 && tamanho >= P.X && toca.length && gatilho) {
      const entry = c.c; let R = k * (entry - (ponta - k * 0.2 * aM)); if (R < 0.5 * aM) R = 0.5 * aM;
      return { ...base, status: 'PICO', texto: descr + ', chegou no ' + (k > 0 ? 'fundo' : 'topo') + ' anterior ' + round(nivel, d) + ' e virou',
        entry: round(entry, d), sl: round(entry - k * R, d), tp: round(entry + k * P.alvo * R, d), nivel: round(nivel, d), ponta: round(ponta, d), pontaT: M[ip].t,
        alvoR: P.alvo, maxHoras: P.maxVelas / 4 };
    }
    if (horaOk && tamanho >= P.XPerto && perto.length && i - ip <= 4) {
      const falta = [];
      if (tamanho < P.X) falta.push('movimento contra a tendência chegar a 3 ATR do M15 (está em ' + tamanho.toFixed(1).replace('.', ',') + ')');
      if (!toca.length) falta.push('preço chegar no ' + (k > 0 ? 'fundo' : 'topo') + ' anterior ' + round(nivel, d));
      if (!gatilho) falta.push('vela M15 de ' + tend + ' fechar ' + (k > 0 ? 'acima da máxima' : 'abaixo da mínima') + ' da anterior');
      return { ...base, status: 'PERTO', texto: descr, nivel: round(nivel, d), ponta: round(ponta, d), falta };
    }
    return { ...base, status: null, texto: descr };
  }

  MA.pico = { detect, P };
})(globalThis.MA = globalThis.MA || {});
