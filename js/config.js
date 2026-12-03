/* Configuração do motor (usada pelo site, pela varredura automática e pelos scripts).
   td = símbolo no Twelve Data; pip = tamanho de 1 pip/ponto; pipValue = USD por pip por 1 lote padrão
   (aproximado; pares JPY/CAD variam com o câmbio — ajuste conforme sua corretora).
   spread = custo médio de entrada (diferença compra/venda) em preço, usado no backtest.
   NAS100/US30: o plano grátis do Twelve Data não tem os índices; usamos os ETFs QQQ/DIA como referência
   de tendência e estrutura. Antes da análise as velas do ETF são multiplicadas pela proporção índice/ETF
   (ratio; a varredura atualiza uma vez por dia com os fechamentos de `index` e do ETF, ver MA.data.toIndex),
   então preços, SL/TP e "pontos" saem na escala do índice da corretora. O lote não é calculado (pipValue 0).
   enabled = ativo com sinais. forca = par desligado (perdeu no histórico, scripts/lab14.js) que continua só no cálculo da
   força das moedas (H1), para ela ficar igual à do backtest. */
(function (MA) {
  'use strict';

  MA.DEFAULT_ASSETS = [
    { name: 'XAUUSD', td: 'XAU/USD', pip: 0.1,    pipValue: 10,  digits: 2, spread: 0.35, enabled: true },
    { name: 'NAS100', td: 'QQQ',     pip: 0.01,   pipValue: 0,   digits: 2, spread: 0.03, enabled: false, proxy: 'ETF QQQ', index: '^NDX', ratio: 41.09 },
    { name: 'US30',   td: 'DIA',     pip: 0.01,   pipValue: 0,   digits: 2, spread: 0.03, enabled: true, proxy: 'ETF DIA', index: '^DJI', ratio: 100.11 },
    { name: 'GBPJPY', td: 'GBP/JPY', pip: 0.01,   pipValue: 6.5, digits: 3, spread: 0.025, enabled: false, forca: true },
    { name: 'CADJPY', td: 'CAD/JPY', pip: 0.01,   pipValue: 6.5, digits: 3, spread: 0.025, enabled: false, forca: true },
    { name: 'AUDJPY', td: 'AUD/JPY', pip: 0.01,   pipValue: 6.5, digits: 3, spread: 0.02, enabled: true },
    { name: 'EURJPY', td: 'EUR/JPY', pip: 0.01,   pipValue: 6.5, digits: 3, spread: 0.02, enabled: true },
    { name: 'USDJPY', td: 'USD/JPY', pip: 0.01,   pipValue: 6.5, digits: 3, spread: 0.015, enabled: true },
    { name: 'EURUSD', td: 'EUR/USD', pip: 0.0001, pipValue: 10,  digits: 5, spread: 0.00012, enabled: true },
    { name: 'GBPUSD', td: 'GBP/USD', pip: 0.0001, pipValue: 10,  digits: 5, spread: 0.00015, enabled: false, forca: true },
    { name: 'AUDUSD', td: 'AUD/USD', pip: 0.0001, pipValue: 10,  digits: 5, spread: 0.00014, enabled: false, forca: true },
    { name: 'USDCAD', td: 'USD/CAD', pip: 0.0001, pipValue: 7.3, digits: 5, spread: 0.0002, enabled: true },
    { name: 'BTCUSD', td: 'BTC/USD', pip: 1,      pipValue: 1,   digits: 1, spread: 30, enabled: false },
  ];

  MA.DEFAULT_SETTINGS = {
    tdKey: '',
    geminiKey: '',
    geminiModel: 'gemini-flash-latest',
    accountSize: 10000,
    riskPct: 1,
    // TP3 = alvo fixo de 5R (lab15: treino +0,474R -> +0,513R, teste +0,623R -> +0,901R por operação)
    risk: { slBufferAtr: 0.2, slMinAtr: 0.8, slMaxAtr: 2.5, tp2MinRR: 1.5, tp3RR: 5, tp3Fixo: true },
    score: { entryMin: 75, watchMin: 55 },
    indicators: { emaFast: 50, emaSlow: 200, rsi: 14, atr: 14, adx: 14, macd: [12, 26, 9] },
    candles: { M5: 300, M15: 500, H1: 1200, D1: 400 }, // H4 é montado a partir do H1 (1200 H1 ≈ 300 H4)
    assets: MA.DEFAULT_ASSETS,
  };
})(globalThis.MA = globalThis.MA || {});
