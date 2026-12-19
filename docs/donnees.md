# Les données

Aucune image n'est versionnée : chaque dossier de `data/` a un `.gitignore` qui exclut son contenu.

| Dossier                               | Contenu                                                               | Utilisé par l'entraînement |
| ------------------------------------- | --------------------------------------------------------------------- | -------------------------- |
| `data/scam`                           | Images de scam                                                        | Oui                        |
| `data/legit`                          | Images normales                                                       | Oui                        |
| `data/test/scam` et `data/test/legit` | Images réservées à l'évaluation                                       | Jamais                     |
| `data/test/hard/legit`                | Images normales que le modèle signale souvent à tort, comptées à part | Jamais                     |
| `data/test/new/scam`                  | Scams nouveaux de la base communautaire, qu'aucun modèle n'a vus      | Jamais                     |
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
- `data/test/new/scam` se remplit tout seul : après chaque téléchargement de la base communautaire, le tri y copie les scams arrivés depuis le tri précédent (voir [Retirer les quasi-doublons](#retirer-les-quasi-doublons)). Ce sont les seules images de test qui mesurent les arnaques d'un genre que le programme n'a jamais vu. Celles qui ressemblent de très près à un scam de `data/scam` sont écartées de la mesure, sans être supprimées.

Il en faut beaucoup : 0 erreur sur 40 images veut seulement dire « moins de 9 % d'erreurs », contre « moins de 2 % » sur 200. `pnpm evaluate` affiche cette fourchette.

En décembre 2026, `data/test/scam` contient 208 images, dont 200 tirées au hasard de la base communautaire. Celles qui ressemblaient à `data/scam` avaient été écartées du tirage, mais 63 ressemblent pourtant de très près à une image de `data/scam` : sur elles, le test est un peu optimiste. `data/test/legit` contient 192 images, et `data/test/hard/legit` 27, surtout des photos d'écran d'hébergeur et des images rares, comme des bannières de Discord.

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
- Un site qui refuse est sauté, avec la raison : `robots.txt` qui interdit la page ou un robot d'entraînement d'IA (`GPTBot`, `CCBot`, `Google-Extended`, `ClaudeBot`), `/.well-known/tdmrep.json`, ou un en-tête ou une balise `tdm-reservation` valant 1. Un `robots.txt` absent autorise tout. Le module de Python ne comprend pas les `*` dans les chemins : une règle de ce genre est ignorée.
- `uv run scripts/capture_legit.py --check` liste les pages qui refusent, sans rien capturer ni installer. Il ne lit pas l'en-tête ni la balise `tdm-reservation`, vus seulement à la capture. En décembre 2026, 2 pages sur 65 refusaient : Netflix (`robots.txt`) et Mastodon (`GPTBot`). Leurs captures, faites avant cette vérification, restent à retirer de `data/legit` : le nom donné par `--check` (`legit-capture-netflix-com-fr-*`) sert à les retrouver dans `data/inbox/journal.jsonl`, dont le champ `file` donne l'image. Relance ensuite `pnpm train` et `pnpm credits`.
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
- Sauf au premier tri, les nouvelles images gardées sont copiées dans `data/test/new/scam` : arrivées depuis le tri précédent, elles ne ressemblent à aucun scam déjà gardé. Une image déjà présente dans `data/` n'est pas copiée. Lance donc le tri après chaque téléchargement, avant `pnpm train`.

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

La première commande dépose dans `data/inbox` des images nommées `legit-commons-…`, `legit-openverse-…` ou `legit-rico-…`, avec leur licence, leur auteur et leur empreinte SHA-256 dans `data/inbox/provenance.jsonl`. La deuxième les scanne et ne garde que celles que le modèle reconnaît mal.

Les recherches visent ce que le modèle rate : captures d'écran sombres, sites, panneaux d'hébergeur, Discord. `--query "texte"` (répétable) remplace la liste, `--source commons|openverse` limite à une plateforme, `--source rico` tire des captures de Rico (voir plus bas), `--dry-run` liste sans télécharger. Le maximum est de 500 images par lancement.

| Plateforme        | Pourquoi                                | Règles suivies par le script                                                                                                                            |
| ----------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wikimedia Commons | API publique, images sous licence libre | `User-Agent` identifié, une requête par seconde                                                                                                         |
| Openverse         | Moteur d'images sous licence libre      | Mêmes limites, jamais plus de 20 résultats par page. `OPENVERSE_CLIENT_ID` et `OPENVERSE_CLIENT_SECRET` (facultatifs) donnent un quota un peu plus haut |
| Rico (Voxel51)    | 66 262 captures d'applications Android  | Une ligne à la fois, une requête par seconde, positions tirées au hasard : jamais d'extraction de tout le jeu                                           |

Seules les licences CC0, domaine public, CC BY et CC BY-SA sont gardées, jamais NC ni ND.

### Rico

[Rico](https://huggingface.co/datasets/Voxel51/rico) rassemble des captures de plus de 9 000 applications Android, prises en 2017 (Deka et al., UIST 2017), donc avant le mode sombre d'Android (2019) : peu de captures sombres sont à prévoir. `pnpm fetch-legit --source rico --limit 300` en tire au hasard, car les lignes se suivent par application. `--query` est ignoré, et `--source` sans valeur n'inclut jamais Rico.

Essaie d'abord 300 images, puis `pnpm inbox` : si moins de 3 % sont gardées, Rico n'apprend presque rien au modèle, qui reconnaît déjà les captures ordinaires.

Voxel51 indique CC BY 4.0, mais la source d'origine ne donne aucune licence et les captures montrent des applications d'autres éditeurs. Rico ne sert donc qu'à entraîner, et n'est jamais redistribué.

Unsplash (son API interdit l'entraînement de modèles), Pexels (collecte pour le machine learning interdite sans accord) et Pixabay (téléchargements massifs interdits) ne sont pas utilisés.

Chaque image vue est notée dans `data/inbox/seen.txt` : un nouveau lancement saute celles-là et va plus loin dans les résultats. Supprime ce fichier pour tout reprendre depuis le début. Les doublons exacts de `data/` sont aussi ignorés.

Ne lance pas le script en boucle : les plateformes bloquent les abus.

## Licences et droits

Aucune image n'est publiée : seuls les poids du modèle et des [empreintes](modele.md#les-scams-connus) visuelles le sont. Les images ne servent qu'à l'entraînement.

| Origine                       | Ce que le projet en fait                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Commons et Openverse          | CC0, domaine public, CC BY et CC BY-SA seulement. L'auteur, la page et la licence de chaque image apprise sont crédités     |
| Rico                          | Entraînement seul, crédité une fois pour tout le jeu (voir [Rico](#rico))                                                   |
| Captures de sites             | Les sites qui refusent les robots ou la fouille de données sont sautés. Les autres sont comptés dans les crédits, par site  |
| Images de Discord, à la main  | Comptées dans les crédits, jamais listées                                                                                   |
| Scams                         | Comptés dans les crédits ; la base de DJJEWL est citée (voir [Règles d'utilisation](#règles-dutilisation))                  |

En France, entraîner un modèle sur des contenus mis en ligne relève de l'exception de fouille de textes et de données (article L122-5-3 du code de la propriété intellectuelle, qui transpose la directive européenne sur le droit d'auteur), tant que le titulaire ne s'y est pas opposé de façon lisible par une machine. Ce n'est pas un avis juridique : demande-en un avant tout usage commercial.

```sh
pnpm credits
```

Écrit `models/CREDITS.md` d'après les images présentes dans `data/legit` et `data/scam`. Lance-la chaque fois que tu remplaces le modèle, et commite le fichier avec les poids.

- Ne supprime jamais `data/inbox/provenance.jsonl` ni `data/inbox/journal.jsonl` : ils relient chaque image à son auteur et à sa licence. Une image dont l'origine est perdue est comptée comme « ajoutée à la main ».
- Les images de `data/test` ne sont pas apprises : elles ne sont pas créditées.
- Les lignes de `provenance.jsonl` écrites avant le 18 décembre 2026 n'ont pas d'empreinte : l'image est alors retrouvée par le journal ou par son nom.
- Une licence CC sans adresse dans la provenance reçoit l'adresse officielle de Creative Commons. Les autres (`Public domain`, `PD-self`) n'ont pas de lien.
