# L'extension de navigateur

Elle fait analyser par le détecteur les images affichées dans ton navigateur. Les scams et les doutes sont copiés dans un dossier à part, pour que tu les revoies : masquer les informations personnelles, puis garder ou supprimer.

Elle aide aussi à améliorer le modèle : elle tire au hasard des images de Discord pour les [images de test](donnees.md#les-images-de-test), et elle te dit quand relancer l'entraînement.

La même extension marche dans Brave, Chrome, Chromium, Edge, Firefox et LibreWolf, sous Windows seulement.

## Installer

```sh
pnpm install
pnpm extension:install
```

La deuxième commande déclare le détecteur à tes navigateurs et affiche les chemins utiles pour la suite. Relance-la si tu déplaces le projet, si tu changes de version de Node.js ou si tu mets le projet à jour. `pnpm extension:uninstall` retire tout, sauf tes images.

Charge ensuite l'extension :

| Navigateur | Comment faire |
|---|---|
| Brave, Chrome, Chromium, Edge | Ouvre `chrome://extensions`, active le mode développeur, clique sur « Charger l'extension non empaquetée » et choisis le dossier `extension` |
| Firefox, pour essayer | Ouvre `about:debugging#/runtime/this-firefox`, clique sur « Charger un module complémentaire temporaire » et choisis `extension/manifest.json`. Elle disparaît à la fermeture de Firefox |
| Firefox, pour de bon | [Fais-la signer](#la-faire-signer-pour-firefox) |
| LibreWolf | Dans `about:config`, mets `xpinstall.signatures.required` à `false`, puis ouvre le fichier `.xpi` dans LibreWolf. Attention : ce réglage accepte toutes les extensions sans signature, pas seulement celle-ci |

### La faire signer pour Firefox

Firefox refuse les extensions que Mozilla n'a pas signées. La signature est gratuite, et l'extension n'a pas besoin d'être publiée :

1. Crée un compte sur [addons.mozilla.org](https://addons.mozilla.org/developers/).
2. Envoie le fichier `.xpi` en choisissant de le distribuer toi-même.
3. Télécharge le fichier signé et ouvre-le dans Firefox.

L'identifiant de l'extension, dans `extension/manifest.json`, ne peut appartenir qu'à un seul compte : change-le si tu n'es pas l'auteur du projet, puis relance `pnpm extension:install`.

## Utiliser

- **Démarrer** lance le détecteur. Il s'arrête avec le bouton **Arrêter** ou à la fermeture du navigateur.
- **Pause** ignore les nouvelles images, sans arrêter le détecteur.
- **Revoir** ouvre les images mises de côté. Le nombre affiché sur l'icône est celui des images à revoir.
- **Clic droit sur une image** : « Ajouter comme scam » ou « Ajouter comme image normale ». Elle arrive dans les images à revoir. Si le site a son propre menu, comme Discord, ouvre d'abord l'image dans un nouvel onglet.
- **La petite fenêtre** affiche aussi combien d'images normales de test il manque, et combien d'images gardées n'ont pas encore été apprises. Dans ce cas, lance `pnpm train`.

Dans la page de revue, trace un rectangle noir sur chaque information personnelle, puis choisis :

| Bouton | Effet |
|---|---|
| Garder comme scam | L'image rejoint `data/scam`. Ses copies sont reconnues tout de suite, sans nouvel entraînement |
| Garder comme normale | L'image rejoint `data/legit` |
| Normale difficile (test) | L'image rejoint `data/test/hard/legit`. Choisis-le pour une image normale très proche d'images déjà gardées, comme une énième photo de la même console : elle mesure les progrès sans rendre le modèle plus prudent |
| Test : normale | Pour une image tirée au hasard : elle rejoint `data/test/legit` |
| Test : scam | Pour une image tirée au hasard : elle rejoint `data/test/scam`, et ses copies sont reconnues tout de suite |
| Supprimer | L'image est effacée du PC et ne sera plus proposée |
| Passer | L'image reste à revoir |

Si tu as tracé des rectangles, seule l'image masquée est gardée. Ne masque que le nécessaire : une image presque noire n'apprend rien au modèle.

Les images gardées dans `data/scam` et `data/legit` servent au prochain `pnpm train`. Celles gardées pour les tests n'y servent jamais. Garder un scam modifie aussi `models/known-scams.json`, qui est dans Git : il ne contient que des empreintes, pas d'image.

## Le tirage au hasard

Pour savoir combien d'images normales le détecteur signale à tort, il faut des images de test prises au hasard. Sur Discord, une image analysée sur dix est mise de côté, quoi qu'en dise le détecteur. Elle arrive dans les images à revoir, marquée « Tirée au hasard ».

- Le tirage a lieu avant l'avis du détecteur. Sinon, les images qu'il signale à tort n'entreraient jamais dans le test.
- Il s'arrête quand `data/test/legit` et les images tirées en attente atteignent 200 ensemble. Il reprend si tu en supprimes.
- Garde chaque image tirée, même banale : c'est le hasard qui rend le test juste. Supprime-la seulement si elle est trop personnelle, ou masque ce qui l'est.
- Seules les images venant des serveurs de Discord (`discordapp.com` et `discordapp.net`) sont tirées : c'est là que le détecteur sert.

## Ce qui est analysé

Une image est analysée une seule fois. Sont ignorés :

- les images de moins de 250 pixels de côté ou de moins de 5 Ko, comme les icônes et les avatars ;
- celles de plus de 20 Mo et les dessins SVG ;
- les images affichées avant le démarrage ou pendant une pause, sauf si tu recharges la page ;
- les fenêtres de navigation privée ;
- les images fabriquées par la page elle-même (adresses en `blob:`).

Les images sont analysées une par une. Sur un petit processeur (Intel N100), compte environ 2 secondes par image et 250 Mo de mémoire pendant l'analyse, le double si deux navigateurs l'utilisent en même temps. Au-delà de 500 images en attente, les plus anciennes sont abandonnées.

Un scam que le détecteur prend pour une image normale n'est pas mis de côté : ajoute-le avec le clic droit.

## Vie privée

Rien ne quitte ton PC. Seules les images suspectes et celles tirées au hasard sur Discord sont enregistrées, sans l'adresse du site. Les images tirées au hasard peuvent venir de conversations privées : elles restent sur le PC jusqu'à ce que tu les revoies. L'extension télécharge chaque image une deuxième fois depuis le site d'origine, avec ta session, car un navigateur ne donne pas accès à celle qu'il affiche.

À l'installation, Firefox indique que l'extension collecte le contenu des sites : pour Mozilla, confier une image à un programme du même PC compte déjà comme une collecte.

## Comment ça marche

Le navigateur lance lui-même le détecteur et lui parle directement ([native messaging](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/Native_messaging)). Aucun port n'est ouvert : un site web ne peut pas l'appeler, et seule cette extension en a le droit.

Les modèles ne sont chargés que pour analyser. Pour revoir ou ajouter une image alors que le détecteur est arrêté, il est lancé sans eux, puis s'arrête après 30 secondes.
