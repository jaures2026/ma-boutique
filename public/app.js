'use strict';
/* ==========================================================================
   MA BOUTIQUE — interface (navigateur)
   --------------------------------------------------------------------------
   Une seule page, sans framework. Les vues sont des fonctions qui renvoient
   du HTML ; les clics et formulaires sont gérés par « délégation » (un seul
   écouteur pour toute la page, via les attributs data-action / data-form).

   Toutes les données et toutes les règles viennent du serveur (/api/etat) :
   l'interface se contente d'afficher et d'envoyer les modifications.
   ========================================================================== */

const etat = {
  d: null,          // dernière réponse de /api/etat
  recherche: '',    // texte de recherche (liste des commandes)
  occupe: false,    // une requête est en cours
};

const app = document.getElementById('app');

/* ==========================================================================
   Outils
   ========================================================================== */

/** Échappe le texte avant de l'insérer dans du HTML (sécurité). */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtMontant(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';
}

function fmtTel(tel) {
  const m = /^\+229(\d{10})$/.exec(tel || '');
  return m ? '+229 ' + m[1].replace(/(\d{2})(?=\d)/g, '$1 ') : (tel || '');
}

const pad = (n) => String(n).padStart(2, '0');
const JOUR = 86400000;
const debutJourLocal = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** « aujourd'hui 14:30 », « demain 09:00 », « lun. 8 déc. 10:15 ». */
function fmtDate(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const h = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const ecart = Math.round((debutJourLocal(t) - debutJourLocal(Date.now())) / JOUR);
  if (ecart === 0) return `aujourd'hui ${h}`;
  if (ecart === 1) return `demain ${h}`;
  if (ecart === -1) return `hier ${h}`;
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + h;
}

/** ISO → valeur pour <input type="datetime-local"> (heure locale). */
function versInput(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valeur d'un <input type="datetime-local"> → ISO. */
function depuisInput(v) {
  if (!v) return '';
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

/** Dans une heure, arrondi au quart d'heure (valeur par défaut d'un rappel). */
function dansUneHeure() {
  const d = new Date(Date.now() + 3600000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d.toISOString();
}

function lienWhatsApp(tel, texte) {
  return `https://wa.me/${String(tel).replace(/\D/g, '')}?text=${encodeURIComponent(texte)}`;
}

function lienSMS(tel, texte) {
  // « ?& » fonctionne à la fois sur Android et sur iPhone
  return `sms:${tel}?&body=${encodeURIComponent(texte)}`;
}

/** Copie un texte, y compris sur téléphone en http (où navigator.clipboard n'existe pas). */
async function copier(texte) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      // Certains navigateurs laissent la demande en suspens : on n'attend pas plus d'1 seconde
      const ok = await Promise.race([
        navigator.clipboard.writeText(texte).then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 1000)),
      ]);
      if (ok) return true;
    }
  } catch { /* on tente la méthode de secours */ }
  const zone = document.createElement('textarea');
  zone.value = texte;
  zone.setAttribute('readonly', '');
  zone.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
  document.body.appendChild(zone);
  zone.select();
  zone.setSelectionRange(0, texte.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  zone.remove();
  return ok;
}

let minuteurToast;
function toast(message, erreur = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('erreur-toast', erreur);
  el.classList.add('visible');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => el.classList.remove('visible'), erreur ? 5000 : 2500);
}

/** Appel à l'API du serveur. Lève une erreur (message en français) en cas d'échec. */
async function api(methode, url, corps) {
  let rep;
  try {
    rep = await fetch(url, {
      method: methode,
      headers: corps ? { 'Content-Type': 'application/json' } : {},
      body: corps ? JSON.stringify(corps) : undefined,
    });
  } catch {
    throw new Error('Impossible de joindre le serveur. L\'application est-elle bien démarrée ?');
  }
  let json = {};
  try { json = await rep.json(); } catch { /* réponse vide */ }
  if (!rep.ok) throw new Error(json.erreur || `Erreur ${rep.status}`);
  return json;
}

/** Envoie une modification, met à jour l'affichage, affiche un message. */
async function modifier(methode, url, corps, messageOk) {
  if (etat.occupe) return null;
  etat.occupe = true;
  document.body.style.cursor = 'progress';
  try {
    const r = await api(methode, url, corps);
    if (r.etat) etat.d = r.etat;
    if (messageOk) toast(messageOk);
    return r;
  } catch (e) {
    toast(e.message, true);
    throw e;
  } finally {
    etat.occupe = false;
    document.body.style.cursor = '';
  }
}

async function charger() {
  etat.d = await api('GET', '/api/etat');
}

const commande = (id) => etat.d.commandes.find((c) => c.id === id);
const libelleStatut = (s) => etat.d.statuts[s] || s;
const badgeStatut = (s) => `<span class="badge s-${esc(s)}">${esc(libelleStatut(s))}</span>`;

/* ==========================================================================
   Composants
   ========================================================================== */

/** Boutons Appeler / WhatsApp / Copier pour un message donné. */
function boutonsContact(c, texte, avecAppel = true) {
  return `
    ${avecAppel ? `<a class="btn" href="tel:${esc(c.telephone)}">📞 Appeler</a>` : ''}
    ${texte ? `
      <button class="btn btn-wa" data-action="wa" data-tel="${esc(c.telephone)}" data-texte="${esc(texte)}">💬 WhatsApp</button>
      <button class="btn" data-action="copier" data-texte="${esc(texte)}">📋 Copier</button>` : ''}`;
}

