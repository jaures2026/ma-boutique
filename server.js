'use strict';
/**
 * ============================================================================
 *  MA BOUTIQUE — serveur web
 * ============================================================================
 *  Démarrage :  npm start   (ou  node server.js)
 *  Puis ouvrir  http://localhost:3000  dans le navigateur.
 *
 *  Aucune dépendance : uniquement les modules intégrés à Node.js.
 *
 *  Variables d'environnement facultatives (aucune n'est nécessaire) :
 *    PORT=3000            port d'écoute
 *    DATA_DIR=./data      dossier des données
 *    MOT_DE_PASSE=xxx     active une protection par mot de passe (utile en ligne)
 *    HOTE=0.0.0.0         adresse d'écoute (0.0.0.0 = accessible depuis le téléphone)
 * ============================================================================
 */

// Toutes les dates sont calculées à l'heure du Bénin, même sur un serveur à l'étranger.
process.env.TZ = process.env.TZ || 'Africa/Porto-Novo';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const R = require('./lib/regles');
const C = require('./lib/commandes');
const { Store } = require('./lib/store');
const { genererExemples } = require('./lib/exemples');
const { versCSV } = require('./lib/csv');

const PORT = Number(process.env.PORT) || 3000;
const HOTE = process.env.HOTE || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const MOT_DE_PASSE = process.env.MOT_DE_PASSE || '';
const DOSSIER_PUBLIC = path.join(__dirname, 'public');
const TAILLE_MAX_REQUETE = 20 * 1024 * 1024; // 20 Mo (restauration d'une grosse sauvegarde)

const store = new Store(DATA_DIR, () => genererExemples(Date.now()));

/* -------------------------------------------------------------------------- */
/*  Petits outils HTTP                                                         */
/* -------------------------------------------------------------------------- */

class ErreurHttp extends Error {
  constructor(statusCode, message) { super(message); this.statusCode = statusCode; }
}

function envoyerJSON(res, statut, objet) {
  const corps = JSON.stringify(objet);
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(corps);
}

function envoyerFichierTelecharge(res, nomFichier, type, contenu) {
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Disposition': `attachment; filename="${nomFichier}"`,
    'Cache-Control': 'no-store',
  });
  res.end(contenu);
}

/** Lit le corps JSON d'une requête. */
function lireCorps(req) {
  return new Promise((resolve, reject) => {
    const morceaux = [];
    let taille = 0;
    req.on('data', (m) => {
      taille += m.length;
      if (taille > TAILLE_MAX_REQUETE) {
        reject(new ErreurHttp(413, 'Fichier trop volumineux (20 Mo maximum).'));
        req.destroy();
      } else morceaux.push(m);
    });
    req.on('end', () => {
      if (!morceaux.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(morceaux).toString('utf8').replace(/^﻿/, '')));
      } catch {
        reject(new ErreurHttp(400, 'Données reçues illisibles (JSON invalide).'));
      }
    });
    req.on('error', reject);
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/** Sert les fichiers de l'interface (dossier public/). */
function servirFichier(req, res, chemin) {
  const relatif = chemin === '/' ? '/index.html' : decodeURIComponent(chemin);
  const complet = path.normalize(path.join(DOSSIER_PUBLIC, relatif));
  if (!complet.startsWith(DOSSIER_PUBLIC + path.sep)) throw new ErreurHttp(403, 'Accès refusé.');
  fs.readFile(complet, (err, contenu) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Page introuvable');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(complet)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(contenu);
  });
}

/** Protection facultative par mot de passe (authentification HTTP Basic). */
function autorise(req) {
  if (!MOT_DE_PASSE) return true;
  const entete = req.headers.authorization || '';
  if (!entete.startsWith('Basic ')) return false;
  const [, mdp = ''] = Buffer.from(entete.slice(6), 'base64').toString('utf8').split(':');
  const a = crypto.createHash('sha256').update(mdp).digest();
  const b = crypto.createHash('sha256').update(MOT_DE_PASSE).digest();
  return crypto.timingSafeEqual(a, b);
}

