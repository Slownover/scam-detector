# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright>=1.50"]
# ///
"""Capture des pages publiques en mode sombre, comme exemples d'images légitimes.

    uv run scripts/capture_legit.py [--out DOSSIER] [--check]

Le premier lancement installe un Chromium dédié, sans lien avec tes navigateurs.
Chaque page est ouverte deux fois (PC et téléphone), sans compte ni
contournement : une page qui refuse l'accès est sautée. Par défaut, les captures vont dans data/inbox avec un nom en
« legit- », et « pnpm inbox » les range dans data/legit.

Un site qui refuse les robots (robots.txt), les robots d'entraînement d'IA ou
la fouille de données (tdmrep.json, en-tête ou balise tdm-reservation) est
sauté. `--check` liste ces sites sans rien capturer ni installer.
"""

import argparse
import asyncio
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from playwright.async_api import Browser, Error, async_playwright

from site_rules import robots_refusal, tdm_header_refusal, tdmrep_refusal

INBOX = Path(__file__).resolve().parent.parent / "data" / "inbox"
USER_AGENT = "scam-detector-dataset/2.0 (https://github.com/Slownover/scam-detector)"

# Jamais de site d'arnaque ni de casino : tout ce qui est ici est appris
# comme légitime.
PAGES = """
https://github.com/torvalds/linux
https://github.com/huggingface/transformers.js/blob/main/package.json
https://github.com/trending
https://developer.mozilla.org/en-US/docs/Web/CSS/grid
https://en.wikipedia.org/wiki/Discord?vectornightmode=1
https://fr.wikipedia.org/wiki/Bitcoin?vectornightmode=1
https://discord.com/
https://discord.com/nitro
https://discord.com/safety
https://discord.com/developers/docs/intro
https://discordstatus.com/
https://store.steampowered.com/
https://store.steampowered.com/app/730/CounterStrike_2/
https://steamcommunity.com/app/730/discussions/
https://www.twitch.tv/directory
https://www.netflix.com/fr/
https://www.playstation.com/en-us/
https://www.xbox.com/en-US/
https://news.ycombinator.com/
https://bsky.app/profile/bsky.app
https://mastodon.social/explore
https://coinmarketcap.com/
https://coinmarketcap.com/currencies/bitcoin/
https://www.tradingview.com/symbols/BTCUSD/
https://www.binance.com/en/markets/overview
https://www.kraken.com/prices
https://www.ledger.com/
https://metamask.io/
https://phantom.com/
https://wise.com/
https://stripe.com/
https://vercel.com/
https://linear.app/
https://supabase.com/
https://tailwindcss.com/
https://vite.dev/
https://nodejs.org/en
https://www.typescriptlang.org/
https://huggingface.co/models
https://archlinux.org/
https://cachyos.org/
https://www.docker.com/
https://code.visualstudio.com/
https://www.jetbrains.com/idea/
https://obsidian.md/
https://www.notion.com/
https://www.nvidia.com/en-us/geforce/
https://www.formula1.com/
https://www.twitchtracker.com/
https://react.dev/
https://docs.python.org/3/
https://svelte.dev/
https://astro.build/
https://bun.sh/
https://docs.github.com/en
https://gitlab.com/explore
https://grafana.com/
https://www.raycast.com/
https://www.blockchain.com/explorer
https://uniswap.org/
https://www.leagueoflegends.com/en-us/
https://playvalorant.com/en-us/
https://www.cloudflarestatus.com/
https://bitwarden.com/
https://www.rust-lang.org/
""".split()

FORMATS = {
    "pc": {"viewport": {"width": 1440, "height": 900}},
    "tel": {
        "viewport": {"width": 390, "height": 844},
        "device_scale_factor": 2,
        "is_mobile": True,
        "has_touch": True,
    },
}

# Pages d'attente ou de refus : elles n'apprennent rien
BLOCKED = re.compile(
    r"just a moment|attention required|access denied|verify|captcha|robot|forbidden",
    re.IGNORECASE,
)