/** Carte « tâche » pour le tableau de bord. */
function carteTache(c) {
  const a = c.analyse;
  const msg = a.messages[0];
  return `
  <article class="carte ${a.urgent ? 'urgente' : (a.rappelEtat === 'maintenant' ? 'attention' : '')}">
    <a class="lien-carte" href="#/commande/${esc(c.id)}">
      <div class="ligne-haut">
        <div>
          <div class="client">${esc(c.nom)}</div>
          <div class="produit">${esc(c.quantite > 1 ? c.quantite + ' × ' : '')}${esc(c.produit)}${c.adresse ? ' · ' + esc(c.adresse) : ''}</div>
        </div>
        <div class="montant">${fmtMontant(c.montant)}</div>
      </div>
      <div class="badges">
        ${badgeStatut(c.statut)}
        ${a.rappelEtat === 'en_retard' ? '<span class="badge badge-urgent">URGENT · rappel en retard</span>'
    : (a.urgent ? '<span class="badge badge-urgent">URGENT</span>' : '')}
      </div>
      ${a.action ? `
        <div class="action-titre ${a.urgent ? 'rouge' : ''}">${esc(a.action.titre)}</div>
        <div class="action-detail">${esc(a.action.detail)}</div>` : ''}
      ${a.propositions.slice(1).map((p) => `<div class="action-detail">• ${esc(p.titre)}</div>`).join('')}
    </a>
    <div class="actions">${boutonsContact(c, msg && msg.texte)}</div>
  </article>`;
}

/** Carte compacte pour la liste des commandes. */
function carteCommande(c) {
  const a = c.analyse;
  const detail = a.action ? a.action.titre : (a.info || '');
  return `
  <a class="carte lien-carte ${a.urgent ? 'urgente' : ''}" href="#/commande/${esc(c.id)}">
    <div class="ligne-haut">
      <div>
        <div class="client">${esc(c.nom)} <span class="discret">${esc(c.numero)}</span></div>
        <div class="produit">${esc(c.quantite > 1 ? c.quantite + ' × ' : '')}${esc(c.produit)}</div>
      </div>
      <div class="montant">${fmtMontant(c.montant)}</div>
    </div>
    <div class="badges">
      ${badgeStatut(c.statut)}
      ${a.urgent ? '<span class="badge badge-urgent">URGENT</span>' : ''}
      ${c.statut === 'livree' && c.livraison ? `<span class="badge badge-info">${esc(etat.d.paiements[c.livraison.paiement])}</span>` : ''}
    </div>
    ${detail ? `<div class="action-detail" style="margin-top:.35rem">${esc(detail)}</div>` : ''}
  </a>`;
}

