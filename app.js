// ============================================
// AI Stock Analyzer — Dashboard Logic
// ============================================

const DATA_URL = 'data/results.json';
let currentData = null;
let charts = {};

// ---------- Data Loading ----------
async function loadData() {
    try {
        const resp = await fetch(DATA_URL + '?t=' + Date.now());
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        currentData = data;
        render(data);
    } catch (err) {
        console.error('Data laad fout:', err);
        document.getElementById('grid').innerHTML = `
            <div class="col-span-full text-center py-24">
                <div class="text-red-400 text-lg mb-2">⚠️ Kan data niet laden</div>
                <p class="text-gray-500 text-sm">${err.message}</p>
                <p class="text-gray-600 text-xs mt-4">Controleer of <code class="bg-gray-900 px-2 py-1 rounded">data/results.json</code> bestaat.</p>
            </div>
        `;
    }
}

// ---------- Rendering ----------
function render(data) {
    const grid = document.getElementById('grid');
    const results = data.results || [];
    
    // Update header info
    const ts = data.generated_at ? new Date(data.generated_at) : new Date();
    document.getElementById('lastUpdate').textContent = 
        `Laatst bijgewerkt: ${ts.toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })}`;
    document.getElementById('stockCount').textContent = `${results.length} aandelen`;
    
    // Sort
    const sortBy = document.getElementById('sortBy').value;
    const sorted = [...results].sort((a, b) => {
        if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol);
        if (sortBy === 'sentiment') return (b.components?.sentiment ?? -1) - (a.components?.sentiment ?? -1);
        if (sortBy === 'technical') return (b.components?.technical ?? -1) - (a.components?.technical ?? -1);
        return (b.master_score ?? -1) - (a.master_score ?? -1);
    });
    
    // Clear & render
    grid.innerHTML = '';
    sorted.forEach(stock => grid.appendChild(createCard(stock)));
}

function createCard(stock) {
    const card = document.createElement('div');
    card.className = 'stock-card';
    
    const score = stock.master_score;
    const scoreDisplay = score !== null && score !== undefined ? Math.round(score) : '—';
    const scoreClass = getScoreClass(score);
    const scoreColor = getScoreColor(score);
    
    card.style.setProperty('--score-color', scoreColor);
    
    card.innerHTML = `
        <!-- Header: Ticker + Score -->
        <div class="p-4 flex items-start justify-between">
            <div>
                <div class="flex items-center gap-2">
                    <h2 class="text-xl font-bold tracking-tight">${stock.symbol}</h2>
                    ${score !== null && score !== undefined ? `<span class="live-dot w-1.5 h-1.5 rounded-full" style="background:${scoreColor}"></span>` : ''}
                </div>
                <p class="text-[10px] text-gray-600 uppercase tracking-wider mt-0.5 font-mono">
                    ${getScoreLabel(score)}
                </p>
            </div>
            <div class="text-right">
                <div class="score-badge ${scoreClass}">${scoreDisplay}</div>
                <div class="text-[10px] text-gray-600 uppercase tracking-wider mt-1 font-mono">
                    Master Score
                </div>
            </div>
        </div>
        
        <!-- Chart -->
        <div class="chart-container" id="chart-${stock.symbol}"></div>
        
        <!-- Component Pills -->
        <div class="p-3 grid grid-cols-4 gap-2">
            ${renderCompPill('Tech', stock.components?.technical)}
            ${renderCompPill('Fund', stock.components?.fundamental)}
            ${renderCompPill('Sent', stock.components?.sentiment)}
            ${renderCompPill('Vol', stock.components?.volume)}
        </div>
    `;
    
    // Load chart after DOM insertion
    setTimeout(() => loadChart(stock.symbol, scoreColor), 50);
    
    return card;
}

function renderCompPill(label, value) {
    const display = value !== null && value !== undefined ? Math.round(value) : '—';
    const cls = getScoreClass(value);
    return `
        <div class="comp-pill">
            <span class="comp-label">${label}</span>
            <span class="comp-value ${cls}">${display}</span>
        </div>
    `;
}

