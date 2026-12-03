/* SCALPING (pedido do usuário em 03/12/2026): tendência de VENDA -> fique de olho: se o preço subir até o topo anterior (zona),
   espere a primeira leve reversão e entre VENDENDO a favor da tendência (e o espelho na alta). Diferente do PICO (js/pico.js),
   não exige o movimento forte de 3 ATR: basta chegar na zona. Só velas fechadas.
     tendência  k = sinal(EMA50 − EMA200 do H1) e o D1 de ontem do mesmo lado da EMA20 do D1
     zona       topo (baixa) / fundo (alta) de pivô do H1 (3 velas de cada lado) dos últimos 5 dias, confirmado há > 6 h e ainda
                "virgem" (o preço não voltou a ele antes das últimas 2 h)
     OLHO       zona virgem à frente do preço a até 2·ATR(H1): "se subir até X, espere a reversão e venda"
     ZONA       nas últimas 2 h (8 velas M15) o preço chegou a ≤ 0,3·ATR(H1) da zona sem passar dela mais que 1·ATR(H1),
                ainda sem reversão
     ENTRAR     a última vela M15 é a primeira, desde que chegou na zona, a fechar a favor da tendência e além da mínima
                (venda) / máxima (compra) da vela anterior
     stop       além da ponta (máxima/mínima desde que chegou na zona) + 0,2·ATR(M15), mínimo 0,3·ATR(M15); alvo 2R; até 4 h
   NÃO VALIDADO: scripts/lab19.js (M5, 15 meses) e scripts/lab20.js (este código, M15, 3,5 anos) perderam com o spread;
   sem spread fica perto de zero (cara ou coroa). O usuário escolheu usar mesmo assim. */