/** Champs supplémentaires selon le statut choisi (rappel, tentative, livraison). */
function blocsStatut(c, statutChoisi) {
  const rappel = (c && c.rappel) || {};
  const liv = (c && c.livraison) || {};
  const opt = (obj, val) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${esc(v)}</option>`).join('');
  return `
    <div class="bloc-statut" data-pour="a_rappeler" ${statutChoisi === 'a_rappeler' ? '' : 'hidden'}>
      <div class="grille-2">
        <div class="champ">
          <label for="rappelDate">Date et heure du rappel *</label>
          <input type="datetime-local" id="rappelDate" name="rappelDate" value="${esc(versInput(rappel.date || dansUneHeure()))}">
        </div>
        <div class="champ">
          <label for="rappelNote">Note</label>
          <input type="text" id="rappelNote" name="rappelNote" value="${esc(rappel.note || '')}" placeholder="Ex. attend son salaire">
        </div>
      </div>
    </div>
    <div class="bloc-statut" data-pour="sans_reponse" ${statutChoisi === 'sans_reponse' ? '' : 'hidden'}>
      <label class="case"><input type="checkbox" name="tentativeImmediate" ${c && c.statut === 'sans_reponse' ? '' : 'checked'}> Enregistrer maintenant un appel sans réponse</label>
    </div>
    <div class="bloc-statut" data-pour="livree" ${statutChoisi === 'livree' ? '' : 'hidden'}>
      <div class="grille-2">
        <div class="champ">
          <label for="livEtat">Livraison</label>
          <select id="livEtat" name="livEtat">${opt(etat.d.etatsLivraison, liv.etat || 'livree')}</select>
        </div>
        <div class="champ">
          <label for="livPaiement">Paiement</label>
          <select id="livPaiement" name="livPaiement">${opt(etat.d.paiements, liv.paiement || 'non_paye')}</select>
        </div>
      </div>
    </div>`;
}

/** Transforme le formulaire de statut en données pour l'API. */
function lireFormStatut(f) {
  const d = Object.fromEntries(new FormData(f));
  const corps = { statut: d.statut };
  if (d.statut === 'a_rappeler') {
    corps.rappelDate = depuisInput(d.rappelDate);
    corps.rappelNote = d.rappelNote || '';
  }
  if (d.statut === 'sans_reponse') corps.tentativeImmediate = Boolean(d.tentativeImmediate);
  if (d.statut === 'livree') corps.livraison = { etat: d.livEtat, paiement: d.livPaiement };
  return corps;
}

/* ==========================================================================
   Vue : À faire aujourd'hui (tableau de bord)
   ========================================================================== */

function vueAujourdhui() {
  const { indicateurs: k, taches } = etat.d;
  const liste = taches.map(commande).filter(Boolean);
  const urgentes = liste.filter((c) => c.analyse.urgent);
  const autres = liste.filter((c) => !c.analyse.urgent);
  const max = Math.max(1, ...Object.values(k.parStatut));
  const aujourdhui = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  return `
    <h1>À faire aujourd'hui</h1>
    <p class="discret" style="margin-top:-.5rem">${esc(aujourdhui.charAt(0).toUpperCase() + aujourdhui.slice(1))}</p>

    <section class="kpis" aria-label="Indicateurs">
      <div class="kpi ${k.urgents ? 'alerte' : ''}"><div class="valeur">${k.urgents}</div><div class="libelle">Urgences</div></div>
      <div class="kpi fort"><div class="valeur">${fmtMontant(k.montantEnAttente)}</div><div class="libelle">En attente d'encaissement</div></div>
      <div class="kpi"><div class="valeur">${k.tauxLivraison} %</div><div class="libelle">Taux de livraison<br><small>${k.parStatut.livree} livrées / ${k.parStatut.livree + k.parStatut.annulee} terminées</small></div></div>
      <div class="kpi"><div class="valeur">${fmtMontant(k.montantEncaisse)}</div><div class="libelle">Encaissé (livré + payé)<br><small>${k.total} commandes au total</small></div></div>
    </section>

    <section class="statuts-grille" aria-label="Commandes par statut">
      ${Object.entries(etat.d.statuts).map(([s, lib]) => `
        <a class="statut-kpi" href="#/commandes?statut=${s}">
          <b>${k.parStatut[s]}</b><span>${esc(lib)}</span>
          <div class="barre"><i style="width:${Math.round((k.parStatut[s] / max) * 100)}%"></i></div>
        </a>`).join('')}
    </section>

    ${urgentes.length ? `<h2>🔴 Urgent (${urgentes.length})</h2><div class="liste-cartes">${urgentes.map(carteTache).join('')}</div>` : ''}
    <h2>📋 À faire (${autres.length})</h2>
    ${autres.length ? `<div class="liste-cartes">${autres.map(carteTache).join('')}</div>`
    : `<p class="vide">${urgentes.length ? 'Rien d\'autre pour le moment.' : 'Tout est à jour, bravo ! 🎉'}</p>`}
  `;
}

/* ==========================================================================
   Vue : liste des commandes
   ========================================================================== */

function filtreCourant() {
  return new URLSearchParams(location.hash.split('?')[1] || '').get('statut') || 'tous';
}

function vueCommandes() {
  const filtre = filtreCourant();
  const k = etat.d.indicateurs;
  const puce = (val, lib, n) => `<button class="filtre ${filtre === val ? 'actif' : ''}" data-action="filtre" data-statut="${val}">${esc(lib)} (${n})</button>`;
  return `
    <h1>Commandes</h1>
    <div class="barre-outils">
      <input type="search" id="recherche" placeholder="Rechercher : nom, téléphone, produit, quartier…" value="${esc(etat.recherche)}" aria-label="Rechercher">
      <a class="btn btn-principal" href="#/nouvelle">＋</a>
    </div>
    <div class="filtres" role="toolbar" aria-label="Filtrer par statut">
      ${puce('tous', 'Toutes', k.total)}
      ${puce('urgent', 'Urgentes', k.urgents)}
      ${Object.entries(etat.d.statuts).map(([s, lib]) => puce(s, lib, k.parStatut[s])).join('')}
    </div>
    <div id="liste">${listeCommandes()}</div>`;
}

function listeCommandes() {
  const filtre = filtreCourant();
  const q = etat.recherche.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const qChiffres = q.replace(/\D/g, '');
  const liste = etat.d.commandes.filter((c) => {
    if (filtre === 'urgent' && !c.analyse.urgent) return false;
    if (filtre !== 'tous' && filtre !== 'urgent' && c.statut !== filtre) return false;
    if (!q) return true;
    const texte = [c.nom, c.produit, c.adresse, c.ville, c.numero, c.notes].join(' ').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
    return texte.includes(q) || (qChiffres.length >= 3 && c.telephone.replace(/\D/g, '').includes(qChiffres));
  });
  if (!liste.length) return '<p class="vide">Aucune commande trouvée.</p>';
  return `<p class="discret">${liste.length} commande${liste.length > 1 ? 's' : ''} — les plus urgentes en premier</p>
          <div class="liste-cartes">${liste.map(carteCommande).join('')}</div>`;
}

/* ==========================================================================
   Vue : détail d'une commande
   ========================================================================== */

/** Boutons adaptés à chaque proposition des règles. */
function boutonsProposition(c, p) {
  const msg = (id) => (c.analyse.messages.find((m) => m.id === id) || {}).texte;
  switch (p.type) {
    case 'relance_whatsapp':
      return `<button class="btn btn-wa btn-petit" data-action="wa" data-tel="${esc(c.telephone)}" data-texte="${esc(msg('sans_reponse'))}">💬 Ouvrir WhatsApp</button>
              <button class="btn btn-petit" data-action="tentative" data-canal="whatsapp">✔ Relance WhatsApp envoyée</button>`;
    case 'annulation':
      return `<button class="btn btn-danger btn-petit" data-action="annuler-commande">✖ Annuler la commande</button>
              <button class="btn btn-wa btn-petit" data-action="wa" data-tel="${esc(c.telephone)}" data-texte="${esc(msg('derniere_relance'))}">💬 Dernière relance</button>`;
    case 'tentative':
      return `<a class="btn btn-petit" href="tel:${esc(c.telephone)}">📞 Appeler</a>
              <button class="btn btn-petit" data-action="tentative" data-canal="appel">✖ Pas de réponse</button>`;
    case 'suivi':
      return `<button class="btn btn-wa btn-petit" data-action="wa" data-tel="${esc(c.telephone)}" data-texte="${esc(msg('suivi'))}">💬 Message de suivi</button>
              <button class="btn btn-petit" data-action="suivi">✔ Suivi fait</button>`;
    case 'paiement_livre':
      return `<button class="btn btn-petit" data-action="livraison" data-champ="paiement" data-valeur="paye">✔ Marquer comme payé</button>`;
    case 'confirmation':
      return `<button class="btn btn-petit" data-action="livraison" data-champ="confirmationClient" data-valeur="true">✔ Le client a confirmé</button>`;
    case 'rappel':
      return `<a class="btn btn-petit" href="tel:${esc(c.telephone)}">📞 Appeler</a>
              <button class="btn btn-petit" data-action="reporter" data-minutes="60">⏰ +1 h</button>
              <button class="btn btn-petit" data-action="reporter" data-demain="9">Demain 9 h</button>`;
    default:
      return `<a class="btn btn-petit" href="tel:${esc(c.telephone)}">📞 Appeler</a>`;
  }
}

function sectionRappel(c) {
  const r = c.rappel || {};
  return `
    <section class="carte">
      <h3>⏰ Rappel</h3>
      <p style="margin:.2rem 0">${r.date ? `Prévu <b>${esc(fmtDate(r.date))}</b>` : 'Aucune date de rappel'}
      ${c.analyse.rappelEtat === 'en_retard' ? ' <span class="badge badge-urgent">En retard</span>' : ''}
      ${c.analyse.rappelEtat === 'maintenant' ? ' <span class="badge s-paiement_attente">C\'est l\'heure</span>' : ''}</p>
      ${r.note ? `<p class="discret" style="margin:.2rem 0">« ${esc(r.note)} »</p>` : ''}
      <div class="actions">
        <button class="btn btn-petit" data-action="reporter" data-minutes="60">+1 h</button>
        <button class="btn btn-petit" data-action="reporter" data-minutes="180">+3 h</button>
        <button class="btn btn-petit" data-action="reporter" data-demain="9">Demain 9 h</button>
      </div>
      <form data-form="rappel" style="margin-top:.8rem">
        <div class="grille-2">
          <div class="champ"><label for="r-date">Nouvelle date</label>
            <input type="datetime-local" id="r-date" name="rappelDate" value="${esc(versInput(r.date))}" required></div>
          <div class="champ"><label for="r-note">Note</label>
            <input type="text" id="r-note" name="rappelNote" value="${esc(r.note || '')}"></div>
        </div>
        <button class="btn btn-principal btn-petit" type="submit">Enregistrer le rappel</button>
      </form>
    </section>`;
}

function sectionTentatives(c) {
  const t = c.tentatives || [];
  const n = c.analyse.nbAppels;
  const seuil = etat.d.reglages.appelsAvantWhatsapp;
  return `
    <section class="carte">
      <h3>📞 Tentatives sans réponse</h3>
      <div class="discret">${n} appel${n > 1 ? 's' : ''} sur ${seuil} avant la relance WhatsApp</div>
      <div class="compteur-appels" aria-hidden="true">${Array.from({ length: seuil }, (_, i) => `<i class="${i < n ? 'plein' : ''}"></i>`).join('')}</div>
      ${t.length ? `<ul class="tentatives">${t.map((x, i) => `
        <li><span>${x.canal === 'whatsapp' ? '💬 Relance WhatsApp' : '📞 Appel sans réponse'} — ${esc(fmtDate(x.date))}</span>
            <button class="btn btn-petit" data-action="suppr-tentative" data-index="${i}" title="Supprimer cette tentative" aria-label="Supprimer">✕</button></li>`).join('')}
      </ul>` : '<p class="discret">Aucune tentative enregistrée.</p>'}
      <div class="actions">
        <button class="btn btn-principal" data-action="tentative" data-canal="appel">＋ Appel sans réponse (maintenant)</button>
        <button class="btn" data-action="tentative" data-canal="whatsapp">＋ Relance WhatsApp envoyée</button>
      </div>
      <details style="margin-top:.7rem">
        <summary class="discret">Enregistrer une tentative passée (autre date / heure)</summary>
        <form data-form="tentative-date" style="margin-top:.6rem">
          <div class="grille-2">
            <div class="champ"><label for="t-date">Date et heure</label>
              <input type="datetime-local" id="t-date" name="date" value="${esc(versInput(new Date().toISOString()))}" required></div>
            <div class="champ"><label for="t-canal">Type</label>
              <select id="t-canal" name="canal"><option value="appel">Appel sans réponse</option><option value="whatsapp">Relance WhatsApp</option></select></div>
          </div>
          <button class="btn btn-petit" type="submit">Ajouter</button>
        </form>
      </details>
    </section>`;
}

function sectionLivraison(c) {
  const l = c.livraison || {};
  const opt = (obj, val) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${esc(v)}</option>`).join('');
  let suivi;
  if (l.suiviFaitLe) suivi = `✔ Relance de suivi faite ${esc(fmtDate(l.suiviFaitLe))}`;
  else if (c.analyse.suiviPrevuLe) {
    const du = Date.now() >= c.analyse.suiviPrevuLe;
    suivi = `${du ? '🔔 Relance de suivi à faire' : 'Relance de suivi prévue'} ${esc(fmtDate(new Date(c.analyse.suiviPrevuLe).toISOString()))}
             <div class="actions"><button class="btn btn-petit" data-action="suivi">✔ Marquer le suivi comme fait</button></div>`;
  } else suivi = 'La relance de suivi sera prévue 3 jours après la remise au client.';
  return `
    <section class="carte">
      <h3>🚚 Livraison</h3>
      <form data-form="livraison">
        <div class="grille-2">
          <div class="champ"><label for="l-etat">Statut de livraison</label>
            <select id="l-etat" name="etat">${opt(etat.d.etatsLivraison, l.etat)}</select></div>
          <div class="champ"><label for="l-paiement">Paiement</label>
            <select id="l-paiement" name="paiement">${opt(etat.d.paiements, l.paiement)}</select></div>
          <div class="champ"><label for="l-date">Livrée le</label>
            <input type="datetime-local" id="l-date" name="livreeLe" value="${esc(versInput(l.livreeLe))}"></div>
          <div class="champ" style="align-self:end">
            <label class="case"><input type="checkbox" name="confirmationClient" ${l.confirmationClient ? 'checked' : ''}> Réception confirmée par le client</label>
          </div>
        </div>
        <button class="btn btn-principal btn-petit" type="submit">Enregistrer la livraison</button>
      </form>
      <p style="margin:.9rem 0 0">${suivi}</p>
    </section>`;
}

