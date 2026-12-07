/* ============================================================
   AI Stock Analyzer — live multi-stock dashboard
   ============================================================ */

const DATA_URL = 'data/results.json';
const LS_KEY   = 'sa_watchlist_v2';

const WEIGHTS = { technical: .25, fundamental: .25, sentiment: .30, volume: .20 };

let baseData   = {};   // uit results.json (Python, volledige scores)
let liveData   = {};   // browser-berekende scores
let watchlist  = load(LS_KEY, []);
let charts     = {};
let busy       = false;

/* ---------- storage ---------- */
function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function save(k, v) { localStorage.setItem(k, JSON.stringify(v)); }

/* ============================================================
   1. DATA OPHALEN (Yahoo, met proxy-fallbacks)
   ============================================================ */
const PROXIES = [
  u => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  u => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
];

async function fetchYahoo(symbol, range = '1y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const tries = [url, ...PROXIES.map(p => p(url))];

  for (const attempt of tries) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(attempt, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      const res = j?.chart?.result?.[0];
      if (!res || !res.timestamp) continue;

      const q = res.indicators.quote[0];
      const candles = [], volumes = [];
      for (let i = 0; i < res.timestamp.length; i++) {
        const { open: o, high: h, low: l, close: c, volume: v } = {
          open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i]
        };
        if (c == null || o == null) continue;
        candles.push({ time: res.timestamp[i], open: o, high: h ?? c, low: l ?? c, close: c });
        volumes.push({ time: res.timestamp[i], value: v ?? 0,
          color: c >= o ? 'rgba(16,185,129,.35)' : 'rgba(239,68,68,.35)' });
      }
      if (candles.length > 30) return { candles, volumes };
    } catch { /* volgende proxy */ }
  }
  return null;
}

/* ============================================================
   2. INDICATOREN + SCORING (zelfde logica als Python)
   ============================================================ */
const sma = (a, p) => a.length < p ? null : a.slice(-p).reduce((x, y) => x + y, 0) / p;

function ema(a, p) {
  if (a.length < p) return null;
  const k = 2 / (p + 1);
  let e = a.slice(0, p).reduce((x, y) => x + y, 0) / p;
  const out = [e];
  for (let i = p; i < a.length; i++) { e = a[i] * k + e * (1 - k); out.push(e); }
  return out;
}

function rsi(closes, p = 14) {
  if (closes.length < p + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= p; i++) {
    const d = closes[i] - closes[i - 1];
    d >= 0 ? g += d : l -= d;
  }
  g /= p; l /= p;
  for (let i = p + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (p - 1) + Math.max(d, 0)) / p;
    l = (l * (p - 1) + Math.max(-d, 0)) / p;
  }
  if (l === 0) return 100;
  return 100 - 100 / (1 + g / l);
}

function macdHist(closes) {
  const e12 = ema(closes, 12), e26 = ema(closes, 26);
  if (!e12 || !e26) return null;
  const off = e12.length - e26.length;
  const line = e26.map((v, i) => e12[i + off] - v);
  const sig = ema(line, 9);
  if (!sig) return null;
  return line[line.length - 1] - sig[sig.length - 1];
}

function techScore(closes) {
  if (closes.length < 50) return { score: null };
  const price = closes.at(-1);
  const r  = rsi(closes) ?? 50;
  const mh = macdHist(closes) ?? 0;
  const s50  = sma(closes, 50);
  const s200 = sma(closes, 200);

  let s = 50;
  if (r < 30) s += 15; else if (r < 45) s += 8; else if (r > 70) s -= 15; else if (r > 60) s -= 5;
  s += mh > 0 ? 10 : -10;
  if (s50)  s += price > s50  ? 10 : -10;
  if (s200) s += price > s200 ? 10 : -10;

  return { score: clamp(s), details: {
    rsi: +r.toFixed(2), macd_hist: +mh.toFixed(3), price: +price.toFixed(2),
    vs_sma50: s50 ? +(((price / s50) - 1) * 100).toFixed(2) : null } };
}

function volScore(candles, volumes) {
  if (volumes.length < 21) return { score: null };
  const avg = volumes.slice(-21, -1).reduce((a, b) => a + b.value, 0) / 20;
  const last = volumes.at(-1).value;
  const ratio = avg ? last / avg : 1;
  const chg = (candles.at(-1).close / candles.at(-2).close - 1) * 100;

  let s = 50;
  if (ratio > 2 && chg > 0) s += 25;
  else if (ratio > 1.5 && chg > 0) s += 15;
  else if (ratio > 2 && chg < 0) s -= 25;
  else if (ratio > 1.5 && chg < 0) s -= 15;

  return { score: clamp(s), details: {
    volume_ratio: +ratio.toFixed(2), price_change_pct: +chg.toFixed(2), avg_volume_20d: Math.round(avg) } };
}

const clamp = v => Math.max(0, Math.min(100, v));

