# scam-detector

Détecte les images de scam qui circulent sur Discord : faux casinos crypto, faux posts de célébrités, faux retraits d'argent. Le programme regarde l'apparence de l'image et lit son texte, puis répond `scam`, `doubt` (doute) ou `legit` (normale).

Tout tourne en local, sans carte graphique ni API payante. Il s'utilise dans un bot [en TypeScript ou JavaScript](#dans-un-bot-typescript-ou-javascript), ou [dans un autre langage](#dans-un-autre-langage) grâce à un petit serveur. Une [extension de navigateur](#dans-ton-navigateur) analyse aussi les images que tu vois en naviguant.

## Dans un bot TypeScript ou JavaScript

Il faut [Node.js](https://nodejs.org) 22 ou plus récent. Copie le lien du fichier `.tgz` de la [dernière version](https://github.com/Slownover/scam-detector/releases), puis installe-le :

```sh
pnpm add <lien du fichier .tgz>
```

Si pnpm affiche `ERR_PNPM_IGNORED_BUILDS`, le module est quand même installé et fonctionne. Pour faire disparaître ce message :

```sh
pnpm approve-builds protobufjs '!onnxruntime-node'
```

Avec npm 12 ou plus récent :

```sh
npm install --ignore-scripts --allow-remote=root <lien du fichier .tgz>
```

Le script d'`onnxruntime-node` est refusé parce qu'il ne sert qu'à télécharger, sous Linux, des fichiers pour carte graphique dont le module n'a pas besoin.

```ts
import { createDetector } from "scam-detector";

// Une seule fois, au démarrage du bot
const detector = await createDetector();

// Pour chaque image : son contenu (Buffer) ou le chemin d'un fichier
const { level, reasons } = await detector.check(image);

if (level === "scam") {
  // L'apparence et le texte sont suspects : tu peux supprimer
} else if (level === "doubt") {
  // Un seul des deux l'est : préviens un modérateur
}
```

| Réponse | Sens |
|---|---|
| `level` | `scam`, `doubt` ou `legit` |
| `isScam` | `true` si `level` vaut `scam` |
| `reasons` | [Indices trouvés dans le texte](docs/modele.md#les-indices-dans-le-texte), par exemple `["withdrawal", "amount"]` |
| `score` | Apparence seule, de 0 (normale) à 1 (scam) |
| `known` | `true` si l'image est la copie d'un scam déjà répertorié. `level` vaut alors `scam` |

`check` lève une `UnreadableImageError` si le fichier n'est pas une image lisible. Dans une image animée, jusqu'à quatre moments différents sont analysés.

`createDetector` accepte trois options :

| Option | Effet | Par défaut |
|---|---|---|
| `threshold` | [Seuil](docs/modele.md#choisir-le-seuil) à partir duquel l'apparence est suspecte | `0.8` |
| `readAbove` | Score à partir duquel le texte est lu : `0` pour toutes les images, `1` pour aucune. Sans lecture, l'apparence décide seule | `0` |
| `cacheDir` | Dossier où garder les modèles | `.cache/scam-detector` dans ton dossier personnel |

Les modèles (DINOv2 pour l'apparence, PP-OCRv6 pour le texte) pèsent 30 Mo et se téléchargent au premier lancement.

## Dans un autre langage

Sur un panel Pterodactyl, il suffit de déposer une archive : suis [ce guide](docs/pterodactyl.md).

Ailleurs, télécharge le projet, puis lance le serveur :

```sh
pnpm install
pnpm serve
```

Envoie-lui le contenu de chaque image :

```sh
curl --data-binary @image.png http://127.0.0.1:3000/check
```

```json
{ "score": 0.97, "level": "scam", "isScam": true, "known": false, "reasons": ["bonus", "amount"] }
```

| Code | Sens |
|---|---|
| 200 | Image analysée |
| 400 | Adresse invalide, image manquante ou illisible |
| 401 | Clé manquante ou fausse |
| 413 | Plus de 25 Mo |
| 503 | Plus de 20 images en attente : réessaie plus tard |

`GET /health` répond 200 quand le serveur est prêt. Ces variables d'environnement le règlent :

| Variable | Effet | Par défaut |
|---|---|---|
| `PORT` | Port d'écoute | `SERVER_PORT` (donné par Pterodactyl), sinon `3000` |
| `HOST` | Adresse d'écoute | `127.0.0.1` : seule ta machine peut l'appeler |
| `API_KEY` | Clé demandée par `/check`, dans l'en-tête `Authorization: Bearer <clé>` | Aucune |
| `CACHE_DIR` | Dossier des modèles | `.cache/scam-detector` dans ton dossier personnel |

`API_KEY` est obligatoire dès que `HOST` n'est pas une adresse locale : sans elle, le serveur refuse de démarrer. C'est aussi le cas dans un conteneur avec `HOST=0.0.0.0`.

## Dans ton navigateur

L'extension fait analyser les images que tu affiches dans Brave, Chrome, Edge, Firefox ou LibreWolf, sous Windows. Les scams sont mis de côté : tu masques les informations personnelles, puis tu décides de les garder ou non comme images d'entraînement.

```sh
pnpm install
pnpm extension:install
```

Il reste à charger le dossier `extension` dans le navigateur : les étapes sont dans [docs/extension.md](docs/extension.md#installer).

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
| `pnpm train` | Évalue puis entraîne le modèle. `models/scam-classifier.json` est remplacé, sauf si le nouveau est nettement moins bon. Chaque entraînement est noté dans `data/history.jsonl` |
| `pnpm train --db` | Pareil avec la base communautaire, dans `models/scam-classifier-db.json` |
| `pnpm evaluate` | Compte les erreurs sur `data/test`, avec et sans la lecture du texte |
| `pnpm fingerprints` | Recrée la liste des scams connus, `models/known-scams.json` |
| `pnpm credits` | Écrit `models/CREDITS.md` : d'où viennent les images apprises, avec leurs licences |
| `pnpm serve` | Lance le serveur |
| `pnpm extension:install` | Déclare le détecteur aux navigateurs, pour l'extension |
| `pnpm extension:uninstall` | Retire cette déclaration |
| `pnpm test` | Lance les tests automatiques |
| `python -m unittest discover -s scripts` | Teste les règles de capture : `robots.txt` et réservation de la fouille de données |
| `uv run scripts/capture_legit.py` | Capture des sites connus en mode sombre, comme exemples légitimes |
| `uv run scripts/download_scams.py` | Télécharge les nouvelles images de la base communautaire |
| `uv run scripts/dedupe_scams.py` | Supprime les quasi-doublons et les images illisibles de cette base |

## Documentation

- [Pterodactyl](docs/pterodactyl.md) : installation du serveur, clé, mise à jour
- [L'extension](docs/extension.md) : installation, utilisation, vie privée
- [Les données](docs/donnees.md) : dossiers, inbox, base communautaire
- [Le modèle](docs/modele.md) : fonctionnement, entraînement, résultats et limites
- [Les poids](models/README.md) : format et utilisation dans un autre programme

## Crédits

La base communautaire de scams est maintenue, hébergée et payée par **DJJEWL**. Les empreintes de `models/known-scams.json` en viennent en grande partie, avec son accord. Lis [ses règles](docs/donnees.md#règles-dutilisation) avant de t'en servir.

## Licence

Le code et les poids du modèle sont sous licence [Apache 2.0](LICENSE).
