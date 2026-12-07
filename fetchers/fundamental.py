import requests
from config import Config

def get_fundamental_score(symbol: str) -> dict:
    """Analyseert bedrijfsresultaten via Financial Modeling Prep."""
    if not Config.FMP_API_KEY:
        return {"score": None, "error": "Geen FMP API key"}
    
    try:
        base = "https://financialmodelingprep.com/api/v3"
        
        # Haal ratios op (P/E, P/B, ROE, etc.)
        ratios_url = f"{base}/ratios/{symbol}?apikey={Config.FMP_API_KEY}&limit=1"
        ratios = requests.get(ratios_url, timeout=10).json()
        
        # Haal income statement op (revenue growth)
        income_url = f"{base}/income-statement/{symbol}?apikey={Config.FMP_API_KEY}&limit=2"
        income = requests.get(income_url, timeout=10).json()
        
        if not ratios or not income:
            return {"score": None, "error": "Geen fundamentele data"}
        
        r = ratios[0]
        pe = r.get("priceEarningsRatio") or 0
        roe = r.get("returnOnEquity") or 0
        
        # Revenue growth
        rev_now = income[0].get("revenue", 0)
        rev_prev = income[1].get("revenue", 1) if len(income) > 1 else rev_now
        rev_growth = ((rev_now / rev_prev) - 1) * 100 if rev_prev else 0
        
        score = 50
        
        # P/E ratio: 10-25 is gezond
        if pe and 10 < pe < 25: score += 15
        elif pe and pe > 50: score -= 10
        elif pe and pe < 0: score -= 20  # verlieslatend
        
        # ROE: >15% is goed
        if roe > 0.20: score += 15
        elif roe > 0.15: score += 10
        elif roe < 0.05: score -= 10
        
        # Revenue growth
        if rev_growth > 20: score += 15
        elif rev_growth > 10: score += 8
        elif rev_growth < 0: score -= 15
        
        score = max(0, min(100, score))
        
        return {
            "score": round(score, 1),
            "details": {
                "pe_ratio": round(pe, 2) if pe else None,
                "roe": round(roe * 100, 2) if roe else None,
                "revenue_growth": round(rev_growth, 2),
            }
        }
    except Exception as e:
        return {"score": None, "error": str(e)}