function vueCommande(id) {
  const c = commande(id);
  if (!c) return '<p class="vide">Commande introuvable. <a href="#/commandes">Retour à la liste</a></p>';
  const a = c.analyse;
  const optStatuts = Object.entries(etat.d.statuts)
    .map(([s, lib]) => `<option value="${s}" ${s === c.statut ? 'selected' : ''}>${esc(lib)}</option>`).join('');

  return `
    <a class="retour" href="#/commandes">← Toutes les commandes</a>
    <div class="fiche">
      <section class="carte pleine ${a.urgent ? 'urgente' : ''}">
        <div class="fiche-entete">
          <div>
            <div class="discret">${esc(c.numero)} · créée ${esc(fmtDate(c.creeLe))}</div>
            <h1 style="margin:.1rem 0 .3rem">${esc(c.nom)}</h1>
            <div class="badges">${badgeStatut(c.statut)}
              ${a.urgent ? '<span class="badge badge-urgent">URGENT</span>' : ''}
              <span class="badge badge-info">depuis ${esc(fmtDate(c.statutDepuis))}</span></div>
          </div>
          <div style="text-align:right">
            <div class="montant">${fmtMontant(c.montant)}</div>
            <div class="produit">${esc(c.quantite > 1 ? c.quantite + ' × ' : '')}${esc(c.produit)}</div>
          </div>
        </div>
        <p class="coordonnees">📱 <a href="tel:${esc(c.telephone)}">${esc(fmtTel(c.telephone))}</a>
          ${c.adresse || c.ville ? `<br>📍 ${esc([c.adresse, c.ville].filter(Boolean).join(', '))}` : ''}
          ${c.notes ? `<br>📝 ${esc(c.notes)}` : ''}</p>
        ${a.raisons.length ? `<p style="margin:.5rem 0 0;color:var(--rouge);font-weight:600">⚠ ${a.raisons.map(esc).join(' · ')}</p>` : ''}
      </section>

      <div>
        ${a.propositions.length ? `
          <section class="carte">
            <h3>💡 Suggestions</h3>
            ${a.propositions.map((p) => `
              <div class="proposition ${p.priorite <= 25 ? 'rouge' : ''}">
                <b>${esc(p.titre)}</b><span class="discret">${esc(p.detail)}</span>
                <div class="actions">${boutonsProposition(c, p)}</div>
              </div>`).join('')}
          </section>` : ''}
        ${a.info ? `<div class="info-regle">ℹ ${esc(a.info)}</div>` : ''}

        ${a.messages.length ? `
          <section class="carte">
            <h3>✉ Messages proposés</h3>
            ${a.messages.length > 1 ? `<div class="onglets-msg">${a.messages.map((m, i) => `
              <button class="filtre ${i === 0 ? 'actif' : ''}" data-action="onglet-msg" data-index="${i}">${esc(m.titre)}</button>`).join('')}</div>` : `<div class="discret" style="margin-bottom:.4rem">${esc(a.messages[0].titre)}</div>`}
            ${a.messages.map((m, i) => `
              <div class="message" data-index="${i}" ${i === 0 ? '' : 'hidden'}>
                <textarea aria-label="Texte du message : ${esc(m.titre)}">${esc(m.texte)}</textarea>
                <div class="actions">
                  <button class="btn btn-wa" data-action="wa" data-tel="${esc(c.telephone)}">💬 Ouvrir WhatsApp</button>
                  <button class="btn" data-action="copier">📋 Copier</button>
                  <button class="btn" data-action="sms" data-tel="${esc(c.telephone)}">SMS</button>
                </div>
              </div>`).join('')}
            <p class="discret" style="margin:.5rem 0 0">Vous pouvez modifier le texte avant de l'envoyer.</p>
          </section>` : ''}

        ${c.statut === 'a_rappeler' ? sectionRappel(c) : ''}
        ${c.statut === 'sans_reponse' ? sectionTentatives(c) : ''}
        ${c.statut === 'livree' ? sectionLivraison(c) : ''}
      </div>

      <div>
        <section class="carte">
          <h3>🔄 Changer le statut</h3>
          <form data-form="statut">
            <div class="champ"><label for="s-statut">Nouveau statut</label>
              <select id="s-statut" name="statut">${optStatuts}</select></div>
            ${blocsStatut(c, c.statut)}
            <button class="btn btn-principal" type="submit">Enregistrer le statut</button>
          </form>
        </section>

        <details class="carte">
          <summary>✏ Modifier la fiche (client, produit, montant)</summary>
          <form data-form="infos">${champsFiche(c)}
            <button class="btn btn-principal" type="submit">Enregistrer les modifications</button>
          </form>
        </details>

        <section class="carte">
          <h3>🕘 Historique</h3>
          <ul class="historique">${[...(c.historique || [])].reverse().map((h) => `
            <li><time>${esc(fmtDate(h.date))}</time>${esc(h.texte)}</li>`).join('') || '<li class="discret">Aucun événement.</li>'}</ul>
        </section>

        <div class="actions" style="justify-content:flex-end">
          <button class="btn btn-danger" data-action="supprimer">🗑 Supprimer la commande</button>
        </div>
      </div>
    </div>`;
}

