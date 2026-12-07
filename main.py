"""
AI Stock Analyzer — Main Entry Point
Analyseert US aandelen op technische, fundamentele, sentiment en volume signalen.
Output: data/results.json (voor het dashboard)
"""

import json
import os
import sys
import traceback
from datetime import datetime
from typing import List, Optional

from fetchers.technical import get_technical_score
from fetchers.fundamental import get_fundamental_score
from fetchers.news import get_news_headlines
from fetchers.volume import get_volume_score
from ai.finbert_scorer import FinBERTScorer
from scoring.master_score import calculate_master_score

# ============================================
# Configuratie
# ============================================

# Probeer watchlist.json te laden, anders gebruik defaults
WATCHLIST_FILE = "watchlist.json"

def load_watchlist() -> List[str]:
    """Laad watchlist uit watchlist.json of gebruik defaults."""
    try:
        if os.path.exists(WATCHLIST_FILE):
            with open(WATCHLIST_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                symbols = data.get("symbols", [])
                if symbols:
                    print(f"📋 Watchlist geladen uit {WATCHLIST_FILE}: {len(symbols)} aandelen")
                    return symbols
    except Exception as e:
        print(f"⚠️  Kon {WATCHLIST_FILE} niet laden: {e}")
    
    # Fallback naar default lijst
    defaults = [
        "AAPL", "NVDA", "TSLA", "MSFT", "AMZN", 
        "GOOGL", "META", "AMD", "NFLX"
    ]
    print(f"📋 Standaard watchlist gebruikt: {len(defaults)} aandelen")
    return defaults

DEFAULT_SYMBOLS = load_watchlist()


# ============================================
# Core Analyse Functies
# ============================================

def analyze_symbol(symbol: str, verbose: bool = True) -> dict:
    """
    Volledige analyse van één aandeel.
    
    Args:
        symbol: Stock ticker (bijv. "AAPL")
        verbose: Print voortgang naar console
    
    Returns:
        Dict met symbol, master_score, components en breakdown
    """
    symbol = symbol.upper().strip()
    
    if verbose:
        print(f"\n{'='*50}")
        print(f"🔍 Analyseren: {symbol}")
        print(f"{'='*50}")
    
    # Verzamel alle componenten
    components = {}
    
    # 1. Technische analyse
    if verbose:
        print(f"  📊 [1/4] Technische data ophalen...")
    try:
        components["technical"] = get_technical_score(symbol)
        if verbose and components["technical"].get("score") is not None:
            print(f"       ✅ Technical score: {components['technical']['score']}")
    except Exception as e:
        if verbose:
            print(f"       ❌ Technical fout: {e}")
        components["technical"] = {"score": None, "error": str(e)}
    
    # 2. Fundamentele data
    if verbose:
        print(f"  💰 [2/4] Fundamentele data ophalen...")
    try:
        components["fundamental"] = get_fundamental_score(symbol)
        if verbose and components["fundamental"].get("score") is not None:
            print(f"       ✅ Fundamental score: {components['fundamental']['score']}")
    except Exception as e:
        if verbose:
            print(f"       ❌ Fundamental fout: {e}")
        components["fundamental"] = {"score": None, "error": str(e)}
    
    # 3. Volume analyse
    if verbose:
        print(f"  📈 [3/4] Volume analyseren...")
    try:
        components["volume"] = get_volume_score(symbol)
        if verbose and components["volume"].get("score") is not None:
            print(f"       ✅ Volume score: {components['volume']['score']}")
    except Exception as e:
        if verbose:
            print(f"       ❌ Volume fout: {e}")
        components["volume"] = {"score": None, "error": str(e)}
    
    # 4. Nieuws + AI Sentiment
    if verbose:
        print(f"  📰 [4/4] Nieuws ophalen voor AI analyse...")
    try:
        headlines = get_news_headlines(symbol, days=7)
        if verbose:
            print(f"       📄 {len(headlines)} artikelen gevonden")
        components["sentiment"] = FinBERTScorer().score_headlines(headlines)
        if verbose and components["sentiment"].get("score") is not None:
            print(f"       ✅ Sentiment score: {components['sentiment']['score']}")
    except Exception as e:
        if verbose:
            print(f"       ❌ Sentiment fout: {e}")
        components["sentiment"] = {"score": None, "error": str(e)}
    
    # 5. Master Score berekenen
    if verbose:
        print(f"  🧮 Master score berekenen...")
    try:
        result = calculate_master_score(components)
    except Exception as e:
        if verbose:
            print(f"  ❌ Master score fout: {e}")
        result = {"master_score": None, "error": str(e)}
    
    # Bouw finale output
    output = {
        "symbol": symbol,
        "master_score": result.get("master_score"),
        "components": result.get("components", {
            "technical": components["technical"].get("score"),
            "fundamental": components["fundamental"].get("score"),
            "sentiment": components["sentiment"].get("score"),
            "volume": components["volume"].get("score"),
        }),
        "breakdown": components,
        "timestamp": datetime.now().isoformat(),
    }
    
    if verbose:
        score_display = f"{output['master_score']:.1f}" if output['master_score'] is not None else "N/A"
        print(f"  🏆 Master Score: {score_display}")
    
    return output


def analyze_multiple(symbols: List[str], verbose: bool = True) -> List[dict]:
    """
    Analyseer meerdere aandelen achter elkaar.
    
    Args:
        symbols: Lijst met tickers
        verbose: Print voortgang
    
    Returns:
        Lijst met analyse resultaten, gesorteerd op master_score (hoogste eerst)
    """
    if verbose:
        print(f"\n🚀 Start analyse voor {len(symbols)} aandelen")
        print(f"📋 Watchlist: {', '.join(symbols)}")
    
    results = []
    failed = []
    
    for i, symbol in enumerate(symbols, 1):
        if verbose:
            print(f"\n[{i}/{len(symbols)}] Verwerken...")
        
        try:
            result = analyze_symbol(symbol, verbose=verbose)
            results.append(result)
        except Exception as e:
            if verbose:
                print(f"❌ Kritieke fout bij {symbol}: {e}")
                traceback.print_exc()
            failed.append(symbol)
            results.append({
                "symbol": symbol,
                "master_score": None,
                "components": {},
                "error": str(e),
                "timestamp": datetime.now().isoformat(),
            })
    
    # Sorteer op master score (hoogste eerst, None onderaan)
    results.sort(
        key=lambda x: (
            x.get("master_score") is None,  # None altijd achteraan
            -(x.get("master_score") or 0)   # daarna op score
        )
    )
    
    if verbose:
        print(f"\n{'='*50}")
        print(f"✅ Analyse voltooid")
        print(f"   Succesvol: {len(symbols) - len(failed)}/{len(symbols)}")
        if failed:
            print(f"   Mislukt: {', '.join(failed)}")
    
    return results


# ============================================
# Output & Opslag
# ============================================

def save_results(results: List[dict], output_dir: str = OUTPUT_DIR, 
                 output_file: str = OUTPUT_FILE) -> str:
    """
    Sla resultaten op als JSON bestand.
    
    Args:
        results: Lijst met analyse resultaten
        output_dir: Map om in op te slaan
        output_file: Bestandsnaam
    
    Returns:
        Pad naar het opgeslagen bestand
    """
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, output_file)
    
    # Bouw output structuur (compatible met dashboard)
    output_data = {
        "generated_at": datetime.now().isoformat(),
        "count": len(results),
        "results": results,
    }
    
    # Schrijf naar bestand (atomic write voor veiligheid)
    temp_path = output_path + ".tmp"
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(output_data, f, indent=2, ensure_ascii=False)
        
        # Vervang oude bestand met nieuwe
        if os.path.exists(output_path):
            os.replace(temp_path, output_path)
        else:
            os.rename(temp_path, output_path)
        
        return output_path
    except Exception as e:
        # Cleanup temp bestand bij fout
        if os.path.exists(temp_path):
            os.remove(temp_path)
        raise RuntimeError(f"Kon resultaten niet opslaan: {e}")


