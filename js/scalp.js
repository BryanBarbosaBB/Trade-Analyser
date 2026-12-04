/* SCALPING no M5 (pedido do usuário em 03/12/2026: "foco no M5, misturando com o H1").
   Tendência pelo H1, nível e gatilho no M5. Na baixa: o preço sobe até um topo recente do M5 (o "topo reverso"), vira, e o aviso
   diz VENDER; na alta é o espelho (fundo do M5 -> COMPRAR). Só velas fechadas.
     tendência  k = sinal(EMA50 − EMA200 do H1) e o fechamento do H1 do mesmo lado da EMA50 (P.d1: também o D1 de ontem vs EMA20)
     nível      topo (baixa) / fundo (alta) de pivô do M5 (2 velas de cada lado) das últimas 4 h, ainda virgem
                (P.conf: só os que estão a até conf·ATR(H1) de um topo/fundo do H1 dos últimos 5 dias, a "mistura" com o H1)
     armar      uma vela M5 chega a ≤ 0,3·ATR(M5) do nível sem passar dele mais que 1·ATR(M5); vale por 30 min
     gatilho    a primeira vela M5 a favor da tendência que fecha além da mínima (venda) / máxima (compra) da anterior
     stop       além da ponta + 0,2·ATR(M5) (mínimo 0,5·ATR(M5)); alvo P.alvo·R; sair em até P.maxVelas velas M5
   A varredura roda a cada 30 min (e a cada 5 min nos ativos perto): ENTRAR vale se o gatilho saiu nas últimas 3 velas M5, sem tocar stop nem alvo depois, e o
   preço atual ainda está perto da entrada (o risco a partir de agora fica entre 0,5R e 1,5R do original). A entrada é o preço atual.
   Estados: ENTRAR (aviso no celular) | ZONA (chegou no nível, esperando a vela virar) | OLHO (nível à frente a até 3 ATR do M5).
   NÃO VALIDADO: scripts/lab21.js e scripts/lab22.js perderam com o spread (no M5 o spread come ~0,16R por operação). */