/* ==========================================================================
   Vue : nouvelle commande
   ========================================================================== */

/** Champs de la fiche commande (création et modification). */
function champsFiche(c = {}) {
  return `
    <div class="grille-2">
      <div class="champ"><label for="f-nom">Nom du client *</label>
        <input id="f-nom" name="nom" required autocomplete="off" value="${esc(c.nom || '')}" placeholder="Ex. Koffi Agossou"></div>
      <div class="champ"><label for="f-tel">Téléphone *</label>
        <input id="f-tel" name="telephone" type="tel" inputmode="tel" required value="${esc(c.telephone ? fmtTel(c.telephone) : '')}" placeholder="01 97 12 34 56">
        <div class="aide">Bénin : 10 chiffres commençant par 01 (le +229 est ajouté tout seul)</div></div>
      <div class="champ"><label for="f-adresse">Quartier / adresse</label>
        <input id="f-adresse" name="adresse" value="${esc(c.adresse || '')}" placeholder="Ex. Akpakpa, près du marché"></div>
      <div class="champ"><label for="f-ville">Ville</label>
        <input id="f-ville" name="ville" list="villes" value="${esc(c.ville || '')}" placeholder="Cotonou">
        <datalist id="villes"><option>Cotonou</option><option>Porto-Novo</option><option>Abomey-Calavi</option><option>Ouidah</option><option>Parakou</option><option>Bohicon</option></datalist></div>
      <div class="champ"><label for="f-produit">Produit *</label>
        <input id="f-produit" name="produit" required value="${esc(c.produit || '')}" placeholder="Ex. Robe en wax"></div>
      <div class="grille-2" style="gap:0 .6rem">
        <div class="champ"><label for="f-qte">Quantité</label>
          <input id="f-qte" name="quantite" type="number" min="1" step="1" inputmode="numeric" value="${esc(c.quantite || 1)}"></div>
        <div class="champ"><label for="f-montant">Montant total (FCFA) *</label>
          <input id="f-montant" name="montant" inputmode="numeric" required value="${esc(c.montant ?? '')}" placeholder="15000"></div>
      </div>
    </div>
    <div class="champ"><label for="f-notes">Notes</label>
      <textarea id="f-notes" name="notes" placeholder="Taille, couleur, instructions de livraison…">${esc(c.notes || '')}</textarea></div>`;
}