(function (MA) {
  'use strict';
  const P = { olhoATR: 2, tol: 0.3, janela: 8, alvo: 2, maxVelas: 16, rMin: 0.3, h0: 7, h1: 20, vigiaATR: 0.5 };
  const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
  const atrAt = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
  const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
  const round = (x, d) => (x == null ? null : +x.toFixed(d));
  const hhmm = (t) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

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
    const base = { dir, tendencia: tend, alvoR: P.alvo, maxHoras: P.maxVelas / 4 };
    if (Math.sign(D[di].c - eD[di]) !== k) return { ...base, status: null, texto: 'D1 e H1 em direções diferentes: sem tendência clara' };
    if (hUTC < P.h0 || hUTC > P.h1) return { ...base, status: null, texto: 'fora do horário (04:00–17:59 de Brasília)' };
    const ext = (c) => (k > 0 ? c.l : c.h);            // ponta da vela contra a tendência
    const alem = (p, nivel) => -k * (p - nivel);          // > 0: passou da zona (acima do topo na baixa)
    const tol = P.tol * aH, w0 = Math.max(1, i - P.janela + 1), tW = M[w0].t; // início da janela de 2 h
    // zonas: pivôs do H1 contra a tendência, confirmados há > 6 h, dos últimos 5 dias, virgens antes da janela
    const zonas = [];
    for (let j = Math.max(3, hi - 130); j <= hi - 3; j++) {
      if (H[j].t < T - 5 * 86400 || H[j + 3].t + 3600 > T - 6 * 3600) continue;
      let ok = true;
      for (let q = 1; q <= 3; q++) { if (k < 0 ? H[j].h <= H[j - q].h || H[j].h <= H[j + q].h : H[j].l >= H[j - q].l || H[j].l >= H[j + q].l) ok = false; }
      if (!ok) continue;
      const nivel = k < 0 ? H[j].h : H[j].l, desde = H[j + 3].t + 3600;
      let virgem = true, fimH = desde; // H1 fechadas antes da janela, depois as M15 que faltam até a janela
      for (let q = j + 4; q <= hi && H[q].t + 3600 <= tW; q++) { fimH = H[q].t + 3600; if (alem(k < 0 ? H[q].h : H[q].l, nivel) >= -tol) { virgem = false; break; } }
      if (virgem) for (let q = idx(M, fimH - 1) + 1; q < w0; q++) if (alem(ext(M[q]), nivel) >= -tol) { virgem = false; break; }
      if (virgem) zonas.push({ nivel, t: H[j].t });
    }
    // chegou numa zona dentro da janela?
    for (const z of zonas.sort((a, b) => Math.abs(M[i].c - a.nivel) - Math.abs(M[i].c - b.nivel))) {
      let j0 = -1;
      for (let j = w0; j <= i; j++) if (alem(ext(M[j]), z.nivel) >= -tol) { j0 = j; break; }
      if (j0 < 0) continue;
      let ponta = ext(M[j0]), caiu = false, gat = -1;
      for (let j = j0; j <= i; j++) {
        ponta = k > 0 ? Math.min(ponta, M[j].l) : Math.max(ponta, M[j].h);
        if (alem(ponta, z.nivel) > aH) { caiu = true; break; }
        const c = M[j], p = M[j - 1];
        if (k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l)) { gat = j; break; }
      }
      if (caiu) continue;
      const zonaTxt = (k < 0 ? 'topo' : 'fundo') + ' anterior ' + round(z.nivel, d) + ' (H1 de ' + hhmm(z.t) + ')';
      if (gat === i) {
        const entry = M[i].c; let R = k * (entry - (ponta - k * 0.2 * aM)); if (R < P.rMin * aM) R = P.rMin * aM;
        return { ...base, status: 'ENTRAR', nivel: round(z.nivel, d), zonaT: z.t, ponta: round(ponta, d),
          texto: 'tendência de ' + tend + '; o preço ' + (k < 0 ? 'subiu' : 'caiu') + ' até o ' + zonaTxt + ' e a vela M15 virou a favor da tendência',
          entry: round(entry, d), sl: round(entry - k * R, d), tp: round(entry + k * P.alvo * R, d) };
      }
      if (gat >= 0) continue; // essa zona já deu entrada nesta janela
      const gatilho = k > 0 ? M[i].h : M[i].l;
      return { ...base, status: 'ZONA', nivel: round(z.nivel, d), zonaT: z.t, ponta: round(ponta, d), gatilho: round(gatilho, d),
        texto: 'tendência de ' + tend + '; o preço ' + (k < 0 ? 'subiu' : 'caiu') + ' até o ' + zonaTxt + '. Espere a leve reversão: uma vela M15 de ' + tend +
          ' fechar ' + (k < 0 ? 'abaixo' : 'acima') + ' de ' + round(gatilho, d) + ' e ' + (k < 0 ? 'VENDA' : 'COMPRE') };
    }
    // zona à frente do preço: fique de olho
    const preco = M[i].c;
    const frente = zonas.filter((z) => -alem(preco, z.nivel) > 0 && -alem(preco, z.nivel) <= P.olhoATR * aH)
      .sort((a, b) => Math.abs(preco - a.nivel) - Math.abs(preco - b.nivel))[0];
    if (frente) {
      const falta = Math.abs(frente.nivel - preco), faltaATR = falta / aH;
      return { ...base, status: 'OLHO', nivel: round(frente.nivel, d), zonaT: frente.t, falta: round(falta, d), faltaATR: round(faltaATR, 2),
        texto: 'tendência de ' + tend + '. Fique de olho: se ' + (k < 0 ? 'subir' : 'cair') + ' até ~' + round(frente.nivel, d) + ' (' + (k < 0 ? 'topo' : 'fundo') +
          ' anterior, H1 de ' + hhmm(frente.t) + '), espere a primeira vela M15 de ' + tend + ' e ' + (k < 0 ? 'VENDA' : 'COMPRE') };
    }
    return { ...base, status: null, texto: 'tendência de ' + tend + ', sem topo/fundo anterior virgem a até 2 ATR do H1' };
  }

  MA.scalp = { detect, P };
})(globalThis.MA = globalThis.MA || {});
