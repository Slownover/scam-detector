# scam-detector

Détecte les images de scam qui circulent sur Discord : faux casinos crypto, faux posts de célébrités, faux retraits d'argent. Le programme donne à chaque image un score de 0 à 1 ; au-dessus de 0,5, elle est considérée comme un scam.

Tout tourne en local, sans carte graphique ni API payante.

## Installation

Il faut [Node.js](https://nodejs.org) (testé avec la version 26) et [pnpm](https://pnpm.io). Les scripts Python demandent en plus [uv](https://docs.astral.sh/uv/), qui installe leurs dépendances tout seul.

```sh
pnpm install
```

Les images et les modèles entraînés ne sont pas dans Git. Après un clone, il faut donc :

1. mettre des images de scam dans `data/scam` et des images normales dans `data/legit` (`.jpg`, `.jpeg`, `.png` ou `.webp`) ;
2. entraîner le modèle avec `pnpm train`.

Le premier lancement télécharge DINOv2, le modèle qui analyse les images, depuis Hugging Face.

## Scanner et classer des images

```sh
pnpm inbox
```

Laisse la commande tourner et dépose des images dans `data/inbox`. Chacune est scannée, puis rangée selon son nom :

| Nom du fichier | Résultat |
|---|---|
| `scam-casino.png` | Scannée, puis déplacée dans `data/scam` |
| `discord_legit.jpg` | Scannée, puis déplacée dans `data/legit` |
| `photo.png` | Scannée seulement. Renomme-la pour la classer |

Les nouvelles images servent au prochain `pnpm train`. Les règles complètes sont dans [docs/donnees.md](docs/donnees.md#le-dossier-inbox).

## Commandes

| Commande | Effet |
|---|---|
| `pnpm inbox` | Surveille `data/inbox`, scanne et classe les images |
| `pnpm train` | Évalue puis entraîne le modèle, et remplace `models/scam-classifier.json` |
| `pnpm train --db` | Pareil avec la base communautaire, dans `models/scam-classifier-db.json` |
| `pnpm build` | Compile `src/` vers `dist/` |
| `node dist/test.js` | Affiche le score de chaque image de `data/legit` (après `pnpm build`) |
| `uv run scripts/download_scams.py` | Télécharge les nouvelles images de la base communautaire |
| `uv run scripts/dedupe_scams.py` | Garde une image par groupe de quasi-doublons |

## Documentation

- [Les données](docs/donnees.md) : dossiers, inbox, base communautaire
- [Le modèle](docs/modele.md) : fonctionnement, entraînement, résultats et limites

## Crédits

La base communautaire de scams est maintenue, hébergée et payée par **DJJEWL**. Lis [ses règles](docs/donnees.md#règles-dutilisation) avant de t'en servir.