function vueNouvelle() {
  const opt = Object.entries(etat.d.statuts).map(([s, lib]) => `<option value="${s}">${esc(lib)}</option>`).join('');
  return `
    <h1>Nouvelle commande</h1>
    <form class="carte" data-form="nouvelle" novalidate>
      <div id="erreur-form"></div>
      ${champsFiche()}
      <div class="champ"><label for="n-statut">Statut de départ</label>
        <select id="n-statut" name="statut">${opt}</select></div>
      ${blocsStatut(null, 'non_traitee')}
      <div class="actions">
        <button class="btn btn-principal" type="submit">Enregistrer la commande</button>
        <a class="btn" href="#/">Annuler</a>
      </div>
    </form>`;
}

/* ==========================================================================
   Vue : paramètres & données
   ========================================================================== */

function vueParametres() {
  const p = etat.d.parametres;
  const r = etat.d.reglages;
  const h = (ms) => Math.round(ms / 3600000);
  return `
    <h1>Paramètres</h1>
    <form class="carte" data-form="parametres">
      <h3>Ma boutique</h3>
      <div class="champ"><label for="p-nom">Nom de la boutique (utilisé dans les messages)</label>
        <input id="p-nom" name="nomBoutique" value="${esc(p.nomBoutique)}" maxlength="80"></div>
      <div class="champ"><label for="p-paiement">Moyen de paiement indiqué aux clients</label>
        <input id="p-paiement" name="infoPaiement" value="${esc(p.infoPaiement)}" placeholder="Ex. MTN MoMo au 01 97 00 00 00"></div>
      <button class="btn btn-principal" type="submit">Enregistrer</button>
    </form>

    <section class="carte">
      <h3>Exporter et sauvegarder</h3>
      <p class="discret">Les données sont enregistrées sur l'ordinateur, dans le fichier <code>data/boutique.json</code>.
        Une copie automatique est aussi faite dans <code>data/sauvegardes/</code> à chaque démarrage.</p>
      <div class="actions">
        <a class="btn" href="/api/export.csv" download>📊 Exporter en CSV (Excel)</a>
        <a class="btn" href="/api/sauvegarde.json" download>💾 Télécharger une sauvegarde</a>
        <label class="btn" style="margin:0;font-weight:500">📂 Restaurer une sauvegarde
          <input type="file" id="fichier-restauration" accept=".json,application/json" hidden></label>
      </div>
      <p class="discret" style="margin-bottom:0">La restauration remplace toutes les commandes actuelles (une copie de sécurité est faite avant).</p>
    </section>

    <section class="carte">
      <h3>Commandes d'exemple</h3>
      <p class="discret">Remplace toutes les commandes par 21 commandes fictives, pour découvrir ou tester l'application.
        Les données actuelles sont sauvegardées avant.</p>
      <button class="btn btn-danger" data-action="reinitialiser">↺ Réinitialiser avec les exemples</button>
    </section>

    <section class="carte">
      <h3>Règles automatiques</h3>
      <ul class="discret" style="padding-left:1.1rem;margin:0">
        <li><b>Urgent</b> : rappel dépassé de plus de ${Math.round(r.toleranceRappel / 60000)} min, « Non traitée » depuis plus de ${h(r.delaiNonTraiteeUrgent)} h, « Paiement en attente » depuis plus de ${h(r.delaiPaiementUrgent)} h.</li>
        <li><b>À rappeler</b> : le rappel remonte en tête à l'heure prévue, puis passe « en retard ».</li>
        <li><b>Sans réponse</b> : après ${r.appelsAvantWhatsapp} appels, relance WhatsApp proposée ; ${Math.round(r.delaiAvantAnnulation / 86400000)} jours après la dernière tentative, annulation proposée.</li>
        <li><b>Livrée</b> : relance de suivi ${Math.round(r.delaiSuiviLivraison / 86400000)} jours après la remise au client ; rappel tant que ce n'est pas payé ou confirmé.</li>
      </ul>
    </section>`;
}

