# Installer le serveur sur Pterodactyl

Ce guide crée un serveur scam-detector à part, que tes bots appellent par HTTP. Il suffit d'un accès client au panel : pas besoin d'être administrateur.

Il faut un serveur Node.js 22 ou plus récent, avec au moins 512 Mo de mémoire et 1 Go de disque.

## Installer

1. Dans l'onglet **Startup** du panel, choisis une image Docker Node.js 22 ou plus récente, et `index.js` comme fichier principal. Laisse vide l'adresse du dépôt Git, s'il y en a une.
2. Télécharge [scam-detector-pterodactyl.zip](https://github.com/Slownover/scam-detector/releases/latest/download/scam-detector-pterodactyl.zip), dépose-le dans l'onglet **Files**, à la racine, puis extrais-le (**Unarchive**).
3. Démarre le serveur. Le premier lancement installe le module et télécharge les modèles. Il est prêt quand la console affiche `Écoute sur http://0.0.0.0:<port>`.

Le port est celui que le panel a attribué au serveur.

## Appeler le serveur

Le premier lancement crée une clé dans le fichier `.env`, à la ligne `API_KEY`. Envoie-la avec chaque image :

```sh
curl -H "Authorization: Bearer <clé>" --data-binary @image.png http://<adresse>:<port>/check
```

La réponse est décrite dans le [README](../README.md#dans-un-autre-langage). `GET /health` répond sans clé.

En HTTP, la clé et les images circulent en clair. Si le bot est sur une autre machine, passe par un proxy HTTPS.

Pour changer la clé, modifie la ligne `API_KEY` de `.env`, puis redémarre.

## Mettre à jour

Extrais la nouvelle archive par-dessus l'ancienne, puis redémarre. La clé et les modèles sont gardés. L'ancien fichier `scam-detector-<version>.tgz` peut être supprimé.

## En cas de problème

| Message ou symptôme | Solution |
|---|---|
| `Node.js … est trop ancien` | Choisis une image Docker plus récente dans l'onglet Startup |
| `L'installation n'a pas abouti` | Lis les lignes `npm error` au-dessus. Le plus souvent, le disque est plein |
| La console n'affiche rien de scam-detector | Vérifie que le fichier principal est `index.js` et que l'archive est extraite à la racine |
| Le panel reste sur « Starting » | Certains hébergeurs attendent un autre texte dans la console. Si `Écoute sur…` s'affiche, le serveur marche |
| Réponse 401 | La clé manque ou est fausse |
| Le bot n'arrive pas à se connecter | Utilise l'adresse et le port de l'onglet **Network**, pas `127.0.0.1` |

## Mesures

Relevées avec un cœur, dans l'image Node.js 22 de Pelican : environ 30 s pour le premier lancement, 3 s ensuite, 2 s par image, 250 Mo de mémoire en marche et 700 Mo de disque.
