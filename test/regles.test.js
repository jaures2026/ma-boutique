'use strict';
/** Tests des règles métier. Lancer :  npm test */
process.env.TZ = 'Africa/Porto-Novo';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/regles');
const C = require('../lib/commandes');
const { genererExemples } = require('../lib/exemples');
const { versCSV } = require('../lib/csv');

const { HEURE, JOUR, MINUTE } = R;
const MAINTENANT = Date.parse('2026-12-11T10:00:00Z'); // 11 h au Bénin
const ilYa = (ms) => new Date(MAINTENANT - ms).toISOString();

const base = (extra) => ({
  id: 'x', numero: 'CMD-0001', nom: 'Koffi Agossou', telephone: '+2290197123456',
  adresse: 'Akpakpa', ville: 'Cotonou', produit: 'Robe en wax', quantite: 1, montant: 18500,
  creeLe: ilYa(HEURE), statutDepuis: ilYa(HEURE), statut: 'non_traitee', tentatives: [], ...extra,
});

test('téléphone : formats béninois acceptés et normalisés', () => {
  assert.equal(R.normaliserTelephone('01 97 12 34 56'), '+2290197123456');
  assert.equal(R.normaliserTelephone('+229 01 97 12 34 56'), '+2290197123456');
  assert.equal(R.normaliserTelephone('00229 0197123456'), '+2290197123456');
  assert.equal(R.normaliserTelephone('229-01-97-12-34-56'), '+2290197123456');
  assert.equal(R.normaliserTelephone('97 12 34 56'), '+2290197123456'); // ancien format 8 chiffres
  assert.equal(R.normaliserTelephone('0297123456'), null);
  assert.equal(R.normaliserTelephone('12345'), null);
  assert.equal(R.formatTelephone('+2290197123456'), '+229 01 97 12 34 56');
  assert.equal(R.lienWhatsApp('01 97 12 34 56', 'Bonjour à vous'), 'https://wa.me/2290197123456?text=Bonjour%20%C3%A0%20vous');
});

test('montants en FCFA sans décimales', () => {
  assert.equal(R.formatMontant(1234567), '1 234 567 FCFA');
  assert.equal(R.formatMontant(500), '500 FCFA');
  assert.equal(C.lireMontant('15 000'), 15000);
  assert.equal(C.lireMontant('15000 FCFA'), 15000);
  assert.throws(() => C.lireMontant('15000,50'), /sans décimales/);
  assert.throws(() => C.lireMontant(12.5), /sans décimales/);
});

test('urgent : « Non traitée » depuis plus de 24 h', () => {
  assert.equal(R.analyser(base({ statutDepuis: ilYa(23 * HEURE) }), MAINTENANT).urgent, false);
  const a = R.analyser(base({ statutDepuis: ilYa(25 * HEURE) }), MAINTENANT);
  assert.equal(a.urgent, true);
  assert.equal(a.aFaire, true);
});

test('urgent : « Paiement en attente » depuis plus de 48 h', () => {
  assert.equal(R.analyser(base({ statut: 'paiement_attente', statutDepuis: ilYa(47 * HEURE) }), MAINTENANT).urgent, false);
  assert.equal(R.analyser(base({ statut: 'paiement_attente', statutDepuis: ilYa(49 * HEURE) }), MAINTENANT).urgent, true);
});

test('rappel : à venir → bientôt → maintenant (en tête) → en retard (urgent)', () => {
  const rappel = (ms) => base({ statut: 'a_rappeler', rappel: { date: new Date(MAINTENANT + ms).toISOString(), note: '' } });
  assert.equal(R.analyser(rappel(2 * JOUR), MAINTENANT).rappelEtat, 'a_venir');
  assert.equal(R.analyser(rappel(2 * JOUR), MAINTENANT).aFaire, false);
  assert.equal(R.analyser(rappel(3 * HEURE), MAINTENANT).rappelEtat, 'aujourdhui');
  assert.equal(R.analyser(rappel(30 * MINUTE), MAINTENANT).rappelEtat, 'bientot');
  const maintenant = R.analyser(rappel(-5 * MINUTE), MAINTENANT);
  assert.equal(maintenant.rappelEtat, 'maintenant');
  assert.equal(maintenant.urgent, false);
  const retard = R.analyser(rappel(-2 * HEURE), MAINTENANT);
  assert.equal(retard.rappelEtat, 'en_retard');
  assert.equal(retard.urgent, true);
  assert.equal(retard.priorite, 0); // tout en haut
});

