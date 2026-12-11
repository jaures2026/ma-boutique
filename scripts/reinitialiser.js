'use strict';
/**
 * Réinitialise les données avec les commandes d'exemple.
 * Usage :  npm run reset
 * Une copie des données actuelles est d'abord faite dans data/sauvegardes/.
 * Si l'application tourne déjà, elle relit automatiquement le fichier.
 */
process.env.TZ = process.env.TZ || 'Africa/Porto-Novo';
const path = require('node:path');
const { Store } = require('../lib/store');
const { genererExemples } = require('../lib/exemples');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const store = new Store(DATA_DIR, () => genererExemples(Date.now()));
const exemples = genererExemples(Date.now());
exemples.parametres = store.donnees.parametres; // on garde le nom de la boutique
store.remplacer(exemples, 'reinitialisation');
console.log(`✅ ${store.donnees.commandes.length} commandes d'exemple chargées dans ${store.fichier}`);
console.log('   (copie de l\'ancien fichier dans data/sauvegardes/)');
