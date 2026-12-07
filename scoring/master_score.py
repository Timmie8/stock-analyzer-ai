from config import Config

def calculate_master_score(components: dict) -> dict:
    """
    Combineert technical, fundamental, sentiment en volume tot 1 Master Score.
    Ontbrekende componenten worden herverdeeld over de rest.
    """
    weights = Config.WEIGHTS.copy()
    valid_scores = {}
    
    # Verzamel geldige scores
    for key in ["technical", "fundamental", "sentiment", "volume"]:
        comp = components.get(key, {})
        if comp.get("score") is not None:
            valid_scores[key] = comp["score"]
    
    if not valid_scores:
        return {"master_score": None, "error": "Geen data beschikbaar"}
    
    # Herweeg: alleen de beschikbare componenten tellen mee
    total_weight = sum(weights[k] for k in valid_scores)
    if total_weight == 0:
        return {"master_score": None, "error": "Geen gewichten"}
    
    weighted_sum = sum(
        valid_scores[k] * (weights[k] / total_weight)
        for k in valid_scores
    )
    
    master_score = round(weighted_sum, 1)
    
    return {
        "master_score": master_score,
        "components": {
            "technical": valid_scores.get("technical"),
            "fundamental": valid_scores.get("fundamental"),
            "sentiment": valid_scores.get("sentiment"),
            "volume": valid_scores.get("volume"),
        },
        "breakdown": components,
    }
