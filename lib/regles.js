'use strict';
/**
 * ============================================================================
 *  RÈGLES MÉTIER « INTELLIGENTES »
 * ============================================================================
 *  Tout ce qui « réfléchit » dans l'application est ici, sous forme de règles
 *  simples et lisibles. Aucune IA externe, aucune clé d'API.
 *
 *  - analyser(commande)      : urgences, état du rappel, propositions, messages
 *  - tachesDuJour(commandes) : liste « À faire aujourd'hui », triée
 *  - indicateurs(commandes)  : chiffres du tableau de bord
 *
 *  Pour ajuster un délai (ex. 24 h → 12 h), modifiez simplement REGLAGES.
 * ============================================================================
 */

const MINUTE = 60 * 1000;
const HEURE = 60 * MINUTE;
const JOUR = 24 * HEURE;

/** Fuseau horaire du Bénin : UTC+1, sans heure d'été. */
const FUSEAU = 'Africa/Porto-Novo';
const DECALAGE_BENIN = 1 * HEURE;

/** Les 6 statuts possibles d'une commande (clé technique → libellé affiché). */
const STATUTS = {
  non_traitee: 'Non traitée',
  paiement_attente: 'Paiement en attente',
  a_rappeler: 'À rappeler',
  sans_reponse: 'Sans réponse',
  livree: 'Livrée',
  annulee: 'Annulée',
};

/** État de la livraison (pour les commandes « Livrée »). */
const ETATS_LIVRAISON = {
  en_route: 'En cours de livraison',
  livree: 'Remise au client',
  retour: 'Retournée / refusée',
};

/** État du paiement (pour les commandes « Livrée »). */
const PAIEMENTS = {
  paye: 'Payé',
  non_paye: 'Pas payé',
};

/** Tous les délais utilisés par les règles. */
const REGLAGES = {
  delaiNonTraiteeUrgent: 24 * HEURE, // « Non traitée » depuis plus de 24 h → urgent
  delaiPaiementUrgent: 48 * HEURE, // « Paiement en attente » depuis plus de 48 h → urgent
  delaiPaiementAFaire: 24 * HEURE, // à partir de quand on propose une relance de paiement
  toleranceRappel: 15 * MINUTE, // un rappel passe « en retard » 15 min après l'heure prévue
  rappelBientot: 60 * MINUTE, // un rappel dans moins d'1 h est signalé « bientôt »
  appelsAvantWhatsapp: 3, // après 3 appels sans réponse → proposer WhatsApp
  delaiAvantAnnulation: 7 * JOUR, // 7 jours après la dernière tentative → proposer l'annulation
  delaiEntreTentatives: 3 * HEURE, // on repropose un appel 3 h après le précédent
  delaiSuiviLivraison: 3 * JOUR, // relance de suivi 3 jours après la livraison
};

/* -------------------------------------------------------------------------- */
/*  Formats : téléphone (Bénin), montants (FCFA), dates                        */
/* -------------------------------------------------------------------------- */

/**
 * Normalise un numéro béninois au format international « +229XXXXXXXXXX ».
 * Depuis 2024, les numéros béninois ont 10 chiffres et commencent par 01.
 * Accepte : "01 97 12 34 56", "+229 0197123456", "00229...", "229...",
 * ainsi que l'ancien format à 8 chiffres ("97 12 34 56" → "01 97 12 34 56").
 * Retourne null si le numéro n'est pas valide.
 */
function normaliserTelephone(saisie) {
  if (saisie === null || saisie === undefined) return null;
  let c = String(saisie).trim().replace(/[^\d+]/g, '');
  if (c.startsWith('+')) c = c.slice(1);
  else if (c.startsWith('00')) c = c.slice(2);
  if (c.startsWith('229') && (c.length === 13 || c.length === 11)) c = c.slice(3);
  if (c.length === 8) c = '01' + c; // ancien numéro à 8 chiffres
  if (!/^01\d{8}$/.test(c)) return null;
  return '+229' + c;
}

/** "+2290197123456" → "+229 01 97 12 34 56" */
function formatTelephone(tel) {
  const n = normaliserTelephone(tel);
  if (!n) return tel || '';
  const l = n.slice(4);
  return '+229 ' + l.replace(/(\d{2})(?=\d)/g, '$1 ');
}

/** "+2290197123456" → "01 97 12 34 56" (format local, utilisé dans le CSV) */
function formatTelephoneLocal(tel) {
  const n = normaliserTelephone(tel);
  if (!n) return tel || '';
  return n.slice(4).replace(/(\d{2})(?=\d)/g, '$1 ');
}

