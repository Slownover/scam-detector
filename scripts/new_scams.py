"""Met de côté, pour les tests, les scams nouveaux de la base communautaire.

Utilisé par dedupe_scams.py. Une image gardée par un tri qui n'est pas le
premier vient d'arriver dans la base, et ne ressemble à aucune image déjà
gardée : c'est une arnaque qu'aucun modèle n'a vue. Copiée dans
data/test/new/scam, elle mesure le programme sur ce genre d'arnaques.

Sans dépendance : testé par python -m unittest discover -s scripts.
"""

import hashlib
import shutil
from pathlib import Path

EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def pick_new(first_sort: bool, new_kept: list[str], known: set[str]) -> list[str]:
    """Nouvelles images gardées par le tri, sauf celles déjà dans data/.

    Au premier tri, toute la base est nouvelle : rien n'est mis de côté. Les
    noms de la base sont leur SHA-256, « known » contient ceux de data/.
    """
    if first_sort:
        return []
    return sorted(name for name in new_kept if Path(name).stem.lower() not in known)


def hashes_in(folders: list[Path]) -> set[str]:
    """SHA-256 du contenu de chaque image, sous-dossiers compris."""
    found = set()
    for folder in folders:
        if not folder.exists():
            continue
        for path in folder.rglob("*"):
            if path.is_file() and path.suffix.lower() in EXTENSIONS:
                found.add(hashlib.sha256(path.read_bytes()).hexdigest())
    return found


def copy_new(names: list[str], images: Path, destination: Path) -> int:
    """Copie, pour que la base reste complète (empreintes, pnpm train --db)."""
    destination.mkdir(parents=True, exist_ok=True)
    for name in names:
        shutil.copy2(images / name, destination / name)
    return len(names)
