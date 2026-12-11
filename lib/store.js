'use strict';
/**
 * ============================================================================
 *  STOCKAGE SUR DISQUE (fichier JSON)
 * ============================================================================
 *  - Les données sont dans  data/boutique.json  (lisible avec un éditeur texte).
 *  - Écriture « atomique » : on écrit d'abord un fichier temporaire, puis on le
 *    renomme. Une coupure de courant pendant l'écriture ne corrompt donc pas
 *    le fichier existant.
 *  - Copie de sauvegarde automatique dans  data/sauvegardes/  au démarrage,
 *    avant une restauration et avant une réinitialisation (30 dernières gardées).
 *  - Si le fichier est modifié à la main pendant que l'application tourne, il
 *    est relu automatiquement.
 * ============================================================================
 */
const fs = require('node:fs');
const path = require('node:path');
const { normaliserDonnees } = require('./commandes');

const NB_SAUVEGARDES_GARDEES = 30;

class Store {
  /**
   * @param {string} dossier  dossier des données (ex. ./data)
   * @param {() => object} donneesInitiales  fabrique les données du premier démarrage
   */
  constructor(dossier, donneesInitiales) {
    this.dossier = dossier;
    this.fichier = path.join(dossier, 'boutique.json');
    this.dossierSauvegardes = path.join(dossier, 'sauvegardes');
    fs.mkdirSync(this.dossierSauvegardes, { recursive: true });

    if (!fs.existsSync(this.fichier)) {
      console.log('Premier démarrage : création des commandes d\'exemple.');
      this.donnees = normaliserDonnees(donneesInitiales());
      this.enregistrer();
    } else {
      this.chargerAvecSecours(donneesInitiales);
      this.sauvegarder('demarrage');
    }
  }

  /** Charge le fichier ; s'il est abîmé, on le met de côté et on reprend la dernière sauvegarde. */
  chargerAvecSecours(donneesInitiales) {
    try {
      this.charger();
    } catch (e) {
      const abime = this.fichier.replace(/\.json$/, `.abime-${horodatage()}.json`);
      fs.copyFileSync(this.fichier, abime);
      console.error(`⚠  Fichier de données illisible (${e.message}). Copie mise de côté : ${abime}`);
      const derniere = this.listeSauvegardes()[0];
      if (derniere) {
        console.error(`   Reprise de la dernière sauvegarde : ${derniere}`);
        this.donnees = normaliserDonnees(JSON.parse(fs.readFileSync(path.join(this.dossierSauvegardes, derniere), 'utf8')));
      } else {
        console.error('   Aucune sauvegarde trouvée : reprise avec les commandes d\'exemple.');
        this.donnees = normaliserDonnees(donneesInitiales());
      }
      this.enregistrer();
    }
  }

  charger() {
    const brut = fs.readFileSync(this.fichier, 'utf8').replace(/^﻿/, '');
    this.donnees = normaliserDonnees(JSON.parse(brut));
    this.mtime = fs.statSync(this.fichier).mtimeMs;
  }

  /** Relit le fichier s'il a été modifié par quelqu'un d'autre (éditeur, script…). */
  rafraichir() {
    try {
      const m = fs.statSync(this.fichier).mtimeMs;
      if (m !== this.mtime) this.charger();
    } catch (e) {
      // Fichier supprimé ou illisible pendant le fonctionnement : on garde la mémoire
      // et on réécrit le fichier à la prochaine modification.
      if (e.code === 'ENOENT') this.enregistrer();
      else console.error('Relecture du fichier impossible :', e.message);
    }
  }

  /** Écrit les données sur le disque de façon sûre. */
  enregistrer() {
    this.donnees.enregistreLe = new Date().toISOString();
    const tmp = this.fichier + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.donnees, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, this.fichier);
    } catch {
      // Sous Windows, un antivirus peut bloquer brièvement le renommage
      fs.copyFileSync(tmp, this.fichier);
      fs.unlinkSync(tmp);
    }
    this.mtime = fs.statSync(this.fichier).mtimeMs;
  }

  /** Copie le fichier actuel dans data/sauvegardes/ et nettoie les plus anciennes. */
  sauvegarder(raison) {
    if (!fs.existsSync(this.fichier)) return null;
    const nom = `boutique-${horodatage()}-${raison}.json`;
    fs.copyFileSync(this.fichier, path.join(this.dossierSauvegardes, nom));
    for (const vieux of this.listeSauvegardes().slice(NB_SAUVEGARDES_GARDEES)) {
      fs.unlinkSync(path.join(this.dossierSauvegardes, vieux));
    }
    return nom;
  }

  /** Sauvegardes, de la plus récente à la plus ancienne. */
  listeSauvegardes() {
    return fs.readdirSync(this.dossierSauvegardes)
      .filter((f) => /^boutique-.*\.json$/.test(f))
      .sort()
      .reverse();
  }

  /** Remplace toutes les données (restauration / réinitialisation), avec sauvegarde préalable. */
  remplacer(nouvellesDonnees, raison) {
    const propres = normaliserDonnees(nouvellesDonnees); // vérifie AVANT de toucher au fichier
    this.sauvegarder(`avant-${raison}`);
    this.donnees = propres;
    this.enregistrer();
  }
}

/** « 2026-12-11_14-30-05 » (heure locale) — trié correctement par ordre alphabétique. */
function horodatage(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

module.exports = { Store };
