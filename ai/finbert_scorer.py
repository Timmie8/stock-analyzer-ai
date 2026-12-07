from transformers import pipeline
from config import Config
import torch

class FinBERTScorer:
    """FinBERT sentiment engine - analyseert financieel nieuws."""
    
    _instance = None
    _pipeline = None
    
    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance
    
    def _load_model(self):
        if self._pipeline is None:
            print("🧠 FinBERT model laden (kan 1-2 min duren bij eerste keer)...")
            device = 0 if torch.cuda.is_available() else -1
            self._pipeline = pipeline(
                "sentiment-analysis",
                model="ProsusAI/finbert",
                tokenizer="ProsusAI/finbert",
                device=device,
                truncation=True,
                max_length=512,
            )
            print("✅ FinBERT geladen")
    
    def score_headlines(self, headlines: list) -> dict:
        """Geeft sentiment score terug op basis van lijst met headlines."""
        if not headlines:
            return {"score": None, "error": "Geen nieuws"}
        
        if Config.USE_FINBERT:
            self._load_model()
            results = self._pipeline(headlines)
            
            # Converteer naar numerieke score (-1 tot +1)
            total = 0
            for r in results:
                label = r["label"].lower()
                conf = r["score"]
                if label == "positive":
                    total += conf
                elif label == "negative":
                    total -= conf
                # neutral = 0
            
            avg_sentiment = total / len(results)
        else:
            # Fallback: simpele keyword-based scoring (geen GPU nodig)
            avg_sentiment = self._keyword_sentiment(headlines)
        
        # Converteer -1..+1 naar 0..100
        score = (avg_sentiment + 1) * 50
        score = max(0, min(100, score))
        
        return {
            "score": round(score, 1),
            "details": {
                "avg_sentiment": round(avg_sentiment, 3),
                "articles_analyzed": len(headlines),
            }
        }
    
    def _keyword_sentiment(self, headlines: list) -> float:
        """Fallback sentiment zonder AI model."""
        positive = ["surge", "rally", "beat", "growth", "upgrade", "bullish", "record", "profit"]
        negative = ["crash", "drop", "miss", "loss", "downgrade", "bearish", "lawsuit", "debt"]
        
        total = 0
        for h in headlines:
            h_lower = h.lower()
            pos = sum(1 for w in positive if w in h_lower)
            neg = sum(1 for w in negative if w in h_lower)
            total += (pos - neg)
        
        # Normaliseer naar -1..+1
        return max(-1, min(1, total / max(len(headlines), 1)))
