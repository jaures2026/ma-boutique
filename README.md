# 🛍️ Ma Boutique

Petite application web pour gérer au quotidien les commandes et la relation client d'une boutique en ligne au Bénin.
Elle marche sur ordinateur et sur téléphone, sans abonnement, sans clé d'API et sans configuration.

- **À faire aujourd'hui** : les urgences d'abord, puis les rappels, les relances et les suivis.
- **Indicateurs** : commandes par statut, montant en attente (FCFA), montant encaissé, taux de livraison.
- **6 statuts** : Non traitée, Paiement en attente, À rappeler, Sans réponse, Livrée, Annulée.
- **Messages WhatsApp / SMS** prêts à envoyer, avec le nom du client, le produit et le montant. Un bouton ouvre WhatsApp avec le message déjà rempli, un autre le copie.
- **Données sur le disque** (fichier `data/boutique.json`), export CSV pour Excel, sauvegarde et restauration.

---

## 1. Installation (une seule fois)

L'application n'a besoin que de **Node.js**, un logiciel gratuit.

### Windows
1. Allez sur **https://nodejs.org** et téléchargez la version **LTS** (le gros bouton vert).
2. Ouvrez le fichier téléchargé et cliquez sur *Suivant* jusqu'au bout, sans rien changer.
3. Pour vérifier, ouvrez le menu Démarrer, tapez **PowerShell**, ouvrez-le, puis tapez :
   ```
   node -v
   ```
   Un numéro comme `v22.12.0` doit s'afficher. Une version 18 ou plus récente suffit.

### Mac
1. Allez sur **https://nodejs.org** et téléchargez la version **LTS** (fichier `.pkg`).
2. Ouvrez-le et suivez l'installation.
3. Pour vérifier, ouvrez l'application **Terminal** (Cmd + Espace, tapez « Terminal »), puis tapez `node -v`.

Il n'y a **rien d'autre à installer** : pas de `npm install`, pas de base de données.

---

## 2. Démarrer l'application

### Méthode la plus simple : le double-clic
- **Windows** : double-cliquez sur **`demarrer-windows.bat`**.
  Une fenêtre noire s'ouvre, puis le navigateur affiche l'application.
  - Si Windows affiche « Windows a protégé votre ordinateur », cliquez sur *Informations complémentaires*, puis sur *Exécuter quand même*.
  - Si le pare-feu demande l'autorisation pour Node.js, cochez **Réseaux privés** et acceptez. C'est ce qui permet d'utiliser l'application depuis le téléphone.
- **Mac** : la première fois seulement, ouvrez le Terminal dans le dossier et tapez `chmod +x demarrer-mac.command`.
  Ensuite, double-cliquez sur **`demarrer-mac.command`**. Si macOS refuse de l'ouvrir, faites un clic droit, puis *Ouvrir*, puis *Ouvrir*.

### Méthode avec une commande (Windows et Mac)
Ouvrez PowerShell (Windows) ou le Terminal (Mac) **dans le dossier `ma-boutique`**, puis tapez :
```
npm start
```
Ensuite, ouvrez **http://localhost:3000** dans votre navigateur.

> Astuce Windows : dans l'Explorateur, ouvrez le dossier `ma-boutique`, cliquez dans la barre d'adresse, tapez `powershell` puis appuyez sur Entrée. PowerShell s'ouvre directement dans le bon dossier.

**Laissez la fenêtre noire ouverte** tant que vous utilisez l'application. Pour l'arrêter, cliquez dans cette fenêtre et appuyez sur **Ctrl + C**, ou fermez simplement la fenêtre.

### Utiliser l'application sur le téléphone
1. Le téléphone doit être connecté au **même Wi-Fi** que l'ordinateur.
2. Au démarrage, la fenêtre noire affiche une ligne comme :
   `Sur le téléphone (même Wi-Fi) :  http://192.168.1.25:3000`
   Si plusieurs lignes apparaissent, essayez-les une par une : celle qui commence par `192.168.` est généralement la bonne.
3. Tapez cette adresse dans le navigateur du téléphone (Chrome ou Safari).
4. Ensuite, utilisez « Ajouter à l'écran d'accueil » pour l'ouvrir comme une application.

L'ordinateur doit rester allumé avec l'application démarrée. Pour vous en passer, voir la partie **Déploiement** plus bas.

---

## 3. Utilisation au quotidien

| Écran | Rôle |
|---|---|
| **Aujourd'hui** | Indicateurs et liste de ce qu'il faut faire, les urgences en premier. Un clic sur une case de statut ouvre la liste filtrée. |
| **Commandes** | Toutes les commandes, triées par priorité. Recherche par nom, téléphone, produit ou quartier, et filtres par statut. |
| **+ Nouvelle** | Saisir une commande. Le téléphone s'écrit simplement `01 97 12 34 56` : le `+229` est ajouté automatiquement. |
| **Paramètres** | Nom de la boutique et moyen de paiement (repris dans les messages), export CSV, sauvegarde et restauration, réinitialisation. |

