# Le modèle

## Fonctionnement

1. **Préparation** : l'image entière est réduite à 224 × 224 pixels, avec des marges grises pour ne rien couper.
2. **Description** : DINOv2-small, un modèle de vision déjà entraîné, la résume en un vecteur de 384 nombres.
3. **Décision** : une régression logistique transforme ce vecteur en score de 0 (normale) à 1 (scam).

Seule la troisième étape est entraînée ici. C'est pourquoi quelques centaines d'images suffisent et que le modèle final pèse moins de 10 Ko. Le seuil de décision, 0,5, est la constante `SCAM_THRESHOLD` de [src/utils.ts](../src/utils.ts).

## Entraînement

```sh
pnpm train
```

La commande fait une validation croisée, affiche les erreurs, puis entraîne le modèle final sur toutes les images. Le modèle précédent est **remplacé**. Pour revenir à la dernière version enregistrée dans Git : `git restore models/scam-classifier.json`.

Pendant la validation croisée, chaque image est jugée par un modèle qui ne l'a pas vue. Les images très proches restent dans le même paquet, sinon le résultat serait trop optimiste. Les deux catégories pèsent autant l'une que l'autre, même si leurs nombres d'images diffèrent.

## Faut-il entraîner avec la base communautaire ?

**Non, pas pour l'instant.** Mesures de décembre 2026, avec 142 scams et 366 images normales, en moyenne sur 10 validations croisées :

| | Sans la base | Avec la base |
|---|---|---|
| Faux positifs (sur 366) | **2,9** | 4,7 |
| Scams de `data/scam` ratés (sur 142) | 1,4 | **0,2** |
| Scams de la base ratés (sur 1 110) | 12,4 | **8,0** |
| Scams ratés à 4 faux positifs (sur 1 252) | 10,2 | 9,3 |

Le modèle entraîné avec la base signale plus d'images, scams comme images normales. À nombre égal de faux positifs (dernière ligne), les deux se valent. C'est logique : 124 des 143 scams de `data/scam` sont des copies exactes d'images de la base, donc les deux modèles apprennent presque la même chose.

La situation peut changer si la base s'enrichit d'autres types de scams. Pour comparer, `pnpm train --db` écrit dans un fichier séparé, que les autres commandes n'utilisent pas.

## Partager le modèle

Git ne suit que `models/scam-classifier.json` et sa [fiche](../models/README.md). Le fichier contient 384 poids et un biais, sans aucun nom d'image. Les images, le journal de l'inbox et les autres modèles restent locaux.

Après un nouvel entraînement, il suffit de commiter ce fichier pour publier la nouvelle version.

## Limites connues

- **Captures sombres** : la plupart des scams connus ont un fond sombre. Une page GitHub, un e-mail ou une page Discord en mode sombre peuvent être signalés à tort. Le meilleur remède est d'ajouter ce genre d'images à `data/legit`.
- **Scam entouré de marges** : une capture de téléphone avec de grandes bandes noires peut passer inaperçue, car le scam n'occupe qu'une partie de l'image.
- **Nouveaux types de scams** : le modèle reconnaît ce qui ressemble aux exemples connus. Une arnaque très différente peut lui échapper.

Le score est une aide à la modération. Garde une vérification humaine avant de sanctionner quelqu'un.
