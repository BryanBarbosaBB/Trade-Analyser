# Notícias fortes

Site: https://bryanbarbosabb.github.io/Trade-Analyser/

Mostra a próxima notícia forte, a agenda de cada dia da semana, o ativo para operar e a distância do BUY STOP e do SELL STOP.
A nuvem avisa no celular (ntfy) 15 e 5 min antes. Da meia-noite às 07:00 de Brasília o aviso chega sem som.

| Arquivo | Para que serve |
|---|---|
| `js/plano.js` | ativo de cada moeda e cálculo das distâncias (site e nuvem usam o mesmo) |
| `js/app.js`, `index.html`, `css/style.css` | o site; `?dados=dados` lê uma pasta local, para testar |
| `scripts/avisos.js` | calendário, medida dos ativos e avisos |
| `scripts/agenda.sh` | grava `agenda.json` no ramo `agenda`, de onde o site lê |
| `.github/workflows/noticias.yml` | roda os avisos em corrente, sem depender do PC |
| `scripts/lab26.js`, `lab27.js` | teste do método e do tamanho do SL no histórico (precisa de `.bt-data-mt5/`, só local) |

## A conta
- Distância = 2,5 × a faixa normal das velas M5 nas 4 h antes, nunca menos que o mínimo do ativo (cerca de 5 spreads ou mais).
- SL = 1,5 × a distância. TP = a distância que rende o valor escolhido.
- Lote = risco em US$ ÷ (SL em pips × valor do pip), para baixo, de 0,01 em 0,01. Supõe contrato padrão (100.000; ouro 100 onças) e conta em dólar.
- O risco do site fica guardado em cada aparelho. O do aviso vem de `risco.json`: editar o arquivo no GitHub reinicia a nuvem sozinho.
- 1 pip = 10 pontos no MT5 (no ouro, 1 pip = US$ 0,10).

## O que o teste mostrou (`scripts/lab26.js`)
- Payroll, 15 ou 16 meses: positivo na maioria das variantes em XAUUSD, EURUSD, GBPUSD e USDJPY. Amostra pequena, e os quatro andam juntos.
- Emprego da Austrália no AUDUSD, 38 meses: entre −0,22R e +0,05R por operação, perto do zero a zero.
- Tamanho do SL no payroll (`lab27.js`, 44 operações): 1,5× a distância deu +0,51R; 2× deu +0,40R; 1× ou menos fica perto de zero ou negativo com spread aberto.
- O preço de execução na hora da notícia pode ser pior que o do teste.

Ao mudar o CSS ou o JS do site, aumente o `?v=` no `index.html` (senão o navegador usa o antigo por até 10 min).

Preço: a nuvem mede a cada 15 min, 5 min na última hora e 1 min nos últimos 20. O site lê pela API do GitHub (60 leituras por hora por aparelho) e, se não der, pelo `raw` (até 5 min de atraso).

Calendário: Forex Factory, só a semana atual. Testes: `node --test tests/*.test.js`.
O sistema antigo (varredura, sinais, IA) está no commit `d31ff0a`.
