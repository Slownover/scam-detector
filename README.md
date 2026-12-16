# scam-detector

Détecte les images de scam qui circulent sur Discord : faux casinos crypto, faux posts de célébrités, faux retraits d'argent. Le programme donne à chaque image un score de 0 à 1 ; au-dessus de 0,5, elle est considérée comme un scam.

Tout tourne en local, sans carte graphique ni API payante.

## Installation

Il faut [Node.js](https://nodejs.org) (testé avec la version 26) et [pnpm](https://pnpm.io). Les scripts Python demandent en plus [uv](https://docs.astral.sh/uv/), qui installe leurs dépendances tout seul.

```sh
pnpm install
```

Le modèle entraîné est fourni : le projet marche dès l'installation. Le premier lancement télécharge DINOv2, le modèle qui analyse les images, depuis Hugging Face.

Sous Windows, place le projet dans un dossier au chemin court (moins de 100 caractères). Sinon, DINOv2 est signalé comme introuvable (« File doesn't exist »).

Les images d'entraînement ne sont pas dans Git. Pour entraîner ton propre modèle, mets des scams dans `data/scam` et des images normales dans `data/legit` (`.jpg`, `.jpeg`, `.png` ou `.webp`), puis lance `pnpm train`.

## Scanner et classer des images

```sh
pnpm inbox
```

Laisse la commande tourner et dépose des images dans `data/inbox`. Chacune est scannée. Son nom indique la bonne réponse, et elle n'est ajoutée aux données d'entraînement que si le modèle se trompe ou doute :

| Nom du fichier | Résultat |
|---|---|
| `scam-casino.png` | Ajoutée à `data/scam` si le modèle se trompe ou doute, sinon mise de côté |
| `discord_legit.jpg` | Pareil, avec `data/legit` |
| `photo.png` | Scannée seulement. Renomme-la pour la classer |

Les nouvelles images servent au prochain `pnpm train`. Les règles complètes sont dans [docs/donnees.md](docs/donnees.md#le-dossier-inbox).

## Commandes

| Commande | Effet |
|---|---|
| `pnpm inbox` | Scanne les images de `data/inbox` et garde celles qui sont utiles |
| `pnpm train` | Évalue puis entraîne le modèle, et remplace `models/scam-classifier.json` |
| `pnpm train --db` | Pareil avec la base communautaire, dans `models/scam-classifier-db.json` |
| `pnpm build` | Compile `src/` vers `dist/` |
| `node dist/test.js` | Affiche le score de chaque image de `data/legit` (après `pnpm build`) |
| `uv run scripts/capture_legit.py` | Capture des sites connus en mode sombre, comme exemples légitimes |
| `uv run scripts/download_scams.py` | Télécharge les nouvelles images de la base communautaire |
| `uv run scripts/dedupe_scams.py` | Supprime les quasi-doublons et les images illisibles de cette base |

## Documentation

- [Les données](docs/donnees.md) : dossiers, inbox, base communautaire
- [Le modèle](docs/modele.md) : fonctionnement, entraînement, résultats et limites
- [Les poids](models/README.md) : format et utilisation dans un autre programme

## Crédits

La base communautaire de scams est maintenue, hébergée et payée par **DJJEWL**. Lis [ses règles](docs/donnees.md#règles-dutilisation) avant de t'en servir.

## Licence

Le code et les poids du modèle sont sous licence [Apache 2.0](LICENSE).
