/*
 * Outils connectés : le même dossier client suit d'un outil à l'autre.
 * FICHIER IDENTIQUE dans les 4 dépôts (proposition, allocation, tontine, assurance-vie). Source : /root/projects/outils-connectes/,
 * copie par synchroniser.sh. Ne pas modifier une copie seule.
 *
 * Le dossier passe dans la partie de l'adresse située après « # » : elle n'est jamais envoyée au serveur ni écrite dans ses journaux,
 * et elle est effacée dès la lecture. Rien n'est enregistré.
 * Onglets : un navigateur n'autorise une page à piloter que l'onglet qui l'a ouverte et ceux qu'elle a ouverts. Le nom de chaque onglet
 * est donc son chemin (gm.<dossier>.proposition.tontine) : on revient dans l'onglet d'origine, sinon on ouvre (ou réutilise) le sien.
 */
(function () {
  'use strict';
  var OUTILS = {
    proposition: ['Proposition', 'https://proposition.guyot-mickael.fr/'],
    allocation: ['Allocation', 'https://allocation.guyot-mickael.fr/'],
    assurancevie: ['Assurance-vie', 'https://assurancevie.guyot-mickael.fr/'],
    versement: ['Versement', 'https://proposition.guyot-mickael.fr/versement'],
    tontine: ['Tontine', 'https://tontine.guyot-mickael.fr/rentabilite'],
    donation: ['Donation', 'https://proposition.guyot-mickael.fr/donation']
  };
  var PROFILS = { prudent: 'Prudent', equilibre: 'Équilibré', dynamique: 'Dynamique', offensif: 'Offensif' };
  var conf = null, porte = {}, touches = {}, zoneMsg = null;

  // Champs réellement remplis (à la main ou par une reprise) : une valeur par défaut (âge 45, tranche 10 000 €) n'est jamais transmise.
  function noter(e) {
    for (var n = e.target; n && n !== document; n = n.parentNode) if (n.id) touches[n.id] = true;
  }
  document.addEventListener('input', noter, true);
  document.addEventListener('change', noter, true);

  function texte(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 120) : ''; }
  function nombre(v, min, max) { var n = typeof v === 'number' ? v : NaN; return isFinite(n) && n >= min && n <= max ? n : null; }
  function memeNom(a, b) {
    var f = function (t) { return texte(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' '); };
    return f(a) === f(b);
  }

  /* Ne garde que les champs connus, au bon type : l'adresse peut avoir été fabriquée ou abîmée. */
  function nettoyer(d) {
    var r = {}, G = 1e8;
    if (!d || typeof d !== 'object') return r;
    ['client_nom', 'client_ville'].forEach(function (k) { var v = texte(d[k]); if (v) r[k] = v; });
    if (nombre(d.age, 0, 120) !== null) r.age = d.age;
    if (typeof d.en_couple === 'boolean') r.en_couple = d.en_couple;
    if (Object.prototype.hasOwnProperty.call(PROFILS, d.profil)) r.profil = d.profil;
    if (nombre(d.horizon, 1, 40) !== null) r.horizon = d.horizon;
    ['montant', 'versement', 'mensuel', 'encours_tontine', 'tontine_montant'].forEach(function (k) { if (nombre(d[k], 0.01, G) !== null) r[k] = d[k]; });
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.naissance || '') && (d.civilite === 'Mr' || d.civilite === 'Mme')) { r.naissance = d.naissance; r.civilite = d.civilite; }
    function supports(L) {
      return (Array.isArray(L) ? L : []).slice(0, 40).map(function (l) {
        l = l || {};
        return { isin: /^([A-Z]{2}[A-Z0-9]{10}|EURO)$/.test(l.isin || '') ? l.isin : null, nom: texte(l.nom, 80), classe: texte(l.classe, 80), pct: nombre(l.pct, 0.01, 100) };
      }).filter(function (l) { return l.nom && l.pct !== null; });
    }
    ['allocation', 'allocation_versement'].forEach(function (k) { var L = supports(d[k]); if (L.length) r[k] = L; });
    if (d.allocation_provisoire === true) r.allocation_provisoire = true;
    var t = (Array.isArray(d.tranches) ? d.tranches : []).slice(0, 20).filter(function (x) { return x && nombre(x.montant, 0.01, G) !== null && nombre(x.duree, 1, 60) !== null; });
    if (t.length) r.tranches = t.map(function (x) { return { montant: x.montant, duree: x.duree }; });
    var c = d.contrat_actuel;
    if (c && Array.isArray(c.lignes)) {
      var L = c.lignes.slice(0, 60).map(function (l) { l = l || {}; return { nom: texte(l.nom, 80), montant: nombre(l.montant, 0.01, G) }; }).filter(function (l) { return l.nom && l.montant !== null; });
      if (L.length) r.contrat_actuel = { nom: texte(c.nom, 80), lignes: L };
    }
    if (d.mode_test === true) r.mode_test = true;
    return r;
  }

  function coder(o) {
    var s = '';
    new TextEncoder().encode(JSON.stringify(o)).forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decoder(t) {
    var s = atob(t.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(s, function (c) { return c.charCodeAt(0); })));
  }

  function nommerOnglet() {
    var n = window.name.split('.');
    if (n[0] === 'gm' && n.length > 2 && n[n.length - 1] === conf.outil) return;   // ouvert par un autre outil, ou page rechargée
    window.name = 'gm.' + Array.from(crypto.getRandomValues(new Uint8Array(6)), function (x) { return x.toString(16).padStart(2, '0'); }).join('') + '.' + conf.outil;
  }
  function onglet(cible) {
    var n = window.name.split('.');
    return n.length > 3 && n[n.length - 2] === cible ? n.slice(0, -1).join('.') : window.name + '.' + cible;
  }

  /* Dossier à jour : ce que l'écran affiche, complété par ce qui a été reçu et que cet outil n'affiche pas. */
  function dossier(plus) {
    var ici = nettoyer(Object.assign({}, conf.lire(), plus || {}));
    if (porte.client_nom && ici.client_nom && !memeNom(porte.client_nom, ici.client_nom)) porte = {};   // autre client : on ne traîne rien de l'ancien
    var d = Object.assign({}, porte, ici);
    if (window.__modeTest) d.mode_test = true;
    return d;
  }

  function ouvrir(cible, plus) {
    var d = Object.assign(dossier(plus), { de: conf.outil });
    var w = window.open(OUTILS[cible][1] + '#dossier=' + coder(d), onglet(cible));
    if (w) { try { w.focus(); } catch (e) { /* onglet déjà au premier plan */ } }
    else message('Le navigateur a bloqué l’ouverture de l’onglet : autorise les fenêtres pour ce site.', false);
  }

  function message(t, ok) {
    var p = document.createElement('p');
    p.className = ok ? 'gm-ok' : 'gm-ko';
    p.textContent = t;
    zoneMsg.appendChild(p);
  }

  function recevoir() {
    var m = /^#dossier=([A-Za-z0-9_-]+)$/.exec(location.hash), brut, d;
    if (!m) return;
    var q = new URLSearchParams(location.search); q.delete('nouveau');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    zoneMsg.textContent = '';
    try { brut = decoder(m[1]); d = nettoyer(brut); } catch (e) { message('Dossier illisible : rouvre l’outil depuis la page précédente.', false); return; }
    var de = Object.prototype.hasOwnProperty.call(OUTILS, brut.de) ? brut.de : null, nomIci = texte(conf.lire().client_nom);
    if (nomIci && d.client_nom && !memeNom(nomIci, d.client_nom)) {
      if (window.confirm('Cette page contient déjà le dossier de ' + nomIci + '. Le remplacer par celui de ' + d.client_nom + ' ? La saisie de cette page sera perdue.')) {
        // page neuve : aucune donnée du premier client ne reste (un simple rechargement peut restaurer les champs)
        location.replace(location.pathname + '?nouveau=' + Date.now() + '#dossier=' + m[1]);
      } else message('Dossier de ' + d.client_nom + ' non repris : la page garde celui de ' + nomIci + '.', false);
      return;
    }
    porte = Object.assign({}, porte, d);
    if (d.mode_test) window.__modeTest = true;
    var r = conf.ecrire(d, de) || {};
    message('Dossier repris' + (de ? ' de ' + OUTILS[de][0] : '') + (r.repris && r.repris.length ? ' : ' + r.repris.join(', ') + '. À vérifier.' : ' : rien de nouveau pour cet outil.'), true);
    (r.alertes || []).forEach(function (a) { message(a, false); });
  }

  function barre() {
    var s = document.createElement('style');
    s.textContent = '.gm-barre{background:#fff;border-bottom:1px solid #d9deea;padding:8px 32px;font:14px/1.4 Arial,Helvetica,sans-serif;color:#1a2744}' +
      '.gm-barre div{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.gm-barre span{margin-right:6px;color:#4b556f}' +
      '.gm-barre button{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 12px;border:1px solid #bcc4d6;border-radius:6px;color:#1a2744;background:#fff;font:inherit}' +
      '.gm-barre button:hover{border-color:#b8983a}.gm-barre button:focus-visible{outline:2px solid #b8983a;outline-offset:2px}' +
      '.gm-barre button[aria-current]{background:#1a2744;border-color:#1a2744;color:#fff;cursor:default}' +
      '.gm-barre p{margin:8px 0 0;padding:8px 12px;border-radius:6px;border:1px solid}.gm-ok{border-color:#b8983a!important;background:#faf6ec}.gm-ko{border-color:#a3232b!important;background:#fbeeee;color:#a3232b}' +
      '@media(max-width:600px){.gm-barre{padding:8px 16px}}@media print{.gm-barre{display:none}}';
    document.head.appendChild(s);
    var b = document.createElement('nav'), l = document.createElement('div'), t = document.createElement('span');
    b.className = 'gm-barre';
    b.setAttribute('aria-label', 'Outils client');
    t.textContent = 'Continuer ce dossier dans :';
    l.appendChild(t);
    Object.keys(OUTILS).forEach(function (k) {
      var x = document.createElement('button');
      x.type = 'button';
      x.textContent = OUTILS[k][0];
      x.dataset.outil = k;
      if (k === conf.outil) x.setAttribute('aria-current', 'page');
      else x.addEventListener('click', function () { ouvrir(k); });
      l.appendChild(x);
    });
    zoneMsg = document.createElement('div');
    zoneMsg.setAttribute('role', 'status');
    zoneMsg.style.display = 'block';
    b.appendChild(l);
    b.appendChild(zoneMsg);
    document.querySelector('header').insertAdjacentElement('afterend', b);
  }

  window.OutilsConnectes = {
    /* conf = { outil, lire() -> dossier, ecrire(dossier, de) -> { repris: [], alertes: [] } } */
    init: function (c) {
      conf = c;
      nommerOnglet();
      barre();
      recevoir();
      window.addEventListener('hashchange', recevoir);   // onglet déjà ouvert : la page n'est pas rechargée, la saisie reste
    },
    ouvrir: ouvrir,
    memoriser: function (d) { porte = Object.assign({}, porte, nettoyer(d)); },
    touche: function (i) { return !!touches[i]; },
    marquer: function (i) { touches[i] = true; },
    /* Remplit un champ et prévient la page ; renvoie true si la valeur a été acceptée. */
    remplir: function (i, v) {
      var el = document.getElementById(i);
      if (!el || v === undefined || v === null || v === '') return false;
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === String(v);
    },
    profils: PROFILS
  };
})();
