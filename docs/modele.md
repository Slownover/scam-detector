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

Pendant la validation croisée, chaque image est jugée par un modèle qui ne l'a pas vue. Les images quasi identiques restent dans le même paquet, sinon le résultat serait trop optimiste, et les paquets ont à peu près la même taille. Le résultat varie de quelques erreurs selon le découpage : un écart de 2 ou 3 entre deux entraînements ne veut rien dire. Les deux catégories pèsent autant l'une que l'autre, même si leurs nombres d'images diffèrent.

## Faut-il entraîner avec la base communautaire ?

**Non.** Mesures de décembre 2026, avec 143 scams et 379 images normales, en moyenne sur 10 validations croisées :

| | Sans la base | Avec la base |
|---|---|---|
| Faux positifs (sur 379) | **8,4** | 11,8 |
| Scams de `data/scam` ratés (sur 143) | 3,3 | **2,0** |
| Scams de la base ratés (sur 1 110) | 46,7 | **17,2** |
| Scams ratés à 8 faux positifs (sur 1 253) | 56,6 | **42,1** |

Avec la base, le modèle rate moins de scams mais signale plus d'images normales à tort. À nombre égal de faux positifs (dernière ligne), il semble un peu meilleur, mais ces images normales contiennent peu de captures sombres. Sur 96 captures de sites en mode sombre absentes de l'entraînement, il en signale 45 à tort, contre 10 sans la base. Le modèle partagé est donc entraîné sans la base.

124 des 143 scams de `data/scam` sont des copies exactes d'images de la base. Les deux modèles apprennent donc en partie la même chose.

Le résultat dépend beaucoup des images normales : refais la comparaison après en avoir ajouté. `pnpm train --db` écrit dans un fichier séparé, que les autres commandes n'utilisent pas.

## Partager le modèle

Git ne suit que `models/scam-classifier.json` et sa [fiche](../models/README.md). Le fichier contient 384 poids et un biais, sans aucun nom d'image. Les images, le journal de l'inbox et les autres modèles restent locaux.

Après un nouvel entraînement, il suffit de commiter ce fichier pour publier la nouvelle version.

## Limites connues

- **Captures sombres** : la plupart des scams connus ont un fond sombre. Une page GitHub, un e-mail ou une page Discord en mode sombre peuvent être signalés à tort. C'est la principale faiblesse du modèle. Les sites courants passent bien : une seule erreur sur 105 captures en mode sombre. Mais sur 13 images normales choisies parce qu'elles sont difficiles, il en signale 7 ou 8 à tort quand il ne les a pas vues à l'entraînement. Le meilleur remède est d'ajouter ce genre d'images à `data/legit`, [à la main ou automatiquement](donnees.md#captures-automatiques).
- **Scam entouré de marges** : une capture de téléphone avec de grandes bandes noires peut passer inaperçue, car le scam n'occupe qu'une partie de l'image.
- **Nouveaux types de scams** : le modèle reconnaît ce qui ressemble aux exemples connus. Une arnaque très différente peut lui échapper.

Le score est une aide à la modération. Garde une vérification humaine avant de sanctionner quelqu'un.