test('sans réponse : 3 appels → WhatsApp ; 7 jours après la dernière tentative → annulation', () => {
  const t = (ms, canal = 'appel') => ({ date: ilYa(ms), canal });
  const a1 = R.analyser(base({ statut: 'sans_reponse', tentatives: [t(5 * HEURE), t(4 * HEURE)] }), MAINTENANT);
  assert.equal(a1.nbAppels, 2);
  assert.deepEqual(a1.propositions.map((p) => p.type), ['tentative']);

  const a2 = R.analyser(base({ statut: 'sans_reponse', tentatives: [t(3 * JOUR), t(2 * JOUR), t(1 * JOUR)] }), MAINTENANT);
  assert.deepEqual(a2.propositions.map((p) => p.type), ['relance_whatsapp']);

  const a3 = R.analyser(base({ statut: 'sans_reponse', tentatives: [t(5 * JOUR), t(4 * JOUR), t(3 * JOUR), t(2 * JOUR, 'whatsapp')] }), MAINTENANT);
  assert.deepEqual(a3.propositions, []);
  assert.match(a3.info, /Annulation proposée/);

  const a4 = R.analyser(base({ statut: 'sans_reponse', tentatives: [t(10 * JOUR), t(9 * JOUR), t(8 * JOUR), t(7 * JOUR + HEURE, 'whatsapp')] }), MAINTENANT);
  assert.deepEqual(a4.propositions.map((p) => p.type), ['annulation']);
  assert.equal(a4.messages[0].id, 'derniere_relance');
});

test('livrée : paiement, confirmation et relance de suivi à J+3', () => {
  const liv = (ms, extra = {}) => base({ statut: 'livree', livraison: {
    etat: 'livree', livreeLe: ilYa(ms), paiement: 'paye', confirmationClient: true, suiviFaitLe: null, ...extra } });
  assert.deepEqual(R.analyser(liv(2 * JOUR), MAINTENANT).propositions, []);
  assert.deepEqual(R.analyser(liv(3 * JOUR + HEURE), MAINTENANT).propositions.map((p) => p.type), ['suivi']);
  assert.deepEqual(R.analyser(liv(4 * JOUR, { suiviFaitLe: ilYa(JOUR) }), MAINTENANT).propositions, []);
  const nonPaye = R.analyser(liv(HEURE, { paiement: 'non_paye', confirmationClient: false }), MAINTENANT);
  assert.deepEqual(nonPaye.propositions.map((p) => p.type), ['paiement_livre', 'confirmation']);
});

test('messages : nom du client, produit et montant présents', () => {
  for (const statut of ['non_traitee', 'paiement_attente', 'a_rappeler', 'sans_reponse', 'livree']) {
    const c = base({ statut, quantite: 2, rappel: { date: ilYa(0), note: '' },
      livraison: { etat: 'livree', livreeLe: ilYa(4 * JOUR), paiement: 'non_paye' } });
    const a = R.analyser(c, MAINTENANT, { nomBoutique: 'Chez Afi', infoPaiement: 'MTN MoMo' });
    assert.ok(a.messages.length > 0, statut);
    for (const m of a.messages) {
      assert.match(m.texte, /Koffi Agossou/, `${statut}/${m.id}`);
      if (m.id !== 'suivi') assert.match(m.texte, /18 500 FCFA/, `${statut}/${m.id}`);
      assert.match(m.texte, /2 × Robe en wax/, `${statut}/${m.id}`);
    }
  }
});

