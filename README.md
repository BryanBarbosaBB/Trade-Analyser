# Analisador de Mercado (web)

Uma página web sem login. Uma **varredura automática** roda no GitHub (a cada 15 min na abertura de Londres, a cada 30 min depois): baixa as cotações,
calcula a análise dos 7 ativos e salva o resultado. Quando aparece uma **ENTRADA**, chega uma notificação no
celular (app ntfy). O site (https://bryanbarbosabb.github.io/Trade-Analyser/) só mostra o que foi salvo, por isso
**PC e celular veem exatamente o mesmo resultado**. Tocando num ativo, abre o gráfico com zonas, suportes e
resistências, entrada, SL e TP. Embaixo do painel fica o **histórico de sinais de ENTRADA**.

> Ferramenta de estudo e apoio à decisão. **Não é recomendação de investimento.**

## Varredura automática (GitHub Actions)
| Item | Como é |
|---|---|
| Quando roda | Segunda a sexta: a cada **15 min das 04:00 às 07:45** (abertura de Londres, toda vela M15) e a cada **30 min das 08:00 às 17:30** de Brasília. Horários em `scripts/agenda.js` (escolha do `scripts/lab13.js`). |
| Madrugada | Antes das 08:00 nada é avisado. A ENTRADA da madrugada fica guardada e, às 08:00, é avisada só se o preço ainda não tocou o stop nem o TP1, com o preço de então (`scripts/lab14b.js`). |
| Ativos | XAUUSD, US30, AUDJPY, EURJPY, USDJPY, EURUSD e USDCAD. NAS100 saiu em 03/12/2026 (nenhuma ENTRADA nos últimos 12 meses). GBPJPY, CADJPY, GBPUSD e AUDUSD saíram (perderam no histórico, `scripts/lab14.js`), mas o H1 deles continua no cálculo da força das moedas. |
| Como garante o horário | O cron do GitHub atrasa e pula horários. Por isso cada rodada, ao terminar, espera o próximo horário e dispara a seguinte (uma "corrente"). Um cron de hora em hora só religa a corrente se ela cair. Rodadas "Cancelled" na lista de Actions são normais: são reservas que não foram necessárias. |
| Arquivo | `.github/workflows/varredura.yml` → `node scripts/scan.js` |
| Onde salva | Ramo **`dados`** do repositório: `scan.json` (resumo, histórico e controle de alertas) e `velas/<ATIVO>.json`. Cada rodada substitui o commit anterior, então o ramo não cresce. |
| O site | Lê o commit mais novo do ramo `dados` e, ao abrir um ativo, refaz a análise com as velas salvas (mesmo resultado da varredura). Atualiza sozinho a cada 5 min. |
| Histórico | Só os sinais dos últimos 7 dias. |
| Saída | Stop ou alvo **TP3 = 5R**; sem nenhum dos dois em 24 h, fechar no preço (igual ao backtest). |
| Abertura de NY | Sem ENTRADA das 11:00 às 13:59 de Brasília (`scripts/lab15.js`). |
| POSSÍVEL ENTRADA | Só no site e no histórico, **sem aviso no celular** (desde 03/12/2026). |
| PICO (scalping) | Setup pedido pelo usuário em 03/12/2026 (`js/pico.js`): tendência definida (EMA50/200 do H1 + EMA20 do D1), movimento de ≥ 3 ATR do M15 contra ela em 2 h até um topo/fundo de pivô do H1 dos últimos 5 dias, vela de rejeição a favor da tendência. Stop além da ponta, alvo 2R, sair em até 4 h. Aviso próprio "PICO … (scalping, não validado)", das 04:00 às 17:45 de Brasília (antes das 08:00, sem aviso). **Não validado: perdeu ~0,1R por operação no histórico (lab18).** Escolha do usuário: "se não der certo voltamos". |
| SCALPING (M5) | Pedido do usuário em 03/12/2026 (`js/scalp.js`), ao lado da ENTRADA e do PICO, que continuam iguais. Tendência pelo H1 (EMA50/200 e preço do lado da EMA50); nível = topo (na baixa) / fundo (na alta) de pivô do **M5** das últimas 4 h, ainda virgem e a até 1 ATR(H1) de um topo/fundo do H1 dos últimos 5 dias (a mistura com o H1); gatilho = primeira vela **M5** que vira a favor da tendência. No site: **👀** nível à frente, **⏳** chegou nele (com o preço do gatilho), **COMPRAR/VENDER** virou. No celular, **só a entrada**: "SCALPING: VENDER EURJPY agora", com entrada (preço do momento), stop além da ponta, alvo 1R, sair em até 60 min; um aviso por gatilho. O M5 só é buscado para os ativos com tendência firme no H1. **Não validado: perdeu ~0,2R por operação (lab21 e lab22).** |
| Vigia do PICO / SCALPING | Ativo **perto** do PICO (movimento ≥ 2 ATR chegando a ≤ 1 ATR(H1) do nível) ou do SCALPING (na zona ou a até 1,5 ATR(M5) do nível) é varrido sozinho também às :15/:45 das 08:15 às 17:45 (cerca de 1 consulta por ativo; no máximo 3 ativos, o PICO primeiro). |
| Resultado | O histórico mostra como cada sinal terminou (alvo, stop, 24 h ou aberto) e o placar em R dos últimos 7 dias. |
| Alertas | Um por ENTRADA. O mesmo ativo/setup/direção não repete enquanto o sinal continua ativo; se ele deixar de ser ENTRADA numa varredura e voltar depois, avisa de novo. A notificação abre o site direto no ativo. |
| Consultas | Só busca as velas que podem ter mudado (M15 a cada rodada, H1 a cada hora, D1 uma vez por dia); QQQ/DIA só no pregão americano. Cerca de 410 por dia (teste `orçamento` em `tests/scan.test.js`), abaixo do limite grátis de 800. Cada *Run workflow* manual gasta até 36 a mais. |

### Configurar (uma vez)
No GitHub: **repositório → Settings → Secrets and variables → Actions → New repository secret**:
- `TD_KEY`: chave da Twelve Data (https://twelvedata.com/account/api-keys).
- `GEMINI_KEY`: chave do Gemini, para os botões da IA (https://aistudio.google.com/apikey).
- `NTFY_TOPIC`: tópico do app ntfy (o mesmo assinado no celular).
- `TELEGRAM_TOKEN` e `TELEGRAM_CHAT` (opcionais): os avisos também chegam no Telegram. Crie um bot no @BotFather (token), mande /start para ele e pegue o seu chat id (por exemplo com o @userinfobot).

Para testar na hora: **Actions → Varredura → Run workflow**. Para testar só a notificação no celular: **Actions → Teste de notificação → Run workflow**.

Observações:
- Em **Actions** sempre há uma rodada da Varredura "em andamento": é a corrente esperando o próximo horário. Não cancele.
- Em repositório público, o GitHub desliga o cron de reserva depois de 60 dias sem commits (a corrente continua). Se ele avisar por e-mail, clique em *Enable workflow* em **Actions**.
- Se a varredura falhar, o GitHub manda e-mail e o site continua mostrando a última varredura boa.
- Teste local do site com dados de uma pasta: `python -m http.server 8770` e abra `http://127.0.0.1:8770/?dados=pasta`.

## Botões manuais do site
Nenhuma chave fica no site. O botão publica um pedido num tópico do ntfy; a rodada do GitHub Actions que está sempre esperando o próximo horário executa com os secrets e salva no ramo `dados` (`scripts/comandos.js`). Funciona igual em qualquer aparelho.

| Botão | O que faz |
|---|---|
| **Atualizar &lt;ATIVO&gt;** (no detalhe do ativo) | Varre só aquele ativo (cerca de 3 consultas). Os outros ficam com a análise anterior. |
| **Varrer agora** | Varre os 7 ativos na hora, em qualquer horário. Vale para todos os aparelhos, entra no histórico e notifica ENTRADA. Só usa a cota que sobra da varredura automática (no máximo 790 consultas/dia no total; fim de semana fica livre). |
| **Ranking IA** / **Analisar com IA** | O Gemini comenta os números do motor (precisa do secret `GEMINI_KEY`). Não cria preço nem ENTRADA. Até 40 por dia. |

Se a nuvem estiver trocando de rodada, o pedido espera na fila até ~5 min. O tópico de pedidos é público: quem ler o código pode pedir uma varredura, mas só dentro desses limites e sem acesso a nada mais.

**Falta:** cada ativo que não é ENTRADA mostra o que ainda falta. O score mede a qualidade da área supondo a entrada nela; score alto sem gatilho não é sinal.

## Como funciona
| Parte | O que faz |
|---|---|
| `scripts/scan.js` | Varredura automática: busca M15, H1 e D1 na **Twelve Data**, monta o H4 a partir do H1, roda o motor e salva no ramo `dados`. NAS100/US30 usam os ETFs **QQQ/DIA** (os índices não estão no plano grátis), convertidos para a escala do índice pela proporção do último fechamento (^NDX ÷ QQQ, ^DJI ÷ DIA, do Yahoo Finance, uma vez por dia); o lote não é calculado. |
| `js/data.js` | Leitura e conversão das velas e montagem do H4 |
| `js/indicators.js` | EMA 50/200, RSI(14), MACD, ATR(14) e ADX, com suavização de Wilder, como no TradingView e no MT5 |
| `js/analysis.js` | Topos e fundos, tendência por timeframe, S/R agrupados, zonas de oferta e demanda, máx./mín. do dia e da semana anteriores, sessões, divergência de RSI |
| `js/setups.js` | Setups **Pullback na tendência** e **Rompimento com reteste**, score de 0 a 100 e status ENTRADA / OBSERVAR / SEM SETUP |
| `js/risk.js` | SL além da invalidação mais 0,2 ATR, limitado entre 0,8 e 2,5 ATR. TP1 = 1R, TP2 = próximo nível com R:R ≥ 1,5, TP3 = 5R fixo (`tp3Fixo` em config.js; lab15). Também calcula o lote. |

**Composição do score:** alinhamento D1/H4 vale 30, qualidade da zona 20, momento (RSI/MACD) 15, R:R até o nível contrário 15, volatilidade 10 e sessão 10.

## Backtest
```
set TD_KEY=sua_chave_twelve_data
node scripts/backtest.js            (todos os ativos; ou: node scripts/backtest.js XAUUSD EURJPY)
```
O script reproduz o motor vela a vela, sem olhar o futuro. Para cada gatilho ele simula 5 saídas (0,5R, TP1, TP2, TP3 e parcial), desconta o spread e permite uma posição por ativo. Depois escolhe o melhor filtro nos primeiros 70% do período e mede nos 30% finais, que a escolha nunca viu.

Resultado de 13/11/2026 (forex e ouro: cerca de 46 dias; QQQ/DIA: cerca de 9 meses; 12 ativos):
| Regra | Trades | Acerto | Média | Total | Pior queda |
|---|---|---|---|---|---|
| Todos os gatilhos, sem filtro (saída parcial) | 1518 | 49% | −0,13R | −198R | 210R |
| Alvo curto de 0,5R (gatilhos sem filtro) | 2169 | 63% | −0,17R | −367R | 375R |
| **ENTRADA + D1/H4 alinhados, saída TP3 (regra atual)** | 26 | 38% | **+0,35R** | +9,1R | 5,6R |

Leitura: os gatilhos sozinhos perdem dinheiro; só os filtros tornam o resultado positivo. Acertar mais (alvo curto) dá prejuízo; o lucro veio de **deixar os ganhos correrem** (TP3). A amostra ainda é pequena, então a demo é a prova real.

### Backtest com 3,5 anos do MT5 (13/11/2026)
Para rodar: `python scripts/export_mt5.py 3` e depois `node scripts/backtest.js --mt5`. Os dados vêm da demo MetaQuotes, com horário de verão tratado e spread conservador.

| Regra | Trades | Acerto | Média | Total | Pior queda |
|---|---|---|---|---|---|
| Todos os gatilhos, sem filtro (TP3) | 19.351 | 28% | −0,08R | −1.500R | 1.558R |
| Alvo curto 0,5R (sem filtro) | 42.217 | 66% | −0,10R | −4.358R | 4.369R |
| Regra atual (ENTRADA), 12 ativos, TP3 | 565 | 30% | −0,01R | −4,9R | 46,5R |
| Regra atual só em XAUUSD, NAS100, US30, EURJPY, EURUSD: **teste 2025-26** (ativos escolhidos só com 2023-24) | 150 | 32% | **+0,16R** | +24,4R | 20,4R |

Leitura: no período longo, a regra nos 12 ativos fica no zero a zero. O resultado positivo dos 46 dias foi do momento. Escolhendo os ativos com dados antigos e testando no período novo sobra uma vantagem pequena (+0,16R), que ainda pode ser sorte estatística, com quedas de até 20R.

### Afrouxar a regra ajuda? (25/11/2026, `scripts/lab3.js`, mesmos dados, saída TP3)
| Regra (12 ativos) | Treino (até 06/2025) | Teste (07/2025–11/2026) |
|---|---|---|
| ENTRADA, checando a cada 30 min (atual) | −0,05R | +0,03R |
| ENTRADA, checando a cada 15 min | −0,07R | −0,13R |
| Score ≥ 75 sem gatilho, a mercado | −0,09R | −0,14R |
| Score ≥ 85 sem gatilho, a mercado | −0,05R | +0,07R |
| Score ≥ 75 sem gatilho, ordem limite na área | −0,03R | −0,07R |
| Gatilho bloqueado pelas travas | −0,08R | −0,13R |

Leitura: nenhuma alternativa deu lucro no treino e no teste ao mesmo tempo. A varredura de 30 min perde 29% dos episódios de ENTRADA, mas os sinais de :15/:45 não foram melhores. A regra ficou como estava.

### ZONA H1 (07/12/2026, `js/zonah1.js`, pedido do usuário)
Aviso de **"fique de olho"** quando o preço chega num topo ou fundo do H1 (pivô de 3 velas de cada lado, dos últimos 5 dias, ainda não rompido), com ou sem tendência. Não diz COMPRAR nem VENDER.
- **NA ZONA:** uma vela M15 chegou a ≤ 0,15 ATR do H1 do nível, sem fechar além dele mais que 0,3 ATR. Vai ao celular uma vez por nível, com prioridade 3 (mais discreta que a ENTRADA).
- **PERTO:** o preço está a ≤ 0,5 ATR do H1 do nível. Só aparece no site, e o ativo entra na vigia de 5 min (depois dos de SCALPING/PICO).
- **`scripts/lab25.js`** (12 ativos, 3,5 anos): operar a virada nesses níveis, ou na zona 50–61,8% de Fibonacci do último movimento do H1, a favor, contra ou sem filtro de tendência, com alvo de 1 a 3R. Resultado: 0 de 18 variantes positivas; −0,13 a −0,26R por operação com spread, ~0 sem spread.
- Frequência no histórico: ~9 avisos por dia útil nos 7 ativos.

### Notícias (calendário econômico, 30/11/2026, `js/news.js`)
A varredura baixa o calendário semanal grátis do Forex Factory (no máximo a cada 3 h) e guarda as notícias de impacto alto e médio em `scan.json → calendario`.
- **Trava:** notícia de impacto **alto** de uma moeda do ativo, de 30 min antes até 30 min depois, impede ENTRADA e POSSÍVEL ENTRADA. O motivo aparece em "Falta". Ouro, NAS100 e US30 seguem o USD.
- **Avisos:** ENTRADA/POSSÍVEL ENTRADA com notícia forte da moeda nas próximas 4 h trazem "Atenção: notícia forte …".
- **Aviso 30 min antes** (`scripts/noticias.js`): cada notícia de impacto alto das moedas dos ativos gera um aviso no celular 30 min antes, com os ativos afetados. Roda na espera entre varreduras, só das 08:00 às 18:00 de Brasília, e confere no próprio tópico do ntfy para não repetir.
- **MODO NOTÍCIA** (`scripts/reacao.js`, 04/12/2026, pedido do usuário, **não validado**): dos 5 aos 15 min depois de cada notícia forte (08:00–17:59 de Brasília), a nuvem olha os preços a cada 1 min (câmbio do Yahoo, ouro da Twelve Data). Se a moeda da notícia andou ≥ 2 ATR do M5 em média, junto em ≥ 75% dos pares (EURUSD, GBPUSD, AUDUSD, USDJPY, USDCAD, XAUUSD), manda um aviso "NOTÍCIA: VENDER USDCAD, COMPRAR EURUSD…" com entrada, stop no preço de antes da notícia, alvo 1R e saída em até 60 min. `scripts/lab23.js`: 331 anúncios das 08:30 de NY, nenhuma das 48 variantes ganhou no treino e no teste (−0,02R a −0,6R por operação; o salto costuma voltar).
- **MODO NOTÍCIA RÁPIDO** (`vigiaRapida` em `scripts/reacao.js`, 09/12/2026, pedido do usuário, **não validado**): em TODA notícia de alto impacto (07:00–17:59 de Brasília) com número saindo na hora (entrevistas e discursos ficam fora), foca no melhor ativo da moeda (`ATIVO_NOTICIA` em `scripts/noticias.js`: USD → XAUUSD, EUR → EURUSD, GBP → GBPUSD, JPY → USDJPY, CAD → USDCAD, AUD → AUDUSD, NZD → NZDUSD, CHF → USDCHF; duas moedas no mesmo horário: a primeira dessa ordem) e olha o preço ao vivo (Twelve Data `/price`) a cada 20 s nos 2 primeiros minutos e a cada 1 min até o 7º. Se andou ≥ 2 ATR do M5 desde o preço de antes, avisa na hora "NOTÍCIA: COMPRAR/VENDER <ATIVO>" (stop no preço de antes, alvo 1R). O aviso de 30 min antes já diz "→ operar <ATIVO>". ~13 consultas por notícia, reservadas na cota da vigia. A rodada da corrente que trocaria entre 10 min antes e 7 min depois da notícia segura a vez até o fim dela, e a varredura completa que ficou para trás roda logo em seguida (`scripts/agenda.js`).
- **RESULTADO INSTANTÂNEO do Fed** (`scripts/resultado.js`, 09/12/2026, pedido do usuário): na decisão de juros do FOMC, a nuvem consulta a cada 1 s (de 5 s antes até 4 min depois) o comunicado no site oficial (`federalreserve.gov/newsevents/pressreleases/monetaryAAAAMMDDa.htm`), lê "decided to lower/raise/maintain … to X to Y percent", compara com o esperado do Forex Factory e avisa: "FED: SUBIU os juros (4–4,25%), como esperado" ou "MAIS DURO/BRANDO que o esperado -> ouro tende a cair/subir". BLS (CPI, payroll) e Banco do Canadá bloqueiam acesso automático (403), por isso só o Fed.
- **Site:** quadro "Notícias das próximas 24 h", próxima notícia forte em cada ativo, e lista de notícias no detalhe. No histórico, a coluna **Agora** mostra onde o preço está em relação à entrada do sinal, em R.
- **IA:** recebe o calendário do ativo e só pode citar as notícias que estão nele.
- Não há histórico de notícias para backtest: a trava é proteção de risco, não um filtro validado.

### Segunda rodada (01/12/2026, `scripts/lab8.js`, `lab8b.js`, `lab8c.js`, mesmos dados MT5)
Base: ENTRADA com fixing e VIX (lab7). Limiares definidos antes de rodar.

**Saídas** (todas piores que o TP3; a saída continua no TP3):

| Saída | Treino | Teste |
|---|---|---|
| TP3 (atual) | −0,008R | **+0,116R** |
| Stop na entrada ao atingir +1R / +1,5R | −0,056R / −0,050R | −0,076R / −0,002R |
| Stop móvel 1R atrás da máxima | −0,093R | −0,086R |
| Alvo fixo 1R | −0,107R | −0,113R |
| Limite de 8 h | −0,015R | +0,009R |
| Metade no TP1 + resto no TP3 | −0,082R | −0,095R |

**Filtros** (`js/macro.js`, adotados os três; cada um sozinho melhorou treino e teste):

| Filtro | Treino | Teste |
|---|---|---|
| Base | −0,008R | +0,116R |
| A força das moedas em 24 h a favor (12 h a 72 h também positivos no treino) | +0,094R | +0,138R |
| B dólar (DXY) a favor da média de 20 dias | +0,005R | +0,160R |
| J sazonalidade de horário (Breedon & Ranaldo 2013) | +0,023R | +0,205R |
| **A + B + J (em uso)** | **+0,092R** | **+0,296R** |
| Sem "mesma aposta" (sinal repetindo a exposição de outro aberto) | −0,012R | +0,017R (reprovado) |

- Com os três filtros: cerca de 0,3 a 0,4 ENTRADA por dia útil, 6 de 7 semestres melhores que a base.
- O gatilho barrado só pelo horário (J) vira POSSÍVEL ENTRADA, com o motivo. Os filtros não salvam a POSSÍVEL ENTRADA, que continua negativa (lab8b).
### Terceira rodada e auditoria (01/12/2026, `scripts/lab12.js`, `lab12b.js`, `lab13.js`)

Regra definida antes de rodar: o filtro entra só se melhora a média em R no treino **e** no teste, mantém ≥ 50% dos sinais e melhora em ≥ 4 de 7 semestres.

| Ideia | Treino | Teste | Semestres | Resultado |
|---|---|---|---|---|
| Produção (antes) | +0,092R | +0,296R | — | — |
| EXT: preço esticado (D1 > 2,5 ATR da EMA20, a favor) | +0,199R | +0,326R | 5/7 | **aprovada** (também com 2 e 3 ATR) |
| STOP: stop menor que o ATR(14) do M15 | +0,093R | +0,345R | 4/7 | **aprovada** |
| **EXT + STOP** | **+0,190R** | **+0,384R** | **7/7** | **em produção** (também sem POSSÍVEL) |
| Momento D1 20/60 dias, volatilidade, número redondo, dia esgotado, força em 3 prazos ou com folga | — | — | ≤ 3/7 | reprovadas |
| Eficiência da tendência H1 | +0,203R | +0,613R | 4/7 | reprovada (corta 57% dos sinais) |

Agenda (`lab13.js`, sinais com todos os filtros pela vela do gatilho): 04:00–08:00 de Brasília +0,514R treino / +0,841R teste, e nenhuma varredura olhava esse horário; :00/:30 das 08–18 h +0,097R / +0,316R; :15/:45 das 08–18 h −0,037R / −0,446R. A agenda passou a varrer a cada 15 min das 04:00 às 07:45 e a cada 30 min depois.

Correções da auditoria:
- As velas de sábado e domingo da Twelve Data saem, porque o MT5 do backtest não tem. Elas baixavam o ATR e criavam níveis falsos na segunda.
- A força das moedas é calculada com o H1 de todos os pares buscado antes, todos na mesma hora fechada, como no laboratório.
- Velas velhas (ETF fora do pregão, busca que falhou) não geram aviso.
- Um alerta só é marcado como enviado se o ntfy ou o Telegram responderam. Se nenhum respondeu, tenta de novo na próxima varredura.
- Uma ENTRADA já avisada que alterna com POSSÍVEL não avisa de novo.

Ainda diferente do backtest: o D1 da Twelve Data fecha às 00:00 UTC e o do MT5 às 21/22 UTC.

### Quarta rodada (02/12/2026, `scripts/lab14.js`, `lab14b.js`, `lab14c.js`)

ENTRADA de produção com todos os filtros, TP3, uma posição por ativo.

| Ativo | Treino | Teste | Total |
|---|---|---|---|
| XAUUSD | +0,195R (21) | +0,895R (11) | +13,9R |
| NAS100 | +0,745R (26) | −0,707R (4) | +16,6R |
| US30 | +0,387R (26) | +0,336R (24) | +18,2R |
| EURUSD | +1,198R (10) | +0,913R (4) | +15,7R |
| USDCAD | −0,224R (13) | +1,997R (4) | +5,1R |
| USDJPY | +0,779R (13) | +0,057R (6) | +10,4R |
| AUDJPY | +0,112R (19) | +0,177R (6) | +3,2R |
| EURJPY | +0,039R (9) | +0,321R (9) | +3,2R |
| GBPJPY | −0,658R (13) | +0,185R (5) | −7,7R (saiu) |
| CADJPY | −0,403R (17) | +0,396R (9) | −3,2R (saiu) |
| AUDUSD | −0,873R (5) | −0,001R (6) | −4,4R (saiu) |
| GBPUSD | −0,485R (4) | −0,036R (4) | −2,0R (saiu) |

Saíram os pares com resultado total negativo em 3,5 anos: de +68,9R para +86,3R, de 268 para 205 operações (cerca de uma a cada 4 dias úteis). Amostras pequenas por ativo: a escolha olha o passado e pode não se repetir. Os pares JPY não foram os melhores: treino −0,039R, teste +0,251R, contra +0,345R e +0,466R dos outros.

- Madrugada: sinais das 04:00–08:00 entrando às 08:00 só se ainda não tocaram stop nem TP1: +0,186R treino (23) / +0,678R teste (13). Metade já tinha se resolvido antes das 08:00.
- Noite (18:00–21:00 de Brasília, entre Nova York e a Ásia): +0,616R treino (12) / −1,171R teste (7). Reprovada: continua sem sinal.

- Contra o fluxo (força das moedas ou DXY contra a operação) não sai nem como POSSÍVEL ENTRADA: essas perderam −0,087R no treino e −0,094R no teste por operação, e os gatilhos de ENTRADA barrados por isso −0,256R/−0,032R (`scripts/lab11.js`).
- Taxa de acerto × lucro (`scripts/lab10.js`): alvo de 0,5R acerta 69% e alvo de 1R 49%, mas os dois perdem dinheiro; o TP3 acerta 33–36% e é o único bem positivo (precisa de 29% para empatar). Pior sequência no histórico: 14 stops seguidos.
- Baixar o score mínimo para 70 ou 65 com os filtros piorou o teste (+0,212R e +0,120R; lab8c). Fica em 75.
- Nenhuma faixa de horário perdeu em treino e teste ao mesmo tempo o bastante para ser cortada.

### Quinta rodada (03/12/2026, `scripts/lab15.js`)

ENTRADA de produção nos 8 ativos, com a agenda real (toda vela das 04:00 às 08:00 e só :00/:30 depois), uma posição por ativo. Regra igual ao lab12, fixada antes: filtro aprovado se melhora treino **e** teste, mantém ≥ 50% dos sinais e melhora em ≥ 4 semestres; saída aprovada se melhora treino e teste.

| Regra | Sinais | Acerto | Treino | Teste | Total |
|---|---|---|---|---|---|
| Produção (antes) | 177 | 41% | +0,474R | +0,623R | +93,0R |
| Alvo fixo 2R / 3R / 4R | — | 44% / 41% / 36% | +0,176 / +0,393 / +0,421 | +0,333 / +0,587 / +0,660 | reprovados |
| **Alvo fixo 5R** | 175 | 36% | **+0,513R** | **+0,901R** | +113,1R (7 de 8 semestres) |
| Alvo 6R / 8R | — | 34% | +0,442 / +0,584 | +0,830 / +0,639 | — |
| **Sem gatilho das 11:00–13:59 de Brasília** | 136 | 45% | **+0,602R** | **+0,923R** | +97,0R |
| **Os dois (em produção)** | 135 | 39% | **+0,685R** | **+1,177R** | +115,6R |
| Só Rompimento, score ≥ 85, caminho livre ≥ 1,5R/2R, sem segunda, sem sexta | — | — | — | — | reprovados |

- Das 11:00 às 13:59 de Brasília (abertura de Nova York) os sinais acertaram só 27%: −0,031R no treino e −0,369R no teste.
- Com o alvo de 5R, 35 de 200 sinais chegam ao alvo, 115 param no stop e 50 fecham em 24 h no preço. O ganho vem de deixar a operação correr até 24 h.
- Semana real (25/11–02/12): as ENTRADAs avisadas somaram cerca de +4R (EURUSD +3,2R, USDJPY +3,9R, três stops); as POSSÍVEIS, 12 stops e 4 ganhos. Por isso a POSSÍVEL saiu do celular.

### Busca automática por mais entradas (03/12/2026, `scripts/lab16.js`)

Pedido: pelo menos 2 ENTRADAs por dia. Busca automática (reinícios + mutação, cada candidata comparada com a melhor até ali) sobre os 60 mil gatilhos do MT5, 12 ativos, combinando ativos, setup, status, score, alinhamento, caminho livre, horas, força das moedas, DXY, horário J, fixing+VIX, preço esticado, stop/ATR, eficiência da tendência, volatilidade, dia da semana, alvo de 0,75R a 5R e tempo máximo de 2 h a 24 h. Cerca de 480 mil regras avaliadas em 12 buscas.
Treino até 2024, validação em 2025 e **reserva 2026 (jan–nov) nunca usada na busca**.

| Busca | Melhores encontradas (treino / validação) | Reserva 2026 |
|---|---|---|
| ≥ 2/dia, livre | ~3/dia, +0,70R por dia nos dois | **todas perderam** (−0,26 a −0,67R/dia): todas eram "só compra" em ouro/índices, a alta de 2023–25 |
| ≥ 2/dia, sem escolher direção, todo semestre positivo | ~2,5/dia, +0,29 a +0,42R/dia | −0,29 a 0,00R/dia |
| ≥ 1/dia e ≥ 0,3–0,5/dia, mesmas exigências | ~1,2–1,7/dia, +0,25 a +0,47R/dia | todas negativas (−0,06 a −0,42R/dia) |
| Regra de produção (lab15), ~0,15/dia | +0,105 / +0,086R/dia | **+0,214R/dia** (+1,9R por operação, 25 operações) |

Leitura: regras com muitas entradas acharam o mercado de 2023–25, não uma vantagem que se repete. Só a regra estrita ganhou em 2026 (amostra pequena, e 2026 já tinha sido olhado nos labs 12–15). Mais entradas por dia sem afrouxar a regra só vêm de **mais ativos** com a mesma regra.

### Scalping (03/12/2026, `scripts/lab17.js`)
Stop menor (100%, 50% e 33% do stop do motor), alvo de 0,5R a 2R e saída em até 1–2 h, com spread. Treino até 06/2025, teste depois.
- ENTRADA de produção: no máximo +0,08R treino / +0,05R teste por operação (contra +0,5R / +0,9R com o alvo de 5R em 24 h). Com stop de 33% do normal: −0,11R a −0,33R no teste.
- Todos os gatilhos com D1/H4 a favor em Londres/NY (~6,5 por dia): **as 24 combinações perderam nos dois períodos** (−0,05R a −0,39R por operação). Com stop curto o spread pesa mais e o ruído do M15 bate o stop.
Reprovado: a vantagem do sistema está em deixar a operação correr, não em sair rápido.

### Pico contra a tendência até os topos/fundos anteriores (03/12/2026, `scripts/lab18.js`)
Pedido do usuário (trade no XAUUSD): tendência de baixa, o preço sobe forte até a região dos últimos topos e vira; venda a favor da tendência (e o espelho na alta). Detector: tendência pela EMA50/200 do H1 e EMA20 do D1, pico de ≥ 1,5/2/3 ATR(M15) contra ela em 2 h ou 4 h, ponta a ≤ 0,3 ATR(H1) de um pivô do H1 dos últimos 5 dias, vela M15 de rejeição a favor da tendência, stop além da ponta. Saídas de 1R em 2 h até 5R em 24 h.
- 5 a 25 sinais por dia nos 12 ativos, mas **as 35 combinações perderam no treino e no teste** (−0,06R a −0,21R por operação).
- **Sem spread, o padrão dá cara ou coroa:** 50% de acerto no alvo de 1R, cerca de 0,00R por operação; o custo é que faz perder.
Reprovado. Também não justifica varrer a cada 15 min os ativos "perto do pico".

### SCALPING curto no M5, com a mistura do H1 (03/12/2026, `scripts/lab21.js` e `scripts/lab22.js`)
O usuário perguntou se o SCALPING do topo do H1 era scalping de verdade (o nível ficava a 1–2 ATR do H1 do preço) e pediu o foco no M1/M5.
- **lab21 (máquina de estados, M5, 7 ativos, 15 meses):** nível = topo/fundo do M5 das últimas 2–4 h, gatilho na vela M5, saída em 30–60 min. São 23 a 29 entradas por dia, mas as 12 combinações perderam: **−0,16R a −0,22R por operação com o spread**; sem spread, −0,02R a −0,04R (48% de acerto no alvo 1R). No M5 o spread come em média **0,16R por operação**; no M1 (stop ~2,2× menor) seria ~0,35R. Não há histórico de M1 aqui.
- **lab22 (o código do site avaliado só nos horários da varredura, a cada 15 min, entrando no preço do momento):** tendência do H1, −0,20R no teste; + D1, −0,20R; nível do M5 a até 1 ATR(H1) de um topo do H1 (a mistura escolhida, ~11/dia), −0,21R; a até 0,5 ATR(H1), −0,21R; alvo 1,5R ou 2R, −0,20R a −0,21R.
No ar por escolha do usuário, marcado como não validado; o placar "SCALPING M5" do histórico mostra o resultado real.

### SCALPING: subir até o topo anterior, leve reversão e venda (03/12/2026, `scripts/lab19.js` e `scripts/lab20.js`)
Pedido do usuário: em tendência de venda, ficar de olho no topo anterior; se o preço subir até ele, esperar a primeira leve reversão e vender (e o espelho na alta), sem exigir o pico forte do lab18. Pediu também para olhar o M1 e o M5.
- **lab19 (M5 do MT5, 7 ativos, ago/2025–nov/2026, treino 60% / teste 40%):** 5 a 8 entradas por dia, mas todas as 30 combinações perderam no treino e no teste. Gatilho na vela M5: −0,08R a −0,21R por operação. Gatilho na vela M15: −0,05R a −0,14R. **Sem spread, dá cara ou coroa** (48% de acerto no alvo 1R, −0,03R a +0,03R). O M5 é pior que o M15 porque o stop fica curto e o spread pesa mais.
- **M1:** não há histórico de M1 aqui (o MT5 não está instalado neste PC). Com stop ainda menor, o custo pesaria mais que no M5.
- **lab20 (o código do site, `js/scalp.js`, vela a vela nos 3,5 anos dos 11 ativos):** cerca de 3 entradas por dia; treino −0,04R e teste −0,11R por operação; 6 de 8 semestres negativos; só US30 e USDJPY positivos.
No ar por escolha do usuário, marcado como não validado, com placar próprio no histórico. O gatilho fica no M15 (o M5 perdeu mais e custaria uma consulta a mais por ativo a cada varredura).

### Ideias da pesquisa (01/12/2026, `scripts/lab7.js`, mesmos dados MT5, saída TP3)
Pesquisa em artigos acadêmicos, projetos abertos e ferramentas pagas. As ferramentas pagas (LuxAlgo, TrendSpider, Autochartist, sinais MQL5) não têm prova independente de vantagem. Cada ideia virou um filtro da ENTRADA, com limiares fixados antes do teste:

| Filtro (fonte) | Treino | Teste | Resultado |
|---|---|---|---|
| ENTRADA atual | −0,043R | +0,050R | — |
| Números redondos como obstáculo (Osler 2003) | −0,200R | +0,067R | reprovado |
| **Fixing de Londres, 15:30–16:30 (Krohn et al. 2024)** | −0,037R | +0,067R | **adotado** |
| Momentum intradiário nos índices (Gao et al. 2018) | −0,053R | +0,056R | reprovado |
| D1 de 60 e 250 dias a favor (Moskowitz et al. 2012) | −0,068R | +0,005R | reprovado |
| Volatilidade entre p20 e p90 | −0,069R | +0,034R | reprovado |
| **VIX > 1,10 × média de 20 dias: sem compra arriscada (Brunnermeier et al. 2008)** | −0,015R | +0,094R | **adotado** |
| Fixing + VIX juntos | −0,008R | **+0,116R** | em uso |

Leitura: os dois filtros adotados cortam poucos sinais (64 de 565), justamente os que perderam (os do VIX tiveram média de −0,46R). O ganho é pequeno e a amostra cortada é pequena: são travas de risco com base em pesquisa, não uma fórmula mágica. A ENTRADA continua perto do zero a zero no treino.

**Ásia desligada (01/12/2026):** os sinais da noite perderam no backtest (−0,20R no treino) e na semana real (5 stops em 6). O painel continua mostrando a análise, sem sinal.

### Entrar a mercado ou esperar recuo? (30/11/2026, `scripts/lab6.js`, mesmos dados MT5)
Ordem limite depois do gatilho, em entrada − f·R (compra; + na venda), mesmo SL e TP3, resultado em R da própria operação (sinal não executado = 0):

| ENTRADA | Executa | Treino por sinal | Teste por sinal |
|---|---|---|---|
| A mercado (regra atual) | 100% | −0,03R | **+0,14R** |
| Limite −0,25R, 8 velas | 77% | −0,06R | +0,05R |
| Limite −0,33R, 16 velas | 76% | −0,16R | +0,09R |
| Limite −0,5R, 8 velas | 57% | −0,07R | −0,11R |

Leitura: esperar o recuo piorou em todas as variantes, também na POSSÍVEL ENTRADA. Os sinais bons costumam seguir direto sem recuar (a ordem não executa), e os que recuam até o preço melhor são mais vezes os que acabam no stop. A entrada continua a mercado no gatilho.

### POSSÍVEL ENTRADA (30/11/2026, `scripts/lab5.js`, mesmos dados, saída TP3)
A pedido do usuário, gatilhos com D1 e H4 a favor, em Londres/NY, que não passaram em tudo (score ou travas) viram **POSSÍVEL ENTRADA**: aviso próprio (prioridade menor no ntfy), com o motivo de não ser ENTRADA e o aviso de que não é validada. No máximo um aviso a cada 2 h por ativo/setup/direção.

| Regra (12 ativos) | Avisos/dia | Treino (até 06/2025) | Teste (07/2025–11/2026) |
|---|---|---|---|
| ENTRADA (regra atual) | 0,6 | −0,04R | +0,05R |
| POSSÍVEL ENTRADA | ~5–6 | −0,04R | **−0,12R** |
| Qualquer gatilho na sessão (1ª versão) | ~18 | −0,06R | −0,11R |

Leitura: nenhuma variante de POSSÍVEL ENTRADA (por score, por trava, por caminho livre, por setup) deu lucro. Ouro, NAS100 e US30 ficaram perto do zero (+0,09R treino, −0,01R teste); os outros ativos perderam.

## Testes
```
node --test tests/*.test.js   # motor, varredura, notícias, modo notícia e zona H1 (83 testes)
node scripts/smoke.js SUA_CHAVE XAUUSD  # análise com dados reais no terminal
```