(function (MA) {
  'use strict';
  const P = { L: 48, arma: 6, fresco: 3, tol: 0.3, alvo: 1, maxVelas: 12, rMin: 0.5, h0: 7, h1: 20, olho: 3, d1: 0, conf: 1 }; // conf 1: a mistura escolhida (lab22)
  const emaArr = (c, n) => { const k = 2 / (n + 1), o = new Array(c.length); let e = c[0].c; for (let i = 0; i < c.length; i++) { e = c[i].c * k + e * (1 - k); o[i] = e; } return o; };
  const atrArr = (c, n) => { const o = new Array(c.length).fill(null); let s = 0; const tr = (i) => Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    for (let i = 1; i < c.length; i++) { s += tr(i); if (i > n) s -= tr(i - n); if (i >= n) o[i] = s / n; } return o; };
  const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
  const round = (x, d) => (x == null ? null : +x.toFixed(d));
  const hora = (t) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

  /* data: { M5, H1, D1 } com velas fechadas ({t,o,h,l,c}); opt: troca parâmetros (laboratório). */
  function detect(asset, data, nowSec, opt) {
    const Q = opt ? { ...P, ...opt } : P;
    const M = data.M5, H = data.H1, D = data.D1, d = asset.digits;
    if (!M || !H || M.length < 120 || H.length < 220) return null;
    const n = Math.min(M.length, 200), m = M.slice(M.length - n), i = n - 1, T = m[i].t + 300, hUTC = new Date(m[i].t * 1000).getUTCHours();
    const hi = idx(H, T - 3600); if (hi < 210) return null;
    const Hs = H.slice(0, hi + 1), e50 = emaArr(Hs, 50), e200 = emaArr(Hs, 200), aHarr = atrArr(H.slice(Math.max(0, hi - 40), hi + 1), 14), aH = aHarr[aHarr.length - 1];
    const k = e50[hi] > e200[hi] ? 1 : -1, dir = k > 0 ? 'compra' : 'venda', tend = k > 0 ? 'alta' : 'baixa', acao = k > 0 ? 'COMPRAR' : 'VENDER';
    const base = { dir, tendencia: tend, alvoR: Q.alvo, maxMin: Q.maxVelas * 5 };
    if (Math.sign(H[hi].c - e50[hi]) !== k) return { ...base, status: null, texto: 'H1 sem tendência firme (preço do lado errado da média de 50)' };
    if (Q.d1 && D && D.length > 30) { const di = idx(D, T - 86400), eD = emaArr(D.slice(0, di + 1), 20); if (Math.sign(D[di].c - eD[di]) !== k) return { ...base, status: null, texto: 'D1 contra o H1' }; }
    if (hUTC < Q.h0 || hUTC > Q.h1) return { ...base, status: null, texto: 'fora do horário (04:00–17:59 de Brasília)' };
    const a5 = atrArr(m, 14);
    // topos/fundos do H1 dos últimos 5 dias (mistura com o H1)
    const h1Niveis = [];
    for (let j = Math.max(3, hi - 130); j <= hi - 3; j++) {
      if (H[j].t < T - 5 * 86400) continue;
      let ok = true; for (let q = 1; q <= 3; q++) if (k < 0 ? H[j].h <= H[j - q].h || H[j].h <= H[j + q].h : H[j].l >= H[j - q].l || H[j].l >= H[j + q].l) ok = false;
      if (ok) h1Niveis.push(k < 0 ? H[j].h : H[j].l);
    }
    const confere = (v) => !Q.conf || h1Niveis.some((p) => Math.abs(p - v) <= Q.conf * aH);
    const ext = (c) => (k < 0 ? c.h : c.l), alem = (p, v) => -k * (p - v); // > 0: passou do nível
    const pivo = (j) => { const v = ext(m[j]); for (let q = 1; q <= 2; q++) if (k < 0 ? v <= m[j - q].h || v <= m[j + q].h : v >= m[j - q].l || v >= m[j + q].l) return null; return v; };
    // a mesma máquina de estados do laboratório, nas últimas velas
    const usados = new Set(), sinais = [];
    let arm = null;
    for (let x = Math.max(Q.L + 5, i - 60); x <= i; x++) {
      const c = m[x]; if (!a5[x]) continue;
      if (arm) {
        arm.ponta = k < 0 ? Math.max(arm.ponta, c.h) : Math.min(arm.ponta, c.l);
        if (alem(arm.ponta, arm.nivel) > a5[x] || x - arm.x0 > Q.arma) arm = null;
        else {
          const p = m[x - 1];
          if (x > arm.x0 && k * (c.c - c.o) > 0 && (k > 0 ? c.c > p.h : c.c < p.l)) {
            let R = k * (c.c - (arm.ponta - k * 0.2 * a5[x])); if (R < Q.rMin * a5[x]) R = Q.rMin * a5[x];
            sinais.push({ x, entry: c.c, sl: c.c - k * R, R, nivel: arm.nivel, nivelT: arm.t, ponta: arm.ponta }); arm = null;
          }
          continue;
        }
      }
      for (let j = x - 3; j >= x - Q.L && j >= 2; j--) {
        if (usados.has(j)) continue;
        const v = pivo(j); if (v == null || !confere(v)) continue;
        let virgem = true; for (let q = j + 3; q < x; q++) if (alem(ext(m[q]), v) >= -Q.tol * a5[x]) { virgem = false; break; }
        if (!virgem) continue;
        if (alem(ext(c), v) >= -Q.tol * a5[x] && alem(ext(c), v) <= a5[x]) { usados.add(j); arm = { nivel: v, t: m[j].t, ponta: ext(c), x0: x }; break; }
      }
    }
    // ENTRAR: gatilho recente, ainda sem stop/alvo, preço perto da entrada
    const s = sinais[sinais.length - 1], preco = m[i].c;
    if (s && i - s.x < Q.fresco) {
      const alvo0 = s.entry + k * Q.alvo * s.R;
      let fechou = false; for (let q = s.x + 1; q <= i; q++) if ((k > 0 ? m[q].l <= s.sl : m[q].h >= s.sl) || (k > 0 ? m[q].h >= alvo0 : m[q].l <= alvo0)) fechou = true;
      const Rn = k * (preco - s.sl);
      if (!fechou && Rn >= 0.5 * s.R && Rn <= 1.5 * s.R) {
        return { ...base, status: 'ENTRAR', nivel: round(s.nivel, d), zonaT: s.nivelT, ponta: round(s.ponta, d), gatilhoT: m[s.x].t,
          texto: 'tendência de ' + tend + ' no H1; o preço ' + (k < 0 ? 'subiu' : 'caiu') + ' até o ' + (k < 0 ? 'topo' : 'fundo') + ' do M5 de ' + hora(s.nivelT) + ' (' + round(s.nivel, d) + ') e a vela M5 das ' + hora(m[s.x].t + 300) + ' virou: ' + acao,
          entry: round(preco, d), sl: round(s.sl, d), tp: round(preco + k * Q.alvo * Rn, d) };
      }
    }
    if (arm) {
      return { ...base, status: 'ZONA', nivel: round(arm.nivel, d), zonaT: arm.t, ponta: round(arm.ponta, d), gatilho: round(k > 0 ? m[i].h : m[i].l, d),
        texto: 'tendência de ' + tend + ' no H1; o preço chegou no ' + (k < 0 ? 'topo' : 'fundo') + ' do M5 de ' + hora(arm.t) + ' (' + round(arm.nivel, d) + '). ' + acao + ' se uma vela M5 fechar ' + (k < 0 ? 'abaixo' : 'acima') + ' de ' + round(k > 0 ? m[i].h : m[i].l, d) };
    }
    // OLHO: nível virgem do M5 à frente do preço, a até 3 ATR do M5
    let melhor = null;
    for (let j = i - 3; j >= i - Q.L && j >= 2; j--) {
      const v = pivo(j); if (v == null || !confere(v) || alem(preco, v) >= 0) continue;
      let virgem = true; for (let q = j + 3; q <= i; q++) if (alem(ext(m[q]), v) >= -Q.tol * a5[i]) { virgem = false; break; }
      if (!virgem || -alem(preco, v) > Q.olho * a5[i]) continue;
      if (!melhor || Math.abs(preco - v) < Math.abs(preco - melhor.v)) melhor = { v, t: m[j].t };
    }
    const h1 = h1Niveis.filter((p) => alem(preco, p) < 0 && -alem(preco, p) <= 2 * aH).sort((a, b) => Math.abs(preco - a) - Math.abs(preco - b))[0];
    const h1Txt = h1 != null ? ' (zona maior: ' + (k < 0 ? 'topo' : 'fundo') + ' do H1 em ' + round(h1, d) + ')' : '';
    if (melhor) {
      return { ...base, status: 'OLHO', nivel: round(melhor.v, d), zonaT: melhor.t, falta: round(Math.abs(melhor.v - preco), d), faltaATR: round(Math.abs(melhor.v - preco) / a5[i], 2), nivelH1: round(h1, d),
        texto: 'tendência de ' + tend + ' no H1. Fique de olho: se ' + (k < 0 ? 'subir' : 'cair') + ' até ~' + round(melhor.v, d) + ' (' + (k < 0 ? 'topo' : 'fundo') + ' do M5 de ' + hora(melhor.t) + '), espere a vela M5 virar e ' + acao + h1Txt };
    }
    return { ...base, status: null, texto: 'tendência de ' + tend + ' no H1, sem topo/fundo do M5 à frente' + h1Txt };
  }

  /* Tendência firme no H1 agora (a varredura só busca o M5 desses ativos, para poupar consultas): 1, −1 ou 0. */
  function tendencia(H, nowSec) {
    if (!H || H.length < 220) return 0;
    const hUTC = new Date(nowSec * 1000).getUTCHours(); if (hUTC < P.h0 || hUTC > P.h1) return 0;
    const e50 = emaArr(H, 50), e200 = emaArr(H, 200), i = H.length - 1, k = e50[i] > e200[i] ? 1 : -1;
    return Math.sign(H[i].c - e50[i]) === k ? k : 0;
  }

  MA.scalp = { detect, tendencia, P };
})(globalThis.MA = globalThis.MA || {});