/* ==========================================================================
   Navigation (routes dans l'adresse : #/, #/commandes, #/commande/ID…)
   ========================================================================== */

function routeCourante() {
  const [chemin] = location.hash.replace(/^#\/?/, '').split('?');
  const [nom = '', id] = chemin.split('/');
  return { nom, id: id ? decodeURIComponent(id) : null };
}

function rendre() {
  if (!etat.d) return;
  const { nom, id } = routeCourante();
  let html;
  switch (nom) {
    case '': html = vueAujourdhui(); break;
    case 'commandes': html = vueCommandes(); break;
    case 'commande': html = vueCommande(id); break;
    case 'nouvelle': html = vueNouvelle(); break;
    case 'parametres': html = vueParametres(); break;
    default: html = '<p class="vide">Page introuvable. <a href="#/">Retour</a></p>';
  }
  app.innerHTML = html;

  // Menu actif
  const actif = nom === 'commande' ? 'commandes' : nom;
  document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('actif', a.dataset.route === actif));
  // Nom de la boutique + pastille d'urgences
  document.getElementById('nom-boutique').textContent = etat.d.parametres.nomBoutique;
  const n = etat.d.indicateurs.urgents;
  const pastille = document.getElementById('pastille-urgent');
  pastille.hidden = !n;
  pastille.textContent = n;
  document.title = (n ? `(${n}) ` : '') + etat.d.parametres.nomBoutique;
}

window.addEventListener('hashchange', () => { rendre(); window.scrollTo(0, 0); });

/* ==========================================================================
   Clics (délégation)
   ========================================================================== */

/** Double confirmation sans fenêtre pop-up : 1er clic = « Confirmer ? », 2e clic = action. */
function confirmer(btn) {
  if (btn.dataset.arme) return true;
  btn.dataset.arme = '1';
  btn.dataset.texteOrigine = btn.innerHTML;
  btn.classList.add('arme');
  btn.textContent = 'Cliquer encore pour confirmer';
  setTimeout(() => {
    if (!btn.isConnected) return;
    delete btn.dataset.arme;
    btn.classList.remove('arme');
    btn.innerHTML = btn.dataset.texteOrigine;
  }, 4000);
  return false;
}

/** Texte du message lié à un bouton : soit data-texte, soit la zone de texte du bloc. */
function texteDuBouton(btn) {
  if (btn.dataset.texte !== undefined) return btn.dataset.texte;
  const bloc = btn.closest('.message');
  return bloc ? bloc.querySelector('textarea').value : '';
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const { id } = routeCourante();
  const url = `/api/commandes/${encodeURIComponent(id)}`;

  try {
    switch (action) {
      case 'wa': {
        e.preventDefault();
        window.open(lienWhatsApp(btn.dataset.tel, texteDuBouton(btn)), '_blank', 'noopener');
        break;
      }
      case 'sms':
        location.href = lienSMS(btn.dataset.tel, texteDuBouton(btn));
        break;
      case 'copier': {
        e.preventDefault();
        const ok = await copier(texteDuBouton(btn));
        toast(ok ? 'Message copié ✔' : 'Copie impossible : sélectionnez le texte et copiez-le à la main.', !ok);
        break;
      }
      case 'onglet-msg': {
        const i = btn.dataset.index;
        btn.parentElement.querySelectorAll('.filtre').forEach((b) => b.classList.toggle('actif', b === btn));
        app.querySelectorAll('.message').forEach((m) => { m.hidden = m.dataset.index !== i; });
        break;
      }
      case 'filtre': {
        const s = btn.dataset.statut;
        location.hash = s === 'tous' ? '#/commandes' : `#/commandes?statut=${s}`;
        break;
      }
      case 'tentative': {
        const whatsapp = btn.dataset.canal === 'whatsapp';
        await modifier('POST', `${url}/tentatives`, { canal: btn.dataset.canal },
          whatsapp ? 'Relance WhatsApp enregistrée' : 'Appel sans réponse enregistré');
        rendre();
        break;
      }
      case 'suppr-tentative':
        if (!confirmer(btn)) return;
        await modifier('DELETE', `${url}/tentatives/${btn.dataset.index}`, null, 'Tentative supprimée');
        rendre();
        break;
      case 'suivi':
        await modifier('POST', `${url}/suivi`, null, 'Relance de suivi enregistrée');
        rendre();
        break;
      case 'livraison': {
        const v = btn.dataset.valeur === 'true' ? true : btn.dataset.valeur;
        await modifier('PUT', url, { livraison: { [btn.dataset.champ]: v } }, 'Livraison mise à jour');
        rendre();
        break;
      }
      case 'reporter': {
        const c = commande(id);
        let date;
        if (btn.dataset.demain) {
          const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(Number(btn.dataset.demain), 0, 0, 0);
          date = d.toISOString();
        } else {
          date = new Date(Date.now() + Number(btn.dataset.minutes) * 60000).toISOString();
        }
        await modifier('PUT', url, { statut: 'a_rappeler', rappelDate: date, rappelNote: (c.rappel && c.rappel.note) || '' },
          `Rappel prévu ${fmtDate(date)}`);
        rendre();
        break;
      }
      case 'annuler-commande':
        if (!confirmer(btn)) return;
        await modifier('PUT', url, { statut: 'annulee' }, 'Commande annulée');
        rendre();
        break;
      case 'supprimer':
        if (!confirmer(btn)) return;
        await modifier('DELETE', url, null, 'Commande supprimée');
        location.hash = '#/commandes';
        break;
      case 'reinitialiser':
        if (!confirmer(btn)) return;
        await modifier('POST', '/api/reinitialiser', null, 'Commandes d\'exemple rechargées');
        location.hash = '#/';
        rendre();
        break;
      default:
    }
  } catch { /* l'erreur a déjà été affichée par modifier() */ }
});

