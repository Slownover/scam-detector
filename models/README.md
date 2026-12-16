# Poids du modèle

`scam-classifier.json` contient les poids du détecteur de scams. C'est une régression logistique appliquée aux descriptions d'images produites par [DINOv2-small](https://huggingface.co/Xenova/dinov2-small).

```json
{ "weights": [384 nombres], "bias": nombre }
```

Le fichier ne contient ni image, ni nom d'image, ni description d'image individuelle. DINOv2 n'est pas inclus : il est téléchargé depuis Hugging Face au premier lancement.

## Utiliser les poids avec ce projet

Après `pnpm install`, lance `pnpm inbox` et dépose une image dans `data/inbox` : son score s'affiche. Aucun entraînement n'est nécessaire.

## Utiliser les poids dans un autre programme

Il faut reproduire exactement ces étapes, sinon les scores n'ont pas de sens :

1. Appliquer l'orientation EXIF, puis réduire l'image entière à 224 × 224 pixels sans la déformer, en complétant avec du gris `#808080`. La transparence est remplacée par le même gris.
2. Ajouter 16 pixels de ce gris de chaque côté, pour obtenir 256 × 256.
3. Passer l'image dans `Xenova/dinov2-small` (version `q8`) avec son préprocesseur d'origine.
4. Faire la moyenne de tous les vecteurs de sortie, ce qui donne 384 nombres.
5. Multiplier ce vecteur pour que sa norme vaille √384 / 4, soit environ 4,9.
6. Calculer `score = 1 / (1 + exp(-(weights · vecteur + bias)))`.

Au-dessus de 0,5, l'image est considérée comme un scam. Le code de référence est dans [src/utils.ts](../src/utils.ts).

## Usage prévu et limites

Le modèle sert à aider la modération de serveurs Discord. Il connaît surtout les faux casinos crypto, les faux posts de célébrités et les faux retraits d'argent.

Il se trompe parfois, en particulier sur les captures d'écran sombres : ne sanctionne personne sur son seul avis. Les résultats mesurés et les limites sont détaillés dans [docs/modele.md](../docs/modele.md).

Une grande partie des scams d'entraînement figure dans la base communautaire maintenue par **DJJEWL**.

## Licence

Les poids sont sous licence [Apache 2.0](../LICENSE), comme le reste du projet.