/* -------------------------------------------------------------------------- */
/*  Données envoyées à l'interface                                             */
/* -------------------------------------------------------------------------- */

function trouverCommande(id) {
  const c = store.donnees.commandes.find((x) => x.id === id);
  if (!c) throw new ErreurHttp(404, 'Commande introuvable (elle a peut-être été supprimée).');
  return c;
}

/** Tout ce dont l'interface a besoin, en une seule réponse. */
function etatComplet() {
  const maintenant = Date.now();
  const { parametres, commandes } = store.donnees;
  const enrichies = R.enrichir(commandes, maintenant, parametres);
  return {
    maintenant: new Date(maintenant).toISOString(),
    parametres,
    statuts: R.STATUTS,
    etatsLivraison: R.ETATS_LIVRAISON,
    paiements: R.PAIEMENTS,
    reglages: R.REGLAGES,
    commandes: enrichies,
    taches: R.tachesDuJour(enrichies).map((c) => c.id),
    indicateurs: R.indicateurs(commandes, enrichies),
  };
}

/** Enregistre puis renvoie l'état complet à jour. */
function enregistrerEtRepondre(res, statut = 200, extra = {}) {
  store.enregistrer();
  envoyerJSON(res, statut, { ok: true, ...extra, etat: etatComplet() });
}

