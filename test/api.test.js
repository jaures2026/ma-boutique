'use strict';
/**
 * Test de bout en bout : démarre le vrai serveur sur un port libre avec un
 * dossier de données temporaire, puis appelle chaque fonction de l'API.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-boutique-test-'));
let serveur;

async function req(methode, url, corps) {
  const r = await fetch(BASE + url, {
    method: methode,
    headers: corps ? { 'Content-Type': 'application/json' } : {},
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const type = r.headers.get('content-type') || '';
  return { statut: r.status, entetes: r.headers, corps: type.includes('json') ? await r.json() : await r.text() };
}

test.before(async () => {
  serveur = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dossier, HOTE: '127.0.0.1' },
    stdio: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/api/etat'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('Le serveur n\'a pas démarré');
});

test.after(() => {
  serveur.kill();
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('premier démarrage : exemples créés sur le disque', async () => {
  const { corps } = await req('GET', '/api/etat');
  assert.ok(corps.commandes.length >= 20);
  assert.ok(corps.taches.length > 0);
  assert.ok(fs.existsSync(path.join(dossier, 'boutique.json')));
  assert.equal(corps.commandes[0].analyse.rappelEtat, 'en_retard');
});

test('page d\'accueil et fichiers de l\'interface servis', async () => {
  const r = await req('GET', '/');
  assert.equal(r.statut, 200);
  assert.match(r.corps, /Ma Boutique/);
  assert.equal((await req('GET', '/app.js')).statut, 200);
  assert.equal((await req('GET', '/../server.js')).statut, 404);
});

test('cycle complet d\'une commande', async () => {
  let r = await req('POST', '/api/commandes', { nom: 'Test Client', telephone: '01 61 00 00 01', produit: 'Pagne', montant: '12 500' });
  assert.equal(r.statut, 201);
  const id = r.corps.id;
  const trouver = (etat) => etat.commandes.find((c) => c.id === id);

  r = await req('POST', '/api/commandes', { nom: 'X', telephone: '0261', produit: 'P', montant: '1' });
  assert.equal(r.statut, 400);
  assert.match(r.corps.erreur, /Numéro invalide/);

  // À rappeler
  const dans1h = new Date(Date.now() + 3600000).toISOString();
  r = await req('PUT', `/api/commandes/${id}`, { statut: 'a_rappeler', rappelDate: dans1h, rappelNote: 'après 17 h' });
  assert.equal(trouver(r.corps.etat).rappel.note, 'après 17 h');

  // Sans réponse : 3 appels → WhatsApp
  r = await req('PUT', `/api/commandes/${id}`, { statut: 'sans_reponse', tentativeImmediate: true });
  await req('POST', `/api/commandes/${id}/tentatives`, { canal: 'appel', date: new Date(Date.now() - 60000).toISOString() });
  r = await req('POST', `/api/commandes/${id}/tentatives`, { canal: 'appel' });
  assert.equal(trouver(r.corps.etat).analyse.propositions[0].type, 'relance_whatsapp');
  r = await req('DELETE', `/api/commandes/${id}/tentatives/0`);
  assert.equal(trouver(r.corps.etat).tentatives.length, 2);

  // Livrée → payé, confirmé, suivi
  r = await req('PUT', `/api/commandes/${id}`, { statut: 'livree', livraison: { etat: 'livree', paiement: 'non_paye' } });
  assert.deepEqual(trouver(r.corps.etat).analyse.propositions.map((p) => p.type), ['paiement_livre', 'confirmation']);
  r = await req('PUT', `/api/commandes/${id}`, { livraison: { paiement: 'paye', confirmationClient: true } });
  assert.deepEqual(trouver(r.corps.etat).analyse.propositions, []);
  r = await req('POST', `/api/commandes/${id}/suivi`);
  assert.ok(trouver(r.corps.etat).livraison.suiviFaitLe);

  // Les données sont bien sur le disque
  const disque = JSON.parse(fs.readFileSync(path.join(dossier, 'boutique.json'), 'utf8'));
  assert.equal(disque.commandes.find((c) => c.id === id).livraison.paiement, 'paye');

  r = await req('DELETE', `/api/commandes/${id}`);
  assert.equal(trouver(r.corps.etat), undefined);
});

test('paramètres, export CSV, sauvegarde, restauration, réinitialisation', async () => {
  let r = await req('PUT', '/api/parametres', { nomBoutique: 'Chez Afi' });
  assert.equal(r.corps.etat.parametres.nomBoutique, 'Chez Afi');

  r = await req('GET', '/api/export.csv');
  assert.match(r.entetes.get('content-disposition'), /attachment; filename="commandes-.*\.csv"/);
  assert.match(r.corps, /Numéro;Créée le;Client/);

  r = await req('GET', '/api/sauvegarde.json');
  assert.match(r.entetes.get('content-disposition'), /sauvegarde-boutique-.*\.json/);
  const sauvegarde = r.corps; // déjà décodé (réponse JSON)
  const nb = sauvegarde.commandes.length;

  await req('POST', '/api/commandes', { nom: 'En trop', telephone: '0161000002', produit: 'P', montant: 1000 });
  r = await req('POST', '/api/restauration', sauvegarde);
  assert.equal(r.corps.nombre, nb);

  r = await req('POST', '/api/restauration', { pasDesCommandes: true });
  assert.equal(r.statut, 400);
  assert.equal((await req('GET', '/api/etat')).corps.commandes.length, nb); // rien n'a été perdu

  r = await req('POST', '/api/reinitialiser');
  assert.equal(r.corps.etat.commandes.length, 21);
  assert.equal(r.corps.etat.parametres.nomBoutique, 'Chez Afi');
  assert.ok(fs.readdirSync(path.join(dossier, 'sauvegardes')).some((f) => f.includes('avant-reinitialisation')));
});
