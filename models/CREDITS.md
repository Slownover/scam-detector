# Crédits des images d'entraînement

Ce fichier est écrit par `pnpm credits`. Les images ne sont pas publiées : seuls les poids du modèle et des empreintes visuelles le sont. Voici d'où viennent les images que le modèle a apprises.

## Images sous licence libre

Recadrées, réduites et recompressées avant l'analyse. Chaque ligne donne la page de l'image, son auteur et sa licence.

- <https://commons.wikimedia.org/wiki/File:Brain-computer_interface_experiment.jpg> : Laurens R. Krol, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- <https://www.flickr.com/photos/27638910@N08/4332586128> : fellowcreative, [by 2.0](https://creativecommons.org/licenses/by/2.0/)
- <https://www.flickr.com/photos/38869431@N00/2294996951> : juhansonin, [by 2.0](https://creativecommons.org/licenses/by/2.0/)
- <https://www.flickr.com/photos/58820009@N05/6249349464> : Eva Rinaldi Celebrity Photographer, [by-sa 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- <https://www.flickr.com/photos/60723528@N00/2736773665> : Tim Dorr, [by-sa 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- <https://www.flickr.com/photos/60723528@N00/2737608792> : Tim Dorr, [by-sa 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- <https://www.flickr.com/photos/60723528@N00/2737609108> : Tim Dorr, [by-sa 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- <https://www.flickr.com/photos/75815807@N00/2272338527> : Tama Leaver, [by 2.0](https://creativecommons.org/licenses/by/2.0/)

## Rico

1 image de Rico (Deka et al., « Rico: A Mobile App Dataset for Building Data-Driven Design Applications », UIST 2017), des captures d'applications Android. Ces images viennent de la copie de Voxel51, publiée sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) : <https://huggingface.co/datasets/Voxel51/rico>. Ces images montrent des applications d'autres éditeurs et ne servent qu'à l'entraînement.

## Captures de sites

Pages publiques capturées en mode sombre par `scripts/capture_legit.py`, apprises comme exemples normaux.

- archlinux-org : 2 captures
- astro-build : 2 captures
- binance-com-en-markets-overview : 2 captures
- bitwarden-com : 2 captures
- bsky-app-profile-bsky-app : 2 captures
- bun-sh : 1 capture
- cachyos-org : 2 captures
- cloudflarestatus-com : 2 captures
- code-visualstudio-com : 2 captures
- coinmarketcap-com : 2 captures
- coinmarketcap-com-currencies-bitcoin : 2 captures
- developer-mozilla-org-en-us-docs-web-css-grid : 2 captures
- discord-com : 2 captures
- discord-com-developers-docs-intro : 2 captures
- discord-com-nitro : 2 captures
- discord-com-safety : 2 captures
- discordstatus-com : 2 captures
- docker-com : 2 captures
- docs-github-com-en : 2 captures
- docs-python-org-3 : 2 captures
- en-wikipedia-org-wiki-discord-vectornightmode-1 : 2 captures
- formula1-com : 2 captures
- fr-wikipedia-org-wiki-bitcoin-vectornightmode-1 : 2 captures
- github-com-huggingface-transformers-js-blob-main-p : 2 captures
- github-com-torvalds-linux : 2 captures
- github-com-trending : 2 captures
- gitlab-com-explore : 2 captures
- grafana-com : 2 captures
- huggingface-co-models : 1 capture
- jetbrains-com-idea : 2 captures
- kraken-com-prices : 2 captures
- leagueoflegends-com-en-us : 2 captures
- ledger-com : 2 captures
- linear-app : 2 captures
- mastodon-social-explore : 2 captures
- metamask-io : 2 captures
- netflix-com-fr : 2 captures
- news-ycombinator-com : 2 captures
- nodejs-org-en : 2 captures
- notion-com : 2 captures
- nvidia-com-en-us-geforce : 1 capture
- obsidian-md : 2 captures
- phantom-com : 2 captures
- playstation-com-en-us : 2 captures
- playvalorant-com-en-us : 2 captures
- raycast-com : 2 captures
- react-dev : 2 captures
- rust-lang-org : 2 captures
- steamcommunity-com-app-730-discussions : 2 captures
- store-steampowered-com : 2 captures
- store-steampowered-com-app-730-counterstrike-2 : 2 captures
- stripe-com : 2 captures
- supabase-com : 2 captures
- svelte-dev : 2 captures
- tailwindcss-com : 2 captures
- tradingview-com-symbols-btcusd : 2 captures
- twitch-tv-directory : 1 capture
- twitchtracker-com : 2 captures
- typescriptlang-org : 2 captures
- uniswap-org : 2 captures
- vercel-com : 2 captures
- vite-dev : 1 capture
- wise-com : 2 captures
- xbox-com-en-us : 2 captures

## Autres images

- 63 images dessinées pour le projet.
- 309 images normales ajoutées à la main (captures et photos de l'auteur ou de modérateurs, non listées).
- 159 scams. Une grande partie vient de la base communautaire maintenue par DJJEWL.

## Modèles utilisés

- DINOv2-small (Meta AI, licence Apache 2.0), en version ONNX de [Xenova](https://huggingface.co/Xenova/dinov2-small), décrit l'apparence des images.
- PP-OCRv6 tiny (PaddlePaddle, licence Apache 2.0) lit le texte.