function master(components) {
  let sum = 0, w = 0;
  for (const k in WEIGHTS) {
    const v = components[k];
    if (v != null) { sum += v * WEIGHTS[k]; w += WEIGHTS[k]; }
  }
  return w ? +(sum / w).toFixed(1) : null;
}

/* ============================================================
   3. ANALYSE VAN ÉÉN TICKER
   ============================================================ */
async function analyze(symbol) {
  const data = await fetchYahoo(symbol);
  if (!data) return { symbol, error: 'Geen data / proxy geblokkeerd', master_score: null, components: {} };

  const closes = data.candles.map(c => c.close);
  const tech = techScore(closes);
  const vol  = volScore(data.candles, data.volumes);

  // Fundamentals + sentiment uit de Python-run, indien aanwezig
  const py = baseData[symbol];
  const components = {
    technical:   tech.score,
    volume:      vol.score,
    fundamental: py?.components?.fundamental ?? null,
    sentiment:   py?.components?.sentiment   ?? null,
  };

  return {
    symbol,
    master_score: master(components),
    components,
    breakdown: { technical: tech, volume: vol },
    source: py ? 'python+live' : 'live',
    candles: data.candles,
    volumes: data.volumes,
  };
}

/* ============================================================
   4. RENDERING
   ============================================================ */
function allStocks() {
  const map = { ...baseData };
  for (const s of watchlist) if (!map[s]) map[s] = { symbol: s, master_score: null, components: {}, pending: true };
  for (const s in liveData) map[s] = { ...(map[s] || {}), ...liveData[s] };
  return Object.values(map);
}

function render() {
  const grid = document.getElementById('grid');
  const sortBy = document.getElementById('sortBy').value;

  const list = allStocks().sort((a, b) => {
    if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol);
    if (sortBy === 'technical' || sortBy === 'volume')
      return (b.components?.[sortBy] ?? -1) - (a.components?.[sortBy] ?? -1);
    return (b.master_score ?? -1) - (a.master_score ?? -1);
  });

  Object.values(charts).forEach(c => c.remove());
  charts = {};
  grid.innerHTML = '';
  list.forEach(s => grid.appendChild(card(s)));

  document.getElementById('stockCount').textContent = `${list.length} aandelen`;
  renderChips();
}

function card(stock) {
  const el = document.createElement('div');
  el.className = 'stock-card group';
  el.dataset.symbol = stock.symbol;

  const sc = stock.master_score;
  const color = scoreColor(sc);
  el.style.setProperty('--score-color', color);
  const removable = watchlist.includes(stock.symbol);

  el.innerHTML = `
    <div class="p-4 flex items-start justify-between">
      <div>
        <div class="flex items-center gap-2">
          <h2 class="text-xl font-bold tracking-tight">${stock.symbol}</h2>
          ${sc != null ? `<span class="live-dot w-1.5 h-1.5 rounded-full" style="background:${color}"></span>` : ''}
        </div>
        <p class="text-[10px] text-gray-600 uppercase tracking-wider mt-0.5 font-mono">
          ${stock.error ? 'geen data' : stock.source === 'live' ? 'live · tech+vol' : stock.pending ? 'wacht op run' : 'volledige analyse'}
        </p>
      </div>
      <div class="flex items-start gap-2">
        <div class="text-right">
          <div class="score-badge ${scoreClass(sc)}">${sc != null ? Math.round(sc) : '—'}</div>
        </div>
        ${removable ? `<button class="rm opacity-0 group-hover:opacity-100 transition text-gray-600 hover:text-red-400 p-1" title="Verwijderen">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>` : ''}
      </div>
    </div>
    <div class="chart-container" id="chart-${stock.symbol}"></div>
    <div class="p-3 grid grid-cols-4 gap-2">
      ${pill('Tech', stock.components?.technical)}
      ${pill('Fund', stock.components?.fundamental)}
      ${pill('Sent', stock.components?.sentiment)}
      ${pill('Vol',  stock.components?.volume)}
    </div>`;

  el.querySelector('.rm')?.addEventListener('click', () => removeTicker(stock.symbol));
  if (stock.candles) setTimeout(() => drawChart(stock, color), 30);
  else setTimeout(() => lazyChart(stock.symbol, color), 30);
  return el;
}

const pill = (label, v) => `
  <div class="comp-pill">
    <span class="comp-label">${label}</span>
    <span class="comp-value ${scoreClass(v)}">${v != null ? Math.round(v) : '—'}</span>
  </div>`;

function renderChips() {
  const box = document.getElementById('chips');
  if (!watchlist.length) { box.innerHTML = `<span class="text-xs text-gray-600">nog geen — typ hierboven een ticker</span>`; return; }
  box.innerHTML = watchlist.map(s => `
    <span class="flex items-center gap-1.5 bg-gray-900 border border-gray-800 rounded-full px-3 py-1 text-xs font-mono">
      ${s}<button data-s="${s}" class="chip-x text-gray-600 hover:text-red-400">✕</button>
    </span>`).join('');
  box.querySelectorAll('.chip-x').forEach(b => b.onclick = () => removeTicker(b.dataset.s));
}

