# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "scipy>=1.14"]
# ///
"""Ne garde qu'une image par groupe de quasi-doublons dans data/community/images.

    uv run scripts/dedupe_scams.py [--threshold 24]

Les quasi-doublons et les images illisibles sont SUPPRIMÉS. Leurs noms sont
notés dans data/community/index.json, pour que download_scams.py ne les reprenne
pas. Seules les images absentes de l'index sont triées : celles déjà gardées
le restent.

Sauf au premier tri, les nouvelles images gardées sont aussi copiées dans
data/test/new/scam : des arnaques qu'aucun modèle n'a vues (new_scams.py).
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy.fft import dctn

from new_scams import copy_new, hashes_in, pick_new

DATA = Path(__file__).resolve().parent.parent / "data"
COMMUNITY = DATA / "community"
IMAGES = COMMUNITY / "images"
INDEX = COMMUNITY / "index.json"
NEW_SCAMS = DATA / "test" / "new" / "scam"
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

    index = {"groups": {}, "unreadable": []}
    first_sort = not INDEX.exists()
    if INDEX.exists():
        index = json.loads(INDEX.read_text(encoding="utf-8"))
    groups: dict[str, list[str]] = index["groups"]
    unreadable: list[str] = index["unreadable"]

    files = sorted(p for p in IMAGES.iterdir() if p.suffix in EXTENSIONS)
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(fingerprint, files, chunksize=64))

    items = []
    to_delete: list[str] = []
    for path, (pixels, bits, error) in zip(files, results):
        if error is None:
            items.append((path.name not in groups, -pixels, path.name, bits))
        elif path.name not in groups:
            print(f"Illisible : {path.name} {error}")
            unreadable.append(path.name)
            to_delete.append(path.name)

    # D'abord les images déjà gardées, puis les nouvelles de la plus grande à la
    # plus petite. Chacune est comparée aux images gardées, pas aux doublons,
    # pour éviter l'effet de chaîne.
    items.sort(key=lambda item: item[:3])
    hashes = np.empty((len(items), 4), np.uint64)
    kept: list[str] = []
    new_kept: list[str] = []
    new = 0
    for is_new, _, name, bits in items:
        new += is_new
        if is_new and kept:
            distances = np.bitwise_count(hashes[: len(kept)] ^ bits).sum(axis=1)
            nearest = int(distances.argmin())
            if distances[nearest] <= args.threshold:
                groups[kept[nearest]].append(name)
                to_delete.append(name)
                continue
        hashes[len(kept)] = bits
        kept.append(name)
        if is_new:
            new_kept.append(name)
        groups.setdefault(name, [])

    # L'index est écrit avant toute suppression : rien n'est perdu sans trace
    index["groups"] = dict(sorted(groups.items(), key=lambda g: -len(g[1])))
    temporary = INDEX.with_suffix(".tmp")
    temporary.write_text(json.dumps(index, indent=1), encoding="utf-8")
    temporary.replace(INDEX)
    for name in to_delete:
        (IMAGES / name).unlink()

    print(f"{new} nouvelles images, {len(to_delete)} supprimées, {len(kept)} gardées")

    if not first_sort and new_kept:
        known = hashes_in([DATA / "scam", DATA / "legit", DATA / "test"])
        copied = copy_new(pick_new(first_sort, new_kept, known), IMAGES, NEW_SCAMS)
        print(f"{copied} copiées dans data/test/new/scam : des scams qu'aucun modèle n'a vus")


if __name__ == "__main__":
    main()
