#!/usr/bin/env bash
# Assemble l'archive à déposer sur un serveur Pterodactyl.
# Usage : pack-pterodactyl.sh <module.tgz> <archive.zip>
#
# Le module est dans l'archive : npm 12 refuse les dépendances données par une
# adresse web. Son nom contient la version, pour que npm voie les mises à jour.
set -euo pipefail

module=$(realpath "$1")
output=$(realpath -m "$2")
source=$(realpath "$(dirname "$0")/../pterodactyl")
name=$(basename "$module")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$source"/{index.js,package.json,.npmrc} "$module" "$work"
cd "$work"
npm pkg set "dependencies.scam-detector=file:$name"
rm -f "$output"
zip -q "$output" index.js package.json .npmrc "$name"
