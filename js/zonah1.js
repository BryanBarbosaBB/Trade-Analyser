/* ZONA H1 (pedido do usuário em 07/12/2026): avisar quando o preço chega perto de um topo ou fundo do H1, com ou sem tendência.
   É um aviso de "fique de olho", NÃO diz COMPRAR nem VENDER: no histórico de 3,5 anos (scripts/lab25.js, 12 ativos) operar a
   virada nesses níveis, ou na zona 50–61,8% de Fibonacci do último movimento do H1, deu ~0 antes do spread (cara ou coroa) e
   −0,13 a −0,26R por operação com ele, a favor ou contra a tendência. Serve para o usuário olhar o gráfico e decidir.
     nível      topo/fundo de pivô do H1 (3 velas de cada lado) dos últimos 5 dias, ainda não rompido (nenhum fechamento além dele)
     NA ZONA    uma vela M15 fechada desde a última olhada chegou a ≤ 0,15·ATR(H1) do nível sem fechar além dele mais que 0,3·ATR(H1)
     PERTO      o preço está a ≤ 0,5·ATR(H1) do nível (a varredura passa a olhar o ativo a cada 5 min) */
(function (MA) {
  'use strict';
  const P = { piv: 3, dias: 5, tol: 0.15, rompe: 0.3, perto: 0.5 };
  const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
  const atrAt = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
  const round = (x, d) => (x == null ? null : +x.toFixed(d));
  const quando = (t) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');

  /* Topos/fundos do H1 ainda valendo no instante T (só velas fechadas). */
  function niveis(M, H, T, aH) {
    const hi = idx(H, T - 3600), out = [];
    if (hi < 20) return out;
    const fechou = M.filter((c) => c.t >= H[hi].t + 3600 && c.t + 900 <= T); // M15 depois do último H1 fechado
    for (let j = Math.max(P.piv, hi - 24 * P.dias); j <= hi - P.piv; j++) {
      if (T - H[j].t > P.dias * 86400) continue;
      for (const lado of [1, -1]) {
        let ok = true;
        for (let d = 1; d <= P.piv && ok; d++) ok = lado > 0 ? H[j].h > H[j - d].h && H[j].h > H[j + d].h : H[j].l < H[j - d].l && H[j].l < H[j + d].l;
        if (!ok) continue;
        const p = lado > 0 ? H[j].h : H[j].l;
        const alem = (c) => (lado > 0 ? c > p : c < p);
        let vivo = true;
        for (let q = j + 1; q <= hi && vivo; q++) if (alem(H[q].c)) vivo = false;
        for (const c of fechou) if (vivo && alem(c.c)) vivo = false;
        if (vivo && !out.some((x) => x.lado === lado && Math.abs(x.p - p) < 0.15 * aH)) out.push({ p, lado, t: H[j].t });
      }
    }
    return out;
  }

  /* data: { M15, H1 } com velas fechadas; desde: instante da olhada anterior (as velas M15 que fecharam depois contam como "chegou"). */
  function detect(asset, data, nowSec, desde) {
    const M = data.M15, H = data.H1, d = asset.digits;
    if (!M || !H || M.length < 20 || H.length < 40) return null;
    const i = M.length - 1, T = M[i].t + 900, hi = idx(H, T - 3600), aH = atrAt(H, hi, 14);
    if (!aH) return null;
    const preco = M[i].c, lst = niveis(M, H, T, aH);
    const novas = M.filter((c) => c.t + 900 > (desde || T - 1800) && c.t + 900 <= T).slice(-6);
    let melhor = null;
    for (const z of lst) {
      const dist = z.lado * (z.p - preco); // > 0: ainda antes do nível
      if (dist < -P.rompe * aH) continue;
      const tocou = novas.some((c) => (z.lado > 0 ? c.h >= z.p - P.tol * aH : c.l <= z.p + P.tol * aH));
      const st = tocou ? 'NA ZONA' : dist <= P.perto * aH ? 'PERTO' : null;
      if (!st) continue;
      const cand = { status: st, lado: z.lado > 0 ? 'topo' : 'fundo', nivel: round(z.p, d), nivelT: z.t, falta: round(Math.max(0, dist), d), faltaATR: round(Math.max(0, dist) / aH, 2) };
      if (!melhor || (cand.status === 'NA ZONA') > (melhor.status === 'NA ZONA') || (cand.status === melhor.status && cand.faltaATR < melhor.faltaATR)) melhor = cand;
    }
    if (!melhor) return null;
    melhor.texto = (melhor.status === 'NA ZONA' ? 'chegou no ' : 'perto do ') + melhor.lado + ' do H1 em ' + melhor.nivel + ' (' + quando(melhor.nivelT) + ')' +
      '. Fique de olho: pode ' + (melhor.lado === 'topo' ? 'virar para baixo ou romper para cima' : 'virar para cima ou romper para baixo');
    return melhor;
  }

  MA.zonah1 = { detect, niveis, P };
})(globalThis.MA = globalThis.MA || {});
