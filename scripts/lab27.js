/* Lab 27 (16/12/2026): tamanho do SL (2 / 1,5 / 1 / 0,5 × a distância), TP = 1,5 × SL, payroll (1ª sexta, 08:30 NY), M5, saída em 30 min.
   custo = 3 ou 6 spreads normais. ruim/bom = como ler a vela M5 que toca SL e TP (nos SL de 1× ou menos o M5 não decide).
   Uso: node scripts/lab27.js */
const fs=require('fs'),D=__dirname+'/../.bt-data-mt5/M5/';const med=a=>[...a].sort((x,y)=>x-y)[a.length>>1];
const A={XAUUSD:[.35,.1,30],EURUSD:[.00012,.0001,7],GBPUSD:[.00015,.0001,8],USDJPY:[.015,.01,8]};
const ny=t=>Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',weekday:'short',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(new Date(t*1e3)).map(x=>[x.type,x.value]));
const T={};
for(const a in A){const [sp,pip,min]=A[a],m=JSON.parse(fs.readFileSync(D+a+'.json'));const E=[];
for(let i=48;i<m.length-7;i++){const h=new Date(m[i].t*1e3).getUTCHours();if(m[i].t%3600!==1800||(h!=12&&h!=13))continue;const l=ny(m[i].t);if(l.hour=='08'&&l.minute=='30'&&l.weekday=='Fri'&&+l.day<=7)E.push(i)}
for(const f of [2,1.5,1,.5])for(const modo of ['ruim','bom'])for(const cs of [3,6]){let n=0,s=0,g=0;
for(const i of E){const d=Math.max(min*pip,2.5*med(m.slice(i-48,i).map(c=>c.h-c.l))),R=f*d,tp=1.5*R,o=m[i].o,cu=cs*sp;let L=0,r=null;
for(let j=i;j<i+6&&r==null;j++){const c=m[j],ent=!L;if(!L){const u=c.h>=o+d,b=c.l<=o-d;if(u&&b){L=1;r=-1;break}if(u)L=1;else if(b)L=-1;else continue}
const e=o+L*d,perde=L>0?c.l<=e-R:c.h>=e+R,ganha=L>0?c.h>=e+tp:c.l<=e-tp;
if(perde&&ganha)r=modo=='ruim'?-1:1.5;else if(ganha)r=1.5;else if(perde&&!(ent&&modo=='bom'))r=-1}
if(!L)continue;if(r==null)r=L*(m[i+5].c-(o+L*d))/R;r-=cu/R;n++;s+=r;if(r>0)g++}
const k=f+'|'+cs+'|'+modo;(T[k]??=[]).push([a,n,s,g])}}
for(const k in T){const x=T[k],n=x.reduce((q,y)=>q+y[1],0),s=x.reduce((q,y)=>q+y[2],0),g=x.reduce((q,y)=>q+y[3],0);console.log('SL',k.split('|')[0]+'D custo',k.split('|')[1]+'sp',k.split('|')[2].padEnd(4),n,'ops',(s/n).toFixed(2)+'R','acerto',Math.round(100*g/n)+'%','|',x.map(y=>y[0]+' '+(y[2]/y[1]).toFixed(2)).join(' '))}
