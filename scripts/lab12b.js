/* Lab 12b: robustez dos aprovados no lab12 (EXT e STOP): outros limites e a combinação. Uso: node scripts/lab12b.js */
const { pick, linha, stopOk } = require('./lab12.js');
const { V } = require('./lab8.js');
const sgn = (s) => (s.dir === 'compra' ? 1 : -1);
const idx = (c, t) => { let lo = 0, hi = c.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; } return a; };
const atr = (c, i, n) => { if (i < n) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(c[j].h - c[j].l, Math.abs(c[j].h - c[j - 1].c), Math.abs(c[j].l - c[j - 1].c)); return s / n; };
const ema = (c, i, n) => { if (i < n * 3) return null; const k = 2 / (n + 1); let e = c[i - n * 3].c; for (let j = i - n * 3 + 1; j <= i; j++) e = c[j].c * k + e * (1 - k); return e; };
const extK = (lim, n = 20) => (s) => { const d = V[s.asset].D1, i = idx(d, s.t - 86400); const e = ema(d, i, n), a = atr(d, i, 14); if (!e || !a) return true; return !(sgn(s) * (d[i].c - e) > lim * a); };
console.log('\n== robustez EXT ==');
for (const k of [1.5, 2, 2.5, 3, 3.5]) linha('EXT' + k, extK(k));
linha('EXT50', extK(2.5, 50));
console.log('\n== combinação ==');
linha('EXT+STOP', (s) => extK(2.5)(s) && stopOk(s));
