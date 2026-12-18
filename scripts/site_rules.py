"""Ce qu'un site demande aux robots : robots.txt et réservation de la fouille de données.

Aucune dépendance : le module sert à `capture_legit.py` et à ses tests.
Un site qui dit non est sauté : ses pages ne servent pas à entraîner le modèle.
"""

import json
import re
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

# Robots dont le métier est de collecter des données d'entraînement pour des IA
AI_TRAINING_AGENTS = ("GPTBot", "CCBot", "Google-Extended", "ClaudeBot")


def robots_refusal(robots_txt: str, url: str) -> str | None:
    """Raison du refus d'après le contenu d'un robots.txt, ou None si la page est permise.

    Limite : le module standard ne comprend ni « * » ni « $ » dans les chemins.
    """
    parser = RobotFileParser()
    parser.parse(robots_txt.splitlines())
    if not parser.can_fetch("*", url):
        return "robots.txt interdit cette page aux robots"
    for agent in AI_TRAINING_AGENTS:
        if not parser.can_fetch(agent, url):
            return f"robots.txt refuse {agent}, un robot d'entraînement d'IA"
    return None


def _location_matches(location: str, path: str) -> bool:
    # Comme robots.txt : un début de chemin, où « * » remplace n'importe quoi
    pattern = "".join(".*" if part == "*" else re.escape(part) for part in re.split(r"(\*)", location))
    return re.match(pattern, path) is not None


def tdmrep_refusal(tdmrep_json: str | None, url: str) -> str | None:
    """Raison du refus d'après /.well-known/tdmrep.json (protocole TDMRep), ou None."""
    if not tdmrep_json:
        return None
    try:
        rules = json.loads(tdmrep_json)
    except ValueError:
        return None
    if not isinstance(rules, list):
        return None
    path = urlparse(url).path or "/"
    # La règle la plus précise (le chemin le plus long) décide
    matching = [
        rule
        for rule in rules
        if isinstance(rule, dict)
        and isinstance(rule.get("location"), str)
        and _location_matches(rule["location"], path)
    ]
    if not matching:
        return None
    decisive = max(matching, key=lambda rule: len(rule["location"]))
    if decisive.get("tdm-reservation") in (1, "1"):
        return "tdmrep.json réserve la fouille de textes et de données"
    return None


def tdm_header_refusal(header: str | None, meta: str | None) -> str | None:
    """Raison du refus d'après l'en-tête HTTP ou la balise <meta> « tdm-reservation »."""
    for value in (header, meta):
        if value and value.strip() == "1":
            return "tdm-reservation : 1 (en-tête ou balise de la page)"
    return None
