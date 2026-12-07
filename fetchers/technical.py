import yfinance as yf
import pandas as pd
import pandas_ta as ta

def get_technical_score(symbol: str) -> dict:
    """Berekent technische score op basis van RSI, MACD en SMA."""
    try:
        ticker = yf.Ticker(symbol)
        df = ticker.history(period="6mo")
        
        if df.empty or len(df) < 50:
            return {"score": None, "details": "Te weinig data"}
        
        # Bereken indicatoren
        df.ta.rsi(length=14, append=True)
        df.ta.macd(append=True)
        df.ta.sma(length=50, append=True)
        df.ta.sma(length=200, append=True)
        
        latest = df.iloc[-1]
        rsi = latest.get("RSI_14", 50)
        macd_hist = latest.get("MACDh_12_26_9", 0)
        sma50 = latest.get("SMA_50", latest["Close"])
        sma200 = latest.get("SMA_200", latest["Close"])
        price = latest["Close"]
        
        # Scoring (0-100)
        score = 50  # neutraal startpunt
        
        # RSI: <30 = oversold (bullish), >70 = overbought (bearish)
        if rsi < 30: score += 15
        elif rsi < 45: score += 8
        elif rsi > 70: score -= 15
        elif rsi > 60: score -= 5
        
        # MACD histogram
        if macd_hist > 0: score += 10
        else: score -= 10
        
        # Prijs vs SMA's (trend)
        if price > sma50: score += 10
        else: score -= 10
        if price > sma200: score += 10
        else: score -= 10
        
        # Clamp tussen 0-100
        score = max(0, min(100, score))
        
        return {
            "score": round(score, 1),
            "details": {
                "rsi": round(rsi, 2),
                "macd_hist": round(macd_hist, 3),
                "price": round(price, 2),
                "vs_sma50": round(((price / sma50) - 1) * 100, 2),
            }
        }
    except Exception as e:
        return {"score": None, "error": str(e)}
