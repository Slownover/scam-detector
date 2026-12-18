# Poids du modèle

Ce dossier contient deux fichiers : les poids du modèle et les empreintes des scams connus.

## `scam-classifier.json`

Il contient les poids du détecteur de scams. C'est une régression logistique appliquée aux descriptions d'images produites par [DINOv2-small](https://huggingface.co/Xenova/dinov2-small).

```json
{ "weights": [384 nombres], "bias": nombre }
```

Le fichier ne contient ni image, ni nom d'image, ni description d'image individuelle. DINOv2 n'est pas inclus : il est téléchargé depuis Hugging Face au premier lancement, comme [PP-OCRv6 tiny](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_rec_onnx) (licence Apache 2.0), qui lit le texte.

## `known-scams.json`

C'est une liste d'empreintes visuelles de scams. Une empreinte fait 256 bits, écrits en 64 caractères. Elle résume la forme générale d'une image et ne permet pas de la reconstituer. Une image dont l'empreinte diffère d'au plus 32 bits de l'une d'elles est la copie d'un scam connu.

Le calcul est dans [src/fingerprint.ts](../src/fingerprint.ts). Une empreinte calculée par un autre programme ne sera pas comparable.

## Utiliser les poids avec ce projet

Le plus simple est de passer par le [module ou le serveur](../README.md) : ils font toutes les étapes ci-dessous, utilisent les empreintes et lisent aussi le texte.

## Utiliser les poids dans un autre programme

Il faut reproduire exactement ces étapes, sinon les scores n'ont pas de sens :

1. Appliquer l'orientation EXIF et remplacer la transparence par du gris `#808080`. Si un côté dépasse 1 200 pixels, réduire l'image à cette taille.
2. Retirer les bords unis : ceux de la couleur du premier pixel, à 20 niveaux près. Si moins de 5 % de l'image reste, garder l'image d'origine.
3. Si le grand côté fait au moins 1,15 fois le petit, découper en plus trois carrés : au début, au milieu et à la fin. Il y a donc une ou quatre vues.
4. Pour chaque vue :
   1. La réduire à 224 × 224 pixels sans la déformer, en complétant avec le même gris, puis ajouter 16 pixels de gris de chaque côté.
   2. La passer dans `Xenova/dinov2-small` (version `q8`, révision `c2bb04a`) avec son préprocesseur d'origine.
   3. Faire la moyenne de tous les vecteurs de sortie, ce qui donne 384 nombres.
   4. Multiplier ce vecteur pour que sa norme vaille √384 / 4, soit environ 4,9.
   5. Calculer `1 / (1 + exp(-(weights · vecteur + bias)))`.
5. Le score de l'image est le plus élevé de ses vues.

Au-dessus de 0,8, l'apparence de l'image est suspecte. Sans la lecture du texte, ce score se trompe souvent sur les photos d'écran. Le code de référence est dans [src/views.ts](../src/views.ts) et [src/utils.ts](../src/utils.ts).

## Usage prévu et limites

Le modèle sert à aider la modération de serveurs Discord. Il connaît surtout les faux casinos crypto, les faux posts de célébrités et les faux retraits d'argent.

Il se trompe parfois, en particulier sur les photos d'écran : ne sanctionne personne sur son seul avis. Les résultats mesurés et les limites sont détaillés dans [docs/modele.md](../docs/modele.md).

Une grande partie des scams d'entraînement et des empreintes vient de la base communautaire maintenue par **DJJEWL**.

## Licence

Les poids sont sous licence [Apache 2.0](../LICENSE), comme le reste du projet. Les empreintes sont publiées avec l'accord de DJJEWL.

Les images d'entraînement ne sont pas publiées. Leurs auteurs, leurs licences et les autres sources (Rico, captures de sites) sont dans [CREDITS.md](CREDITS.md).
