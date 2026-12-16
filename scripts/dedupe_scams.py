# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "scipy>=1.14"]
# ///
"""Garde une image par groupe de quasi-doublons de data/scam/db.

    uv run scripts/dedupe_scams.py [--threshold 24]

Les originaux ne sont pas modifiés. data/scam/db-unique est recréé à chaque
lancement avec des liens physiques (aucun espace disque supplémentaire), et
data/scam/db-groups.json liste les doublons de chaque image gardée.
"""

import argparse
import json
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy.fft import dctn

SCAM = Path(__file__).resolve().parent.parent / "data" / "scam"
SOURCE = SCAM / "db"
UNIQUE = SCAM / "db-unique"
GROUPS = SCAM / "db-groups.json"
EXTENSIONS = {".jpg", ".png", ".webp"}


def fingerprint(path: Path):
    """Hash perceptuel (pHash) de 256 bits et nombre de pixels."""
    try:
        with Image.open(path, formats=["JPEG", "PNG", "WEBP"]) as im:
            pixels = im.width * im.height
            im.draft("RGB", (256, 256))
            im = ImageOps.exif_transpose(im)
            if im.mode in ("RGBA", "LA", "P", "PA"):
                im = im.convert("RGBA")
                grey = Image.new("RGBA", im.size, (128, 128, 128, 255))
                im = Image.alpha_composite(grey, im)
            small = im.convert("RGB").convert("L").resize((64, 64), Image.Resampling.LANCZOS)
        freq = dctn(np.asarray(small, dtype=np.float32), norm="ortho")[:16, :16].ravel()[1:]
        bits = np.append(freq > np.median(freq), False)
        return pixels, np.packbits(bits).view(np.uint64), None
    except Exception as error:
        return 0, None, repr(error)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--threshold", type=int, default=24, help="bits différents, sur 256")
    args = parser.parse_args()

    files = sorted(p for p in SOURCE.iterdir() if p.suffix in EXTENSIONS)
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(fingerprint, files, chunksize=64))

    items = []
    for path, (pixels, bits, error) in zip(files, results):
        if error:
            print(f"Illisible, ignorée : {path.name} {error}")
        else:
            items.append((pixels, path.name, bits))

    # Les plus grandes d'abord : elles représentent leur groupe. Chaque image est
    # comparée aux représentants, pas aux membres, pour éviter l'effet de chaîne.
    items.sort(key=lambda item: (-item[0], item[1]))
    leaders = np.empty((len(items), 4), np.uint64)
    names: list[str] = []
    groups: dict[str, list[str]] = {}
    for _, name, bits in items:
        if names:
            distances = np.bitwise_count(leaders[: len(names)] ^ bits).sum(axis=1)
            nearest = int(distances.argmin())
            if distances[nearest] <= args.threshold:
                groups[names[nearest]].append(name)
                continue
        leaders[len(names)] = bits
        names.append(name)
        groups[name] = []

    UNIQUE.mkdir(exist_ok=True)
    for old in UNIQUE.iterdir():
        old.unlink()
    for name in names:
        os.link(SOURCE / name, UNIQUE / name)
    ordered = dict(sorted(groups.items(), key=lambda g: -len(g[1])))
    GROUPS.write_text(json.dumps(ordered, indent=1), encoding="utf-8")
    print(f"{len(items)} images -> {len(names)} uniques dans {UNIQUE}")


if __name__ == "__main__":
    main()
