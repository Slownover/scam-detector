# Le modèle

## Fonctionnement

1. **Scams connus** : l'image est comparée aux [empreintes](#les-scams-connus) des scams déjà répertoriés. Si c'est une copie, la réponse est `scam` et l'analyse s'arrête là.
2. **Vues** : les bords unis, comme des bandes noires, sont retirés. Si l'image est allongée, trois carrés sont aussi découpés au début, au milieu et à la fin. Un scam reste ainsi visible dans une capture de téléphone. Les carrés ne sont pas analysés quand l'image entière a un score inférieur à 0,01 : sur 868 images, ils n'y changeaient aucune réponse.
3. **Description** : chaque vue est réduite à 224 × 224 pixels, sans rien couper. DINOv2-small, un modèle de vision déjà entraîné, la résume en un vecteur de 384 nombres.
4. **Apparence** : une régression logistique transforme chaque vecteur en score de 0 (normale) à 1 (scam). L'image prend le score de sa vue la plus suspecte.
5. **Texte** : PP-OCRv6 lit les lignes de l'image, des plus grandes aux plus petites. La lecture s'arrête dès que les [indices](#les-indices-dans-le-texte) suffisent, ou après 40 lignes.
6. **Réponse** : il faut deux preuves pour répondre `scam`.

| Apparence suspecte | Texte suspect | Réponse |
|---|---|---|
| Oui | Oui | `scam` |
| Oui | Non | `doubt` |
| Non | Oui | `doubt` |
| Non | Non | `legit` |

Seule la quatrième étape est entraînée ici. C'est pourquoi quelques centaines d'images suffisent et que le modèle final pèse moins de 10 Ko.

Sur un petit processeur (Intel N100), une image prend en général une à deux secondes, texte compris. Reconnaître un scam connu prend moins d'une demi-seconde.

### Pourquoi lire le texte

Le modèle juge l'apparence, pas le contenu. Presque tous les scams qu'il a appris sont des photos d'écran sombre : il signale donc des photos d'écran normales, et rate des captures propres où un humain verrait tout de suite l'arnaque.

| Images de test, au seuil 0,8 | Apparence seule | Apparence et texte |
|---|---|---|
| Scams ratés, c'est-à-dire `legit` (sur 208) | 11 | **3** |
| Scams classés `scam` / `doubt` | 197 / 0 | 196 / 9 |
| Images normales signalées (sur 40) | 0 | 0 |
| Images normales difficiles classées `scam` (sur 12) | 9 | **0** |
| Images normales difficiles classées `doubt` (sur 12) | 0 | 9 |

Mesures de décembre 2026, sans les empreintes. Avec 3 scams ratés sur 208, le vrai taux est entre 0 et 4 %. Ces scams viennent de la même base que ceux qui ont servi à choisir les indices : un nouveau type d'arnaque sera moins bien reconnu.

Les mêmes scams placés dans une fausse capture de téléphone : 10 ratés au lieu de 30. Leur texte, plus petit, est moins bien lu : 163 sont classés `scam` (au lieu de 178) et 35 `doubt`.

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

Une page normale sur les cryptomonnaies, avec des prix, n'est donc pas suspecte. Sur les 404 vraies images de `data/legit`, aucune ne l'est. Les mots cherchés sont dans [src/text-signals.ts](../src/text-signals.ts) : complète-les quand un scam passe au travers.

## Choisir le seuil

Par défaut, l'apparence est suspecte au-dessus de 0,8 (constante `SCAM_THRESHOLD` de [src/utils.ts](../src/utils.ts)). Le plus souvent, il n'y a pas besoin d'y toucher : pour alerter, réagis à `scam` et `doubt` ; pour supprimer automatiquement, réagis seulement à `scam`, et garde une trace de ce qui est supprimé.

Un seuil plus bas signale plus d'images. Voici l'effet sur l'apparence seule :

| Seuil | Images normales signalées (sur 467) | Scams ratés (sur 135) |
|---|---|---|
| 0,50 | 15 | 3 |
| 0,70 | 5 | 4 |
| **0,80** | **3** | **4** |
| 0,90 | 3 | 6 |
| 0,95 | 1 | 7 |

Mesures de décembre 2026, en validation croisée, sans les empreintes ni les images difficiles. `pnpm evaluate` affiche le même tableau pour tes images de test.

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
2. **Comparaison** : l'ancien et le nouveau modèle sont évalués sur les [images de test](donnees.md#les-images-de-test), qui ne servent jamais à l'entraînement. Si le nouveau fait plus d'erreurs, ou signale plus d'images normales, l'ancien est gardé. `pnpm train --force` le remplace quand même.

Chaque image est évaluée dans trois situations : nue, entourée de bandes, et placée dans une fausse capture de téléphone. Le modèle apprend aussi des versions de ce genre, mais avec d'autres décors : les captures de l'évaluation sont nouvelles pour lui.

L'analyse de chaque image est gardée dans `data/.cache`. Le premier entraînement prend donc un peu plus d'une heure pour 650 images sur un petit processeur, et les suivants moins d'une minute. Tu peux supprimer ce dossier sans risque.

Pour revenir à la dernière version enregistrée dans Git : `git restore models/scam-classifier.json`.

### Pourquoi apprendre des versions modifiées

Les images normales comptent beaucoup de captures de téléphone, les scams presque aucune. Le premier modèle en avait conclu que « vertical » voulait dire « normal » : un scam entouré de bandes noires ou vu dans une capture de téléphone n'était **jamais** détecté (143 ratés sur 143).

| Scams ratés | Premier modèle | Modèle actuel |
|---|---|---|
| Image nue | 4 sur 143 | 4 sur 135 |
| Avec des bandes | 143 sur 143 | 4 sur 135 |
| Dans une capture de téléphone | 143 sur 143 | 5 sur 135 |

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

- **Photos d'écran** : une photo d'écran normale est souvent classée `doubt`, car presque tous les scams connus sont des photos d'écran sombre. En ajouter à `data/legit` n'a pas suffi : le modèle ratait alors plus de scams.
- **Autres alphabets** : le texte en russe ou en arabe n'est pas lu correctement. Seule l'apparence compte alors, et la réponse est au mieux `doubt`.
- **Scams sans texte lisible** : pour la même raison, une image floue ou sans texte n'est jamais classée `scam`, sauf si elle est déjà répertoriée.
- **Vrais casinos et codes promo** : une image normale qui en parle peut être classée `doubt`.
- **Petit scam dans une grande image** : une capture d'écran de PC où le scam n'occupe qu'un coin peut passer inaperçue. Seules les captures de téléphone ont été testées, et elles étaient simulées.
- **Nouveaux types de scams** : le modèle reconnaît ce qui ressemble aux exemples connus. Une arnaque très différente peut lui échapper.

Le résultat est une aide à la modération. Garde une vérification humaine avant de sanctionner quelqu'un.
