import requests
from datetime import datetime, timedelta
from config import Config

def get_news_headlines(symbol: str, days: int = 7) -> list:
    """Haalt recente nieuws headlines op via Finnhub."""
    if not Config.FINNHUB_API_KEY:
        return []
    
    try:
        to_date = datetime.now().strftime("%Y-%m-%d")
        from_date = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")
        
        url = (
            f"https://finnhub.io/api/v1/company-news"
            f"?symbol={symbol}&from={from_date}&to={to_date}"
            f"&token={Config.FINNHUB_API_KEY}"
        )
        
        resp = requests.get(url, timeout=10)
        data = resp.json()
        
        # Haal headline + summary op voor FinBERT
        headlines = []
        for item in data[:15]:  # max 15 artikelen
            text = f"{item.get('headline', '')}. {item.get('summary', '')}"
            if text.strip():
                headlines.append(text)
        
        return headlines
    except Exception as e:
        print(f"News error for {symbol}: {e}")
        return []