Dans la **fiche d'une commande**, vous trouvez :
- les **suggestions** de l'application, avec des boutons d'action directe ;
- les **messages proposés**, modifiables avant l'envoi, avec les boutons WhatsApp, Copier et SMS ;
- la section propre au statut : rappel, tentatives d'appel ou livraison ;
- le changement de statut, la modification de la fiche et l'historique de tout ce qui s'est passé.

### Les règles automatiques
| Situation | Ce que fait l'application |
|---|---|
| **À rappeler** | Le rappel remonte en tête de liste à l'heure prévue (« Rappeler maintenant »). 15 minutes après, il passe **en retard** et devient **urgent**. Boutons rapides : +1 h, +3 h, Demain 9 h. |
| **Sans réponse** | Chaque appel manqué s'enregistre en un clic. Après **3 appels**, l'application propose une **relance WhatsApp**. **7 jours** après la dernière tentative sans réponse, elle propose d'**annuler** la commande. |
| **Livrée** | Vous suivez l'état de la livraison, le paiement (payé / pas payé) et la confirmation du client. Une **relance de suivi** est proposée **3 jours** après la livraison. |
| **Urgent** | Rappel dépassé, commande « Non traitée » depuis plus de **24 h**, ou « Paiement en attente » depuis plus de **48 h**. |

Les écrans « Aujourd'hui » et « Commandes » se mettent à jour automatiquement toutes les minutes.
Les délais se modifient au début du fichier `lib/regles.js` (partie `REGLAGES`).

**Comment les chiffres sont calculés :**
- **Montant en attente** : commandes en cours (non traitée, paiement en attente, à rappeler, sans réponse), plus les commandes livrées mais pas encore payées.
- **Taux de livraison** : commandes livrées ÷ (livrées + annulées), c'est-à-dire parmi les commandes terminées.

---

## 4. Données, sauvegardes et exemples

- Toutes les données sont dans **`data/boutique.json`**.
- Une **copie automatique** est faite dans `data/sauvegardes/` à chaque démarrage, et avant chaque restauration ou réinitialisation. Les 30 dernières copies sont conservées.
- **Paramètres → Exporter en CSV** : le fichier s'ouvre directement dans Excel, avec les accents et les colonnes séparées.
- **Paramètres → Télécharger une sauvegarde** : un fichier `.json` à garder ailleurs, par exemple sur une clé USB, Google Drive ou en pièce jointe d'un e-mail. Faites-le régulièrement.
- **Paramètres → Restaurer une sauvegarde** : choisissez ce fichier `.json` pour tout remettre comme avant.

### Commandes d'exemple
Au premier démarrage, l'application crée **21 commandes fictives** couvrant tous les cas. Pour les remettre à zéro, deux possibilités :
- dans l'application, **Paramètres → Réinitialiser avec les exemples** (cliquez deux fois pour confirmer) ;
- ou avec la commande `npm run reset`.

⚠️ La réinitialisation **remplace** les commandes actuelles. Une copie de sécurité est faite juste avant dans `data/sauvegardes/`.
Quand vous commencerez à utiliser l'application pour de vrai, réinitialisez puis supprimez les exemples, ou partez d'un dossier `data` vide : supprimez `data/boutique.json` pendant que l'application est arrêtée.

---

## 5. En cas de problème

| Problème | Solution |
|---|---|
| `node` n'est pas reconnu | Node.js n'est pas installé, ou l'ordinateur n'a pas été redémarré depuis l'installation. |
| « Le port 3000 est déjà utilisé » | L'application tourne déjà dans une autre fenêtre : ouvrez simplement http://localhost:3000. Sinon, démarrez-la sur un autre port : `$env:PORT=3001; npm start` (Windows) ou `PORT=3001 npm start` (Mac). |
| Le téléphone n'arrive pas à se connecter | Vérifiez que le téléphone est sur le même Wi-Fi que l'ordinateur et que le pare-feu Windows autorise Node.js sur les réseaux privés. Essayez aussi les autres adresses affichées. |
| Le bouton Copier ne marche pas sur le téléphone | Appuyez longuement dans le texte du message, puis choisissez *Tout sélectionner* et *Copier*. Le bouton WhatsApp, lui, fonctionne toujours. |

Pour vérifier que tout fonctionne, tapez `npm test` : 16 tests automatiques couvrent les règles et toutes les fonctions.

---