# Une page unie pèse moins de 10 Ko, une vraie page plus de 30
MIN_BYTES = 15_000


def slug(url: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"^https?://(www\.)?", "", url.lower())).strip("-")[:50]


def fetch_text(url: str) -> str | None:
    """Contenu d'un petit fichier du site, ou None s'il est absent ou injoignable.

    Un robots.txt absent autorise tout, comme le prévoit la norme.
    """
    try:
        with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=10) as response:
            return response.read(1_000_000).decode("utf-8", errors="replace")
    except (OSError, ValueError):
        return None


def site_refusals(urls: list[str]) -> dict[str, str]:
    """Pour chaque page dont le site refuse, la raison. Un fichier par site, lu une fois."""
    files: dict[str, tuple[str | None, str | None]] = {}
    refused: dict[str, str] = {}
    for url in urls:
        parts = urlparse(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in files:
            files[origin] = (
                fetch_text(f"{origin}/robots.txt"),
                fetch_text(f"{origin}/.well-known/tdmrep.json"),
            )
        robots, tdmrep = files[origin]
        reason = (robots_refusal(robots, url) if robots else None) or tdmrep_refusal(tdmrep, url)
        if reason:
            refused[url] = reason
    return refused


async def capture(browser: Browser, url: str, name: str, out: Path) -> str | None:
    """Enregistre une capture, ou renvoie la raison de l'échec."""
    context = await browser.new_context(color_scheme="dark", locale="fr-FR", **FORMATS[name])
    try:
        page = await context.new_page()
        response = await page.goto(url, wait_until="domcontentloaded", timeout=30_000)
        await page.wait_for_timeout(4_000)
        if response is None or response.status >= 400:
            return f"HTTP {response.status if response else '?'}"
        reservation = await page.evaluate(
            "document.querySelector('meta[name=\"tdm-reservation\" i]')?.content ?? null"
        )
        reason = tdm_header_refusal(response.headers.get("tdm-reservation"), reservation)
        if reason:
            return reason
        title = await page.title()
        if BLOCKED.search(title):
            return f"accès refusé ({title})"
        image = await page.screenshot()
        if len(image) < MIN_BYTES:
            return "page vide"
        (out / f"legit-capture-{slug(url)}-{name}.png").write_bytes(image)
        return None
    except Error as error:
        return error.message.split("\n")[0]
    finally:
        await context.close()


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=INBOX)
    parser.add_argument(
        "--check",
        action="store_true",
        help="liste les pages dont le site refuse, sans rien capturer",
    )
    args = parser.parse_args()

    refused = await asyncio.to_thread(site_refusals, PAGES)
    if args.check:
        for url, reason in refused.items():
            print(f"{url} : {reason} (captures : legit-capture-{slug(url)}-*)")
        print(
            f"{len(refused)} pages sur {len(PAGES)} refusent. "
            "L'en-tête et la balise tdm-reservation ne sont lus qu'à la capture."
        )
        return
    for url, reason in refused.items():
        print(f"Sautée : {url} : {reason}", flush=True)
    pages = [url for url in PAGES if url not in refused]
    args.out.mkdir(parents=True, exist_ok=True)

    # Sans effet s'il est déjà installé
    subprocess.run(
        [sys.executable, "-m", "playwright", "install", "chromium", "--only-shell"],
        check=True,
    )

    saved = 0
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        limit = asyncio.Semaphore(4)

        async def run(url: str, name: str) -> None:
            nonlocal saved
            async with limit:
                reason = await capture(browser, url, name, args.out)
            if reason:
                print(f"Sautée : {url} ({name}) : {reason}", flush=True)
            else:
                saved += 1

        await asyncio.gather(*(run(url, name) for url in pages for name in FORMATS))
        await browser.close()
    print(f"{saved} captures enregistrées dans {args.out}")


if __name__ == "__main__":
    asyncio.run(main())
