import yfinance as yf
import numpy as np

def get_volume_score(symbol: str) -> dict:
    """Analyseert volume vs gemiddelde (unusual activity)."""
    try:
        ticker = yf.Ticker(symbol)
        df = ticker.history(period="3mo")
        
        if df.empty or len(df) < 20:
            return {"score": None, "details": "Te weinig data"}
        
        avg_volume_20 = df["Volume"].tail(20).mean()
        latest_volume = df["Volume"].iloc[-1]
        latest_close = df["Close"].iloc[-1]
        prev_close = df["Close"].iloc[-2]
        
        volume_ratio = latest_volume / avg_volume_20 if avg_volume_20 else 1
        price_change_pct = ((latest_close / prev_close) - 1) * 100
        
        score = 50
        
        # Hoge volume + prijs omhoog = sterk bullish
        if volume_ratio > 2.0 and price_change_pct > 0:
            score += 25
        elif volume_ratio > 1.5 and price_change_pct > 0:
            score += 15
        # Hoge volume + prijs omlaag = bearish
        elif volume_ratio > 2.0 and price_change_pct < 0:
            score -= 25
        elif volume_ratio > 1.5 and price_change_pct < 0:
            score -= 15
        # Normaal volume
        elif 0.8 < volume_ratio < 1.2:
            score += 0
        
        score = max(0, min(100, score))
        
        return {
            "score": round(score, 1),
            "details": {
                "volume_ratio": round(volume_ratio, 2),
                "price_change_pct": round(price_change_pct, 2),
                "avg_volume_20d": int(avg_volume_20),
            }
        }
    except Exception as e:
        return {"score": None, "error": str(e)}