// ---------- Chart (TradingView Lightweight) ----------
async function loadChart(symbol, accentColor) {
    const container = document.getElementById(`chart-${symbol}`);
    if (!container || charts[symbol]) return;
    
    try {
        // Fetch historische data via Yahoo Finance (CORS proxy voor GitHub Pages)
        const data = await fetchHistoricalData(symbol);
        if (!data || data.length === 0) {
            container.innerHTML = '<div class="flex items-center justify-center h-full text-gray-600 text-xs">Geen chart data</div>';
            return;
        }
        
        const chart = LightweightCharts.createChart(container, {
            width: container.clientWidth,
            height: 180,
            layout: {
                background: { type: 'solid', color: '#0a0e17' },
                textColor: '#6b7280',
                fontSize: 10,
            },
            grid: {
                vertLines: { color: 'rgba(55, 65, 81, 0.2)' },
                horzLines: { color: 'rgba(55, 65, 81, 0.2)' },
            },
            rightPriceScale: { borderColor: 'rgba(55, 65, 81, 0.3)' },
            timeScale: { 
                borderColor: 'rgba(55, 65, 81, 0.3)',
                timeVisible: false,
            },
            crosshair: {
                mode: LightweightCharts.CrosshairMode.Normal,
                vertLine: { color: 'rgba(255,255,255,0.1)', width: 1 },
                horzLine: { color: 'rgba(255,255,255,0.1)', width: 1 },
            },
        });
        
        const candleSeries = chart.addCandlestickSeries({
            upColor: '#10b981',
            downColor: '#ef4444',
            borderUpColor: '#10b981',
            borderDownColor: '#ef4444',
            wickUpColor: '#10b981',
            wickDownColor: '#ef4444',
        });
        candleSeries.setData(data);
        
        chart.timeScale().fitContent();
        charts[symbol] = chart;
        
        // Resize handler
        const ro = new ResizeObserver(() => {
            chart.applyOptions({ width: container.clientWidth });
        });
        ro.observe(container);
    } catch (err) {
        console.error(`Chart error ${symbol}:`, err);
        container.innerHTML = '<div class="flex items-center justify-center h-full text-gray-600 text-xs">Chart niet beschikbaar</div>';
    }
}