function nomFichierDate(prefixe, ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${prefixe}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}h${p(d.getMinutes())}.${ext}`;
}

/* -------------------------------------------------------------------------- */
/*  Routes de l'API                                                            */
/* -------------------------------------------------------------------------- */

async function api(req, res, chemin, url) {
  store.rafraichir();
  const m = req.method;
  const seg = chemin.split('/').filter(Boolean).slice(1); // sans "api"

  // GET /api/etat — toutes les données + analyse + tableau de bord
  if (m === 'GET' && seg[0] === 'etat') return envoyerJSON(res, 200, etatComplet());

  // POST /api/commandes — nouvelle commande
  if (m === 'POST' && seg[0] === 'commandes' && seg.length === 1) {
    const c = C.creerCommande(store.donnees, await lireCorps(req));
    return enregistrerEtRepondre(res, 201, { id: c.id });
  }

  if (seg[0] === 'commandes' && seg[1]) {
    const c = trouverCommande(seg[1]);

    // PUT /api/commandes/:id — modifier (fiche, statut, rappel, livraison)
    if (m === 'PUT' && seg.length === 2) {
      C.modifierCommande(c, await lireCorps(req));
      return enregistrerEtRepondre(res);
    }
    // DELETE /api/commandes/:id — supprimer
    if (m === 'DELETE' && seg.length === 2) {
      store.donnees.commandes = store.donnees.commandes.filter((x) => x.id !== c.id);
      return enregistrerEtRepondre(res);
    }
    // POST /api/commandes/:id/tentatives — ajouter une tentative (appel / whatsapp)
    if (m === 'POST' && seg[2] === 'tentatives' && seg.length === 3) {
      C.ajouterTentative(c, await lireCorps(req));
      return enregistrerEtRepondre(res);
    }
    // DELETE /api/commandes/:id/tentatives/:index — retirer une tentative saisie par erreur
    if (m === 'DELETE' && seg[2] === 'tentatives' && seg.length === 4) {
      C.supprimerTentative(c, Number(seg[3]));
      return enregistrerEtRepondre(res);
    }
    // POST /api/commandes/:id/suivi — relance de suivi J+3 effectuée
    if (m === 'POST' && seg[2] === 'suivi' && seg.length === 3) {
      C.marquerSuiviFait(c);
      return enregistrerEtRepondre(res);
    }
  }

  // PUT /api/parametres — nom de la boutique, moyen de paiement
  if (m === 'PUT' && seg[0] === 'parametres') {
    store.donnees.parametres = C.lireParametres({ ...store.donnees.parametres, ...(await lireCorps(req)) });
    return enregistrerEtRepondre(res);
  }

  // GET /api/export.csv — export tableur
  if (m === 'GET' && seg[0] === 'export.csv') {
    const enrichies = R.enrichir(store.donnees.commandes, Date.now(), store.donnees.parametres)
      .sort((a, b) => Date.parse(b.creeLe) - Date.parse(a.creeLe));
    return envoyerFichierTelecharge(res, nomFichierDate('commandes', 'csv'), 'text/csv; charset=utf-8', versCSV(enrichies));
  }

  // GET /api/sauvegarde.json — sauvegarde complète téléchargeable
  if (m === 'GET' && seg[0] === 'sauvegarde.json') {
    const contenu = JSON.stringify({ ...store.donnees, exporteLe: new Date().toISOString(), application: 'ma-boutique' }, null, 2);
    return envoyerFichierTelecharge(res, nomFichierDate('sauvegarde-boutique', 'json'), 'application/json; charset=utf-8', contenu);
  }

  // POST /api/restauration — remplace toutes les données par une sauvegarde
  if (m === 'POST' && seg[0] === 'restauration') {
    const brut = await lireCorps(req);
    store.remplacer(brut, 'restauration');
    return envoyerJSON(res, 200, { ok: true, nombre: store.donnees.commandes.length, etat: etatComplet() });
  }

  // POST /api/reinitialiser — remet les commandes d'exemple
  if (m === 'POST' && seg[0] === 'reinitialiser') {
    const exemples = genererExemples(Date.now());
    exemples.parametres = store.donnees.parametres; // on garde le nom de la boutique
    store.remplacer(exemples, 'reinitialisation');
    return envoyerJSON(res, 200, { ok: true, etat: etatComplet() });
  }

  throw new ErreurHttp(404, 'Adresse d\'API inconnue.');
}

/* -------------------------------------------------------------------------- */
/*  Serveur                                                                    */
/* -------------------------------------------------------------------------- */

const serveur = http.createServer(async (req, res) => {
  try {
    // Vérification de bon fonctionnement pour l'hébergeur (Render…) : sans mot de passe, sans aucune donnée
    if (req.url === '/sante') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('ok');
    }
    if (!autorise(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Ma Boutique", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Mot de passe requis.');
    }
    const url = new URL(req.url, 'http://localhost');
    const chemin = url.pathname;
    if (chemin.startsWith('/api/')) return await api(req, res, chemin, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ErreurHttp(405, 'Méthode non autorisée.');
    return servirFichier(req, res, chemin);
  } catch (e) {
    const statut = e.statusCode || 500;
    if (statut === 500) console.error(e);
    if (!res.headersSent) envoyerJSON(res, statut, { ok: false, erreur: statut === 500 ? 'Erreur interne : ' + e.message : e.message });
  }
});

/** Adresses du réseau local (pour ouvrir l'application depuis le téléphone). */
function adressesReseau() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

serveur.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n❌ Le port ${PORT} est déjà utilisé. L'application tourne peut-être déjà dans une autre fenêtre :`);
    console.error(`   ouvrez http://localhost:${PORT}  — ou démarrez sur un autre port (voir README).\n`);
  } else console.error(e);
  process.exit(1);
});

serveur.listen(PORT, HOTE, () => {
  console.log('\n==============================================');
  console.log('  🛍️  Ma Boutique est démarrée');
  console.log('==============================================');
  console.log(`  Sur cet ordinateur :   http://localhost:${PORT}`);
  if (HOTE === '0.0.0.0') {
    for (const ip of adressesReseau()) console.log(`  Sur le téléphone (même Wi-Fi) :  http://${ip}:${PORT}`);
  }
  console.log(`  Données :  ${store.fichier}`);
  console.log(MOT_DE_PASSE ? '  🔒 Protection par mot de passe activée' : '');
  console.log('  Pour arrêter : Ctrl + C');
  console.log('==============================================\n');
});

// Arrêt propre (Ctrl + C)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { console.log('\nArrêt de Ma Boutique. À bientôt !'); serveur.close(); process.exit(0); });
}

module.exports = { serveur };
