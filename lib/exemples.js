'use strict';
/**
 * ============================================================================
 *  COMMANDES D'EXEMPLE
 * ============================================================================
 *  21 commandes réalistes (Cotonou, Porto-Novo, Abomey-Calavi) couvrant tous
 *  les statuts. Les dates sont calculées PAR RAPPORT À MAINTENANT : après une
 *  réinitialisation, il y a toujours des rappels en retard, des rappels à
 *  venir, des commandes urgentes, des livraisons à suivre, etc.
 * ============================================================================
 */
const R = require('./regles');
const { PARAMETRES_DEFAUT } = require('./commandes');

function genererExemples(maintenant = Date.now()) {
  const H = R.HEURE, J = R.JOUR, M = R.MINUTE;
  const iso = (t) => new Date(t).toISOString();
  const ilYa = (ms) => iso(maintenant - ms);
  const dans = (ms) => iso(maintenant + ms);
  // Demain à 10 h (heure du Bénin)
  const demain10h = iso(R.debutJour(maintenant) + J + 10 * H);

  let n = 0;
  /** Fabrique une commande avec un historique cohérent. */
  const cmd = (d) => {
    n++;
    const creeLe = d.creeLe;
    const statutDepuis = d.statutDepuis || creeLe;
    const historique = [{ date: creeLe, texte: 'Commande créée (Non traitée)' }];
    if (d.statut !== 'non_traitee') {
      historique.push({ date: statutDepuis, texte: `Statut : Non traitée → ${R.STATUTS[d.statut]}` });
    }
    for (const t of d.tentatives || []) {
      historique.push({ date: t.date, texte: t.canal === 'whatsapp' ? 'Relance WhatsApp envoyée' : 'Appel sans réponse' });
    }
    return {
      id: `exemple-${String(n).padStart(2, '0')}`,
      numero: 'CMD-' + String(n).padStart(4, '0'),
      creeLe,
      majLe: statutDepuis,
      nom: d.nom,
      telephone: d.telephone,
      adresse: d.adresse,
      ville: d.ville,
      produit: d.produit,
      quantite: d.quantite || 1,
      montant: d.montant,
      notes: d.notes || '',
      statut: d.statut,
      statutDepuis,
      rappel: d.rappel || null,
      tentatives: (d.tentatives || []).map((t) => ({ note: '', ...t })),
      livraison: d.livraison || null,
      historique: historique.sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
    };
  };

  const commandes = [
    // ---------------- NON TRAITÉE (2 urgentes > 24 h, 2 récentes) ----------------
    cmd({ nom: 'Koffi Agossou', telephone: '+2290197123456', adresse: 'Akpakpa, près du marché Dantokpa', ville: 'Cotonou',
      produit: 'Robe en wax Vlisco', montant: 18500, statut: 'non_traitee', creeLe: ilYa(30 * H) }),
    cmd({ nom: 'Afi Houngbédji', telephone: '+2290166452318', adresse: 'Ouando, derrière le stade', ville: 'Porto-Novo',
      produit: 'Sac à main en cuir', montant: 22000, statut: 'non_traitee', creeLe: ilYa(2 * J + 3 * H),
      notes: 'A demandé la couleur marron.' }),
    cmd({ nom: 'Rodrigue Dossou', telephone: '+2290152987410', adresse: 'Fidjrossè Kpota', ville: 'Cotonou',
      produit: 'Écouteurs Bluetooth', quantite: 2, montant: 15000, statut: 'non_traitee', creeLe: ilYa(3 * H) }),
    cmd({ nom: 'Chimène Akpovi', telephone: '+2290161230987', adresse: 'Cadjèhoun, rue de l\'aéroport', ville: 'Cotonou',
      produit: 'Perruque brésilienne 18 pouces', montant: 45000, statut: 'non_traitee', creeLe: ilYa(45 * M) }),

    // ---------------- PAIEMENT EN ATTENTE (1 urgente > 48 h, 1 à relancer, 1 récente) ----------------
    cmd({ nom: 'Sèna Hounkpatin', telephone: '+2290190874512', adresse: 'Gbégamey, près de la pharmacie Camp Guézo', ville: 'Cotonou',
      produit: 'Montre connectée', montant: 27500, statut: 'paiement_attente', creeLe: ilYa(4 * J), statutDepuis: ilYa(3 * J + 2 * H) }),
    cmd({ nom: 'Fifamè Adjovi', telephone: '+2290167341209', adresse: 'Tokpota', ville: 'Porto-Novo',
      produit: 'Ventilateur rechargeable', montant: 32000, statut: 'paiement_attente', creeLe: ilYa(2 * J), statutDepuis: ilYa(30 * H) }),
    cmd({ nom: 'Mathieu Gbaguidi', telephone: '+2290196550281', adresse: 'Zogbo, carrefour Saint-Jean', ville: 'Cotonou',
      produit: 'Chaussures homme en cuir', montant: 25000, statut: 'paiement_attente', creeLe: ilYa(8 * H), statutDepuis: ilYa(5 * H) }),

    // ---------------- À RAPPELER (en retard, en retard depuis hier, bientôt, demain) ----------------
    cmd({ nom: 'Nadège Ahouansou', telephone: '+2290164782035', adresse: 'Haie Vive', ville: 'Cotonou',
      produit: 'Ensemble pagne + foulard', montant: 21000, statut: 'a_rappeler', creeLe: ilYa(26 * H), statutDepuis: ilYa(20 * H),
      rappel: { date: ilYa(2 * H), note: 'Veut savoir si la taille L est disponible' } }),
    cmd({ nom: 'Romaric Zinsou', telephone: '+2290153091846', adresse: 'Djègan-Kpèvi', ville: 'Porto-Novo',
      produit: 'Téléphone Tecno Spark (reconditionné)', montant: 68000, statut: 'a_rappeler', creeLe: ilYa(3 * J), statutDepuis: ilYa(2 * J),
      rappel: { date: ilYa(22 * H), note: 'Attend son salaire, rappeler pour fixer la livraison' } }),
    cmd({ nom: 'Gildas Tossou', telephone: '+2290197440615', adresse: 'Agla, les Pylônes', ville: 'Cotonou',
      produit: 'Parfum Oud 100 ml', montant: 14500, statut: 'a_rappeler', creeLe: ilYa(6 * H), statutDepuis: ilYa(5 * H),
      rappel: { date: dans(40 * M), note: 'Au bureau, préfère être appelé après sa réunion' } }),
    cmd({ nom: 'Prisca Kiki', telephone: '+2290162918374', adresse: 'Avassa', ville: 'Porto-Novo',
      produit: 'Beurre de karité bio (lot de 3)', quantite: 3, montant: 9000, statut: 'a_rappeler', creeLe: ilYa(1 * J), statutDepuis: ilYa(20 * H),
      rappel: { date: demain10h, note: 'Confirmer l\'adresse de livraison' } }),

    // ---------------- SANS RÉPONSE (1 appel ; 3 appels → WhatsApp ; WhatsApp envoyé ; 7 jours → annulation) ----------------
    cmd({ nom: 'Bérénice Dégbé', telephone: '+2290158620473', adresse: 'Vèdoko', ville: 'Cotonou',
      produit: 'Blender multifonction', montant: 19500, statut: 'sans_reponse', creeLe: ilYa(1 * J), statutDepuis: ilYa(5 * H),
      tentatives: [{ date: ilYa(5 * H), canal: 'appel' }] }),
    cmd({ nom: 'Cyrille Avocè', telephone: '+2290169057321', adresse: 'Godomey Togoudo', ville: 'Abomey-Calavi',
      produit: 'Casque audio sans fil', montant: 23000, statut: 'sans_reponse', creeLe: ilYa(3 * J), statutDepuis: ilYa(2 * J + 4 * H),
      tentatives: [
        { date: ilYa(2 * J + 4 * H), canal: 'appel' },
        { date: ilYa(1 * J + 6 * H), canal: 'appel' },
        { date: ilYa(4 * H), canal: 'appel' },
      ] }),
    cmd({ nom: 'Edwige Sossou', telephone: '+2290195318264', adresse: 'Houinmè', ville: 'Porto-Novo',
      produit: 'Robe de soirée en bazin', montant: 35000, statut: 'sans_reponse', creeLe: ilYa(6 * J), statutDepuis: ilYa(5 * J),
      tentatives: [
        { date: ilYa(5 * J), canal: 'appel' },
        { date: ilYa(4 * J + 3 * H), canal: 'appel' },
        { date: ilYa(3 * J + 2 * H), canal: 'appel' },
        { date: ilYa(2 * J), canal: 'whatsapp' },
      ] }),
    cmd({ nom: 'Hermann Hounsou', telephone: '+2290151274980', adresse: 'Sainte-Rita', ville: 'Cotonou',
      produit: 'Power bank 20 000 mAh', montant: 12000, statut: 'sans_reponse', creeLe: ilYa(12 * J), statutDepuis: ilYa(11 * J),
      tentatives: [
        { date: ilYa(11 * J), canal: 'appel' },
        { date: ilYa(10 * J + 5 * H), canal: 'appel' },
        { date: ilYa(9 * J + 2 * H), canal: 'appel' },
        { date: ilYa(8 * J + 3 * H), canal: 'whatsapp' },
      ] }),

    // ---------------- LIVRÉE (aujourd'hui ; J+3 suivi dû ; non payée ; tout est fait) ----------------
    cmd({ nom: 'Murielle Agbo', telephone: '+2290198032617', adresse: 'Jéricho', ville: 'Cotonou',
      produit: 'Kit de maquillage', montant: 16000, statut: 'livree', creeLe: ilYa(2 * J), statutDepuis: ilYa(3 * H),
      livraison: { etat: 'livree', livreeLe: ilYa(3 * H), paiement: 'paye', confirmationClient: false, confirmeLe: null, suiviFaitLe: null } }),
    cmd({ nom: 'Ulrich Kpadonou', telephone: '+2290166209158', adresse: 'Dowa', ville: 'Porto-Novo',
      produit: 'Chemise en wax homme', quantite: 2, montant: 24000, statut: 'livree', creeLe: ilYa(6 * J), statutDepuis: ilYa(3 * J + 5 * H),
      livraison: { etat: 'livree', livreeLe: ilYa(3 * J + 5 * H), paiement: 'paye', confirmationClient: true, confirmeLe: ilYa(3 * J + 4 * H), suiviFaitLe: null } }),
    cmd({ nom: 'Rachidatou Bello', telephone: '+2290159871402', adresse: 'Ganhi, près de la BOA', ville: 'Cotonou',
      produit: 'Mèches naturelles (lot)', montant: 13500, statut: 'livree', creeLe: ilYa(7 * J), statutDepuis: ilYa(5 * J),
      livraison: { etat: 'livree', livreeLe: ilYa(5 * J), paiement: 'non_paye', confirmationClient: true, confirmeLe: ilYa(5 * J), suiviFaitLe: null },
      notes: 'Paiement promis à la fin du mois.' }),
    cmd({ nom: 'Yannick Fagla', telephone: '+2290193460758', adresse: 'Fidjrossè Plage', ville: 'Cotonou',
      produit: 'Montre classique', montant: 29000, statut: 'livree', creeLe: ilYa(14 * J), statutDepuis: ilYa(10 * J),
      livraison: { etat: 'livree', livreeLe: ilYa(10 * J), paiement: 'paye', confirmationClient: true, confirmeLe: ilYa(10 * J), suiviFaitLe: ilYa(7 * J) } }),

    // ---------------- ANNULÉE ----------------
    cmd({ nom: 'Josiane Houéssou', telephone: '+2290164019283', adresse: 'Agontinkon', ville: 'Cotonou',
      produit: 'Sandales tressées', montant: 8500, statut: 'annulee', creeLe: ilYa(9 * J), statutDepuis: ilYa(6 * J),
      notes: 'A trouvé moins cher ailleurs.' }),
    cmd({ nom: 'Serge Ahokpè', telephone: '+2290152663097', adresse: 'Hounsouko', ville: 'Porto-Novo',
      produit: 'Fer à repasser à vapeur', montant: 11000, statut: 'annulee', creeLe: ilYa(15 * J), statutDepuis: ilYa(13 * J),
      notes: 'Numéro injoignable après 7 jours.' }),
  ];

  return { version: 1, parametres: { ...PARAMETRES_DEFAUT }, compteur: commandes.length, commandes };
}

module.exports = { genererExemples };
