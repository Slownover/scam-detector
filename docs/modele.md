# Le modèle

## Fonctionnement

1. **Scams connus** : l'image est comparée aux [empreintes](#les-scams-connus) des scams déjà répertoriés. Si c'est une copie, la réponse est `scam` et l'analyse s'arrête là.
2. **Vues** : les bords unis, comme des bandes noires, sont retirés. Si l'image est allongée, trois carrés sont aussi découpés au début, au milieu et à la fin. Un scam reste ainsi visible dans une capture de téléphone. Les carrés ne sont pas analysés quand l'image entière a un score inférieur à 0,01 : sur 896 images, ils n'y changeaient aucune réponse.
3. **Description** : chaque vue est réduite à 224 × 224 pixels, sans rien couper. DINOv2-small, un modèle de vision déjà entraîné, la résume en un vecteur de 384 nombres.
4. **Apparence** : une régression logistique transforme chaque vecteur en score de 0 (normale) à 1 (scam). L'image prend le score de sa vue la plus suspecte.
5. **Texte** : PP-OCRv6 lit les lignes de l'image, des plus grandes aux plus petites. La lecture s'arrête dès que les [indices](#les-indices-dans-le-texte) suffisent, ou après 40 lignes.
6. **Réponse** : il faut deux preuves pour répondre `scam`, un texte suspect et une apparence suffisante : au-dessus de 0,5, ou au-dessus de 0,3 avec au moins deux indices propres aux scams. L'apparence seule ne donne que `doubt`, même très suspecte.

| Apparence | Texte normal | Texte suspect | Texte suspect, au moins deux indices propres aux scams |
|---|---|---|---|
| Au-dessus de 0,8 | `doubt` | `scam` | `scam` |
| Au-dessus de 0,5 et jusqu'à 0,8 | `legit` | `scam` | `scam` |
| Au-dessus de 0,3 et jusqu'à 0,5 | `legit` | `doubt` | `scam` |
| 0,3 ou moins | `legit` | `doubt` | `doubt` |

Seule la quatrième étape est entraînée ici. C'est pourquoi quelques centaines d'images suffisent et que le modèle final pèse moins de 10 Ko.

Sur un petit processeur (Intel N100), une image prend en général une à deux secondes, texte compris. Reconnaître un scam connu prend moins d'une demi-seconde.

### Pourquoi lire le texte

Le modèle juge l'apparence, pas le contenu. Presque tous les scams qu'il a appris sont des photos d'écran sombre : il signale donc des photos d'écran normales, et rate des captures propres où un humain verrait tout de suite l'arnaque.

| Images de test, au seuil 0,8 | Apparence seule | Apparence et texte |
|---|---|---|
| Scams ratés, c'est-à-dire `legit` (sur 208) | 23 | **2** |
| Scams classés `scam` / `doubt` | 185 / 0 | 203 / 3 |
| Images normales classées `scam` / `doubt` (sur 192) | 1 / 0 | 0 / 1 |
| Images normales difficiles classées `scam` (sur 27) | 13 | **0** |
| Images normales difficiles classées `doubt` (sur 27) | 0 | 13 |

Mesures du 21 décembre 2026, sans les empreintes. Avec 2 scams ratés sur 208, le vrai taux est entre 0 et 3 %. Ces scams viennent de la même base que ceux qui ont servi à choisir les indices : un nouveau type d'arnaque sera moins bien reconnu. Les [nouveaux scams](donnees.md#les-images-de-test) mesurent ce cas.

Avec un texte suspect, une apparence au-dessus de 0,5 suffit pour répondre `scam` ; avec au moins deux indices propres aux scams, 0,3 suffit. Quand il fallait 0,8, 10 de ces scams de test restaient en `doubt` (192 / 13), ainsi que 6 des 159 scams d'entraînement, notés par des modèles qui ne les avaient pas appris. Le seuil de 0,3 et les mots `withdraw` et `cashout` ajoutés aux indices en décembre 2026 font passer 2 scams de test de plus en `scam` (203 / 3 / 2), et 4 de plus sur 159 en validation croisée, sans changer les 192 images normales de test ni les 27 images difficiles. Aucune image normale ne devient `scam` : les 7 images de `data/legit` dont le texte est suspect ont une apparence d'au plus 0,17.

Placés dans une fausse capture de téléphone, les mêmes scams sont ratés 11 fois par l'apparence seule. Leur texte, plus petit, est moins bien lu : avec le modèle précédent, 35 n'étaient classés que `doubt`. Cette mesure n'a pas été refaite.

### Les indices dans le texte

Le texte est suspect s'il contient **deux indices différents, dont un propre aux scams** :

| Indice | Sens | Propre aux scams |
|---|---|---|
| `withdrawal` | Retrait d'argent réussi | Oui |
| `bonus` | Code promo, bonus ou récompense à réclamer | Oui |
| `gambling` | Casino ou paris | Oui |
| `giveaway` | Distribution d'argent | Oui |
| `amount` | Somme d'au moins 100 | Non |
| `crypto` | Cryptomonnaie | Non |
| `celebrity` | Célébrité souvent imitée | Non |

Une page normale sur les cryptomonnaies, avec des prix, n'est donc pas suspecte. Sur les 494 images de `data/legit`, 7 le sont. `withdraw`, `withdrawal` et `cashout` comptent comme `withdrawal`, sauf dans `withdraw consent` et `withdraw your application`. Les mots cherchés sont dans [src/text-signals.ts](../src/text-signals.ts) : complète-les quand un scam passe au travers.

## Choisir le seuil

Par défaut, l'apparence est suspecte au-dessus de 0,8 (constante `SCAM_THRESHOLD` de [src/utils.ts](../src/utils.ts)). Le plus souvent, il n'y a pas besoin d'y toucher : pour alerter, réagis à `scam` et `doubt` ; pour supprimer automatiquement, réagis seulement à `scam`, et garde une trace de ce qui est supprimé.

Chaque entraînement recale les scores pour qu'environ 1,5 % des images normales jamais vues dépassent 0,8. Le seuil garde ainsi le même sens d'un modèle à l'autre (voir [plus bas](#ajouter-des-images-difficiles)).

Un seuil plus bas signale plus d'images. Voici l'effet sur l'apparence seule :

| Seuil | Images normales signalées (sur 488) | Scams ratés (sur 148) |
|---|---|---|
| 0,50 | 16 | 4 |
| 0,70 | 7 | 4 |
| **0,80** | **3** | **6** |
| 0,90 | 2 | 20 |
| 0,95 | 1 | 38 |

Mesures de décembre 2026, en validation croisée, sans les empreintes, sur des images nues. Une trentaine de ces images normales ont été ajoutées parce que le modèle s'y trompait : sur des images prises au hasard, il en signalerait moins. `pnpm evaluate` affiche le même tableau pour tes images de test.

`readAbove: 1` désactive la lecture du texte : l'apparence décide alors seule, plus vite mais avec les erreurs ci-dessus. Dans ce cas, prends un seuil de 0,95 pour supprimer automatiquement.

## Les scams connus

`models/known-scams.json` contient l'empreinte visuelle de chaque scam de `data/scam`, `data/test/scam` et de la base communautaire. Deux copies d'une même image ont presque la même empreinte, même redimensionnées, recompressées, éclaircies ou entourées de bandes.

Les empreintes ne reconnaissent pas un scam nouveau, ni une copie nettement recadrée : le modèle prend alors le relais. Mets la liste à jour avec `pnpm fingerprints` après avoir ajouté des scams.

Une image est une copie si au plus 32 bits sur 256 diffèrent. Aucune des 507 images normales n'est confondue avec un scam connu : la plus proche est à 60 bits.

## Entraînement

```sh
pnpm train
```

La commande évalue la méthode, entraîne un nouveau modèle, puis le compare à l'ancien :

1. **Validation croisée** : chaque image de `data/scam` et `data/legit` est jugée par un modèle qui ne l'a pas vue. Les images quasi identiques restent dans le même paquet, sinon le résultat serait trop optimiste. Le résultat varie de quelques erreurs selon le découpage : un écart de 2 ou 3 entre deux entraînements ne veut rien dire.
2. **Recalage** : ces scores servent à placer le seuil de 0,8 au-dessus de 98,5 % des images normales. Ce point est toujours gardé entre 0,5 et 0,95.
3. **Comparaison** : l'ancien et le nouveau modèle répondent aux [images de test](donnees.md#les-images-de-test), qui ne servent jamais à l'entraînement, avec l'apparence et le texte, comme le programme. Le nouveau remplace l'ancien, sauf dans deux cas :
   - il classe plus d'images normales en `scam` : c'est l'erreur qui fait supprimer un message innocent ;
   - il est nettement moins bon : parmi les images dont la réponse change, celles qui empirent sont trop nombreuses pour venir du hasard (moins de 5 chances sur 100). 5 images moins bien traitées et aucune mieux suffisent à le refuser, 4 non.

   `pnpm train --force` le remplace quand même. Les images normales difficiles sont affichées à part et ne comptent pas : choisies parce qu'un modèle s'y trompait, elles avantageraient toujours le nouveau. Les [nouveaux scams](donnees.md#les-images-de-test) comptent, car aucun des deux modèles ne les a vus.

Chaque image est évaluée dans trois situations : nue, entourée de bandes, et placée dans une fausse capture de téléphone. Le modèle apprend aussi des versions de ce genre, mais avec d'autres décors : les captures de l'évaluation sont nouvelles pour lui. Le texte est lu sur l'image nue, puis repris pour les deux autres situations : dans une vraie capture, plus petit, il serait parfois moins bien lu.

Jusqu'en décembre 2026, la comparaison comptait les erreurs de l'apparence seule et refusait le nouveau modèle dès qu'il en faisait une de plus. C'était un tirage au sort : 8 modèles entraînés sur les mêmes images, chacun sans 7 d'entre elles prises au hasard, faisaient de 47 à 69 erreurs, et cette règle aurait refusé 40 de leurs 56 paires. Avec le texte, tous donnaient exactement les mêmes réponses. La règle actuelle ne refuse aucune de ces paires, en comptant comme normal le texte des 39 images qui n'avaient pas encore été lues. Elle refuse en revanche un modèle dont tous les scores ont été baissés : 55 images moins bien traitées, 2 mieux.

L'analyse de chaque image est gardée dans `data/.cache`. Le premier entraînement prend donc un peu plus d'une heure pour 650 images sur un petit processeur, et les suivants moins d'une minute. Tu peux supprimer ce dossier sans risque.

Pour revenir à la dernière version enregistrée dans Git : `git restore models/scam-classifier.json`.

### Suivre les progrès

Chaque `pnpm train` ajoute une ligne à `data/history.jsonl` : la date, la décision, le nombre d'images apprises et les réponses des deux modèles. Ce fichier reste sur ton PC et ne contient que des nombres. À la fin, la commande affiche les derniers modèles mis en service, avec leurs réponses aux images nues :

| Colonne | Sens |
|---|---|
| Scams ratés, Scams en doute | Scams de `data/test/scam` classés `legit` ou `doubt` |
| Normales signalées | Images de `data/test/legit` classées `scam` ou `doubt` |
| Difficiles signalées | Pareil pour `data/test/hard/legit` |
| Nouveaux scams ratés | Scams de `data/test/new/scam` classés `legit` |

Les jeux de test grandissent : compare les fractions, pas seulement le nombre d'erreurs. Un modèle refusé n'y figure pas, puisqu'il n'a jamais servi.

### Ajouter des images difficiles

Une image normale qui ressemble à un scam, comme une photo de console sombre, rend le modèle plus prudent avec tout ce qui lui ressemble. Il ne trie pas moins bien, mais tous ses scores baissent un peu. Avant le recalage, des scams passaient alors sous 0,8.

En décembre 2026, 13 scams et 7 photos de consoles ont été ajoutés au même modèle. Sans recalage, les scams de test ratés passaient de 11 à 20, alors que les scams restaient aussi bien séparés des images normales. Ajouter les 13 scams seuls en faisait rater 9.

Le recalage corrige ce glissement, mais pas entièrement. Le seuil est placé au-dessus de 98,5 % des images normales de `data/legit`. Plus elles comptent d'images difficiles, plus il monte :

- **Préfère la variété.** Des images normales différentes apprennent plus au modèle que dix photos de la même console.
- **Apprends chaque genre d'image une fois, pas dix.** Une image courante sur ton Discord, comme une console d'hébergeur photographiée, doit être dans `data/legit`. Une fois ce genre appris, les suivantes vont dans `data/test/hard/legit` : elles y mesurent les progrès sans décaler le seuil. En décembre 2026, sans les 21 photos de consoles de `data/legit`, le modèle signalait 3 des 115 images normales tirées au hasard, toutes des consoles. Avec 16 photos de plus, il n'en signalait pas moins, mais les erreurs de test passaient de 36 à 106.
- **Les chiffres de la validation croisée montent quand l'examen se durcit.** Une image difficile de plus compte aussi dans l'examen. Seule la comparaison sur `data/test` mesure si le modèle a progressé.

### Pourquoi apprendre des versions modifiées

Les images normales comptent beaucoup de captures de téléphone, les scams presque aucune. Le premier modèle en avait conclu que « vertical » voulait dire « normal » : un scam entouré de bandes noires ou vu dans une capture de téléphone n'était **jamais** détecté (143 ratés sur 143).

| Scams ratés | Premier modèle | Modèle actuel |
|---|---|---|
| Image nue | 4 sur 143 | 6 sur 148 |
| Avec des bandes | 143 sur 143 | 6 sur 148 |
| Dans une capture de téléphone | 143 sur 143 | 3 sur 148 |

Le modèle apprend aussi les trois carrés des images normales, car tous leurs morceaux sont normaux. Sans eux, il signalerait environ 16 images normales sur 507 au lieu de 4.

## Faut-il entraîner avec la base communautaire ?

**Non**, et les [empreintes](#les-scams-connus) en tirent déjà l'essentiel : elles reconnaissent ces scams sans ajouter de faux positifs.

Les mesures ci-dessous datent du premier modèle, en décembre 2026, avec 143 scams et 379 images normales, en moyenne sur 10 validations croisées. Elles n'ont pas été refaites avec le modèle actuel :

| | Sans la base | Avec la base |
|---|---|---|
| Faux positifs (sur 379) | **8,4** | 11,8 |
| Scams de `data/scam` ratés (sur 143) | 3,3 | **2,0** |
| Scams de la base ratés (sur 1 110) | 46,7 | **17,2** |
| Scams ratés à 8 faux positifs (sur 1 253) | 56,6 | **42,1** |

Avec la base, le modèle rate moins de scams mais signale plus d'images normales à tort. À nombre égal de faux positifs (dernière ligne), il semble un peu meilleur, mais ces images normales contiennent peu de captures sombres. Sur 96 captures de sites en mode sombre absentes de l'entraînement, il en signale 45 à tort, contre 10 sans la base. Le modèle partagé est donc entraîné sans la base.

124 des 143 scams de `data/scam` sont des copies exactes d'images de la base. Les deux modèles apprennent donc en partie la même chose.

Pour refaire la comparaison, `pnpm train --db` écrit dans un fichier séparé, que les autres commandes n'utilisent pas. Compte environ deux heures la première fois, sur un petit processeur.

## Partager le modèle

Git ne suit que les poids, les empreintes et leur [fiche](../models/README.md), sans aucun nom d'image. Les images, le journal de l'inbox et les autres modèles restent locaux.

Pour publier une nouvelle version :

1. Commite `models/scam-classifier.json` et `models/known-scams.json`, et augmente `version` dans `package.json`.
2. Lance `pnpm pack`, qui crée `scam-detector-<version>.tgz`.
3. Crée la version sur GitHub avec ce fichier : `gh release create v<version> scam-detector-<version>.tgz`.

Le fichier `.tgz` est nécessaire : pnpm bloque par défaut la compilation des paquets installés directement depuis un dépôt Git.

## Limites connues

- **Photos d'écran** : une photo d'écran normale est souvent classée `doubt`, car presque tous les scams connus sont des photos d'écran sombre. En ajouter à `data/legit` aide un peu : 5 photos d'écran difficiles sur 12 sont encore signalées par l'apparence, contre 9 avant.
- **Autres alphabets** : le texte en russe ou en arabe n'est pas lu correctement. Seule l'apparence compte alors, et la réponse est au mieux `doubt`.
- **Scams sans texte lisible** : pour la même raison, une image floue ou sans texte n'est jamais classée `scam`, sauf si elle est déjà répertoriée.
- **Vrais casinos et codes promo** : une image normale qui en parle peut être classée `doubt`.
- **Petit scam dans une grande image** : une capture d'écran de PC où le scam n'occupe qu'un coin peut passer inaperçue. Seules les captures de téléphone ont été testées, et elles étaient simulées.
- **Nouveaux types de scams** : le modèle reconnaît ce qui ressemble aux exemples connus. Une arnaque très différente peut lui échapper.

Le résultat est une aide à la modération. Garde une vérification humaine avant de sanctionner quelqu'un.
