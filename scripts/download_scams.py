# /// script
# requires-python = ">=3.11"
# dependencies = ["psycopg[binary]>=3.2"]
# ///
"""Télécharge les images de la base communautaire de scams (DJJEWL).

    uv run scripts/download_scams.py [--limit N]

Relançable : ne demande ni les images déjà présentes, ni les quasi-doublons
déjà écartés par dedupe_scams.py (data/community/index.json).
Une seule connexion et de petits lots espacés, pour ménager le serveur.
"""

import argparse
import hashlib
import json
import re
import time
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "community" / "images"
INDEX = ROOT / "data" / "community" / "index.json"
BATCH = 40
PAUSE = 0.2
# Attentes (s) avant reconnexion ; abandon après la dernière
RETRY_DELAYS = (30, 60, 120, 300)


def load_env(path: Path) -> dict[str, str]:
    """Lecture littérale : le mot de passe contient des caractères spéciaux."""
    env = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and not key.startswith("#"):
            if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            env[key.strip()] = value
    return env


def extension(data: bytes) -> str | None:
    """Type réel d'après le contenu : le nom en base n'est pas fiable."""
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if data[:4] == b"GIF8":
        return ".gif"
    return None


def connect(env: dict[str, str]) -> psycopg.Connection:
    conn = psycopg.connect(
        host=env["DB_HOST"],
        port=5432,
        dbname="scams",
        user="public_viewer",
        password=env["DB_PASSWORD"],
        connect_timeout=20,
        autocommit=True,
        keepalives_idle=30,
    )
    conn.read_only = True
    return conn


def fetch(conn, env, ids):
    """Lit un lot ; si la connexion tombe, en rouvre une après une attente."""
    for delay in (*RETRY_DELAYS, None):
        try:
            if conn.closed:
                conn = connect(env)
            rows = conn.execute(
                "SELECT id, sha256, image_data FROM scam_hashes WHERE id = ANY(%s)",
                (ids,),
                binary=True,
            ).fetchall()
            return conn, rows
        except psycopg.OperationalError as error:
            conn.close()
            if delay is None:
                raise
            print(f"Connexion perdue, nouvel essai dans {delay} s : {error}", flush=True)
            time.sleep(delay)


def already_seen() -> set[str]:
    """SHA-256 des images présentes ou déjà écartées."""
    names = [p.name for p in OUT.iterdir() if p.suffix != ".part"]
    if INDEX.exists():
        index = json.loads(INDEX.read_text(encoding="utf-8"))
        names += index["unreadable"]
        for kept, duplicates in index["groups"].items():
            names += [kept, *duplicates]
    return {Path(name).stem for name in names}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, help="nombre maximal d'images")
    args = parser.parse_args()

    env = load_env(ROOT / ".env.db")
    OUT.mkdir(parents=True, exist_ok=True)
    have = already_seen()

    saved = size = 0
    skipped: list[str] = []
    start = time.monotonic()

    conn = connect(env)
    try:
        rows = conn.execute(
            "SELECT id, sha256 FROM scam_hashes"
            " WHERE image_data IS NOT NULL ORDER BY id"
        ).fetchall()
        todo = [i for i, sha in rows if sha.lower() not in have][: args.limit]
        print(f"{len(rows)} images en base, {len(todo)} à télécharger", flush=True)

        for n in range(0, len(todo), BATCH):
            conn, batch = fetch(conn, env, todo[n : n + BATCH])
            for row_id, sha, data in batch:
                sha = sha.lower()
                ext = extension(data)
                if not re.fullmatch(r"[0-9a-f]{64}", sha):
                    skipped.append(f"{row_id} : sha256 invalide en base")
                elif hashlib.sha256(data).hexdigest() != sha:
                    skipped.append(f"{row_id} : contenu différent du sha256")
                elif ext is None:
                    skipped.append(f"{row_id} : format inconnu ({data[:8]!r})")
                else:
                    # Écriture puis renommage : pas de fichier tronqué si coupure
                    part = OUT / f"{sha}.part"
                    part.write_bytes(data)
                    part.replace(OUT / f"{sha}{ext}")
                    saved += 1
                    size += len(data)
            done = min(n + BATCH, len(todo))
            if done == len(todo) or (n // BATCH) % 10 == 9:
                rate = size / 1e6 / (time.monotonic() - start)
                print(f"{done}/{len(todo)} | {size / 1e6:.0f} Mo | {rate:.1f} Mo/s", flush=True)
            time.sleep(PAUSE)
    finally:
        conn.close()

    print(f"Terminé : {saved} enregistrées, {len(skipped)} écartées")
    for line in skipped:
        print("  ", line)


if __name__ == "__main__":
    main()
