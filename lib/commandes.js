'use strict';
/**
 * ============================================================================
 *  OPÉRATIONS SUR LES COMMANDES
 * ============================================================================
 *  Création, modification, changement de statut, tentatives d'appel, suivi.
 *  Toutes les fonctions vérifient les données et lèvent une ErreurValidation
 *  (message en français) si quelque chose ne va pas.
 *
 *  Structure d'une commande :
 *  {
 *    id, numero ("CMD-0001"), creeLe, majLe,
 *    nom, telephone ("+229XXXXXXXXXX"), adresse (quartier), ville,
 *    produit, quantite, montant (FCFA, entier), notes,
 *    statut, statutDepuis,
 *    rappel:     { date, note } | null                   (statut « À rappeler »)
 *    tentatives: [{ date, canal: "appel"|"whatsapp", note }] (statut « Sans réponse »)
 *    livraison:  { etat, livreeLe, paiement, confirmationClient,
 *                  confirmeLe, suiviFaitLe } | null       (statut « Livrée »)
 *    historique: [{ date, texte }]
 *  }
 * ============================================================================
 */
const crypto = require('node:crypto');
const R = require('./regles');

class ErreurValidation extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

const texte = (v, max = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

/** Montant en FCFA : entier positif, sans décimales. Accepte "15 000" ou "15000 FCFA". */
function lireMontant(v) {
  if (typeof v === 'number') {
    if (!Number.isInteger(v) || v < 0) throw new ErreurValidation('Le montant doit être un nombre entier de FCFA (sans décimales).');
    return v;
  }
  const s = texte(v).replace(/fcfa|f\s*cfa|cfa/gi, '').replace(/[\s  ]/g, '');
  if (!/^\d+$/.test(s)) throw new ErreurValidation('Le montant doit être un nombre entier de FCFA (sans décimales), ex. 15000.');
  const n = Number(s);
  if (n > 100000000) throw new ErreurValidation('Montant trop élevé.');
  return n;
}

function lireQuantite(v) {
  if (v === undefined || v === null || v === '') return 1;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new ErreurValidation('La quantité doit être un nombre entier (1 ou plus).');
  return n;
}

function lireTelephone(v) {
  const n = R.normaliserTelephone(v);
  if (!n) throw new ErreurValidation('Numéro invalide : un numéro béninois a 10 chiffres et commence par 01 (ex. 01 97 12 34 56).');
  return n;
}

/** Date ISO valide ou erreur. */
function lireDate(v, libelle) {
  const t = Date.parse(v);
  if (!v || !Number.isFinite(t)) throw new ErreurValidation(`${libelle} : date ou heure invalide.`);
  return new Date(t).toISOString();
}

function journal(c, texteHisto, maintenant) {
  c.historique = c.historique || [];
  c.historique.push({ date: new Date(maintenant).toISOString(), texte: texteHisto });
}

/** Prochain numéro lisible « CMD-0042 ». */
function prochainNumero(donnees) {
  donnees.compteur = (donnees.compteur || 0) + 1;
  return 'CMD-' + String(donnees.compteur).padStart(4, '0');
}

/* -------------------------------------------------------------------------- */

/** Applique les champs « fiche client / produit » communs à la création et à la modification. */
function appliquerChampsDeBase(c, champs, creation) {
  if (creation || 'nom' in champs) {
    const nom = texte(champs.nom, 120);
    if (!nom) throw new ErreurValidation('Le nom du client est obligatoire.');
    c.nom = nom;
  }
  if (creation || 'telephone' in champs) c.telephone = lireTelephone(champs.telephone);
  if (creation || 'produit' in champs) {
    const p = texte(champs.produit, 200);
    if (!p) throw new ErreurValidation('Le produit est obligatoire.');
    c.produit = p;
  }
  if (creation || 'montant' in champs) c.montant = lireMontant(champs.montant);
  if (creation || 'quantite' in champs) c.quantite = lireQuantite(champs.quantite);
  if (creation || 'adresse' in champs) c.adresse = texte(champs.adresse, 200);
  if (creation || 'ville' in champs) c.ville = texte(champs.ville, 100);
  if (creation || 'notes' in champs) c.notes = texte(champs.notes, 2000);
}

/**
 * Change le statut d'une commande et prépare les données propres au nouveau statut.
 * champs peut contenir :
 *  - rappelDate, rappelNote               (À rappeler — date obligatoire)
 *  - tentativeImmediate (bool)            (Sans réponse — enregistre un appel maintenant)
 *  - livraison: { etat, paiement, livreeLe } (Livrée)
 */
function changerStatut(c, statut, champs, maintenant) {
  if (!R.STATUTS[statut]) throw new ErreurValidation('Statut inconnu.');
  const ancien = c.statut;
  const iso = new Date(maintenant).toISOString();

  // Validation des données obligatoires AVANT de modifier quoi que ce soit
  let rappel = null;
  if (statut === 'a_rappeler') {
    if (!champs.rappelDate) throw new ErreurValidation('Indiquez la date et l\'heure du rappel.');
    rappel = { date: lireDate(champs.rappelDate, 'Rappel'), note: texte(champs.rappelNote, 500) };
  }

  if (ancien !== statut) {
    c.statut = statut;
    c.statutDepuis = iso;
    journal(c, ancien ? `Statut : ${R.STATUTS[ancien] || ancien} → ${R.STATUTS[statut]}` : `Commande créée (${R.STATUTS[statut]})`, maintenant);
  }

  if (statut === 'a_rappeler') {
    const avant = c.rappel && c.rappel.date;
    c.rappel = rappel;
    if (ancien === statut && avant !== rappel.date) {
      journal(c, `Rappel reporté à ${R.formatDateHeureComplete(Date.parse(rappel.date))}`, maintenant);
    } else if (ancien !== statut) {
      journal(c, `Rappel prévu le ${R.formatDateHeureComplete(Date.parse(rappel.date))}${rappel.note ? ` : ${rappel.note}` : ''}`, maintenant);
    }
  }

  if (statut === 'sans_reponse' && ancien !== statut) {
    // Nouvelle série de tentatives : on repart de zéro
    if (c.tentatives && c.tentatives.length) {
      journal(c, `${c.tentatives.length} tentative(s) précédente(s) archivée(s)`, maintenant);
    }
    c.tentatives = [];
  }
  if (statut === 'sans_reponse' && champs.tentativeImmediate) {
    ajouterTentative(c, { canal: 'appel' }, maintenant);
  }

  if (statut === 'livree') {
    const l = champs.livraison || {};
    if (ancien !== statut || !c.livraison) {
      c.livraison = {
        etat: 'livree',
        livreeLe: iso,
        paiement: 'non_paye',
        confirmationClient: false,
        confirmeLe: null,
        suiviFaitLe: null,
      };
    }
    modifierLivraison(c, l, maintenant, ancien === statut);
  }
}

/** Met à jour le bloc « livraison » : état, paiement, confirmation client, date. */
function modifierLivraison(c, l, maintenant, journaliser = true) {
  if (!c.livraison) throw new ErreurValidation('Cette commande n\'est pas livrée.');
  const iso = new Date(maintenant).toISOString();
  const liv = c.livraison;
  if (l.etat !== undefined) {
    if (!R.ETATS_LIVRAISON[l.etat]) throw new ErreurValidation('État de livraison inconnu.');
    if (l.etat !== liv.etat) {
      if (journaliser) journal(c, `Livraison : ${R.ETATS_LIVRAISON[l.etat]}`, maintenant);
      liv.etat = l.etat;
      if (l.etat === 'livree' && l.livreeLe === undefined) liv.livreeLe = iso;
    }
  }
  if (l.livreeLe !== undefined && l.livreeLe !== null && l.livreeLe !== '') {
    liv.livreeLe = lireDate(l.livreeLe, 'Date de livraison');
  }
  if (l.paiement !== undefined) {
    if (!R.PAIEMENTS[l.paiement]) throw new ErreurValidation('État de paiement inconnu.');
    if (l.paiement !== liv.paiement) {
      liv.paiement = l.paiement;
      journal(c, `Paiement : ${R.PAIEMENTS[l.paiement]}`, maintenant);
    }
  }
  if (l.confirmationClient !== undefined) {
    const v = Boolean(l.confirmationClient);
    if (v !== liv.confirmationClient) {
      liv.confirmationClient = v;
      liv.confirmeLe = v ? iso : null;
      journal(c, v ? 'Réception confirmée par le client' : 'Confirmation client retirée', maintenant);
    }
  }
}

/* -------------------------------------------------------------------------- */

/** Crée une commande et l'ajoute aux données. */
function creerCommande(donnees, champs, maintenant = Date.now()) {
  const iso = new Date(maintenant).toISOString();
  const c = {
    id: crypto.randomUUID(),
    numero: null,
    creeLe: iso,
    majLe: iso,
    statut: null,
    statutDepuis: iso,
    rappel: null,
    tentatives: [],
    livraison: null,
    historique: [],
  };
  appliquerChampsDeBase(c, champs, true);
  changerStatut(c, champs.statut || 'non_traitee', champs, maintenant);
  c.numero = prochainNumero(donnees);
  donnees.commandes.push(c);
  return c;
}

/** Modifie une commande existante (champs partiels). */
function modifierCommande(c, champs, maintenant = Date.now()) {
  // On travaille sur une copie : si une erreur survient, rien n'est modifié.
  const copie = JSON.parse(JSON.stringify(c));
  appliquerChampsDeBase(copie, champs, false);
  if (champs.statut) changerStatut(copie, champs.statut, champs, maintenant);
  if (champs.livraison && !champs.statut) modifierLivraison(copie, champs.livraison, maintenant);
  copie.majLe = new Date(maintenant).toISOString();
  Object.assign(c, copie);
  return c;
}

/** Enregistre une tentative de contact sans réponse (appel ou relance WhatsApp). */
function ajouterTentative(c, { date, canal, note } = {}, maintenant = Date.now()) {
  if (c.statut !== 'sans_reponse') throw new ErreurValidation('Les tentatives ne concernent que les commandes « Sans réponse ».');
  const t = {
    date: date ? lireDate(date, 'Tentative') : new Date(maintenant).toISOString(),
    canal: canal === 'whatsapp' ? 'whatsapp' : 'appel',
    note: texte(note, 300),
  };
  if (Date.parse(t.date) > maintenant + R.MINUTE * 5) throw new ErreurValidation('Une tentative ne peut pas être dans le futur.');
  c.tentatives = c.tentatives || [];
  c.tentatives.push(t);
  c.tentatives.sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
  const nbAppels = c.tentatives.filter((x) => x.canal === 'appel').length;
  journal(c, t.canal === 'whatsapp' ? 'Relance WhatsApp envoyée' : `Appel sans réponse n°${nbAppels}`, maintenant);
  c.majLe = new Date(maintenant).toISOString();
  return c;
}

function supprimerTentative(c, index, maintenant = Date.now()) {
  if (!c.tentatives || !c.tentatives[index]) throw new ErreurValidation('Tentative introuvable.');
  c.tentatives.splice(index, 1);
  journal(c, 'Tentative supprimée', maintenant);
  c.majLe = new Date(maintenant).toISOString();
  return c;
}

/** Marque la relance de suivi (J+3) comme faite. */
function marquerSuiviFait(c, maintenant = Date.now()) {
  if (c.statut !== 'livree' || !c.livraison) throw new ErreurValidation('Le suivi ne concerne que les commandes livrées.');
  c.livraison.suiviFaitLe = new Date(maintenant).toISOString();
  journal(c, 'Relance de suivi effectuée', maintenant);
  c.majLe = c.livraison.suiviFaitLe;
  return c;
}

/* -------------------------------------------------------------------------- */
/*  Contrôle d'un fichier complet (chargement / restauration)                  */
/* -------------------------------------------------------------------------- */

const PARAMETRES_DEFAUT = {
  nomBoutique: 'Ma Boutique',
  infoPaiement: 'Mobile Money (MTN MoMo ou Moov Money)',
};

function lireParametres(p = {}) {
  return {
    nomBoutique: texte(p.nomBoutique, 80) || PARAMETRES_DEFAUT.nomBoutique,
    infoPaiement: p.infoPaiement === undefined ? PARAMETRES_DEFAUT.infoPaiement : texte(p.infoPaiement, 200),
  };
}

/**
 * Vérifie et complète un jeu de données complet (fichier sur disque ou
 * sauvegarde importée). Lève une ErreurValidation si le fichier est inutilisable.
 */
function normaliserDonnees(brut) {
  if (!brut || typeof brut !== 'object' || !Array.isArray(brut.commandes)) {
    throw new ErreurValidation('Fichier de sauvegarde invalide : liste « commandes » introuvable.');
  }
  const ids = new Set();
  let maxNumero = 0;
  const commandes = brut.commandes.map((x, i) => {
    const ligne = `Commande n°${i + 1}`;
    if (!x || typeof x !== 'object') throw new ErreurValidation(`${ligne} : format invalide.`);
    const c = {
      id: typeof x.id === 'string' && x.id && !ids.has(x.id) ? x.id : crypto.randomUUID(),
      numero: texte(x.numero, 20),
      creeLe: Number.isFinite(Date.parse(x.creeLe)) ? x.creeLe : new Date().toISOString(),
      majLe: Number.isFinite(Date.parse(x.majLe)) ? x.majLe : (x.creeLe || new Date().toISOString()),
      nom: texte(x.nom, 120),
      telephone: R.normaliserTelephone(x.telephone) || texte(x.telephone, 30),
      adresse: texte(x.adresse, 200),
      ville: texte(x.ville, 100),
      produit: texte(x.produit, 200),
      quantite: Number.isInteger(x.quantite) && x.quantite > 0 ? x.quantite : 1,
      montant: Number.isFinite(Number(x.montant)) ? Math.max(0, Math.round(Number(x.montant))) : 0,
      notes: texte(x.notes, 2000),
      statut: R.STATUTS[x.statut] ? x.statut : 'non_traitee',
      statutDepuis: Number.isFinite(Date.parse(x.statutDepuis)) ? x.statutDepuis : x.creeLe,
      rappel: x.rappel && Number.isFinite(Date.parse(x.rappel.date)) ? { date: x.rappel.date, note: texte(x.rappel.note, 500) } : null,
      tentatives: Array.isArray(x.tentatives)
        ? x.tentatives.filter((t) => t && Number.isFinite(Date.parse(t.date)))
          .map((t) => ({ date: t.date, canal: t.canal === 'whatsapp' ? 'whatsapp' : 'appel', note: texte(t.note, 300) }))
        : [],
      livraison: x.livraison && typeof x.livraison === 'object' ? {
        etat: R.ETATS_LIVRAISON[x.livraison.etat] ? x.livraison.etat : 'livree',
        livreeLe: Number.isFinite(Date.parse(x.livraison.livreeLe)) ? x.livraison.livreeLe : null,
        paiement: x.livraison.paiement === 'paye' ? 'paye' : 'non_paye',
        confirmationClient: Boolean(x.livraison.confirmationClient),
        confirmeLe: x.livraison.confirmeLe || null,
        suiviFaitLe: x.livraison.suiviFaitLe || null,
      } : null,
      historique: Array.isArray(x.historique)
        ? x.historique.filter((h) => h && h.texte).map((h) => ({ date: h.date, texte: texte(h.texte, 500) }))
        : [],
    };
    if (!c.nom) throw new ErreurValidation(`${ligne} : nom du client manquant.`);
    if (!c.produit) throw new ErreurValidation(`${ligne} (${c.nom}) : produit manquant.`);
    if (c.statut === 'livree' && !c.livraison) {
      c.livraison = { etat: 'livree', livreeLe: c.statutDepuis, paiement: 'non_paye', confirmationClient: false, confirmeLe: null, suiviFaitLe: null };
    }
    ids.add(c.id);
    const m = /(\d+)$/.exec(c.numero);
    if (m) maxNumero = Math.max(maxNumero, Number(m[1]));
    return c;
  });
  // Numéros manquants : on en attribue à la suite
  let compteur = Math.max(Number(brut.compteur) || 0, maxNumero);
  for (const c of commandes) {
    if (!c.numero) { compteur++; c.numero = 'CMD-' + String(compteur).padStart(4, '0'); }
  }
  return {
    version: 1,
    parametres: lireParametres(brut.parametres),
    compteur,
    commandes,
  };
}

module.exports = {
  ErreurValidation,
  PARAMETRES_DEFAUT,
  creerCommande,
  modifierCommande,
  changerStatut,
  modifierLivraison,
  ajouterTentative,
  supprimerTentative,
  marquerSuiviFait,
  normaliserDonnees,
  lireParametres,
  lireMontant,
};
