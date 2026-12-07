import json
import os
from datetime import datetime

from fetchers.technical import get_technical_score
from fetchers.fundamental import get_fundamental_score
from fetchers.news import get_news_headlines
from fetchers.volume import get_volume_score
from ai.finbert_scorer import FinBERTScorer
from scoring.master_score import calculate_master_score

# Default watchlist
DEFAULT_SYMBOLS = ["AAPL", "NVDA", "TSLA", "MSFT", "AMZN", "GOOGL", "META"]

def analyze_symbol(symbol: str) -> dict:
    """Volledige analyse van één aandeel."""
    print(f"\n🔍 Analyseren: {symbol}")
    
    # 1. Technische analyse
    print(f"  📊 Technische data ophalen...")
    technical = get_technical_score(symbol)
    
    # 2. Fundamentele data
    print(f"  💰 Fundamentele data ophalen...")
    fundamental = get_fundamental_score(symbol)
    
    # 3. Volume analyse
    print(f"  📈 Volume analyseren...")
    volume = get_volume_score(symbol)
    
    # 4. Nieuws + AI Sentiment
    print(f"  📰 Nieuws ophalen voor AI analyse...")
    headlines = get_news_headlines(symbol)
    sentiment = FinBERTScorer().score_headlines(headlines)
    
    # 5. Master Score berekenen
    components = {
        "technical": technical,
        "fundamental": fundamental,
        "sentiment": sentiment,
        "volume": volume,
    }
    
    result = calculate_master_score(components)
    result["symbol"] = symbol
    result["timestamp"] = datetime.now().isoformat()
    
    print(f"  ✅ Master Score: {result['master_score']}")
    return result

def main(symbols: list = None):
    """Draai analyse voor meerdere aandelen tegelijk."""
    symbols = symbols or DEFAULT_SYMBOLS
    
    print(f"🚀 Start analyse voor {len(symbols)} aandelen: {', '.join(symbols)}")
    
    results = []
    for symbol in symbols:
        try:
            result = analyze_symbol(symbol)
            results.append(result)
        except Exception as e:
            print(f"❌ Fout bij {symbol}: {e}")
            results.append({"symbol": symbol, "master_score": None, "error": str(e)})
    
    # Sorteer op master score (hoogste eerst)
    results.sort(
        key=lambda x: x.get("master_score") or 0,
        reverse=True
    )
    
    # Sla op als JSON voor je dashboard
    os.makedirs("output", exist_ok=True)
    output_path = "output/results.json"
    with open(output_path, "w") as f:
        json.dump({
            "generated_at": datetime.now().isoformat(),
            "count": len(results),
            "results": results,
        }, f, indent=2)
    
    print(f"\n💾 Opgeslagen in {output_path}")
    print("\n📋 SAMENVATTING:")
    for r in results:
        score = r.get("master_score")
        display = f"{score:>5}" if score is not None else "    -"
        print(f"  {r['symbol']:<6} {display}")
    
    return results

if __name__ == "__main__":
    import sys
    symbols = sys.argv[1:] if len(sys.argv) > 1 else None
    main(symbols)
