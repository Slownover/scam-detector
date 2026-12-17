# scam-detector

Détecte les images de scam qui circulent sur Discord : faux casinos crypto, faux posts de célébrités, faux retraits d'argent. Le programme donne à chaque image un score de 0 à 1 ; au-dessus de 0,8, elle est considérée comme un scam.

Tout tourne en local, sans carte graphique ni API payante. Il s'utilise dans un bot [en TypeScript ou JavaScript](#dans-un-bot-typescript-ou-javascript), ou [dans un autre langage](#dans-un-autre-langage) grâce à un petit serveur.

## Dans un bot TypeScript ou JavaScript

Il faut [Node.js](https://nodejs.org) 22 ou plus récent. Copie le lien du fichier `.tgz` de la [dernière version](https://github.com/Slownover/scam-detector/releases), puis installe-le :

```sh
pnpm add <lien du fichier .tgz>
```

Si pnpm affiche `ERR_PNPM_IGNORED_BUILDS`, le module est quand même installé et fonctionne. Pour faire disparaître ce message :

```sh
pnpm approve-builds protobufjs '!onnxruntime-node'
```

Le script d'`onnxruntime-node` est refusé parce qu'il ne sert qu'à télécharger, sous Linux, des fichiers pour carte graphique dont le module n'a pas besoin.

```ts
import { createDetector } from "scam-detector";

// Une seule fois, au démarrage du bot
const detector = await createDetector();

// Pour chaque image : son contenu (Buffer) ou le chemin d'un fichier
const { score, isScam, known } = await detector.check(image);
```

| Réponse | Sens |
|---|---|
| `score` | De 0 (image normale) à 1 (scam) |
| `isScam` | `true` si le score dépasse le seuil |
| `known` | `true` si l'image est la copie d'un scam déjà répertorié. Le score vaut alors 1 |

`check` lève une `UnreadableImageError` si le fichier n'est pas une image lisible.

`createDetector` accepte deux options : `threshold`, le [seuil](docs/modele.md#choisir-le-seuil), et `cacheDir`, le dossier où garder DINOv2 (par défaut `.cache/scam-detector` dans ton dossier personnel). DINOv2, le modèle qui analyse les images, pèse 24 Mo et se télécharge au premier lancement.

## Dans un autre langage

Télécharge le projet, puis lance le serveur :

```sh
pnpm install
pnpm serve
```

Envoie-lui le contenu de chaque image :

```sh
curl --data-binary @image.png http://127.0.0.1:3000/check
```

```json
{ "score": 0.97, "isScam": true, "known": false }
```

| Code | Sens |
|---|---|
| 200 | Image analysée |
| 400 | Image manquante ou illisible |
| 413 | Plus de 25 Mo |
| 503 | Plus de 20 images en attente : réessaie plus tard |

`GET /health` répond 200 quand le serveur est prêt. Les variables d'environnement `PORT`, `HOST` et `CACHE_DIR` changent le port, l'adresse d'écoute et le dossier de DINOv2.

Le serveur n'a pas de mot de passe. Par défaut, seule ta machine peut l'appeler : ne l'expose pas sur Internet.

## Travailler sur le projet

Il faut Node.js et [pnpm](https://pnpm.io). Les scripts Python demandent en plus [uv](https://docs.astral.sh/uv/), qui installe leurs dépendances tout seul.

```sh
pnpm install
```

Le modèle entraîné est fourni : le projet marche dès l'installation.

Les images d'entraînement ne sont pas dans Git. Pour entraîner ton propre modèle, mets des scams dans `data/scam` et des images normales dans `data/legit` (`.jpg`, `.jpeg`, `.png` ou `.webp`), puis lance `pnpm train`.

### Scanner et classer des images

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

### Commandes

| Commande | Effet |
|---|---|
| `pnpm inbox` | Scanne les images de `data/inbox` et garde celles qui sont utiles |
| `pnpm train` | Évalue puis entraîne le modèle. `models/scam-classifier.json` n'est remplacé que si le nouveau est au moins aussi bon |
| `pnpm train --db` | Pareil avec la base communautaire, dans `models/scam-classifier-db.json` |
| `pnpm evaluate` | Compte les erreurs du modèle sur `data/test`, selon le seuil |
| `pnpm fingerprints` | Recrée la liste des scams connus, `models/known-scams.json` |
| `pnpm serve` | Lance le serveur |
| `pnpm test` | Lance les tests automatiques |
| `uv run scripts/capture_legit.py` | Capture des sites connus en mode sombre, comme exemples légitimes |
| `uv run scripts/download_scams.py` | Télécharge les nouvelles images de la base communautaire |
| `uv run scripts/dedupe_scams.py` | Supprime les quasi-doublons et les images illisibles de cette base |

## Documentation

- [Les données](docs/donnees.md) : dossiers, inbox, base communautaire
- [Le modèle](docs/modele.md) : fonctionnement, entraînement, résultats et limites
- [Les poids](models/README.md) : format et utilisation dans un autre programme

## Crédits

La base communautaire de scams est maintenue, hébergée et payée par **DJJEWL**. Les empreintes de `models/known-scams.json` en viennent en grande partie, avec son accord. Lis [ses règles](docs/donnees.md#règles-dutilisation) avant de t'en servir.

## Licence

Le code et les poids du modèle sont sous licence [Apache 2.0](LICENSE).
