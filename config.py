import os
from dotenv import load_dotenv

load_dotenv()

class Config:
    FMP_API_KEY = os.getenv("FMP_API_KEY")
    FINNHUB_API_KEY = os.getenv("FINNHUB_API_KEY")
    ALPHA_VANTAGE_KEY = os.getenv("ALPHA_VANTAGE_KEY")
    
    USE_FINBERT = os.getenv("USE_FINBERT", "true").lower() == "true"
    CACHE_MINUTES = int(os.getenv("CACHE_MINUTES", "60"))
    
    # Weights voor Master Score (moeten optellen tot 1.0)
    WEIGHTS = {
        "technical": 0.25,
        "fundamental": 0.25,
        "sentiment": 0.30,
        "volume": 0.20,
    }