## 6. Déployer plus tard (accès depuis partout, sans laisser l'ordinateur allumé)

L'application est un simple programme Node.js, sans dépendance. Elle tourne donc sur presque n'importe quel hébergeur. Trois points comptent :

1. **Protéger l'accès par un mot de passe.** Définissez la variable d'environnement `MOT_DE_PASSE`. Le navigateur le demandera alors à l'ouverture ; n'importe quel nom d'utilisateur convient.
2. **Garder les données.** Le dossier `data/` doit être sur un **disque persistant**. Sinon, les commandes sont effacées à chaque redémarrage. Indiquez son emplacement avec `DATA_DIR`.
3. **Utiliser le HTTPS** (adresse en `https://`). Les hébergeurs ci-dessous le fournissent automatiquement.

Variables disponibles : `PORT` (souvent fourni par l'hébergeur), `DATA_DIR`, `MOT_DE_PASSE`. Le fuseau horaire du Bénin est appliqué automatiquement, même sur un serveur à l'étranger.

### Option A (recommandée) : Render, configuration automatique
Le fichier **`render.yaml`** décrit déjà tout : service web, disque de 1 Go pour les données (`/var/data`), mot de passe généré automatiquement, vérification de bon fonctionnement sur `/sante`.
1. Déposez le projet sur **GitHub**, dans un dépôt **privé**.
2. Sur **render.com**, connectez-vous avec GitHub, puis choisissez **New → Blueprint** et sélectionnez le dépôt. Cliquez sur **Apply**.
3. Le mot de passe se trouve dans Render : service *ma-boutique*, onglet **Environment**, variable `MOT_DE_PASSE`. À l'ouverture du site, tapez n'importe quel nom d'utilisateur et ce mot de passe.
4. Chaque modification envoyée sur GitHub met le site à jour automatiquement. Les données sur le disque sont conservées.

### Autres hébergeurs : Railway, Fly.io…
1. Créez un compte gratuit sur **GitHub** et déposez-y le dossier du projet. Le dossier `data/` est exclu automatiquement grâce au fichier `.gitignore` : vos données ne sont pas publiées.
2. Sur l'hébergeur, créez un service web à partir de ce dépôt :
   - commande de démarrage : `npm start` ;
   - pas de commande de build ;
   - ajoutez un **disque persistant** (« Disk » sur Render, « Volume » sur Railway ou Fly.io), monté par exemple sur `/data` ;
   - variables : `DATA_DIR=/data` et `MOT_DE_PASSE=un-mot-de-passe-solide`.
3. Pour reprendre vos données actuelles, utilisez **Télécharger une sauvegarde** sur l'ordinateur, puis **Restaurer** sur la version en ligne.

⚠️ Les offres gratuites n'incluent souvent **pas** de disque persistant, et certaines mettent l'application en veille. Prévoyez la petite offre payante avec disque.

### Option B : un petit serveur VPS (Linux)
```bash
# sur le serveur, après avoir installé Node.js (version LTS)
git clone <votre-depot> ma-boutique && cd ma-boutique
MOT_DE_PASSE='un-mot-de-passe-solide' PORT=3000 node server.js
```
Pour qu'elle tourne en permanence, utilisez un service `systemd` ou `pm2` (`npx pm2 start server.js --name boutique`). Placez devant un serveur web avec HTTPS, par exemple **Caddy** : `caddy reverse-proxy --from boutique.mondomaine.com --to localhost:3000`.

---

## 7. Organisation du code (pour un développeur)

```
ma-boutique/
├── server.js              Serveur HTTP (API + fichiers de l'interface), aucune dépendance
├── lib/
│   ├── regles.js          ★ Règles « intelligentes » : urgences, propositions, messages, indicateurs
│   ├── commandes.js       Création / modification / statuts / tentatives / validation
│   ├── store.js           Stockage JSON sur disque (écriture atomique, sauvegardes auto)
│   ├── exemples.js        21 commandes d'exemple (dates relatives à maintenant)
│   └── csv.js             Export CSV compatible Excel
├── public/                Interface (HTML/CSS/JS sans framework, adaptée mobile)
├── scripts/reinitialiser.js   npm run reset
├── test/                  Tests automatiques (npm test)
└── data/                  Vos données (créé au premier démarrage)
```

API principale : `GET /api/etat` · `POST /api/commandes` · `PUT /api/commandes/:id` · `DELETE /api/commandes/:id` ·
`POST /api/commandes/:id/tentatives` · `DELETE /api/commandes/:id/tentatives/:index` · `POST /api/commandes/:id/suivi` ·
`PUT /api/parametres` · `GET /api/export.csv` · `GET /api/sauvegarde.json` · `POST /api/restauration` · `POST /api/reinitialiser`.