/* ==========================================================================
   Formulaires (délégation)
   ========================================================================== */

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const type = f.dataset.form;
  const { id } = routeCourante();
  const url = `/api/commandes/${encodeURIComponent(id)}`;
  const d = Object.fromEntries(new FormData(f));
  const bouton = f.querySelector('[type=submit]');
  if (bouton) bouton.disabled = true;

  try {
    switch (type) {
      case 'nouvelle': {
        const corps = { ...lireFormStatut(f), nom: d.nom, telephone: d.telephone, adresse: d.adresse, ville: d.ville,
          produit: d.produit, quantite: d.quantite, montant: d.montant, notes: d.notes };
        try {
          const r = await modifier('POST', '/api/commandes', corps, 'Commande enregistrée ✔');
          location.hash = `#/commande/${r.id}`;
        } catch (err) {
          document.getElementById('erreur-form').innerHTML = `<div class="erreur">${esc(err.message)}</div>`;
          window.scrollTo(0, 0);
        }
        break;
      }
      case 'infos':
        await modifier('PUT', url, { nom: d.nom, telephone: d.telephone, adresse: d.adresse, ville: d.ville,
          produit: d.produit, quantite: d.quantite, montant: d.montant, notes: d.notes }, 'Fiche mise à jour');
        rendre();
        break;
      case 'statut':
        await modifier('PUT', url, lireFormStatut(f), 'Statut mis à jour');
        rendre();
        window.scrollTo(0, 0);
        break;
      case 'rappel':
        await modifier('PUT', url, { statut: 'a_rappeler', rappelDate: depuisInput(d.rappelDate), rappelNote: d.rappelNote },
          'Rappel enregistré');
        rendre();
        break;
      case 'tentative-date':
        await modifier('POST', `${url}/tentatives`, { date: depuisInput(d.date), canal: d.canal }, 'Tentative enregistrée');
        rendre();
        break;
      case 'livraison':
        await modifier('PUT', url, { livraison: {
          etat: d.etat, paiement: d.paiement, livreeLe: depuisInput(d.livreeLe), confirmationClient: Boolean(d.confirmationClient),
        } }, 'Livraison enregistrée');
        rendre();
        break;
      case 'parametres':
        await modifier('PUT', '/api/parametres', { nomBoutique: d.nomBoutique, infoPaiement: d.infoPaiement }, 'Paramètres enregistrés');
        rendre();
        break;
      default:
    }
  } catch { /* erreur déjà affichée */ } finally {
    if (bouton && bouton.isConnected) bouton.disabled = false;
  }
});

/* Changements : affichage des champs selon le statut, recherche, restauration */
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.name === 'statut' && el.form) {
    el.form.querySelectorAll('.bloc-statut').forEach((b) => { b.hidden = b.dataset.pour !== el.value; });
  }
  if (el.id === 'fichier-restauration' && el.files[0]) {
    const fichier = el.files[0];
    try {
      const contenu = JSON.parse(await fichier.text());
      const r = await modifier('POST', '/api/restauration', contenu);
      toast(`Sauvegarde restaurée : ${r.nombre} commandes ✔`);
      location.hash = '#/';
      rendre();
    } catch (err) {
      if (err instanceof SyntaxError) toast('Ce fichier n\'est pas une sauvegarde valide (JSON illisible).', true);
    }
    el.value = '';
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'recherche') {
    etat.recherche = e.target.value;
    document.getElementById('liste').innerHTML = listeCommandes();
  }
});

/* ==========================================================================
   Démarrage + rafraîchissement automatique
   ========================================================================== */

/**
 * Toutes les minutes, on recharge les données pour que les rappels remontent
 * d'eux-mêmes quand l'heure arrive. On ne touche pas à l'écran si l'utilisateur
 * est en train de remplir un formulaire ou d'écrire un message.
 */
async function rafraichir() {
  if (document.hidden || etat.occupe) return;
  const { nom } = routeCourante();
  const enSaisie = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  try {
    await charger();
    if (!enSaisie && (nom === '' || nom === 'commandes')) rendre();
    else {
      // On met au moins à jour la pastille et le titre
      const n = etat.d.indicateurs.urgents;
      const pastille = document.getElementById('pastille-urgent');
      pastille.hidden = !n; pastille.textContent = n;
      document.title = (n ? `(${n}) ` : '') + etat.d.parametres.nomBoutique;
    }
  } catch { /* serveur momentanément indisponible : on réessaiera */ }
}

setInterval(rafraichir, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) rafraichir(); });

(async function demarrer() {
  try {
    await charger();
    rendre();
  } catch (e) {
    app.innerHTML = `<div class="carte erreur">${esc(e.message)}</div>`;
  }
}());