/* ---------- charts ---------- */
function drawChart(stock, color) {
  const box = document.getElementById(`chart-${stock.symbol}`);
  if (!box || charts[stock.symbol]) return;

  const chart = LightweightCharts.createChart(box, {
    width: box.clientWidth, height: 180,
    layout: { background: { type: 'solid', color: '#0a0e17' }, textColor: '#6b7280', fontSize: 10 },
    grid: { vertLines: { color: 'rgba(55,65,81,.15)' }, horzLines: { color: 'rgba(55,65,81,.15)' } },
    rightPriceScale: { borderColor: 'rgba(55,65,81,.3)', scaleMargins: { top: .1, bottom: .28 } },
    timeScale: { borderColor: 'rgba(55,65,81,.3)' },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    handleScroll: false, handleScale: false,
  });

  const cs = chart.addCandlestickSeries({
    upColor: '#10b981', downColor: '#ef4444',
    borderUpColor: '#10b981', borderDownColor: '#ef4444',
    wickUpColor: '#10b981', wickDownColor: '#ef4444',
  });
  cs.setData(stock.candles);

  if (stock.volumes) {
    const vs = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol' });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: .78, bottom: 0 } });
    vs.setData(stock.volumes);
  }

  chart.timeScale().fitContent();
  charts[stock.symbol] = chart;
  new ResizeObserver(() => chart.applyOptions({ width: box.clientWidth })).observe(box);
}

async function lazyChart(symbol, color) {
  const box = document.getElementById(`chart-${symbol}`);
  if (!box) return;
  box.innerHTML = `<div class="flex items-center justify-center h-full text-gray-600 text-xs">chart laden…</div>`;
  const d = await fetchYahoo(symbol, '6mo');
  box.innerHTML = '';
  if (!d) { box.innerHTML = `<div class="flex items-center justify-center h-full text-gray-600 text-xs">geen chart data</div>`; return; }
  drawChart({ symbol, candles: d.candles, volumes: d.volumes }, color);
}

/* ---------- kleuren ---------- */
function scoreClass(s) {
  if (s == null) return 'score-missing';
  if (s >= 70) return 'score-bullish';
  if (s >= 55) return 'score-neutral-high';
  if (s >= 45) return 'score-neutral';
  if (s >= 30) return 'score-neutral-low';
  return 'score-bearish';
}
function scoreColor(s) {
  if (s == null) return '#4b5563';
  if (s >= 70) return '#10b981';
  if (s >= 55) return '#34d399';
  if (s >= 45) return '#fbbf24';
  if (s >= 30) return '#f97316';
  return '#ef4444';
}

/* ============================================================
   5. ACTIES
   ============================================================ */
const setStatus = t => document.getElementById('status').textContent = t;

async function addTickers(raw) {
  if (busy) return;
  const symbols = [...new Set(raw.toUpperCase().split(/[\s,;]+/)
    .map(s => s.trim()).filter(s => /^[A-Z][A-Z.\-]{0,9}$/.test(s)))];
  if (!symbols.length) { setStatus('⚠️ geen geldige ticker'); return; }

  busy = true;
  const nieuw = symbols.filter(s => !watchlist.includes(s));
  watchlist = [...watchlist, ...nieuw];
  save(LS_KEY, watchlist);
  render();

  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    setStatus(`⏳ ${s} analyseren (${i + 1}/${symbols.length})…`);
    liveData[s] = await analyze(s);
    render();
  }

  const fails = symbols.filter(s => liveData[s]?.error);
  setStatus(fails.length ? `⚠️ geen data: ${fails.join(', ')}` : `✅ ${symbols.length} ticker(s) live geanalyseerd`);
  setTimeout(() => setStatus(''), 6000);
  busy = false;
}

function removeTicker(s) {
  watchlist = watchlist.filter(x => x !== s);
  delete liveData[s];
  save(LS_KEY, watchlist);
  render();
}

async function boot() {
  try {
    const r = await fetch(`${DATA_URL}?t=${Date.now()}`);
    const j = await r.json();
    (j.results || []).forEach(x => baseData[x.symbol] = x);
    const ts = j.generated_at ? new Date(j.generated_at) : new Date();
    document.getElementById('lastUpdate').textContent =
      'Python-run: ' + ts.toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' });
  } catch (e) {
    setStatus('⚠️ results.json niet gelezen — live modus');
  }
  render();
  if (watchlist.length) addTickers(watchlist.join(' '));
}

/* ---------- events ---------- */
document.getElementById('addForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = document.getElementById('tickerInput');
  addTickers(inp.value);
  inp.value = '';
});
document.getElementById('sortBy').addEventListener('change', render);
document.getElementById('refreshBtn').addEventListener('click', () => {
  liveData = {};
  boot();
});
document.getElementById('clearBtn').addEventListener('click', () => {
  if (!confirm('Alle zelf toegevoegde tickers verwijderen?')) return;
  watchlist = []; liveData = {}; save(LS_KEY, watchlist); render();
});

boot();
