/* ============================================================
   AI Stock Analyzer — VOLLEDIG LIVE (geen Python nodig)
   Alle 4 componenten direct berekend in browser
   ============================================================ */

const DATA_URL = 'data/results.json';
const LS_KEYS  = 'sa_api_keys';
const LS_LIST  = 'sa_watchlist_v3';

const WEIGHTS = { technical: .25, fundamental: .25, sentiment: .30, volume: .20 };

let baseData   = {};
let liveData   = {};
let watchlist  = load(LS_LIST, []);
let apiKeys    = load(LS_KEYS, { fmp: '', finnhub: '' });
let charts     = {};
let busy       = false;

/* ---------- storage ---------- */
function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function save(k, v) { localStorage.setItem(k, JSON.stringify(v)); }

/* ============================================================
   1. YAHOO FINANCE (Prijs + Volume)
   ============================================================ */
const PROXIES = [
  u => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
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
   2. FMP API (Fundamentals) — Direct vanuit browser
   ============================================================ */
async function fetchFMP(symbol) {
  if (!apiKeys.fmp) return { score: null, error: 'Geen FMP key' };
  
  try {
    const base = 'https://financialmodelingprep.com/api/v3';
    
    // Ratios ophalen
    const ratiosUrl = `${base}/ratios/${symbol}?apikey=${apiKeys.fmp}&limit=1`;
    const ratiosResp = await fetch(ratiosUrl);
    const ratios = await ratiosResp.json();
    
    // Income statement ophalen
    const incomeUrl = `${base}/income-statement/${symbol}?apikey=${apiKeys.fmp}&limit=2`;
    const incomeResp = await fetch(incomeUrl);
    const income = await incomeResp.json();
    
    if (!ratios.length || !income.length) {
      return { score: null, error: 'Geen data' };
    }
    
    const r = ratios[0];
    const pe = r.priceEarningsRatio || 0;
    const roe = r.returnOnEquity || 0;
    
    const rev_now = income[0].revenue || 0;
    const rev_prev = income[1]?.revenue || rev_now;
    const rev_growth = rev_prev ? ((rev_now / rev_prev) - 1) * 100 : 0;
    
    let score = 50;
    
    // P/E scoring
    if (pe > 0 && pe < 25) score += 15;
    else if (pe > 50) score -= 10;
    else if (pe < 0) score -= 20;
    
    // ROE scoring
    if (roe > 0.20) score += 15;
    else if (roe > 0.15) score += 10;
    else if (roe < 0.05) score -= 10;
    
    // Revenue growth
    if (rev_growth > 20) score += 15;
    else if (rev_growth > 10) score += 8;
    else if (rev_growth < 0) score -= 15;
    
    score = Math.max(0, Math.min(100, score));
    
    return {
      score: +score.toFixed(1),
      details: {
        pe_ratio: pe ? +pe.toFixed(2) : null,
        roe: roe ? +(roe * 100).toFixed(2) : null,
        revenue_growth: +rev_growth.toFixed(2)
      }
    };
  } catch (e) {
    return { score: null, error: e.message };
  }
}

/* ============================================================
   3. FINNHUB API (Nieuws) + Keyword Sentiment
   ============================================================ */
async function fetchFinnhubSentiment(symbol) {
  if (!apiKeys.finnhub) return { score: null, error: 'Geen Finnhub key' };
  
  try {
    const to = new Date().toISOString().split('T')[0];
    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    
    const url = `https://finnhub.io/api/v1/company-news?symbol=${symbol}&from=${from}&to=${to}&token=${apiKeys.finnhub}`;
    const resp = await fetch(url);
    const data = await resp.json();
    
    if (!data.length) return { score: null, error: 'Geen nieuws' };
    
    // Keyword-based sentiment (zelfde logica als Python fallback)
    const positive = ['surge', 'rally', 'beat', 'growth', 'upgrade', 'bullish', 'record', 'profit', 'strong', 'exceed'];
    const negative = ['crash', 'drop', 'miss', 'loss', 'downgrade', 'bearish', 'lawsuit', 'debt', 'weak', 'decline'];
    
    let total = 0;
    const headlines = data.slice(0, 15);
    
    for (const item of headlines) {
      const text = `${item.headline || ''} ${item.summary || ''}`.toLowerCase();
      const pos = positive.filter(w => text.includes(w)).length;
      const neg = negative.filter(w => text.includes(w)).length;
      total += (pos - neg);
    }
    
    // Normaliseer naar -1..+1
    const avg = Math.max(-1, Math.min(1, total / Math.max(headlines.length, 1)));
    
    // Converteer naar 0..100
    const score = (avg + 1) * 50;
    
    return {
      score: +score.toFixed(1),
      details: {
        avg_sentiment: +avg.toFixed(3),
        articles_analyzed: headlines.length
      }
    };
  } catch (e) {
    return { score: null, error: e.message };
  }
}

/* ============================================================
   4. TECHNISCHE INDICATOREN (zelfde logica als Python)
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
   5. VOLLEDIGE ANALYSE VAN ÉÉN TICKER (ALLE 4 COMPONENTEN)
   ============================================================ */
async function analyze(symbol) {
  setStatus(`⏳ ${symbol} analyseren...`);
  
  // Parallel ophalen voor snelheid
  const [yahoo, fmp, finnhub] = await Promise.all([
    fetchYahoo(symbol),
    fetchFMP(symbol),
    fetchFinnhubSentiment(symbol)
  ]);
  
  if (!yahoo) {
    return { symbol, error: 'Geen prijsdata', master_score: null, components: {} };
  }
  
  const closes = yahoo.candles.map(c => c.close);
  const tech = techScore(closes);
  const vol  = volScore(yahoo.candles, yahoo.volumes);
  
  const components = {
    technical:   tech.score,
    volume:      vol.score,
    fundamental: fmp.score,
    sentiment:   finnhub.score,
  };
  
  return {
    symbol,
    master_score: master(components),
    components,
    breakdown: { technical: tech, volume: vol, fundamental: fmp, sentiment: finnhub },
    candles: yahoo.candles,
    volumes: yahoo.volumes,
    timestamp: new Date().toISOString()
  };
}

/* ============================================================
   6. RENDERING
   ============================================================ */
function allStocks() {
  const map = { ...baseData };
  for (const s in liveData) map[s] = liveData[s];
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
          ${stock.error ? 'geen data' : 'volledige live analyse'}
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
   7. ACTIES
   ============================================================ */
const setStatus = t => document.getElementById('status').textContent = t;

async function addTickers(raw) {
  if (busy) return;
  const symbols = [...new Set(raw.toUpperCase().split(/[\s,;]+/)
    .map(s => s.trim()).filter(s => /^[A-Z][A-Z.\-]{0,9}$/.test(s)))];
  if (!symbols.length) { setStatus('⚠️ geen geldige ticker'); return; }

  // Check API keys
  if (!apiKeys.fmp || !apiKeys.finnhub) {
    if (!confirm('API keys niet ingesteld. Fundamentals en Sentiment zullen ontbreken.\n\nNu instellen?')) {
      // Doorgaan zonder keys
    } else {
      openSettings();
      return;
    }
  }

  busy = true;
  const nieuw = symbols.filter(s => !watchlist.includes(s));
  watchlist = [...watchlist, ...nieuw];
  save(LS_LIST, watchlist);
  render();

  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    setStatus(`⏳ ${s} analyseren (${i + 1}/${symbols.length})…`);
    liveData[s] = await analyze(s);
    render();
  }

  const fails = symbols.filter(s => liveData[s]?.error);
  setStatus(fails.length ? `⚠️ geen data: ${fails.join(', ')}` : `✅ ${symbols.length} ticker(s) volledig geanalyseerd`);
  setTimeout(() => setStatus(''), 6000);
  busy = false;
}

function removeTicker(s) {
  watchlist = watchlist.filter(x => x !== s);
  delete liveData[s];
  save(LS_LIST, watchlist);
  render();
}

/* ---------- settings modal ---------- */
function openSettings() {
  document.getElementById('fmpKey').value = apiKeys.fmp || '';
  document.getElementById('finnhubKey').value = apiKeys.finnhub || '';
  document.getElementById('settingsModal').classList.remove('hidden');
}

document.getElementById('settingsBtn').addEventListener('click', openSettings);
document.getElementById('closeSettings').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.add('hidden');
});
document.getElementById('cancelSettings').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.add('hidden');
});
document.getElementById('saveSettings').addEventListener('click', () => {
  apiKeys.fmp = document.getElementById('fmpKey').value.trim();
  apiKeys.finnhub = document.getElementById('finnhubKey').value.trim();
  save(LS_KEYS, apiKeys);
  document.getElementById('settingsModal').classList.add('hidden');
  setStatus('✅ API keys opgeslagen');
  setTimeout(() => setStatus(''), 3000);
});

/* ---------- boot ---------- */
async function boot() {
  // Probeer results.json te laden (optioneel, voor Python-run data)
  try {
    const r = await fetch(`${DATA_URL}?t=${Date.now()}`);
    const j = await r.json();
    (j.results || []).forEach(x => baseData[x.symbol] = x);
    const ts = j.generated_at ? new Date(j.generated_at) : new Date();
    document.getElementById('lastUpdate').textContent =
      'Python-run: ' + ts.toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' });
  } catch (e) {
    // Geen results.json, geen probleem
  }
  
  render();
  
  // Laad watchlist tickers automatisch
  if (watchlist.length) {
    addTickers(watchlist.join(' '));
  }
  
  // Toon settings modal als keys ontbreken
  if (!apiKeys.fmp || !apiKeys.finnhub) {
    setTimeout(() => {
      if (confirm('Welkom! Stel nu je API keys in voor volledige analyse.\n\nJe kunt gratis keys ophalen bij:\n• Financial Modeling Prep (FMP)\n• Finnhub\n\nNu instellen?')) {
        openSettings();
      }
    }, 1000);
  }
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
  watchlist = []; liveData = {}; save(LS_LIST, watchlist); render();
});

boot();