test('indicateurs : comptes par statut, montant en attente, taux de livraison', () => {
  const cmds = [
    base({ statut: 'non_traitee', montant: 1000 }),
    base({ statut: 'paiement_attente', montant: 2000 }),
    base({ statut: 'livree', montant: 4000, livraison: { etat: 'livree', paiement: 'non_paye' } }),
    base({ statut: 'livree', montant: 8000, livraison: { etat: 'livree', paiement: 'paye' } }),
    base({ statut: 'livree', montant: 8000, livraison: { etat: 'livree', paiement: 'paye' } }),
    base({ statut: 'annulee', montant: 16000 }),
  ];
  const k = R.indicateurs(cmds);
  assert.equal(k.parStatut.livree, 3);
  assert.equal(k.montantEnAttente, 7000);
  assert.equal(k.montantEncaisse, 16000);
  assert.equal(k.tauxLivraison, 75); // 3 livrées / 4 terminées
  assert.equal(k.tauxLivraisonGlobal, 50);
});

test('commandes : création, validation et changements de statut', () => {
  const d = { compteur: 0, commandes: [] };
  assert.throws(() => C.creerCommande(d, { nom: 'A', telephone: '123', produit: 'P', montant: '1000' }), /Numéro invalide/);
  assert.throws(() => C.creerCommande(d, { nom: '', telephone: '0197123456', produit: 'P', montant: '1000' }), /nom du client/);
  assert.throws(() => C.creerCommande(d, { nom: 'A', telephone: '0197123456', produit: 'P', montant: '1000', statut: 'a_rappeler' }), /date et l'heure/);
  const c = C.creerCommande(d, { nom: 'Afi', telephone: '0166452318', produit: 'Sac', montant: '22 000' }, MAINTENANT);
  assert.equal(c.numero, 'CMD-0001');
  assert.equal(c.telephone, '+2290166452318');
  assert.equal(c.montant, 22000);

  C.modifierCommande(c, { statut: 'sans_reponse', tentativeImmediate: true }, MAINTENANT);
  assert.equal(c.tentatives.length, 1);
  assert.throws(() => C.ajouterTentative(c, { date: new Date(MAINTENANT + JOUR).toISOString() }, MAINTENANT), /futur/);

  // Une erreur de validation ne modifie rien
  assert.throws(() => C.modifierCommande(c, { montant: 'abc', nom: 'Changé' }, MAINTENANT));
  assert.equal(c.nom, 'Afi');

  C.modifierCommande(c, { statut: 'livree', livraison: { paiement: 'paye' } }, MAINTENANT);
  assert.equal(c.livraison.etat, 'livree');
  assert.equal(c.livraison.paiement, 'paye');
  C.marquerSuiviFait(c, MAINTENANT);
  assert.ok(c.livraison.suiviFaitLe);
});

test('exemples : ~20 commandes, tous les statuts, rappels passés et à venir, urgences', () => {
  const d = C.normaliserDonnees(genererExemples(MAINTENANT));
  assert.ok(d.commandes.length >= 20);
  for (const s of Object.keys(R.STATUTS)) assert.ok(d.commandes.some((c) => c.statut === s), s);
  const e = R.enrichir(d.commandes, MAINTENANT, d.parametres);
  const etats = e.map((c) => c.analyse.rappelEtat).filter(Boolean);
  assert.ok(etats.includes('en_retard'));
  assert.ok(etats.includes('bientot'));
  assert.ok(etats.includes('a_venir'));
  const types = e.flatMap((c) => c.analyse.propositions.map((p) => p.type));
  for (const t of ['relance_whatsapp', 'annulation', 'suivi', 'paiement_livre', 'tentative']) assert.ok(types.includes(t), t);
  assert.ok(e.filter((c) => c.analyse.urgent).length >= 4);
  assert.equal(e[0].analyse.rappelEtat, 'en_retard'); // le rappel en retard est en tête
});

test('CSV : séparateur ;, BOM, téléphone lisible, anti-formules', () => {
  const csv = versCSV([base({ nom: '=SOMME(A1)', notes: 'ligne "1"; ligne 2' })]);
  assert.ok(csv.startsWith('﻿Numéro;'));
  assert.match(csv, /01 97 12 34 56/);
  assert.match(csv, /'=SOMME\(A1\)/);
  assert.match(csv, /"ligne ""1""; ligne 2"/);
});
