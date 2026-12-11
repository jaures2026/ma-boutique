#!/bin/bash
# Double-cliquez sur ce fichier pour démarrer Ma Boutique sur Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js n'est pas installé. Téléchargez-le sur https://nodejs.org puis relancez ce fichier."
  read -r -p "Appuyez sur Entrée pour fermer..."
  exit 1
fi
(sleep 1 && open "http://localhost:3000") &
node server.js