/** Lien WhatsApp « wa.me » avec le message déjà rempli. */
function lienWhatsApp(tel, texte) {
  const n = normaliserTelephone(tel);
  if (!n) return null;
  return `https://wa.me/${n.slice(1)}?text=${encodeURIComponent(texte || '')}`;
}

/** 15000 → "15 000 FCFA" (espaces normales, sans décimales). */
function formatMontant(montant) {
  const n = Math.round(Number(montant) || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';
}

/** Début de la journée (minuit, heure du Bénin) contenant l'instant t. */
function debutJour(t) {
  return Math.floor((t + DECALAGE_BENIN) / JOUR) * JOUR - DECALAGE_BENIN;
}

function memeJour(a, b) {
  return debutJour(a) === debutJour(b);
}

const fmtJourHeure = new Intl.DateTimeFormat('fr-FR', {
  timeZone: FUSEAU, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
const fmtHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' });
const fmtDate = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' });

/** Date lisible : « jeu. 11 déc., 14:30 » ; « aujourd'hui 14:30 » ; « demain 09:00 ». */
function formatDateHeure(t, maintenant = Date.now()) {
  if (!Number.isFinite(t)) return '';
  const j = debutJour(t), auj = debutJour(maintenant);
  if (j === auj) return `aujourd'hui ${fmtHeure.format(t)}`;
  if (j === auj + JOUR) return `demain ${fmtHeure.format(t)}`;
  if (j === auj - JOUR) return `hier ${fmtHeure.format(t)}`;
  return fmtJourHeure.format(t);
}

/** Date + heure complètes (export CSV) : « 11/12/2026 14:30 ». */
function formatDateHeureComplete(t) {
  if (!Number.isFinite(t)) return '';
  return `${fmtDate.format(t)} ${fmtHeure.format(t)}`;
}

/** Durée lisible : « 25 min », « 5 h », « 3 jours ». */
function duree(ms) {
  ms = Math.abs(ms);
  if (ms < HEURE) return `${Math.max(1, Math.round(ms / MINUTE))} min`;
  if (ms < 48 * HEURE) return `${Math.floor(ms / HEURE)} h`;
  return `${Math.floor(ms / JOUR)} jours`;
}

/** Produit avec quantité : « 2 × Robe en wax ». */
function produitTexte(c) {
  const q = Number(c.quantite) || 1;
  return q > 1 ? `${q} × ${c.produit}` : c.produit;
}

/* -------------------------------------------------------------------------- */
/*  Modèles de messages WhatsApp / SMS                                         */
/* -------------------------------------------------------------------------- */

/**
 * Chaque modèle reçoit les variables v = { client, produit, montant, boutique,
 * adresse, paiement, appels } et retourne un texte court.
 */
const MODELES = {
  confirmation: {
    titre: 'Confirmer la commande',
    texte: (v) => `Bonjour ${v.client}, ici ${v.boutique}. Nous avons bien reçu votre commande : ${v.produit} pour ${v.montant}. Pouvez-vous nous confirmer l'adresse de livraison${v.adresse ? ` (${v.adresse})` : ''} et le moment qui vous arrange ? Merci !`,
  },
  rappel: {
    titre: 'Rappel convenu',
    texte: (v) => `Bonjour ${v.client}, c'est ${v.boutique}. Comme convenu, je reviens vers vous pour votre commande : ${v.produit} (${v.montant}). Êtes-vous disponible pour un petit échange ?`,
  },
  sans_reponse: {
    titre: 'Client qui ne décroche pas',
    texte: (v) => `Bonjour ${v.client}, ici ${v.boutique}. J'ai essayé de vous joindre${v.appels > 0 ? ` (${v.appels} appel${v.appels > 1 ? 's' : ''})` : ''} au sujet de votre commande : ${v.produit} (${v.montant}). Merci de me répondre ici ou de me rappeler pour organiser la livraison.`,
  },
  derniere_relance: {
    titre: 'Dernière relance avant annulation',
    texte: (v) => `Bonjour ${v.client}, sans nouvelles de votre part, votre commande ${v.produit} (${v.montant}) sera annulée sous 24 h. Si vous la souhaitez toujours, répondez simplement à ce message. ${v.boutique}`,
  },
  paiement: {
    titre: 'Paiement en attente',
    texte: (v) => `Bonjour ${v.client}, votre commande ${v.produit} est prête chez ${v.boutique}. Le montant à régler est de ${v.montant}${v.paiement ? `, par ${v.paiement}` : ''}. Envoyez-nous la capture du paiement et nous lançons la livraison. Merci !`,
  },
  livraison: {
    titre: 'Commande livrée : confirmation',
    texte: (v) => `Bonjour ${v.client}, votre commande ${v.produit} (${v.montant}) a été livrée. Pouvez-vous nous confirmer la bonne réception ? Merci pour votre confiance ! ${v.boutique}`,
  },
  paiement_livre: {
    titre: 'Livrée mais pas encore payée',
    texte: (v) => `Bonjour ${v.client}, suite à la livraison de ${v.produit}, il reste ${v.montant} à régler${v.paiement ? ` (${v.paiement})` : ''}. Merci de nous dire quand le paiement pourra être fait. ${v.boutique}`,
  },
  suivi: {
    titre: 'Suivi après livraison (J+3)',
    texte: (v) => `Bonjour ${v.client}, ici ${v.boutique}. Vous avez reçu ${v.produit} il y a quelques jours : tout se passe bien ? Votre avis compte beaucoup pour nous. Merci !`,
  },
};

/** Variables communes à tous les messages d'une commande. */
function variablesMessage(c, parametres = {}, nbAppels = 0) {
  return {
    client: c.nom,
    produit: produitTexte(c),
    montant: formatMontant(c.montant),
    boutique: parametres.nomBoutique || 'notre boutique',
    adresse: [c.adresse, c.ville].filter(Boolean).join(', '),
    paiement: parametres.infoPaiement || '',
    appels: nbAppels,
  };
}

/** Produit un message prêt à envoyer à partir d'un modèle. */
function message(id, v) {
  const m = MODELES[id];
  return { id, titre: m.titre, texte: m.texte(v) };
}

/* -------------------------------------------------------------------------- */
/*  Analyse d'une commande                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Analyse une commande à l'instant « maintenant » et retourne :
 *  - urgent (bool) + raisons (textes)
 *  - rappelEtat : en_retard | maintenant | bientot | aujourdhui | a_venir | null
 *  - propositions : [{ type, titre, detail }] (actions suggérées)
 *  - action : la proposition principale (titre + détail) pour le tableau de bord
 *  - aFaire : true si la commande doit apparaître dans « À faire aujourd'hui »
 *  - priorite : plus le nombre est petit, plus la commande remonte en tête
 *  - messages : messages WhatsApp/SMS adaptés à la situation
 */
function analyser(c, maintenant = Date.now(), parametres = {}) {
  const a = {
    urgent: false,
    raisons: [],
    rappelEtat: null,
    propositions: [],
    action: null,
    aFaire: false,
    priorite: 90,
    nbAppels: 0,
    derniereTentative: null,
    suiviPrevuLe: null,
    info: null,
    messages: [],
  };
  const depuisStatut = maintenant - (Date.parse(c.statutDepuis || c.creeLe) || maintenant);
  const ajouter = (type, titre, detail, priorite) => {
    a.propositions.push({ type, titre, detail, priorite });
  };
  let idsMessages = [];

  switch (c.statut) {
    case 'non_traitee': {
      a.aFaire = true;
      if (depuisStatut > REGLAGES.delaiNonTraiteeUrgent) {
        a.urgent = true;
        a.raisons.push(`Non traitée depuis ${duree(depuisStatut)}`);
        ajouter('traiter', 'Traiter la commande (urgent)', `Reçue il y a ${duree(depuisStatut)}`, 20);
      } else {
        ajouter('traiter', 'Traiter la commande', `Reçue il y a ${duree(depuisStatut)}`, 60);
      }
      idsMessages = ['confirmation'];
      break;
    }

    case 'paiement_attente': {
      if (depuisStatut > REGLAGES.delaiPaiementUrgent) {
        a.urgent = true;
        a.raisons.push(`Paiement en attente depuis ${duree(depuisStatut)}`);
        ajouter('paiement', 'Relancer pour le paiement (urgent)', `En attente depuis ${duree(depuisStatut)}`, 25);
        a.aFaire = true;
      } else if (depuisStatut >= REGLAGES.delaiPaiementAFaire) {
        ajouter('paiement', 'Relancer pour le paiement', `En attente depuis ${duree(depuisStatut)}`, 55);
        a.aFaire = true;
      } else {
        a.info = `Paiement attendu depuis ${duree(depuisStatut)}`;
        a.priorite = 70;
      }
      idsMessages = ['paiement'];
      break;
    }

    case 'a_rappeler': {
      const t = c.rappel ? Date.parse(c.rappel.date) : NaN;
      const note = c.rappel && c.rappel.note ? ` — « ${c.rappel.note} »` : '';
      idsMessages = ['rappel'];
      if (!Number.isFinite(t)) {
        a.aFaire = true;
        ajouter('rappel', 'Fixer une date de rappel', 'Aucune date de rappel enregistrée', 50);
        break;
      }
      const ecart = maintenant - t; // positif = l'heure est passée
      if (ecart >= REGLAGES.toleranceRappel) {
        a.rappelEtat = 'en_retard';
        a.urgent = true;
        a.raisons.push(`Rappel en retard de ${duree(ecart)}`);
        ajouter('rappel', 'Rappel en retard', `Prévu ${formatDateHeure(t, maintenant)} (${duree(ecart)} de retard)${note}`, 0);
      } else if (ecart >= 0) {
        a.rappelEtat = 'maintenant';
        ajouter('rappel', 'Rappeler maintenant', `C'est l'heure du rappel (${fmtHeure.format(t)})${note}`, 5);
      } else if (-ecart <= REGLAGES.rappelBientot) {
        a.rappelEtat = 'bientot';
        ajouter('rappel', `Rappeler à ${fmtHeure.format(t)}`, `Dans ${duree(ecart)}${note}`, 30);
      } else if (memeJour(t, maintenant)) {
        a.rappelEtat = 'aujourdhui';
        ajouter('rappel', `Rappeler à ${fmtHeure.format(t)}`, `Aujourd'hui${note}`, 40);
      } else {
        a.rappelEtat = 'a_venir';
        a.info = `Rappel prévu ${formatDateHeure(t, maintenant)}`;
        a.priorite = 75;
      }
      a.aFaire = a.rappelEtat !== 'a_venir';
      break;
    }

    case 'sans_reponse': {
      const tentatives = Array.isArray(c.tentatives) ? c.tentatives : [];
      const appels = tentatives.filter((x) => x.canal !== 'whatsapp');
      const whatsapp = tentatives.filter((x) => x.canal === 'whatsapp');
      const dates = tentatives.map((x) => Date.parse(x.date)).filter(Number.isFinite);
      const derniere = dates.length ? Math.max(...dates) : null;
      a.nbAppels = appels.length;
      a.derniereTentative = derniere;
      idsMessages = ['sans_reponse'];

      if (appels.length >= REGLAGES.appelsAvantWhatsapp) {
        // Règle 1 : après 3 appels sans réponse → relance WhatsApp
        if (whatsapp.length === 0) {
          ajouter('relance_whatsapp', 'Passer à une relance WhatsApp',
            `${appels.length} appels sans réponse`, 15);
        }
        // Règle 2 : 7 jours après la dernière tentative, toujours rien → annulation
        if (derniere !== null && maintenant - derniere >= REGLAGES.delaiAvantAnnulation) {
          ajouter('annulation', "Proposer l'annulation",
            `Aucune réponse depuis ${duree(maintenant - derniere)} (dernier essai ${formatDateHeure(derniere, maintenant)})`, 12);
          idsMessages = ['derniere_relance', 'sans_reponse'];
        } else if (derniere !== null) {
          a.info = `Annulation proposée à partir du ${formatDateHeure(derniere + REGLAGES.delaiAvantAnnulation, maintenant)} si toujours sans réponse`;
        }
      } else if (derniere === null || maintenant - derniere >= REGLAGES.delaiEntreTentatives) {
        ajouter('tentative', `Nouvelle tentative d'appel (${appels.length + 1}/${REGLAGES.appelsAvantWhatsapp})`,
          derniere ? `Dernier essai ${formatDateHeure(derniere, maintenant)}` : 'Aucun appel enregistré', 45);
      } else {
        a.info = `Prochain essai conseillé ${formatDateHeure(derniere + REGLAGES.delaiEntreTentatives, maintenant)}`;
      }
      a.aFaire = a.propositions.length > 0;
      if (!a.aFaire) a.priorite = 72;
      break;
    }

    case 'livree': {
      const l = c.livraison || {};
      idsMessages = ['livraison'];
      if (l.etat === 'retour') {
        a.info = 'Commande retournée / refusée';
        a.priorite = 85;
        break;
      }
      if (l.paiement !== 'paye') {
        ajouter('paiement_livre', 'Encaisser le paiement', `Livrée, ${formatMontant(c.montant)} non payés`, 35);
        idsMessages.push('paiement_livre');
      }
      if (l.etat === 'livree') {
        if (!l.confirmationClient) {
          ajouter('confirmation', 'Obtenir la confirmation du client', 'Réception pas encore confirmée', 50);
        }
        const livreeLe = Date.parse(l.livreeLe);
        if (Number.isFinite(livreeLe) && !l.suiviFaitLe) {
          a.suiviPrevuLe = livreeLe + REGLAGES.delaiSuiviLivraison;
          if (maintenant >= a.suiviPrevuLe) {
            ajouter('suivi', 'Relance de suivi (J+3)', `Livrée ${formatDateHeure(livreeLe, maintenant)}`, 40);
            idsMessages.unshift('suivi');
          } else {
            a.info = `Relance de suivi prévue ${formatDateHeure(a.suiviPrevuLe, maintenant)}`;
          }
        }
        idsMessages.push('suivi');
      } else {
        a.info = 'En cours de livraison';
      }
      a.aFaire = a.propositions.length > 0;
      if (!a.aFaire) a.priorite = 95;
      break;
    }

    case 'annulee':
    default:
      a.priorite = 99;
  }

  // Proposition principale = la plus prioritaire
  a.propositions.sort((x, y) => x.priorite - y.priorite);
  if (a.propositions.length) {
    a.action = a.propositions[0];
    a.priorite = a.propositions[0].priorite;
  }

  // Messages adaptés à la situation (sans doublon, le plus pertinent en premier)
  const v = variablesMessage(c, parametres, a.nbAppels);
  a.messages = [...new Set(idsMessages)].map((id) => message(id, v));
  return a;
}

/** Ajoute l'analyse à chaque commande et trie : les plus prioritaires en tête. */
function enrichir(commandes, maintenant = Date.now(), parametres = {}) {
  return commandes
    .map((c) => ({ ...c, analyse: analyser(c, maintenant, parametres) }))
    .sort((x, y) => x.analyse.priorite - y.analyse.priorite
      || Date.parse(y.creeLe) - Date.parse(x.creeLe));
}

/** Commandes à traiter aujourd'hui (déjà enrichies), urgentes d'abord. */
function tachesDuJour(commandesEnrichies) {
  return commandesEnrichies
    .filter((c) => c.analyse.aFaire)
    .sort((x, y) => (y.analyse.urgent - x.analyse.urgent) || (x.analyse.priorite - y.analyse.priorite));
}

/* -------------------------------------------------------------------------- */
/*  Indicateurs du tableau de bord                                             */
/* -------------------------------------------------------------------------- */

/**
 * - parStatut : nombre de commandes par statut
 * - montantEnAttente : argent pas encore encaissé (commandes en cours + livrées non payées)
 * - montantEncaisse : livrées et payées
 * - tauxLivraison : livrées / (livrées + annulées), c.-à-d. sur les commandes terminées
 * - tauxLivraisonGlobal : livrées / toutes les commandes
 */
function indicateurs(commandes, commandesEnrichies = null) {
  const parStatut = Object.fromEntries(Object.keys(STATUTS).map((k) => [k, 0]));
  const enAttenteParStatut = Object.fromEntries(Object.keys(STATUTS).map((k) => [k, 0]));
  let montantEnAttente = 0, montantEncaisse = 0;
  for (const c of commandes) {
    if (parStatut[c.statut] !== undefined) parStatut[c.statut]++;
    const m = Number(c.montant) || 0;
    if (['non_traitee', 'paiement_attente', 'a_rappeler', 'sans_reponse'].includes(c.statut)) {
      montantEnAttente += m;
      enAttenteParStatut[c.statut] += m;
    } else if (c.statut === 'livree') {
      const l = c.livraison || {};
      if (l.paiement === 'paye') montantEncaisse += m;
      else if (l.etat !== 'retour') { montantEnAttente += m; enAttenteParStatut.livree += m; }
    }
  }
  const total = commandes.length;
  const terminees = parStatut.livree + parStatut.annulee;
  const urgents = commandesEnrichies ? commandesEnrichies.filter((c) => c.analyse.urgent).length : null;
  return {
    total,
    parStatut,
    montantEnAttente,
    enAttenteParStatut,
    montantEncaisse,
    tauxLivraison: terminees ? Math.round((parStatut.livree / terminees) * 100) : 0,
    tauxLivraisonGlobal: total ? Math.round((parStatut.livree / total) * 100) : 0,
    urgents,
  };
}

module.exports = {
  MINUTE, HEURE, JOUR, FUSEAU,
  STATUTS, ETATS_LIVRAISON, PAIEMENTS, REGLAGES, MODELES,
  normaliserTelephone, formatTelephone, formatTelephoneLocal, lienWhatsApp,
  formatMontant, formatDateHeure, formatDateHeureComplete, duree, debutJour, memeJour, produitTexte,
  analyser, enrichir, tachesDuJour, indicateurs, variablesMessage,
};
