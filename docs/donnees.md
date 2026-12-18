# Les données

Aucune image n'est versionnée : chaque dossier de `data/` a un `.gitignore` qui exclut son contenu.

| Dossier                               | Contenu                                                               | Utilisé par l'entraînement |
| ------------------------------------- | --------------------------------------------------------------------- | -------------------------- |
| `data/scam`                           | Images de scam                                                        | Oui                        |
| `data/legit`                          | Images normales                                                       | Oui                        |
| `data/test/scam` et `data/test/legit` | Images réservées à l'évaluation                                       | Jamais                     |
| `data/test/hard/legit`                | Images normales que le modèle signale souvent à tort, comptées à part | Jamais                     |
| `data/inbox`                          | Images à scanner et à classer                                         | Non                        |
| `data/inbox/skipped`                  | Images déjà bien reconnues, mises de côté                             | Non                        |
| `data/review`                         | Images mises de côté par [l'extension](extension.md), à revoir        | Non                        |
| `data/community/images`               | Images de la base communautaire                                       | Seulement avec `--db`      |

## Les images de test

`data/test` sert à comparer deux modèles honnêtement : un modèle paraît toujours bon sur les images qu'il a apprises.

- N'y mets jamais une image présente dans `data/scam` ou `data/legit`, ni une copie à peine modifiée.
- Privilégie de vraies images postées sur Discord, surtout des captures sombres : ce sont elles qui ressemblent le plus à ce que le modèle verra.
- L'inbox n'y ajoute rien. Dépose ces images à la main, ou laisse [l'extension](extension.md#le-tirage-au-hasard) les tirer au hasard sur Discord.
- Dans `data/test/legit`, mets des images prises au hasard, sans les choisir. Sinon, le résultat ne dira rien du vrai taux d'erreur. Les images choisies parce qu'elles sont difficiles vont dans `data/test/hard/legit`.
- Beaucoup d'images normales difficiles dans `data/legit` rendent le modèle plus prudent : le seuil monte et il rate plus de scams. Voir [Ajouter des images difficiles](modele.md#ajouter-des-images-difficiles).

Il en faut beaucoup : 0 erreur sur 40 images veut seulement dire « moins de 9 % d'erreurs », contre « moins de 2 % » sur 200. `pnpm evaluate` affiche cette fourchette.

En décembre 2026, `data/test/scam` contient 208 images, dont 200 tirées au hasard de la base communautaire. Celles qui ressemblaient à `data/scam` avaient été écartées du tirage, mais 63 ressemblent pourtant de très près à une image de `data/scam` : sur elles, le test est un peu optimiste. `data/test/legit` contient 115 images. `data/test/hard/legit` contient 25 images : 16 photos d'écran d'hébergeur et 9 images rares, comme des bannières de Discord.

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

L'image n'est gardée que si le modèle se trompe ou doute. Sinon, elle n'a rien à lui apprendre :

| Nom     | Score        | Résultat               |
| ------- | ------------ | ---------------------- |
| `scam`  | 0,9 ou plus  | Mise de côté           |
| `scam`  | moins de 0,9 | Ajoutée à `data/scam`  |
| `legit` | 0,5 ou moins | Mise de côté           |
| `legit` | plus de 0,5  | Ajoutée à `data/legit` |

Le score est celui de l'apparence seule. Les [empreintes](modele.md#les-scams-connus) et le texte ne sont pas utilisés ici : ils cacheraient les scams que le modèle rate encore.

- **Image ajoutée** : elle est déplacée et renommée d'après son empreinte SHA-256. Si le message dit « il se trompe », vérifie le nom : c'est toujours lui qui l'emporte, même s'il est faux.
- **Image mise de côté** : elle va dans `data/inbox/skipped`. Tu peux vider ce dossier quand tu veux. Pour l'utiliser quand même, déplace-la à la main dans `data/scam` ou `data/legit`.
- **Journal** : l'ancien nom, la catégorie, le score et la décision sont notés dans `data/inbox/journal.jsonl`.
- **Sans modèle entraîné** : toutes les images nommées sont ajoutées.
- **Doublon** : si le même fichier est déjà dans `data/scam`, `data/legit` ou `data/test`, rien n'est ajouté et l'image reste dans l'inbox. Seules les copies exactes sont repérées : une version recompressée ou redimensionnée sera ajoutée.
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

Lance ensuite `pnpm fingerprints`, pour que le détecteur reconnaisse ces images. Compte une quinzaine de minutes pour 1 250 images sur un petit processeur.

### Règles d'utilisation

- Ne pas surcharger la base : DJJEWL bloque les IP qui en abusent. Le script utilise une seule connexion et de petits lots espacés ; évite de le lancer en boucle.
- Ne pas présenter la base comme la sienne.
- S'en servir pour la modération de communautés Discord.
- Signaler à DJJEWL les scams qui n'y sont pas encore.

## Télécharger des images normales

```sh
pnpm fetch-legit --limit 50
pnpm inbox
```

La première commande dépose dans `data/inbox` des images nommées `legit-commons-…` ou `legit-openverse-…`, avec leur licence et leur auteur dans `data/inbox/provenance.jsonl`. La deuxième les scanne et ne garde que celles que le modèle reconnaît mal.

Les recherches visent ce que le modèle rate : captures d'écran sombres, sites, panneaux d'hébergeur, Discord. `--query "texte"` (répétable) remplace la liste, `--source commons|openverse` limite à une plateforme, `--dry-run` liste sans télécharger. Le maximum est de 500 images par lancement.

| Plateforme        | Pourquoi                                | Règles suivies par le script                                                                                                                            |
| ----------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wikimedia Commons | API publique, images sous licence libre | `User-Agent` identifié, une requête par seconde                                                                                                         |
| Openverse         | Moteur d'images sous licence libre      | Mêmes limites, jamais plus de 20 résultats par page. `OPENVERSE_CLIENT_ID` et `OPENVERSE_CLIENT_SECRET` (facultatifs) donnent un quota un peu plus haut |

Seules les licences CC0, domaine public, CC BY et CC BY-SA sont gardées, jamais NC ni ND.

Unsplash (son API interdit l'entraînement de modèles), Pexels (collecte pour le machine learning interdite sans accord) et Pixabay (téléchargements massifs interdits) ne sont pas utilisés.

Chaque image vue est notée dans `data/inbox/seen.txt` : un nouveau lancement saute celles-là et va plus loin dans les résultats. Supprime ce fichier pour tout reprendre depuis le début. Les doublons exacts de `data/` sont aussi ignorés.

Ne lance pas le script en boucle : les plateformes bloquent les abus.