def print_summary(results: List[dict]) -> None:
    """Print een nette samenvatting in de terminal."""
    print(f"\n{'='*50}")
    print(f"📊 SAMENVATTING ({len(results)} aandelen)")
    print(f"{'='*50}")
    print(f"{'TICKER':<8} {'SCORE':>8} {'TECH':>6} {'FUND':>6} {'SENT':>6} {'VOL':>6}")
    print(f"{'-'*44}")
    
    for r in results:
        symbol = r.get("symbol", "???")
        master = r.get("master_score")
        comps = r.get("components", {})
        
        def fmt(val):
            if val is None:
                return "    -"
            return f"{val:>6.1f}"
        
        master_str = f"{master:>8.1f}" if master is not None else "       -"
        
        print(f"{symbol:<8} {master_str} {fmt(comps.get('technical'))} "
              f"{fmt(comps.get('fundamental'))} {fmt(comps.get('sentiment'))} "
              f"{fmt(comps.get('volume'))}")
    
    print(f"{'-'*44}")


# ============================================
# Main Entry Point
# ============================================

def main(symbols: Optional[List[str]] = None, 
         output_dir: str = OUTPUT_DIR,
         output_file: str = OUTPUT_FILE,
         verbose: bool = True) -> List[dict]:
    """
    Hoofdfunctie — draait de volledige analyse pipeline.
    
    Args:
        symbols: Lijst met tickers (None = gebruik DEFAULT_SYMBOLS)
        output_dir: Output map
        output_file: Output bestandsnaam
        verbose: Print voortgang
    
    Returns:
        Lijst met resultaten
    """
    start_time = datetime.now()
    
    if verbose:
        print(f"\n{'='*50}")
        print(f"🤖 AI Stock Analyzer")
        print(f"📅 {start_time.strftime('%Y-%m-%d %H:%M:%S')}")
        print(f"{'='*50}")
    
    # Gebruik command-line args of defaults
    symbols = symbols or DEFAULT_SYMBOLS
    
    # Valideer symbols
    symbols = [s.strip().upper() for s in symbols if s and s.strip()]
    if not symbols:
        raise ValueError("Geen geldige symbols opgegeven")
    
    # Check API keys (warning, niet fatal)
    from config import Config
    missing_keys = []
    if not Config.FMP_API_KEY:
        missing_keys.append("FMP_API_KEY")
    if not Config.FINNHUB_API_KEY:
        missing_keys.append("FINNHUB_API_KEY")
    
    if missing_keys and verbose:
        print(f"\n⚠️  Waarschuwing: ontbrekende API keys: {', '.join(missing_keys)}")
        print(f"   Sommige componenten zullen geen data opleveren.")
        print(f"   Stel ze in via .env bestand of environment variables.\n")
    
    # Draai analyse
    results = analyze_multiple(symbols, verbose=verbose)
    
    # Print samenvatting
    if verbose:
        print_summary(results)
    
    # Sla op
    try:
        output_path = save_results(results, output_dir, output_file)
        if verbose:
            print(f"\n💾 Opgeslagen in: {output_path}")
            file_size = os.path.getsize(output_path)
            print(f"   Bestandsgrootte: {file_size / 1024:.1f} KB")
    except Exception as e:
        if verbose:
            print(f"\n❌ Opslag fout: {e}")
        raise
    
    # Eindtijd
    elapsed = (datetime.now() - start_time).total_seconds()
    if verbose:
        print(f"\n⏱️  Totale tijd: {elapsed:.1f} seconden")
        print(f"✅ Klaar!\n")
    
    return results


