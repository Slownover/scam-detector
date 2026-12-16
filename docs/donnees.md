# Les données

Aucune image n'est versionnée : chaque dossier de `data/` a un `.gitignore` qui exclut son contenu.

| Dossier | Contenu | Utilisé par l'entraînement |
|---|---|---|
| `data/scam` | Images de scam | Oui |
| `data/legit` | Images normales | Oui |
| `data/inbox` | Images à scanner et à classer | Non |
| `data/inbox/skipped` | Images déjà bien reconnues, mises de côté | Non |
| `data/community/images` | Images de la base communautaire | Seulement avec `--db` |

## Le dossier inbox

`pnpm inbox` surveille `data/inbox` et traite aussi les images déjà présentes au démarrage.

### Comment le nom est lu

Le nom doit contenir le mot `scam` (ou `scams`), ou bien `legit` (ou `légitime`). Les majuscules et les accents ne comptent pas, et le mot doit être séparé des autres lettres : `scam01.png` et `Mon_Scam.png` marchent, pas `scammer.png`.

L'image est scannée sans être classée si le nom :

- ne contient aucun de ces mots ;
- contient les deux (`scam_legit.png`) ;
- contient une négation : `pas`, `non`, `not` ou `no` (`pas-scam.png`).

Il suffit alors de la renommer, elle est aussitôt reprise.

### Ce qui se passe ensuite

Le modèle doit être sûr à 80 % de la réponse donnée par le nom. Sinon, l'image a quelque chose à lui apprendre :

| Nom | Score | Résultat |
|---|---|---|
| `scam` | 0,8 ou plus | Mise de côté |
| `scam` | moins de 0,8 | Ajoutée à `data/scam` |
| `legit` | 0,2 ou moins | Mise de côté |
| `legit` | plus de 0,2 | Ajoutée à `data/legit` |

- **Image ajoutée** : elle est déplacée et renommée d'après son empreinte SHA-256. Si le message dit « il se trompe », vérifie le nom : c'est toujours lui qui l'emporte, même s'il est faux.
- **Image mise de côté** : elle va dans `data/inbox/skipped`. Tu peux vider ce dossier quand tu veux. Pour l'utiliser quand même, déplace-la à la main dans `data/scam` ou `data/legit`.
- **Journal** : l'ancien nom, la catégorie, le score et la décision sont notés dans `data/inbox/journal.jsonl`.
- **Sans modèle entraîné** : toutes les images nommées sont ajoutées.
- **Doublon** : si le même fichier est déjà dans `data/scam` ou `data/legit`, rien n'est ajouté et l'image reste dans l'inbox. Seules les copies exactes sont repérées : une version recompressée ou redimensionnée sera ajoutée.
- **Image illisible** : elle reste dans l'inbox, avec un message d'erreur.

Pour corriger une erreur de classement, déplace le fichier entre `data/scam` et `data/legit`, puis relance `pnpm inbox`.

L'ajout d'une image ne réentraîne pas le modèle. Lance `pnpm train` après en avoir ajouté plusieurs, puis relance `pnpm inbox`, qui garde l'ancien modèle en mémoire.

## Captures automatiques

Les scams connus sont presque tous sombres. Pour apprendre au modèle que sombre ne veut pas dire scam, ce script capture une soixantaine de sites connus en mode sombre, en format PC et téléphone :

```sh
uv run scripts/capture_legit.py
pnpm inbox
```

La première commande dépose environ 120 images nommées `legit-capture-…` dans `data/inbox`. La deuxième ajoute à `data/legit` celles que le modèle reconnaît mal et met les autres de côté. Regarde-les entre les deux et supprime celles qui sont ratées.

- La liste des sites est au début de [scripts/capture_legit.py](../scripts/capture_legit.py). N'y mets ni casino, ni site douteux : tout est appris comme légitime.
- Les sites qui bloquent les robots ou demandent un compte (X, Reddit, salons Discord) ne peuvent pas être capturés. Ajoute ces images à la main.
- Ne relance pas le script sans changer la liste : il produirait presque les mêmes images, qui seraient ajoutées en double.
- Le premier lancement télécharge un Chromium dédié (environ 300 Mo).

## La base communautaire

C'est une base PostgreSQL d'images de scam, accessible en lecture seule. Le projet n'y écrit jamais.

### Télécharger

Crée un fichier `.env.db` à la racine, avec les accès fournis par DJJEWL. Git l'ignore.

```
DB_HOST=...
DB_PASSWORD=...
```

Écris les valeurs telles quelles, même si elles contiennent des caractères spéciaux. Puis :

```sh
uv run scripts/download_scams.py
```

En décembre 2026, la base contenait 26 642 images, soit 6,3 Go et plusieurs heures de téléchargement. Le script peut être interrompu et relancé : il ne demande ni les images déjà présentes, ni celles que le tri a écartées. Chaque image est comparée à son empreinte SHA-256 avant d'être enregistrée. `--limit 50` permet de faire un essai.

La connexion constatée n'est pas chiffrée.

### Retirer les quasi-doublons

```sh
uv run scripts/dedupe_scams.py
```

Beaucoup d'images ne diffèrent que par un montant, un nom de site ou la compression. Le script les regroupe par ressemblance visuelle, garde une image par groupe et **supprime les autres** de `data/community/images`. En décembre 2026, il a gardé 1 110 images sur 26 642, soit 0,2 Go au lieu de 6,3.

Lance-le après chaque téléchargement. Compte une dizaine de minutes pour la base entière, beaucoup moins pour une mise à jour.

- Les images déjà gardées le restent. Seules les nouvelles sont triées.
- `data/community/index.json` note les images écartées, pour ne pas les retélécharger. Ne le supprime pas, sauf pour tout reprendre depuis le début.
- `--threshold` règle la tolérance (24 par défaut, sur 256). Plus il est haut, plus les groupes sont larges.
- Le script ne touche ni à `data/scam`, ni à `data/legit`.

### Règles d'utilisation

- Ne pas surcharger la base : DJJEWL bloque les IP qui en abusent. Le script utilise une seule connexion et de petits lots espacés ; évite de le lancer en boucle.
- Ne pas présenter la base comme la sienne.
- S'en servir pour la modération de communautés Discord.
- Signaler à DJJEWL les scams qui n'y sont pas encore.