async function fetchHistoricalData(symbol) {
    // Gebruik een publieke CORS-vriendelijke bron
    // Optie 1: Yahoo Finance via een publieke proxy
    // Optie 2: Statische data uit je Python script
    
    // Voor GitHub Pages: gebruik de Yahoo Finance query API via een CORS proxy
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=6mo&interval=1d`;
    
    try {
        // Probeer eerst direct (werkt soms)
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('Direct failed');
        const json = await resp.json();
        return parseYahooData(json);
    } catch {
        // Fallback: gebruik allorigins proxy
        try {
            const proxy = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
            const resp = await fetch(proxy);
            const json = await resp.json();
            return parseYahooData(json);
        } catch (err) {
            console.warn(`Geen chart data voor ${symbol}`);
            return [];
        }
    }
}

function parseYahooData(json) {
    const result = json?.chart?.result?.[0];
    if (!result) return [];
    
    const timestamps = result.timestamp || [];
    const quotes = result.indicators?.quote?.[0] || {};
    const { open = [], high = [], low = [], close = [] } = quotes;
    
    const data = [];
    for (let i = 0; i < timestamps.length; i++) {
        if (open[i] == null || close[i] == null) continue;
        data.push({
            time: timestamps[i],
            open: open[i],
            high: high[i],
            low: low[i],
            close: close[i],
        });
    }
    return data;
}

// ---------- Helpers ----------
function getScoreClass(score) {
    if (score === null || score === undefined) return 'score-missing';
    if (score >= 70) return 'score-bullish';
    if (score >= 55) return 'score-neutral-high';
    if (score >= 45) return 'score-neutral';
    if (score >= 30) return 'score-neutral-low';
    return 'score-bearish';
}

function getScoreColor(score) {
    if (score === null || score === undefined) return '#4b5563';
    if (score >= 70) return '#10b981';
    if (score >= 55) return '#34d399';
    if (score >= 45) return '#fbbf24';
    if (score >= 30) return '#f97316';
    return '#ef4444';
}

function getScoreLabel(score) {
    if (score === null || score === undefined) return 'Geen data';
    if (score >= 75) return 'Sterk Bullish';
    if (score >= 60) return 'Bullish';
    if (score >= 45) return 'Neutraal';
    if (score >= 30) return 'Bearish';
    return 'Sterk Bearish';
}

// ---------- Event Listeners ----------
document.getElementById('refreshBtn').addEventListener('click', () => {
    // Cleanup oude charts
    Object.values(charts).forEach(c => c.remove());
    charts = {};
    loadData();
});

document.getElementById('sortBy').addEventListener('change', () => {
    if (currentData) render(currentData);
});

// ---------- Init ----------
// ============================================
// Zoek & Watchlist Functionaliteit
// ============================================

let watchlist = JSON.parse(localStorage.getItem('watchlist') || '[]');

// ---------- Zoek Functionaliteit ----------
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');

searchInput.addEventListener('input', (e) => {
    const query = e.target.value.trim().toUpperCase();
    
    if (query.length === 0) {
        searchResults.classList.add('hidden');
        return;
    }
    
    // Filter resultaten op basis van query
    const matches = currentData?.results?.filter(r => 
        r.symbol.includes(query)
    ) || [];
    
    // Toon zoekresultaten
    if (matches.length === 0) {
        searchResults.innerHTML = `
            <div class="p-4 text-center text-gray-500 text-sm">
                Geen resultaten voor "${query}"<br>
                <span class="text-xs text-gray-600 mt-2 block">
                    Voeg toe aan watchlist en draai analyse
                </span>
                <button onclick="addToWatchlist('${query}')" class="mt-3 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded text-xs font-medium transition">
                    + Toevoegen aan watchlist
                </button>
            </div>
        `;
    } else {
        searchResults.innerHTML = matches.map(stock => `
            <div class="p-3 hover:bg-gray-800 cursor-pointer border-b border-gray-800 last:border-0 transition" onclick="scrollToStock('${stock.symbol}')">
                <div class="flex items-center justify-between">
                    <div>
                        <div class="font-bold text-sm">${stock.symbol}</div>
                        <div class="text-xs text-gray-500">${getScoreLabel(stock.master_score)}</div>
                    </div>
                    <div class="text-right">
                        <div class="font-bold ${getScoreClass(stock.master_score)}">${stock.master_score?.toFixed(1) || '—'}</div>
                    </div>
                </div>
            </div>
        `).join('');
    }
    
    searchResults.classList.remove('hidden');
});

// Sluit zoekresultaten bij klik buiten
document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
        searchResults.classList.add('hidden');
    }
});

// Scroll naar specifieke stock kaart
function scrollToStock(symbol) {
    const card = document.querySelector(`[data-symbol="${symbol}"]`);
    if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.style.boxShadow = '0 0 0 2px #10b981';
        setTimeout(() => {
            card.style.boxShadow = '';
        }, 2000);
    }
    searchResults.classList.add('hidden');
    searchInput.value = '';
}

// ---------- Watchlist Functionaliteit ----------
function addToWatchlist(symbol) {
    symbol = symbol.toUpperCase().trim();
    if (!symbol) return;
    
    if (!watchlist.includes(symbol)) {
        watchlist.push(symbol);
        localStorage.setItem('watchlist', JSON.stringify(watchlist));
        alert(`✅ ${symbol} toegevoegd aan watchlist!\n\nDownload de watchlist en plaats het bestand in je repo. GitHub Actions zal het automatisch analyseren.`);
    } else {
        alert(`${symbol} staat al in je watchlist`);
    }
    
    searchResults.classList.add('hidden');
    searchInput.value = '';
}

// Download watchlist.json
document.getElementById('downloadWatchlistBtn').addEventListener('click', () => {
    if (watchlist.length === 0) {
        // Als watchlist leeg is, gebruik huidige results
        const currentSymbols = currentData?.results?.map(r => r.symbol) || [];
        if (currentSymbols.length === 0) {
            alert('Geen aandelen gevonden om toe te voegen aan watchlist');
            return;
        }
        watchlist = currentSymbols;
        localStorage.setItem('watchlist', JSON.stringify(watchlist));
    }
    
    const data = {
        "symbols": watchlist,
        "updated_at": new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'watchlist.json';
    a.click();
    URL.revokeObjectURL(url);
    
    alert(`✅ watchlist.json gedownload!\n\nPlaats dit bestand in de root van je repo.\nGitHub Actions zal deze tickers automatisch analyseren.`);
});

// ---------- Update Card Rendering ----------
// Pas createCard aan om data-symbol attribuut toe te voegen
const originalCreateCard = createCard;
createCard = function(stock) {
    const card = originalCreateCard(stock);
    card.setAttribute('data-symbol', stock.symbol);
    
    // Voeg "Add to watchlist" knop toe
    const header = card.querySelector('.p-4.flex.items-start');
    const addBtn = document.createElement('button');
    addBtn.className = 'ml-2 p-1.5 bg-gray-800 hover:bg-gray-700 rounded transition opacity-0 group-hover:opacity-100';
    addBtn.innerHTML = `
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
        </svg>
    `;
    addBtn.title = 'Toevoegen aan watchlist';
    addBtn.onclick = (e) => {
        e.stopPropagation();
        addToWatchlist(stock.symbol);
    };
    
    // Voeg knop toe aan header (rechts)
    const scoreDiv = header.querySelector('.text-right');
    scoreDiv.appendChild(addBtn);
    
    // Maak card een "group" voor hover effect
    card.classList.add('group');
    
    return card;
};

loadData();

// Auto-refresh elke 5 minuten tijdens markturen
setInterval(() => {
    const now = new Date();
    const hour = now.getHours();
    // Simpele check: alleen refresh tussen 15:30-22:00 NL tijd (US markt open)
    if (hour >= 15 && hour < 22) {
        Object.values(charts).forEach(c => c.remove());
        charts = {};
        loadData();
    }
}, 5 * 60 * 1000);