# ============================================
# CLI Interface
# ============================================

if __name__ == "__main__":
    import argparse
    
    parser = argparse.ArgumentParser(
        description="AI-gestuurde US stock market analyzer",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Voorbeelden:
  python main.py                    # Analyseer standaard watchlist
  python main.py AAPL NVDA TSLA     # Analyseer specifieke aandelen
  python main.py --quiet            # Stille modus (geen output)
  python main.py --output my_data   # Custom output map
        """
    )
    
    parser.add_argument(
        "symbols",
        nargs="*",
        help="Stock tickers om te analyseren (bijv. AAPL NVDA TSLA)"
    )
    parser.add_argument(
        "--output",
        default=OUTPUT_DIR,
        help=f"Output map (default: {OUTPUT_DIR})"
    )
    parser.add_argument(
        "--filename",
        default=OUTPUT_FILE,
        help=f"Output bestandsnaam (default: {OUTPUT_FILE})"
    )
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="Stille modus — minimaliseer console output"
    )
    
    args = parser.parse_args()
    
    try:
        main(
            symbols=args.symbols if args.symbols else None,
            output_dir=args.output,
            output_file=args.filename,
            verbose=not args.quiet,
        )
    except KeyboardInterrupt:
        print("\n\n⚠️  Gebruiker afgebroken")
        sys.exit(1)
    except Exception as e:
        print(f"\n❌ Fatale fout: {e}")
        traceback.print_exc()
        sys.exit(1)
