'use strict';
/**
 * Export CSV compatible Excel (version française) :
 *  - séparateur « ; », encodage UTF-8 avec BOM (les accents s'affichent bien)
 *  - téléphone au format local « 01 97 12 34 56 » (Excel ne le transforme pas en nombre)
 *  - protection contre les formules (une cellule ne peut pas commencer par = + - @)
 */
const R = require('./regles');

const COLONNES = [
  ['Numéro', (c) => c.numero],
  ['Créée le', (c) => R.formatDateHeureComplete(Date.parse(c.creeLe))],
  ['Client', (c) => c.nom],
  ['Téléphone (+229)', (c) => R.formatTelephoneLocal(c.telephone)],
  ['Quartier / adresse', (c) => c.adresse],
  ['Ville', (c) => c.ville],
  ['Produit', (c) => c.produit],
  ['Quantité', (c) => c.quantite],
  ['Montant (FCFA)', (c) => c.montant],
  ['Statut', (c) => R.STATUTS[c.statut] || c.statut],
  ['Statut depuis', (c) => R.formatDateHeureComplete(Date.parse(c.statutDepuis))],
  ['Urgent', (c) => (c.analyse && c.analyse.urgent ? 'Oui' : '')],
  ['Rappel prévu', (c) => (c.statut === 'a_rappeler' && c.rappel ? R.formatDateHeureComplete(Date.parse(c.rappel.date)) : '')],
  ['Note de rappel', (c) => (c.statut === 'a_rappeler' && c.rappel ? c.rappel.note : '')],
  ['Appels sans réponse', (c) => (c.tentatives || []).filter((t) => t.canal === 'appel').length || ''],
  ['Relances WhatsApp', (c) => (c.tentatives || []).filter((t) => t.canal === 'whatsapp').length || ''],
  ['Livraison', (c) => (c.statut === 'livree' && c.livraison ? R.ETATS_LIVRAISON[c.livraison.etat] : '')],
  ['Livrée le', (c) => (c.statut === 'livree' && c.livraison && c.livraison.livreeLe ? R.formatDateHeureComplete(Date.parse(c.livraison.livreeLe)) : '')],
  ['Paiement', (c) => (c.statut === 'livree' && c.livraison ? R.PAIEMENTS[c.livraison.paiement] : '')],
  ['Confirmation client', (c) => (c.statut === 'livree' && c.livraison ? (c.livraison.confirmationClient ? 'Oui' : 'Non') : '')],
  ['Suivi fait le', (c) => (c.statut === 'livree' && c.livraison && c.livraison.suiviFaitLe ? R.formatDateHeureComplete(Date.parse(c.livraison.suiviFaitLe)) : '')],
  ['Notes', (c) => c.notes],
];

function cellule(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // anti-injection de formules
  if (/[";\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function versCSV(commandes) {
  const lignes = [COLONNES.map(([titre]) => cellule(titre)).join(';')];
  for (const c of commandes) lignes.push(COLONNES.map(([, f]) => cellule(f(c))).join(';'));
  return '﻿' + lignes.join('\r\n') + '\r\n';
}

module.exports = { versCSV };
