/* Monsieur Flop : application du jeu.
   Une page unique, sans étape de compilation. Les données viennent des routes /api/jeu/*. */
(function () {
  "use strict";

  const pb = new PocketBase(window.location.origin);
  pb.autoCancellation(false);
  const JEU = window.JEU || {};
  JEU.nom = JEU.nom || "Monsieur Flop";
  JEU.sousTitre = JEU.sousTitre || "";
  JEU.calendrier = JEU.calendrier || [];
  JEU.grades = JEU.grades && JEU.grades.length ? JEU.grades : [["Militant de base", 0, "📣"]];
  const app = document.getElementById("app");
  const nav = document.getElementById("nav");

  const S = {
    etat: null, etatLe: 0,
    classement: null, classementLe: 0,
    saisie: {}, filtres: {},
    edition: null, resolution: {},
    ecart: 0, derniereRoute: "",
    jetonRoute: 0, tableau: null, tableauFrais: false, rapportCandidats: null, rapportCotes: null, rapportImport: null, filtreTableau: "", filtreStatut: "", calendrier: null, etapes: null, calEdit: null, cibleDates: null,
  };

  const PHASES = { campagne: "Campagne", parrainages: "Parrainages", premier_tour: "1er tour", second_tour: "2nd tour" };
  const TYPES = { choix: "Un seul choix", oui_non: "Oui ou non, par candidat", classement: "Classement", estimation: "Estimation", scores: "Scores", nombres: "Nombres", ralliements: "Ralliements", top: "Top d’un sondage", vote: "Mon vote" };
  const ISSUES = { reste: "Ne se retire pas", retrait: "Se retire sans se rallier", ralliement: "Se retire et se rallie" };
  const ISSUES_COURT = { reste: "Reste", retrait: "Se retire", ralliement: "Se rallie" };
  const STATUTS_CANDIDAT = { declare: "Déclaré", pressenti: "Pressenti", officiel: "Sur la liste officielle", non_retenu: "Non retenu", retire: "Retiré" };
  // Liens possibles entre un pari et le tableau des candidats. Doit rester égal à LIENS dans pb_hooks/jeu_lib.js.
  const LIENS = {
    parrainages: ["Les 500 signatures", "oui_non"],
    nb_officiels: ["Le nombre de candidats officiels", "estimation"],
    en_tete_t1: ["Le premier du 1er tour", "choix"],
    podium_t1: ["Le podium du 1er tour", "classement"],
    flop_t1: ["Le flop 3 du 1er tour", "classement"],
    boulet_t1: ["Le pire score du 1er tour", "choix"],
    scores_t1: ["Les scores du 1er tour", "scores"],
    abstention_t1: ["L’abstention au 1er tour", "estimation"],
    participation_t1: ["La participation au 1er tour", "estimation"],
    blanc_t1: ["Le vote blanc au 1er tour", "estimation"],
    vote_t1: ["Mon vote au 1er tour", "vote"],
    elu: ["L’élu au 2nd tour", "choix"],
    score_vainqueur_t2: ["Le score de l’élu", "estimation"],
    scores_t2: ["Les scores du 2nd tour", "scores"],
    abstention_t2: ["L’abstention au 2nd tour", "estimation"],
    blanc_t2: ["Le vote blanc au 2nd tour", "estimation"],
    vote_t2: ["Mon vote au 2nd tour", "vote"],
    parrainages_nb: ["Le nombre de parrainages", "nombres"],
    desistement: ["Le prochain qui se désiste", "choix", "inverse"],
    candidature: ["Le prochain qui se présente", "choix", "fixe"],
    ralliements: ["Les ralliements", "ralliements", "inverse"],
    entartage: ["Le prochain entarté", "choix", "fixe"],
  };
  // Liens dont les réponses viennent du tableau mais dont les cotes se saisissent dans le pari.
  function lienManuel(lien) { return !!(LIENS[lien] && LIENS[lien][2] === "manuel"); }
  // Liens sans cotes (aucun sondage possible) : chaque bonne réponse rapporte un nombre de points fixe.
  function lienFixe(lien) { return !!(LIENS[lien] && LIENS[lien][2] === "fixe"); }
  // Cotes à l'inverse des sondages, qui suivent le tableau jusqu'à la clôture : prochain désistement.
  function lienInverse(lien) { return !!(LIENS[lien] && LIENS[lien][2] === "inverse"); }
  function pointsFixesDe(p) {
    // Désistement : la cote l'emporte sur d'anciens points fixes ; un ancien pari sans cotes garde ses points fixes.
    if (p && lienInverse((p.config || {}).lien) && (p.options || []).some((o) => o.pct !== null && o.pct !== undefined)) return null;
    const v = p && p.config ? p.config.points_fixes : undefined;
    return v === undefined || v === null || v === "" || !isFinite(Number(v)) ? null : Number(v);
  }
  // Liens dont le pari se clôt tout seul quand l'événement est saisi dans le tableau.
  const LIENS_AUTO = { desistement: "du premier retrait", candidature: "de la première déclaration" };
  // Bords politiques, pour les sons. Doit rester égal à BORDS dans pb_hooks/jeu_lib.js.
  const BORDS = { extreme_gauche: "Extrême gauche", gauche: "Gauche", ecolo: "Écologiste", centre: "Centre", droite: "Droite", extreme_droite: "Extrême droite", autre: "Autre" };
  // Points d'un duel, réglés par l'admin (onglet Paris) : gagnés par le vainqueur, perdus par le perdant.
  function gainDuel() { return S.etat && S.etat.reglesDuels ? S.etat.reglesDuels.gain : 20; }
  function perteDuel() { return S.etat && S.etat.reglesDuels ? S.etat.reglesDuels.perte : 0; }
  function texteReglesDuel() {
    return "gagne " + gainDuel() + " points de bonus" + (perteDuel() ? ", et le perdant en perd " + perteDuel() : ", et le perdant ne perd rien");
  }
  const COULEURS_COURBES = ["#3A6FB0", "#2E8B8B", "#C9930F", "#7A4FA3", "#5E8C3A"];

  const ICONES = {
    retour: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01" stroke-linecap="round"/></svg>',
    suite: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    calendrier: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke-linecap="round"/></svg>',
    croix: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke-linecap="round"/></svg>',
    medaille: '<svg viewBox="0 0 48 48" aria-hidden="true"><path class="RUBAN" d="M15 3h7l4 13h-7zM33 3h-7l-4 13h7z"/><circle class="MEDAILLE" cx="24" cy="30" r="13"/><path class="RUBAN" d="M24 23.5l2 4.2 4.6.5-3.4 3.1 1 4.5-4.2-2.4-4.2 2.4 1-4.5-3.4-3.1 4.6-.5z"/></svg>',
  };

  // ======================================================================
  // Outils
  // ======================================================================

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      // Espaces insécables de la typographie française : jamais de « ? » seul en début de ligne.
      .replace(/ ([?!:;»])/g, "\u202F$1").replace(/« /g, "«\u202F")
      .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function dms(s) {
    if (!s) return 0;
    const t = Date.parse(String(s).replace(" ", "T"));
    return isNaN(t) ? 0 : t;
  }
  function maintenant() { return Date.now() + S.ecart; }
  const fmtJour = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const fmtCourt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const fmtHeure = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  const fmtComplet = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  const fmtNb = new Intl.NumberFormat("fr-FR");
  function jour(ms) { return fmtJour.format(new Date(ms)); }
  function court(ms) { return fmtCourt.format(new Date(ms)); }
  function heure(ms) { return fmtHeure.format(new Date(ms)).replace(":", "\u00A0h\u00A0").replace(/ (\d{1,2})\u00A0h/, "\u00A0$1\u00A0h"); }
  function nb(n) { return fmtNb.format(n); }
  function pctTxt(p) { return String(p).replace(".", ",") + "\u202F%"; }
  function pluriel(n, mot, motPluriel) { return nb(n) + " " + (Math.abs(n) > 1 ? (motPluriel || mot + "s") : mot); }
  function dans(iso) {
    const d = dms(iso) - maintenant();
    const abs = Math.abs(d);
    let t;
    if (abs < 3600000) t = Math.max(1, Math.round(abs / 60000)) + " min";
    else if (abs < 48 * 3600000) t = Math.round(abs / 3600000) + " h";
    else t = Math.round(abs / 86400000) + " jours";
    return d >= 0 ? "dans " + t : "il y a " + t;
  }
  // Cette valeur doit rester égale à PLAFOND_POINTS dans pb_hooks/jeu_lib.js.
  const PLAFOND_POINTS = 300;
  function pointsProba(pct) {
    const p = Math.min(99, Math.max(1, Number(pct) || 50));
    return Math.min(PLAFOND_POINTS, Math.round(1000 / p));
  }
  function avecCoef(pari, base) { return Math.round(base * (Number(pari.coef) || 1)); }
  function coefTxt(c) { return "×" + String(c).replace(".", ","); }
  function parId(liste) {
    const o = {};
    (liste || []).forEach((x) => { o[x.id] = x; });
    return o;
  }
  function copie(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function memeReponse(a, b) {
    const s = (v) => {
      if (Array.isArray(v)) return "[" + v.map(s).join(",") + "]";
      if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => k + ":" + s(v[k])).join(",") + "}";
      return JSON.stringify(v === undefined ? null : v);
    };
    return s(a) === s(b);
  }

  async function api(chemin, opts) {
    opts = opts || {};
    try {
      return await pb.send(chemin, { method: opts.method || "GET", body: opts.body });
    } catch (err) {
      if (err && err.status === 401) {
        pb.authStore.clear();
        location.hash = "#/connexion";
      }
      const msg = (err && err.response && err.response.message) || (err && err.message) || "Le serveur ne répond pas.";
      throw new Error(msg === "Too Many Requests." ? "Trop de tentatives : patiente une minute avant de réessayer." : msg);
    }
  }

  async function chargerEtat(force) {
    if (!force && S.etat && Date.now() - S.etatLe < 15000) return S.etat;
    const e = await api("/api/jeu/etat");
    S.ecart = dms(e.serveur) - Date.now();
    S.etat = e;
    S.etatLe = Date.now();
    return e;
  }
  async function chargerClassement(force) {
    if (!force && S.classement && Date.now() - S.classementLe < 15000) return S.classement;
    S.classement = await api("/api/jeu/classement");
    S.classementLe = Date.now();
    return S.classement;
  }
  function invalider() { S.etatLe = 0; S.classementLe = 0; }
  function aller(hash) {
    if (location.hash === hash) router();
    else location.hash = hash;
  }

  let minuterieToast = null;
  // Message en haut de l'écran. opts.succes : coche verte et message plus long (action importante confirmée).
  // Un clic sur le message le ferme.
  function notifier(message, erreur, opts) {
    opts = opts || {};
    const t = document.getElementById("toast");
    t.textContent = (opts.succes ? "✓ " : "") + message;
    const classe = "toast" + (erreur ? " erreur" : opts.succes ? " succes" : "");
    t.className = classe + " visible";
    t.onclick = () => { clearTimeout(minuterieToast); t.className = classe; };
    clearTimeout(minuterieToast);
    minuterieToast = setTimeout(() => { t.className = classe; }, opts.duree || (erreur ? 5000 : opts.succes ? 6000 : 2800));
  }

  // Boîte de dialogue maison. boutons : [{ valeur, libelle, classe }]. Renvoie la valeur du bouton cliqué (null : fermée).
  // racine : l'élément de la boîte, pour lire les champs avant sa fermeture (lire(racine)).
  function boiteDialogue(opts) {
    return new Promise((resolve) => {
      const fond = document.createElement("div");
      fond.className = "dialogue-fond";
      fond.innerHTML = '<div class="dialogue carte' + (opts.classe ? " " + opts.classe : "") + '" role="dialog" aria-modal="true" aria-labelledby="dialogue-titre"><h2 id="dialogue-titre">' + esc(opts.titre) + "</h2>" +
        (opts.html || "") + '<div class="dialogue-boutons' + (opts.enLigne ? " en-ligne" : "") + '">' +
        opts.boutons.map((b) => '<button type="button" class="' + (b.classe || "bouton") + '" data-valeur="' + esc(b.valeur) + '"' + (b.defaut ? " data-defaut" : "") + ">" + esc(b.libelle) + "</button>").join("") + "</div></div>";
      const fermer = (valeur) => {
        const lu = opts.lire && valeur !== null ? opts.lire(fond) : undefined;
        document.removeEventListener("keydown", echap);
        fond.remove();
        resolve(opts.lire ? { valeur: valeur, lu: lu } : valeur);
      };
      const echap = (ev) => { if (ev.key === "Escape") fermer(null); };
      fond.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-valeur]");
        if (b) fermer(b.dataset.valeur);
        else if (ev.target === fond) fermer(null);
      });
      document.addEventListener("keydown", echap);
      document.body.appendChild(fond);
      const premier = fond.querySelector("select, input, textarea, [data-defaut]") || fond.querySelector("[data-valeur]");
      if (premier) premier.focus();
      const aCopier = fond.querySelector("[data-a-copier]");
      if (aCopier) aCopier.select();
      // Entrée dans un champ texte : valide avec le bouton principal.
      fond.querySelectorAll("input").forEach((i) => i.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); const b = fond.querySelector("[data-defaut]"); if (b) b.click(); }
      }));
    });
  }

  // Mise en forme d'un message de confirmation : paragraphes séparés par une ligne vide,
  // lignes commençant par « - » en liste à puces.
  function texteEnHtml(texte) {
    return String(texte).split(/\n{2,}/).map((para) => {
      const lignes = para.split("\n");
      let html = "";
      let liste = [];
      const vider = () => { if (liste.length) { html += "<ul>" + liste.map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul>"; liste = []; } };
      lignes.forEach((l) => {
        const m = l.match(/^\s*-\s+(.*)$/);
        if (m) { liste.push(m[1]); return; }
        vider();
        if (l.trim()) html += "<p>" + esc(l.trim()) + "</p>";
      });
      vider();
      return html;
    }).join("");
  }

  // Remplace la boîte native await confirmer() : titre, texte mis en forme, boutons Annuler et Valider.
  // Le premier paragraphe court sert de titre ; une dernière question courte (« Valider ? ») devient le libellé du bouton.
  // Renvoie true si l'admin valide.
  async function confirmer(message, opts) {
    opts = opts || {};
    const paras = String(message).split(/\n{2,}/);
    let titre = opts.titre;
    if (!titre && paras.length > 1 && paras[0].length <= 140 && paras[0].indexOf("\n") < 0) titre = paras.shift();
    if (!titre) { titre = paras.length === 1 && paras[0].length <= 140 ? paras.shift() : "Confirmer"; }
    // Bouton principal : le verbe du titre (« Clore », « Supprimer »…) plutôt qu'un « Valider » générique.
    const VERBES = ["Clore", "Rouvrir", "Supprimer", "Effacer", "Retirer", "Remplacer", "Vider", "Marquer"];
    const verbe = VERBES.find((v) => titre.indexOf(v + " ") === 0);
    let ok = opts.ok || (verbe ? verbe : "");
    titre = titre.replace(/\s*:\s*$/, "");
    const derniere = paras.length ? paras[paras.length - 1].trim() : "";
    if (/^[^\n]{2,40}\?$/.test(derniere)) { paras.pop(); if (!ok) ok = derniere.replace(/\s*\?$/, ""); }
    const attention = /^Attention\b/i.test(titre);
    const danger = opts.danger !== undefined ? opts.danger : /\b(Supprimer|Effacer|Retirer|supprimés?|effacés?)\b/.test(titre);
    const r = await boiteDialogue({
      titre: titre.replace(/^Attention\s*[,:]\s*/i, "").replace(/^./, (c) => c.toUpperCase()),
      classe: attention ? "dialogue-attention" : danger ? "dialogue-danger" : "",
      html: (attention ? '<p class="dialogue-alerte">Attention</p>' : "") + texteEnHtml(paras.join("\n\n")),
      enLigne: true,
      boutons: [
        { valeur: "non", libelle: opts.annuler || "Annuler", classe: "bouton bouton-clair" },
        { valeur: "oui", libelle: ok || "Valider", classe: "bouton" + (danger ? " bouton-rouge" : ""), defaut: true },
      ],
    });
    return r === "oui";
  }

  // Remplace prompt() : un champ texte. Renvoie le texte saisi, ou null si l'admin annule.
  async function saisirTexte(message, opts) {
    opts = opts || {};
    const r = await boiteDialogue({
      titre: opts.titre || "Confirmer",
      classe: opts.danger ? "dialogue-danger" : "",
      html: texteEnHtml(message) + '<label class="champ"><span>' + esc(opts.libelle || "Ta réponse") + '</span><input type="text" autocomplete="off" data-saisie></label>',
      enLigne: true,
      boutons: [
        { valeur: "non", libelle: "Annuler", classe: "bouton bouton-clair" },
        { valeur: "oui", libelle: opts.ok || "Valider", classe: "bouton" + (opts.danger ? " bouton-rouge" : ""), defaut: true },
      ],
      lire: (racine) => racine.querySelector("[data-saisie]").value,
    });
    return r.valeur === "oui" ? r.lu : null;
  }
  function coupDeTampon() {
    const t = document.getElementById("tampon");
    t.classList.remove("actif");
    void t.offsetWidth;
    t.classList.add("actif");
    setTimeout(() => t.classList.remove("actif"), 1200);
  }

  // ======================================================================
  // Volumes : deux réglages, musique et bruitages, de 0 à 100.
  // Ouverts par le bouton de l'en-tête, mémorisés dans le navigateur de chaque joueur.
  // ======================================================================

  const Volumes = (function () {
    const lire = (cle, defaut) => {
      try {
        const v = localStorage.getItem(cle);
        if (v !== null && isFinite(Number(v))) return Math.max(0, Math.min(100, Number(v)));
      } catch (err) { /* stockage indisponible */ }
      return defaut;
    };
    // Musique à 25 par défaut : présente mais discrète. Un joueur qui l'avait coupée avec l'ancien bouton la garde coupée.
    let musiqueCoupee = false;
    try { musiqueCoupee = localStorage.getItem("flop-musique") === "0"; } catch (err) { /* rien */ }
    const v = { musique: lire("flop-volume-musique", musiqueCoupee ? 0 : 25), bruitages: lire("flop-volume-bruitages", 70) };
    return {
      get musique() { return v.musique; },
      get bruitages() { return v.bruitages; },
      regler(cle, valeur) {
        v[cle] = Math.max(0, Math.min(100, Number(valeur) || 0));
        try { localStorage.setItem("flop-volume-" + cle, String(v[cle])); } catch (err) { /* rien */ }
      },
    };
  })();

  // ======================================================================
  // Bruitages fabriqués dans le navigateur
  // ======================================================================

  const Son = (function () {
    let ctx = null;
    let sortie = null;
    function pret() {
      if (!Volumes.bruitages) return null;
      // Pas de son tant que la personne n'a pas encore interagi avec la page.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C();
        sortie = ctx.createGain();
        sortie.connect(ctx.destination);
      }
      sortie.gain.value = 0.7 * (Volumes.bruitages / 100);
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    }
    function note(f, debut, duree, type, vol, glisse) {
      const c = pret();
      if (!c) return;
      const t = c.currentTime + debut;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(f, t);
      if (glisse) o.frequency.exponentialRampToValueAtTime(glisse, t + duree);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.25, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
      o.connect(g).connect(sortie);
      o.start(t);
      o.stop(t + duree + 0.05);
    }
    function souffle(duree, vol, freq) {
      const c = pret();
      if (!c) return;
      const buf = c.createBuffer(1, Math.floor(c.sampleRate * duree), c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = c.createBufferSource();
      src.buffer = buf;
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = vol;
      src.connect(f).connect(g).connect(sortie);
      src.start();
    }
    return {
      clic() { note(900, 0, 0.05, "triangle", 0.12); },
      pop() { note(480, 0, 0.09, "sine", 0.32, 1150); },
      refus() { note(220, 0, 0.15, "square", 0.07); },
      tampon() { souffle(0.16, 0.8, 220); note(120, 0, 0.18, "sine", 0.45, 55); },
      piece() { [1046.5, 1318.5, 1568, 2093].forEach((f, i) => note(f, 0.15 + i * 0.065, 0.2, "triangle", 0.18)); },
      tic() { note(1500 + Math.random() * 300, 0, 0.03, "square", 0.03); },
      carillon() { [1318.5, 1760, 2637].forEach((f, i) => note(f, i * 0.09, 0.6, "sine", 0.11)); },
      fanfare() {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(f, i * 0.11, i === 3 ? 0.55 : 0.15, "square", 0.08));
        for (let i = 0; i < 8; i++) note(1800 + Math.random() * 1600, 0.45 + i * 0.04, 0.14, "sine", 0.05);
      },
      rate() { [311, 294, 277, 262].forEach((f, i) => note(f, i * 0.36, i === 3 ? 0.9 : 0.32, "sawtooth", 0.08)); },
    };
  })();

  // ======================================================================
  // Image d'accueil, sons et musique gérés dans l'onglet Médias de l'administration (liste fournie par /api/jeu/medias)
  // ======================================================================

  const Banque = { bords: {}, valider: [], musique: [], affiche: null };
  let clipEnCours = null;
  // Renvoie true si le son est pris en charge (joué, ou bruitages coupés).
  function jouerFichier(url) {
    try {
      if (!Volumes.bruitages) return true;
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
      if (clipEnCours) clipEnCours.pause();
      const a = new Audio(url);
      a.volume = Volumes.bruitages / 100;
      clipEnCours = a;
      const lecture = a.play();
      if (lecture) lecture.catch(() => {});
      return true;
    } catch (err) {
      return false;
    }
  }
  function auHasard(liste) { return liste[Math.floor(Math.random() * liste.length)]; }
  // Un son du bord politique du candidat, sinon le petit « pop ».
  function sonCandidat(id) {
    const c = S.etat ? (S.etat.candidats || []).find((x) => x.id === id) : null;
    const liste = c && c.bord ? Banque.bords[c.bord] || [] : [];
    if (liste.length && jouerFichier(auHasard(liste))) return;
    Son.pop();
  }
  function sonValider() {
    if (Banque.valider.length && jouerFichier(auHasard(Banque.valider))) return;
    Son.tampon();
    Son.piece();
  }

  // Musique de fond, au volume réglé par le joueur (25 par défaut, discret).
  // Un seul morceau : en boucle. Plusieurs : lecture aléatoire. Les morceaux sont tirés dans un ordre mélangé ;
  // quand tous sont passés, on remélange sans rejouer tout de suite le dernier. Le premier morceau est tiré au hasard,
  // en évitant celui qui a commencé la visite précédente (mémorisé dans le navigateur).
  const Musique = (function () {
    let audio = null;
    let ordre = [];
    let dernier = "";
    let premier = true;
    function memoire(valeur) {
      try {
        if (valeur === undefined) return localStorage.getItem("flop-musique-debut") || "";
        localStorage.setItem("flop-musique-debut", valeur);
      } catch (err) { /* stockage indisponible */ }
      return "";
    }
    function melanger(liste) {
      const l = liste.slice();
      for (let i = l.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = l[i]; l[i] = l[j]; l[j] = t;
      }
      return l;
    }
    function suivant() {
      const liste = Banque.musique;
      if (liste.length === 1) return liste[0];
      ordre = ordre.filter((u) => liste.indexOf(u) >= 0);
      if (!ordre.length) {
        ordre = melanger(liste);
        // Jamais deux fois de suite le même morceau ; au premier, pas celui qui a ouvert la visite précédente.
        const eviter = dernier || (premier ? memoire() : "");
        if (ordre[0] === eviter) ordre.push(ordre.shift());
      }
      return ordre.shift();
    }
    function lancer() {
      const url = suivant();
      if (premier) { memoire(url); premier = false; }
      dernier = url;
      audio = new Audio(url);
      audio.dataset.src = url;
      audio.loop = Banque.musique.length === 1;
      audio.addEventListener("ended", () => {
        if (audio && audio.dataset.src === url && !audio.loop) { audio = null; appliquer(); }
      });
      // Fichier illisible : on passe au suivant, s'il y en a un.
      audio.addEventListener("error", () => {
        if (audio && audio.dataset.src === url && Banque.musique.length > 1) { audio = null; setTimeout(appliquer, 1000); }
      });
    }
    function appliquer() {
      const v = Volumes.musique;
      const liste = Banque.musique;
      // Morceau retiré dans l'administration : il s'arrête.
      if (audio && liste.indexOf(audio.dataset.src) < 0) { audio.pause(); audio = null; }
      if (!liste.length) return;
      if (!v) { if (audio) audio.pause(); return; }
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      if (!audio) { lancer(); majBoutonSon(); }
      // Un morceau ajouté ou retiré : en boucle seulement s'il n'en reste qu'un.
      audio.loop = liste.length === 1;
      // Courbe douce : les petits réglages restent discrets.
      audio.volume = Math.pow(v / 100, 2);
      if (audio.paused) {
        const lecture = audio.play();
        if (lecture) lecture.catch(() => {});
      }
    }
    // Bouton « Morceau suivant » du panneau de son : le morceau en cours s'arrête, le suivant de la liste démarre.
    function suivante() {
      if (Banque.musique.length < 2 || !Volumes.musique) return;
      if (audio) { audio.pause(); audio = null; }
      appliquer();
    }
    function enCours() { return audio ? audio.dataset.src : ""; }
    return { appliquer: appliquer, suivante: suivante, enCours: enCours };
  })();
  // Nom lisible d'un morceau : le nom du fichier, sans le suffixe ajouté par PocketBase ni l'extension.
  function nomMorceau(url) {
    let n = String(url || "").split("/").pop();
    try { n = decodeURIComponent(n); } catch (err) { /* nom tel quel */ }
    return n.replace(/_[a-z0-9]{10}(\.[a-z0-9]+)$/i, "$1").replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ");
  }

  async function chargerSons() {
    try {
      const r = await api("/api/jeu/medias");
      Banque.bords = r.bords || {};
      Banque.valider = r.valider || [];
      // Liste des morceaux ; une ancienne version du serveur renvoyait une seule adresse.
      Banque.musique = Array.isArray(r.musique) ? r.musique : r.musique ? [r.musique] : [];
      Banque.affiche = r.affiche || null;
    } catch (err) { /* sans médias : les bruitages du navigateur prennent le relais */ }
    majAffiche();
    majBoutonSon();
    Musique.appliquer();
  }
  // L'image d'accueil arrive après le premier affichage : elle est ajoutée ou retirée sur place.
  function majAffiche() {
    document.querySelectorAll(".accueil-flop").forEach((sec) => {
      const div = sec.querySelector(".affiche");
      if (!Banque.affiche) { if (div) div.remove(); return; }
      if (div) { div.querySelector("img").src = Banque.affiche; return; }
      sec.insertAdjacentHTML("afterbegin", '<div class="affiche"><img data-affiche src="' + esc(Banque.affiche) + '" alt=""></div>');
    });
  }

  const mouvementReduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function confettis(n) {
    if (mouvementReduit) return;
    const couleurs = ["#FF6FB5", "#2D4FA8", "#F5D65B", "#2FB98A", "#E1352E", "#B58CFF"];
    for (let i = 0; i < (n || 70); i++) {
      const el = document.createElement("div");
      el.className = "confetti";
      el.style.left = Math.random() * 100 + "vw";
      el.style.background = couleurs[i % couleurs.length];
      el.style.setProperty("--x", (Math.random() * 200 - 100) + "px");
      el.style.setProperty("--r", (Math.random() * 1080 - 540) + "deg");
      el.style.setProperty("--d", (1.8 + Math.random() * 1.5) + "s");
      el.style.animationDelay = Math.random() * 0.25 + "s";
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3800);
    }
  }

  // Petite mémoire locale par joueur : dernier grade vu, derniers points vus, résultats déjà fêtés.
  function memoire(cle, valeur) {
    const id = pb.authStore.record ? pb.authStore.record.id : "anonyme";
    const k = "flop-" + cle + "-" + id;
    try {
      if (valeur === undefined) return JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k, JSON.stringify(valeur));
    } catch (err) { return null; }
    return valeur;
  }

  function gradeDe(points) {
    let n = 0;
    JEU.grades.forEach((g, i) => { if (points >= g[1]) n = i; });
    return n;
  }

  function ouvrirPromotion(grade) {
    document.getElementById("promo-icone").textContent = grade[2];
    document.getElementById("promo-texte").textContent = "Tu deviens " + grade[0] + ". Tes amis vont devoir t’appeler autrement.";
    document.getElementById("promo").classList.add("visible");
    document.getElementById("promo-ok").focus();
    Son.fanfare();
    confettis();
  }

  function rendre(html) {
    const actif = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.cle : null;
    app.innerHTML = html;
    placerPub();
    ouvrirBulleAuto();
    appliquerFiltres();
    app.querySelectorAll("img[data-affiche]").forEach((img) => {
      img.addEventListener("error", () => img.closest(".affiche").remove());
    });
    if (actif) {
      const el = app.querySelector('[data-cle="' + CSS.escape(actif) + '"]');
      if (el) el.focus({ preventScroll: true });
    }
  }

  function badgeGuilde(gid) {
    const g = S.etat ? parId(S.etat.guildes)[gid] : null;
    if (!g) return "";
    return '<span class="guilde" style="--c:' + esc(g.couleur) + '"><i></i>' + esc(g.nom) + "</span>";
  }
  function partiDe(id) {
    const c = S.etat ? parId(S.etat.candidats)[id] : null;
    return c ? c.parti : "";
  }
  function libelle(pari, id) {
    const o = (pari.options || []).find((x) => x.id === id);
    if (o) return o.label;
    // Un gagnant absent des réponses du pari (candidat déclaré sans avoir été pressenti) : son nom dans le tableau.
    const c = S.etat ? (S.etat.candidats || []).find((x) => x.id === id) : null;
    return c ? c.nom : "réponse retirée";
  }
  // « Le prochain qui se présente » : le joueur peut écrire un nom absent de la liste.
  function accepteNomLibre(p) { return (p.config || {}).lien === "candidature"; }
  function pointsLibreDe(p) {
    const v = p.config ? p.config.points_libre : undefined;
    if (v !== undefined && v !== null && v !== "" && isFinite(Number(v))) return Number(v);
    const f = pointsFixesDe(p);
    return f === null ? 200 : 2 * f;
  }
  function slugNom(s) { return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function puceEtat(p) {
    const txt = {
      brouillon: "Brouillon",
      a_venir: "Ouvre le " + court(dms(p.ouverture)),
      ouvert: "Ouvert",
      clos: "Clos",
      resolu: "Résultat connu",
    }[p.etat];
    return '<span class="puce puce-' + (p.etat === "a_venir" ? "clos" : p.etat) + '">' + esc(txt) + "</span>";
  }
  function puceCoef(p) {
    return Number(p.coef) !== 1 ? '<span class="puce puce-coef" title="Les points de ce pari sont multipliés par ' + esc(String(p.coef).replace(".", ",")) + '">' + coefTxt(p.coef) + "</span>" : "";
  }

  // ======================================================================
  // Navigation
  // ======================================================================

  function majNav(hash) {
    const cle = hash.indexOf("#/pari") === 0 ? "paris" : hash.indexOf("#/admin") === 0 ? "profil" : (hash.split("/")[1] || "paris");
    nav.querySelectorAll("a[data-nav]").forEach((a) => {
      if (a.dataset.nav === cle) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  async function router() {
    const hash = location.hash || "#/paris";
    const connecte = pb.authStore.isValid && pb.authStore.record;
    nav.hidden = !connecte;
    majNav(hash);
    if (hash !== S.derniereRoute) window.scrollTo(0, 0);
    // Les onglets de l'administration en pleine largeur ; l'éditeur de pari et la page Résultat restent étroits.
    app.classList.toggle("large", /^#\/admin(\/[a-z]+)?$/.test(hash));
    S.derniereRoute = hash;
    S.jetonRoute++;
    let m;
    try {
      // Lien de désabonnement d'un email : accessible connecté ou non.
      if ((m = hash.match(/^#\/desabonnement\/([A-Za-z0-9]+)\/(recap|nouveaux)$/))) return await vueDesabonnement(m[1], m[2]);
      if (!connecte) {
        if ((m = hash.match(/^#\/inscription(?:\/([A-Za-z0-9]+))?/))) return await vueInscription(m[1] || "");
        if (hash.indexOf("#/regles") === 0) return await vueRegles(hash);
        return await vueConnexion();
      }
      if (hash === "#/" || hash === "#/paris" || hash === "#" || hash.indexOf("#/connexion") === 0 || hash.indexOf("#/inscription") === 0) {
        if (hash !== "#/paris") history.replaceState(null, "", "#/paris");
        return await vueParis();
      }
      if ((m = hash.match(/^#\/pari\/([A-Za-z0-9_]+)$/))) return await vuePari(m[1]);
      if ((m = hash.match(/^#\/classement(?:\/([a-z]+))?$/))) return await vueClassement(m[1] || "joueurs");
      if (hash === "#/calendrier") return await vueCalendrier();
      if (hash.indexOf("#/regles") === 0) return await vueRegles(hash);
      if (hash === "#/profil") return await vueProfil();
      if ((m = hash.match(/^#\/admin(?:\/([a-z]+))?(?:\/([A-Za-z0-9_]+))?$/))) return await vueAdmin(m[1] || "paris", m[2] || "");
      location.hash = "#/paris";
    } catch (err) {
      rendre('<div class="message message-erreur">' + esc(err.message) + '</div><p><a href="#/paris">Revenir aux paris</a></p>');
    }
  }

  // ======================================================================
  // Connexion et inscription
  // ======================================================================

  async function vueConnexion() {
    let premier = false;
    try { premier = (await api("/api/jeu/accueil")).premierCompte; } catch (err) { /* serveur injoignable : on affiche quand même le formulaire */ }
    rendre(
      '<div class="accueil-connexion">' + enteteAccueil() +
      '<p class="discret" style="text-align:center;margin:1rem auto">Le jeu de pronostics entre amis sur la présidentielle 2027.</p>' +
      (premier ? '<div class="message message-info">Aucun compte n’existe encore. <a href="#/inscription">Crée le premier compte</a> : il sera administrateur du jeu.</div>' : "") +
      '<form class="carte" data-form="connexion" novalidate>' +
      '<label class="champ"><span>Email</span><input type="email" name="email" autocomplete="username" required></label>' +
      '<label class="champ"><span>Mot de passe</span><input type="password" name="mdp" autocomplete="current-password" required></label>' +
      '<div class="erreur-form" aria-live="polite"></div>' +
      '<button class="bouton bouton-large" type="submit">Se connecter</button>' +
      "</form>" +
      '<p style="margin-top:1.5rem">Pas encore de compte ? <a href="#/inscription">Créer un compte avec un code d’invitation</a></p>' +
      '<p><a href="#/regles">Lire les règles du jeu</a></p>' +
      '<p class="petit discret">Mot de passe oublié : demande à l’admin du jeu de le réinitialiser.</p>' +
      "</div>"
    );
  }

  // ---------- Désabonnement depuis un email ----------
  const TYPES_MAILS = { recap: "le récapitulatif du dimanche", nouveaux: "l’annonce des nouveaux paris" };
  async function vueDesabonnement(jeton, type, abonner) {
    rendre('<p class="chargement">Un instant…</p>');
    let r;
    try {
      r = await api("/api/jeu/desabonnement", { method: "POST", body: { jeton: jeton, type: type, abonner: !!abonner } });
    } catch (err) {
      rendre('<h1>Emails</h1><div class="message message-erreur">' + esc(err.message) + "</div>" +
        '<p>Tes réglages d’emails sont aussi dans <a href="#/profil">ton profil</a>.</p>');
      return;
    }
    if (S.etat && S.etat.moi) {
      if (type === "recap") S.etat.moi.mailsRecap = r.abonne;
      else S.etat.moi.mailsNouveaux = r.abonne;
    }
    rendre("<h1>Emails</h1>" +
      '<div class="carte"><p style="margin-top:0">' + esc(r.pseudo) + ", " + (r.abonne ? "tu reçois de nouveau " : "tu ne recevras plus ") + esc(TYPES_MAILS[type]) + ".</p>" +
      '<p class="petit discret">Tes autres emails ne changent pas. Tous tes réglages d’emails sont dans <a href="#/profil">ton profil</a>.</p>' +
      '<button type="button" class="bouton bouton-clair" data-action="' + (r.abonne ? "mail-desabonner" : "mail-reabonner") + '" data-jeton="' + esc(jeton) + '" data-type="' + esc(type) + '">' +
      (r.abonne ? "Ne plus le recevoir" : "Finalement, je veux le recevoir") + "</button></div>" +
      '<p><a href="#/paris">Aller aux paris</a></p>');
  }

  async function vueInscription(code) {
    const acc = await api("/api/jeu/accueil");
    S.inscriptionGuilde = S.inscriptionGuilde || "";
    rendre(
      '<div class="accueil-connexion">' +
      "<h1>Rejoindre le jeu</h1>" +
      (acc.premierCompte
        ? '<div class="message message-info">Premier compte du jeu : tu en deviens l’admin. Aucun code n’est nécessaire.</div>'
        : '<p class="discret">Il te faut le code d’invitation envoyé par l’admin du jeu.</p>') +
      '<form class="carte" data-form="inscription" novalidate>' +
      (acc.premierCompte ? "" : '<label class="champ"><span>Code d’invitation</span><input type="text" name="code" value="' + esc(code) + '" autocomplete="off" autocapitalize="characters" required></label>') +
      '<label class="champ"><span>Pseudo</span><input type="text" name="pseudo" maxlength="30" autocomplete="nickname" required><small>C’est le nom que les autres joueurs verront.</small></label>' +
      '<label class="champ"><span>Email</span><input type="email" name="email" autocomplete="email" required><small>Sert seulement à te connecter.</small></label>' +
      '<label class="champ"><span>Mot de passe</span><input type="password" name="mdp" minlength="10" autocomplete="new-password" required><small>10 caractères minimum.</small></label>' +
      '<div class="champ"><span id="lbl-guilde">Ta guilde</span>' +
      '<div class="choix-guildes" role="radiogroup" aria-labelledby="lbl-guilde">' +
      acc.guildes.map((g) =>
        '<button type="button" class="choix-guilde" role="radio" aria-checked="' + (S.inscriptionGuilde === g.id) + '" data-action="choisir-guilde" data-id="' + esc(g.id) + '" data-cle="g-' + esc(g.id) + '" style="--c:' + esc(g.couleur) + '">' + esc(g.nom) + "</button>"
      ).join("") +
      "</div><small>Le choix est définitif. Le classement des guildes se fait sur la moyenne de leurs membres.</small></div>" +
      '<div class="erreur-form" aria-live="polite"></div>' +
      '<button class="bouton bouton-rouge bouton-large" type="submit">Créer mon compte</button>' +
      "</form>" +
      '<p style="margin-top:1.5rem"><a href="#/connexion">J’ai déjà un compte</a></p>' +
      "</div>"
    );
  }

  // ======================================================================
  // Accueil : la liste des paris
  // ======================================================================

  async function vueParis() {
    const res = await Promise.all([chargerEtat(), chargerClassement().catch(() => null)]);
    const e = res[0];
    const cl = res[1];
    const moiCl = cl ? cl.joueurs.find((j) => j.id === e.moi.id) : null;
    const groupes = { ouvert: [], a_venir: [], clos: [], resolu: [], brouillon: [] };
    e.paris.forEach((p) => groupes[p.etat].push(p));
    groupes.ouvert.sort((a, b) => dms(a.cloture) - dms(b.cloture));
    groupes.a_venir.sort((a, b) => dms(a.ouverture) - dms(b.ouverture));
    groupes.clos.sort((a, b) => dms(b.cloture) - dms(a.cloture));
    groupes.resolu.sort((a, b) => dms(b.resolu_le) - dms(a.resolu_le));
    const aFaire = groupes.ouvert.filter((p) => !p.monProno && p.type !== "vote");
    const nbPronos = e.paris.filter((p) => p.monProno).length;

    let html = enteteAccueil() + carteJoueur(e, cl, moiCl) + bandeauDefis(e) + blocProchain(groupes.ouvert) + blocAJour(groupes.ouvert) + blocDuels(e, cl);

    if (!nbPronos) {
      html += '<div class="message message-info">Première visite ? <a href="#/regles">Les règles</a> expliquent comment les points sont calculés, et <a href="#/calendrier">le calendrier</a> montre quand chaque pari ouvre.</div>';
    }

    // La pub de la page se place dans la liste : après le 3e pari, ou après le dernier s'il y en a moins.
    const pub = pubDeLaPage();
    const totalParis = groupes.ouvert.length + groupes.a_venir.length + groupes.clos.length + groupes.resolu.length + groupes.brouillon.length;
    const placePub = Math.min(3, totalParis);
    let vus = 0;
    const avecPubs = (items) => items.map((x) => { vus++; return x + (pub && vus === placePub ? cartePub(pub) : ""); }).join("");
    const section = (titre, liste, sousTitre) => {
      if (!liste.length) return "";
      return '<div class="section-titre"><h2>' + titre + "</h2>" + (sousTitre ? "<span>" + sousTitre + "</span>" : "") + "</div>" +
        '<ul class="liste-paris">' + avecPubs(liste.map(itemPari)) + "</ul>";
    };

    if (!groupes.ouvert.length && !groupes.a_venir.length && !groupes.clos.length && !groupes.resolu.length) {
      html += '<div class="vide"><p>Aucun pari n’est encore publié.</p><p><a href="#/calendrier">Voir le calendrier</a></p></div>';
    }
    html += section("Ouverts", groupes.ouvert, "Tu peux parier ou changer d’avis jusqu’à la clôture");
    html += section("Bientôt", groupes.a_venir);
    html += section("En attente du résultat", groupes.clos, "Les paris de tout le monde sont visibles");
    html += section("Terminés", groupes.resolu);
    if (groupes.brouillon.length) html += section("Brouillons", groupes.brouillon, "Visibles par l’admin seulement");
    html += '<div class="section-titre"><h2>Ta carrière politique</h2></div>' + echelleCarriere(moiCl ? moiCl.points : 0);
    if (cl) html += '<div class="section-titre"><h2>Tes trophées</h2><span>Provisoires jusqu’au second tour</span></div>' + grilleBadges(cl, e.moi.id);
    rendre(html);
    if (moiCl) celebrerProgression(moiCl.points);
  }

  // Une pub façon régie publicitaire : « Sponsorisé », annonceur, ⓘ, croix, adresse et bouton facultatifs.
  function cartePub(pu, horsListe) {
    if (!pu) return "";
    let domaine = "";
    if (pu.lien) {
      try { domaine = new URL(pu.lien).hostname.replace(/^www\./, ""); } catch (err) { domaine = ""; }
    } else {
      domaine = norm(pu.nom).replace(/[^a-z0-9]+/g, "") + ".fr";
    }
    const lien = (contenu, classe) => pu.lien
      ? '<a class="' + classe + '" href="' + esc(pu.lien) + '" target="_blank" rel="noopener noreferrer sponsored">' + contenu + "</a>"
      : contenu;
    const raison = S.pubPage && S.pubPage.pub === pu ? S.pubPage.raison : null;
    const fig = '<figure class="pub" data-pub>' +
      '<div class="pub-haut"><span class="pub-spons">Sponsorisé</span><span class="pub-annonceur">' + esc(pu.nom) + " – Partenaire officiel</span>" +
      '<span class="pub-icones">' + (raison ? '<button type="button" data-action="pub-pourquoi" aria-label="Pourquoi je vois cette pub ?" title="Pourquoi je vois cette pub ?">i</button>' : "") +
      '<button type="button" data-action="pub-fermer" aria-label="Masquer cette pub" title="Masquer cette pub">✕</button></span></div>' +
      (raison ? '<div class="pub-bulle" hidden><b>Pourquoi je vois cette pub ?</b>' + esc(raison) + "</div>" : "") +
      lien('<img src="' + esc(pu.url) + '" alt="Publicité de ' + esc(pu.nom) + '" loading="lazy">', "pub-image") +
      (pu.adresse || pu.bouton
        ? '<div class="pub-bas"><span class="pub-domaine">' + (pu.adresse ? esc(domaine) : "") + "</span>" +
          (pu.bouton ? (pu.lien ? lien(esc(pu.texte), "pub-cta") : '<button type="button" class="pub-cta" data-action="pub-cta">' + esc(pu.texte) + "</button>") : "") + "</div>"
        : "") +
      "</figure>";
    return horsListe ? '<div class="pub-page">' + fig + "</div>" : '<li class="item-pub">' + fig + "</li>";
  }

  // « Pourquoi je vois cette pub ? » : une fausse raison tirée des vraies données de jeu du joueur.
  // Rien tant qu'il a donné moins de 3 pronostics. Ne dit jamais comment les pubs sont vraiment choisies.
  function raisonPub() {
    const e = S.etat;
    const mes = (e && e.paris || []).filter((p) => p.monProno);
    if (mes.length < 3) return null;
    const noms = [];
    mes.forEach((p) => {
      const r = p.monProno.reponse || {};
      const ids = r.option ? [r.option] : r.reponses ? Object.keys(r.reponses).filter((k) => r.reponses[k] === "oui") : r.ordre ? r.ordre.slice(0, 1) : [];
      ids.filter((id) => id.indexOf("x_") !== 0).forEach((id) => noms.push(libelle(p, id)));
    });
    const modifs = mes.reduce((t, p) => t + (p.monProno.modifs || 0), 0);
    const jours = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
    const h = new Date().getHours();
    const cl = S.classement && e ? S.classement.joueurs.find((j) => j.id === e.moi.id) : null;
    const donnees = [];
    if (noms.length) donnees.push("vous avez parié sur " + auHasard(noms));
    donnees.push("vous avez donné " + mes.length + " pronostics");
    if (modifs >= 2) donnees.push("vous avez changé d’avis " + modifs + " fois");
    donnees.push("votre dernière connexion tombe un " + jours[new Date().getDay()]);
    if (h >= 22 || h < 6) donnees.push("vous jouez tard le soir");
    if (cl) donnees.push("vous êtes " + rangTxt(cl.rang) + " au classement");
    const absurdes = [
      "des joueurs comme vous ont aussi aimé perdre des points",
      "votre profil correspond à " + (81 + Math.floor(Math.random() * 18)) + " % à celui d’un électeur indécis",
      "vous avez survolé cette zone de l’écran avec insistance",
      "nos partenaires pensent que vous êtes prêt pour un nouveau départ",
      "votre façon de cliquer inspire confiance",
    ];
    const deux = melanger(donnees).slice(0, 2);
    return "Parce que " + deux.join(", que ") + " et que " + auHasard(absurdes) + ".";
  }
  function melanger(l) {
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const x = l[i]; l[i] = l[j]; l[j] = x;
    }
    return l;
  }

  // Une seule pub par page, sur toutes les pages des joueurs (pas l'admin), tirée au hasard parmi celles
  // que le serveur envoie. Elle reste la même tant qu'on ne change pas de page, et une nouvelle page
  // en tire une autre que la précédente quand il y en a plusieurs.
  // La bulle « Pourquoi » s'ouvre parfois d'elle-même : jamais plus d'une fois tous les 3 jours et demi,
  // et une page sur trois au plus, soit une à deux fois par semaine au maximum.
  const ECART_BULLE = 3.5 * 24 * 3600 * 1000;
  function pubDeLaPage() {
    const pubs = (S.etat && S.etat.pubs) || [];
    if (!pubs.length) return null;
    const route = location.hash || "#/paris";
    if (S.pubPage && S.pubPage.route === route && pubs.some((x) => x.url === S.pubPage.pub.url)) return S.pubPage.pub;
    const avant = S.pubPage ? S.pubPage.pub.url : "";
    const choix = pubs.length > 1 ? pubs.filter((x) => x.url !== avant) : pubs;
    const pub = choix[Math.floor(Math.random() * choix.length)];
    const raison = raisonPub();
    let derniere = 0;
    const cle = "flop-pub-bulle-" + (S.etat && S.etat.moi ? S.etat.moi.id : "");
    try { derniere = Number(localStorage.getItem(cle)) || 0; } catch (err) { derniere = Date.now(); }
    S.pubPage = { route: route, pub: pub, raison: raison, auto: !!raison && Date.now() - derniere > ECART_BULLE && Math.random() < 1 / 3, cle: cle };
    return pub;
  }
  // Appelée à chaque affichage : la page peut se redessiner pendant que la bulle est ouverte.
  function ouvrirBulleAuto() {
    const pp = S.pubPage;
    if (!pp || (!pp.auto && !pp.bulleDe)) return;
    if (pp.auto && app.querySelector("[data-pub] .pub-bulle")) {
      pp.auto = false;
      pp.bulleDe = Date.now() + 2500;
      try { localStorage.setItem(pp.cle, String(Date.now())); } catch (err) { /* rien */ }
    }
    if (!pp.bulleDe) return;
    const bulle = app.querySelector("[data-pub] .pub-bulle");
    const debut = pp.bulleDe - Date.now();
    const fin = debut + 9000;
    if (!bulle || fin <= 0) return;
    setTimeout(() => { if (bulle.isConnected) bulle.hidden = false; }, Math.max(0, debut));
    setTimeout(() => { if (bulle.isConnected) bulle.hidden = true; }, fin);
  }
  const MESSAGES_FERMER = [
    "Merci pour votre retour. Vous verrez davantage de publicités comme celle-ci.",
    "Pub masquée. Elle reviendra.",
    "C’est noté. Nos partenaires ont été prévenus.",
  ];
  const MESSAGES_CTA = [
    "Offre réservée aux membres Premium. Devenez Premium : 0 € pendant 0 mois, puis 199.99 €.",
    "Cette offre n’est pas disponible dans votre région.",
    "Vous avez déjà profité de cette offre. Enfin, d’après nos partenaires.",
    "Redirection vers l’annonceur… Échec. Réessayez après le second tour.",
  ];

  // Place la pub dans les pages autres que l'accueil (qui la met dans sa liste de paris) :
  // avant le premier intertitre qui suit le haut de la page, sinon en bas de la page.
  function placerPub() {
    const route = location.hash || "#/paris";
    if (!pb.authStore.isValid || !S.etat || /^#\/(admin|connexion|inscription)/.test(route)) return;
    if (app.querySelector(".item-pub, .pub-page")) return;
    const pub = pubDeLaPage();
    if (!pub) return;
    let parent = app;
    if (parent.children.length === 1 && parent.firstElementChild.children.length > 3) parent = parent.firstElementChild;
    const enfants = Array.from(parent.children);
    const avant = enfants.find((el, i) => i >= 2 && (el.tagName === "H2" || el.classList.contains("section-titre")));
    const tmp = document.createElement("div");
    tmp.innerHTML = cartePub(pub, true);
    parent.insertBefore(tmp.firstChild, avant || null);
  }

  // ---------- Éléments de l'accueil ----------

  function enteteAccueil() {
    return '<section class="accueil-flop">' +
      (Banque.affiche ? '<div class="affiche"><img data-affiche src="' + esc(Banque.affiche) + '" alt=""></div>' : "") +
      '<h1 class="titre-flop">' + esc(JEU.nom) + "</h1>" +
      (JEU.sousTitre ? '<p class="sous-titre-flop">' + esc(JEU.sousTitre) + "</p>" : "") +
      "</section>";
  }

  function initiales(pseudo) {
    const mots = String(pseudo || "?").trim().split(/\s+/);
    return (mots.length > 1 ? mots[0][0] + mots[1][0] : mots[0].slice(0, 2)).toUpperCase();
  }

  function carteJoueur(e, cl, moiCl) {
    const points = moiCl ? moiCl.points : 0;
    const n = gradeDe(points);
    const suivant = JEU.grades[n + 1];
    const pct = suivant ? Math.round(((points - JEU.grades[n][1]) / (suivant[1] - JEU.grades[n][1])) * 100) : 100;
    const g = parId(e.guildes)[e.moi.guilde] || {};
    return '<section class="carte joueur-flop" aria-label="Ta progression">' +
      '<div class="avatar-flop" style="--c:' + esc(g.couleur || "") + '" aria-hidden="true">' + esc(initiales(e.moi.pseudo)) + "</div>" +
      '<div><div class="grade">' + esc(e.moi.pseudo) + ", " + esc(JEU.grades[n][0]) +
      "<small>" + (suivant ? "Encore " + pluriel(suivant[1] - points, "point") + " pour devenir " + esc(suivant[0]) : "Sommet atteint : bienvenue à l’Élysée") + "</small></div>" +
      '<div class="jauge" role="progressbar" aria-label="Progression vers le grade suivant" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
      '<div class="petit discret" style="margin-top:.375rem">' + badgeGuilde(e.moi.guilde) + "</div></div>" +
      '<a class="points-flop" href="#/classement"><span id="mes-points">' + nb(points) + "</span><small>" +
      (moiCl ? (points > 1 ? "points" : "point") + ", " + moiCl.rang + (moiCl.rang === 1 ? "er" : "e") + " sur " + cl.joueurs.length : "points") + "</small></a>" +
      "</section>";
  }

  // ---------- Duels sur l'accueil ----------
  // Mes duels, tous paris confondus : [{ d, p }].
  function mesDuels(e) {
    const l = [];
    e.paris.forEach((p) => (p.duels || []).forEach((d) => l.push({ d: d, p: p })));
    return l;
  }
  // Défis reçus déjà vus : mémorisés dans le navigateur, par joueur.
  function duelsVus() { const v = memoire("duels-vus"); return Array.isArray(v) ? v : []; }
  function marquerDuelsVus(ids) {
    if (!ids.length) return;
    const v = duelsVus();
    ids.forEach((id) => { if (v.indexOf(id) < 0) v.push(id); });
    memoire("duels-vus", v.slice(-300));
  }
  // Joueurs que je peux encore défier sur un pari ouvert : ceux qui ont parié, hors moi et ceux avec qui j'ai déjà un duel.
  function defiables(p, e) {
    if (p.etat !== "ouvert" || p.type === "vote") return [];
    const mes = p.duels || [];
    if (mes.some((d) => d.lanceur === e.moi.id)) return [];
    const exclus = {};
    exclus[e.moi.id] = true;
    mes.forEach((d) => { exclus[d.lanceur] = true; exclus[d.adversaire] = true; });
    return (p.parieurs || []).filter((id) => !exclus[id]);
  }
  // Défis reçus pas encore vus, sur un pari sans résultat.
  function bandeauDefis(e) {
    const vus = duelsVus();
    const joueurs = parId(e.joueurs);
    const recus = mesDuels(e).filter((x) => x.d.adversaire === e.moi.id && x.p.etat !== "resolu" && vus.indexOf(x.d.id) < 0);
    if (!recus.length) return "";
    const lignes = recus.slice(0, 3).map((x) => '<li><a href="#/pari/' + esc(x.p.id) + '"><b>' + esc((joueurs[x.d.lanceur] || {}).pseudo || "Un joueur") + "</b> t’a défié sur « " + esc(x.p.titre) + " »</a></li>").join("");
    return '<section class="defis" role="status" aria-label="Défis reçus"><span class="defis-icone" aria-hidden="true">⚔️</span><div><b>' +
      (recus.length > 1 ? recus.length + " joueurs t’ont défié" : "On t’a défié en duel") + "</b><ul>" + lignes + "</ul>" +
      (recus.length > 3 ? '<p class="petit">Et ' + pluriel(recus.length - 3, "autre défi", "autres défis") + ".</p>" : "") + "</div>" +
      '<button type="button" class="bouton-lien" data-action="defis-vus" data-ids="' + esc(recus.map((x) => x.d.id).join(",")) + '">C’est noté</button></section>';
  }
  // « Tes duels » : en cours, derniers résultats, bilan ; sinon une invitation à lancer le premier.
  function blocDuels(e, cl) {
    const joueurs = parId(e.joueurs);
    const nom = (id) => esc((joueurs[id] || {}).pseudo || "?");
    const tous = mesDuels(e);
    const enCours = tous.filter((x) => x.p.etat !== "resolu");
    const resultats = tous.filter((x) => x.p.etat === "resolu" && x.d.statut !== "annule")
      .sort((a, b) => dms(b.p.resolu_le || b.p.cloture) - dms(a.p.resolu_le || a.p.cloture)).slice(0, 3);
    const lien = '<a href="#/classement/duels">Classement des duels</a>';
    if (!enCours.length && !resultats.length) {
      const p = e.paris.filter((x) => defiables(x, e).length).sort((a, b) => dms(a.cloture) - dms(b.cloture))[0];
      if (!p) return "";
      return '<section class="bloc-duels carte"><h2>⚔️ Tes duels</h2><p>Défie un joueur qui a parié sur « <a href="#/pari/' + esc(p.id) + '">' + esc(p.titre) + "</a> » : celui de vous deux qui marque le plus " + texteReglesDuel() + ".</p></section>";
    }
    const ligneEnCours = (x) => {
      const autre = x.d.lanceur === e.moi.id ? x.d.adversaire : x.d.lanceur;
      return '<li><a href="#/pari/' + esc(x.p.id) + '">Toi contre <b>' + nom(autre) + "</b></a> <span class=\"discret\">· " + esc(x.p.titre) + (x.d.lanceur === e.moi.id ? "" : " · il t’a défié") + "</span></li>";
    };
    const ligneResultat = (x) => {
      const autre = x.d.lanceur === e.moi.id ? x.d.adversaire : x.d.lanceur;
      const mesPts = x.d.lanceur === e.moi.id ? x.d.pointsLanceur : x.d.pointsAdversaire;
      const sesPts = x.d.lanceur === e.moi.id ? x.d.pointsAdversaire : x.d.pointsLanceur;
      const issue = x.d.statut === "nul" ? "Égalité avec" : x.d.gagnant === e.moi.id ? "Gagné contre" : "Perdu contre";
      const bonus = x.d.statut === "termine" ? (x.d.gagnant === e.moi.id ? ", +" + gainDuel() : perteDuel() ? ", −" + perteDuel() : "") : "";
      return '<li class="' + (x.d.statut === "nul" ? "" : x.d.gagnant === e.moi.id ? "duel-gagne" : "duel-perdu") + '"><a href="#/pari/' + esc(x.p.id) + '">' + issue + " <b>" + nom(autre) + "</b></a> <span class=\"discret\">· " + esc(x.p.titre) + " · " + nb(mesPts) + " à " + nb(sesPts) + bonus + "</span></li>";
    };
    const b = cl && cl.duels ? cl.duels[e.moi.id] : null;
    return '<section class="bloc-duels carte"><h2>⚔️ Tes duels</h2>' +
      (enCours.length ? '<h3>En cours</h3><ul>' + enCours.map(ligneEnCours).join("") + "</ul>" : "") +
      (resultats.length ? "<h3>Derniers résultats</h3><ul>" + resultats.map(ligneResultat).join("") + "</ul>" : "") +
      '<p class="petit discret">' + (b ? "Ton bilan : " + pluriel(b.gagnes, "gagné", "gagnés") + ", " + pluriel(b.perdus, "perdu", "perdus") + ", " + pluriel(b.nuls, "nul", "nuls") + ". " : "") + lien + "</p></section>";
  }

  // « Tu es à jour » : tous les paris ouverts ont une réponse. « Mon vote » (facultatif) et les paris à venir ne comptent pas.
  function blocAJour(ouverts) {
    const aJouer = ouverts.filter((p) => p.type !== "vote");
    if (!aJouer.length || aJouer.some((p) => !p.monProno)) return "";
    return '<p class="a-jour" role="status">✓ Tu es à jour : ' + (aJouer.length > 1
      ? "tu as répondu aux " + aJouer.length + " paris ouverts. Tu peux modifier tes réponses jusqu’à leur clôture."
      : "tu as répondu au pari ouvert. Tu peux modifier ta réponse jusqu’à sa clôture.") + "</p>";
  }

  function blocProchain(ouverts) {
    const aFaire = ouverts.filter((p) => !p.monProno && p.type !== "vote");
    const p = aFaire[0] || ouverts[0];
    if (!p) return "";
    const attente = aFaire.length > 1 ? aFaire.length + " paris t’attendent. " : "";
    const evt = aLEvenement(p);
    return '<section class="prochain" aria-label="Prochaine échéance"><div><b>' + esc(p.titre) + '</b><span class="detail">' + attente +
      (p.monProno ? "Tu as parié. " : "") + (evt ? "Clôture " + esc(clotureEvenement(p)) : "Clôture le " + esc(heure(dms(p.cloture)))) + ".</span></div>" +
      (evt ? "" : '<div class="decompte" data-cible="' + esc(p.cloture) + '" aria-label="Temps restant">' + texteDecompte(p.cloture) + "</div>") +
      '<a class="bouton bouton-jaune" href="#/pari/' + esc(p.id) + '">' + (p.monProno ? "Voir mon pari" : "Je parie") + "</a></section>";
  }

  function texteDecompte(iso) {
    let s = Math.max(0, Math.floor((dms(iso) - maintenant()) / 1000));
    const j = Math.floor(s / 86400);
    s %= 86400;
    const h = Math.floor(s / 3600);
    s %= 3600;
    const m = Math.floor(s / 60);
    return [[j, j > 1 ? "jours" : "jour"], [h, "h"], [m, "min"]].map((x) => "<span>" + x[0] + "<small>" + x[1] + "</small></span>").join("");
  }

  function echelleCarriere(points) {
    const n = gradeDe(points);
    return '<ol class="carriere">' + JEU.grades.map((g, i) =>
      '<li class="' + (i < n ? "fait" : i === n ? "ici" : "") + '"' + (i === n ? ' aria-current="step"' : "") + '><i aria-hidden="true">' + esc(g[2]) + "</i>" + esc(g[0]) + "<br><small>" + nb(g[1]) + " pts</small></li>"
    ).join("") + "</ol>";
  }

  const ICONES_TROPHEES = { champion: "🏆", boulet: "🪨", decu: "😭", visionnaire: "🔮", sniper: "🎯", duelliste: "⚔️", kamikaze: "💣", girouette: "🌪️", mouton: "🐑", retardataire: "⏰", tricheur: "🃏" };
  function grilleBadges(cl, moiId) {
    return '<div class="badges">' + cl.trophees.map((t) => {
      const moi = t.gagnants.some((g) => g.id === moiId);
      return '<button type="button" class="badge' + (moi ? "" : " verrou") + '" data-action="badge" data-ok="' + moi + '">' +
        '<span class="medaille" aria-hidden="true">' + (ICONES_TROPHEES[t.cle] || "🏅") + "</span><b>" + esc(t.nom) + "</b><small>" +
        (moi ? "Tu es en tête" : t.gagnants.length ? "En tête : " + esc(t.gagnants.slice(0, 2).map((g) => g.pseudo).join(", ")) + (t.gagnants.length > 2 ? "…" : "") : "Pas encore attribué") +
        "</small></button>";
    }).join("") + "</div>";
  }

  // Points qui défilent, et promotion quand on change de grade depuis la dernière visite.
  function celebrerProgression(points) {
    const avant = memoire("points");
    const gradeAvant = memoire("grade");
    const gradeMaintenant = gradeDe(points);
    memoire("points", points);
    memoire("grade", gradeMaintenant);
    if (typeof avant === "number" && avant < points) {
      const el = document.getElementById("mes-points");
      const t0 = performance.now();
      let dernier = 0;
      Son.piece();
      const pas = (t) => {
        const p = Math.min(1, (t - t0) / 1100);
        if (el) el.textContent = nb(Math.round(avant + (points - avant) * (1 - Math.pow(1 - p, 3))));
        if (t - dernier > 70 && p < 1) { Son.tic(); dernier = t; }
        if (p < 1) requestAnimationFrame(pas);
      };
      requestAnimationFrame(pas);
    }
    if (typeof gradeAvant === "number" && gradeMaintenant > gradeAvant) {
      setTimeout(() => ouvrirPromotion(JEU.grades[gradeMaintenant]), 900);
    }
  }

  // Paris « Le prochain qui… » : ils se closent à l'événement. Leur date de clôture reste la date limite,
  // réglable par l'admin (et le bouton Clore ferme le pari à la main) ; les joueurs voient « à l'événement ».
  const LIENS_EVENEMENT = ["desistement", "candidature", "entartage"];
  // Pari « à l'événement » : les trois paris ci-dessus, ou un pari non relié réglé ainsi (config.a_evenement).
  // Doit rester égal à aLEvenement de jeu_lib.js.
  function aLEvenement(p) {
    const c = p.config || {};
    return LIENS_EVENEMENT.indexOf(c.lien) >= 0 || (!c.lien && (c.a_evenement === true || c.a_evenement === "1"));
  }
  function clotureEvenement(p) { return "à l’événement, au plus tard le " + heure(dms(p.cloture)); }

  // Sur la liste des paris : mes duels sur ce pari, ou « duel possible » s'il reste quelqu'un à défier.
  function etiquetteDuel(p) {
    const e = S.etat;
    if (!e || !e.moi) return "";
    const n = (p.duels || []).length;
    if (n) return '<span class="etiquette-duel">⚔️ ' + pluriel(n, "duel") + "</span>";
    return defiables(p, e).length ? '<span class="etiquette-duel possible">⚔️ duel possible</span>' : "";
  }

  function itemPari(p) {
    const aFaire = p.etat === "ouvert" && !p.monProno && p.type !== "vote";
    let quand = "";
    if (p.etat === "ouvert") quand = aLEvenement(p) ? "Se clôt à l’événement" : "Ferme " + dans(p.cloture);
    else if (p.etat === "a_venir") quand = "Ouvre le " + jour(dms(p.ouverture));
    else if (p.etat === "clos") quand = "Fermé le " + court(dms(p.cloture));
    else if (p.etat === "resolu") quand = "Résultat le " + court(dms(p.resolu_le || p.cloture));
    else quand = "Brouillon";

    let perso = "";
    if (p.etat === "ouvert") perso = p.monProno ? '<span class="mini-tampon">Parié</span>' : (p.type === "vote" ? '<span class="discret petit">Facultatif</span>' : '<span class="a-faire-etiquette">À faire</span>');
    else if (p.etat === "clos") perso = p.monProno ? '<span class="mini-tampon">Parié</span>' : '<span class="discret petit">Pas parié</span>';
    else if (p.etat === "resolu") {
      if (p.type === "vote") perso = "";
      else perso = p.monProno ? '<span class="gain' + (p.monProno.points ? "" : " gain-nul") + '">+' + nb(p.monProno.points) + "</span>" : '<span class="discret petit">Pas parié</span>';
    }
    const lien = p.etat === "brouillon" ? "#/admin/pari/" + p.id : "#/pari/" + p.id;
    return '<li class="item-pari ' + p.etat + (aFaire ? " a-faire" : "") + '"><a href="' + lien + '">' +
      "<h3>" + esc(p.titre) + "</h3>" +
      '<div class="statut-perso">' + perso + "</div>" +
      '<div class="meta"><span>' + esc(PHASES[p.phase]) + "</span><span>" + esc(TYPES[p.type]) + "</span>" +
      (Number(p.coef) !== 1 ? "<span>" + coefTxt(p.coef) + "</span>" : "") + "<span>" + esc(quand) + "</span>" + etiquetteDuel(p) + "</div>" +
      "</a></li>";
  }

  // ======================================================================
  // Page d'un pari
  // ======================================================================

  function saisieInitiale(p) {
    if (p.monProno && p.monProno.reponse) return copie(p.monProno.reponse);
    return { choix: { option: null }, oui_non: { reponses: {} }, classement: { ordre: [] }, estimation: { valeur: "" }, scores: { valeurs: {} },
      nombres: { valeurs: {} }, ralliements: { choix: {}, rallies: {} }, top: { ordre: [], valeurs: {} }, vote: { vais: "", voudrais: "" } }[p.type];
  }
  function placesDe(p) { return Number(p.config.places) || (p.type === "top" ? 5 : 3); }
  function saisieDe(p) {
    if (!S.saisie[p.id]) S.saisie[p.id] = saisieInitiale(p);
    return S.saisie[p.id];
  }
  function saisieComplete(p, s) {
    if (!s) return false;
    if (p.type === "choix") return !!s.option || (accepteNomLibre(p) && String(s.libre || "").trim().length >= 2);
    if (p.type === "oui_non") return Object.keys(s.reponses || {}).length > 0;
    if (p.type === "classement" || p.type === "top") return (s.ordre || []).length === placesDe(p);
    if (p.type === "nombres") {
      const v = s.valeurs || {};
      return Object.keys(v).some((k) => v[k] !== "" && v[k] !== null && v[k] !== undefined && isFinite(Number(v[k])));
    }
    if (p.type === "ralliements") {
      const c = s.choix || {};
      const ids = Object.keys(c);
      return ids.length > 0 && ids.every((id) => c[id] !== "ralliement" || (s.rallies || {})[id]);
    }
    if (p.type === "estimation") return s.valeur !== "" && s.valeur !== null && isFinite(Number(String(s.valeur).replace(",", ".")));
    if (p.type === "vote") return !!(s.vais || s.voudrais || (s.vais_libre || "").trim() || (s.voudrais_libre || "").trim());
    if (p.type === "scores") {
      const v = s.valeurs || {};
      return (p.options || []).length > 0 && (p.options || []).every((o) => v[o.id] !== "" && v[o.id] !== null && v[o.id] !== undefined && isFinite(Number(String(v[o.id]).replace(",", "."))));
    }
    return false;
  }

  async function vuePari(id) {
    const e = await chargerEtat();
    const p = e.paris.find((x) => x.id === id);
    if (!p) {
      rendre('<a class="retour" href="#/paris">' + ICONES.retour + 'Tous les paris</a><div class="vide"><p>Ce pari n’existe pas ou n’est pas encore publié.</p></div>');
      return;
    }
    // Les défis reçus sur ce pari sont vus : ils quittent le bandeau de l'accueil.
    marquerDuelsVus((p.duels || []).filter((d) => d.adversaire === e.moi.id).map((d) => d.id));
    let html = '<a class="retour" href="#/paris">' + ICONES.retour + "Tous les paris</a>";
    html += '<div class="entete-pari"><h1>' + esc(p.titre) + "</h1>" +
      '<div class="ligne">' + puceEtat(p) + '<span class="puce">' + esc(PHASES[p.phase]) + '</span><span class="puce">' + esc(TYPES[p.type]) + "</span>" + puceCoef(p) + "</div>" +
      '<p class="discret petit" style="margin-top:.75rem">' + texteCalendrierPari(p) + "</p>" +
      (p.description ? "<p>" + esc(p.description) + "</p>" : "") + "</div>";

    html += '<div class="calcul-ici">' + ICONES.info + "<p>" + explicationCourte(p) + ' <a href="#/regles/' + ancreType(p.type) + '">En savoir plus</a></p></div>';

    if (p.etat === "ouvert" || p.etat === "a_venir" || p.etat === "brouillon") {
      if (p.etat === "a_venir") html += '<div class="message message-info">Ce pari ouvre le ' + heure(dms(p.ouverture)) + ". En attendant, voici les réponses possibles et ce qu’elles rapportent.</div>";
      html += formulaire(p, saisieDe(p), p.etat !== "ouvert");
      if (p.etat === "ouvert") html += barreAction(p);
    } else {
      html += maReponse(p);
      html += devoilement(p);
    }
    html += blocHistorique(p);
    if (p.type !== "vote" && p.etat !== "brouillon") html += sectionDuels(p, e);
    rendre(html);
    if (p.etat === "resolu" && p.monProno && p.type !== "vote") {
      const vus = memoire("resultats-vus") || [];
      if (vus.indexOf(p.id) < 0) {
        vus.push(p.id);
        memoire("resultats-vus", vus.slice(-200));
        if (p.monProno.points > 0) { Son.fanfare(); confettis(50); }
        else Son.rate();
      }
    }
  }

  function texteCalendrierPari(p) {
    if (p.etat === "ouvert") return (aLEvenement(p) ? "Clôture " + clotureEvenement(p) + ". " : "Clôture le " + heure(dms(p.cloture)) + ", " + dans(p.cloture) + ". ") + pluriel(p.nbParieurs, "joueur a parié", "joueurs ont parié") + ".";
    if (p.etat === "a_venir") return "Ouverture le " + heure(dms(p.ouverture)) + (aLEvenement(p) ? ", clôture " + clotureEvenement(p) + "." : ", clôture le " + heure(dms(p.cloture)) + ".");
    if (p.etat === "clos") return "Clos depuis le " + heure(dms(p.cloture)) + ". Le résultat sera saisi dès qu’il sera officiel.";
    if (p.etat === "resolu") return "Clos le " + heure(dms(p.cloture)) + ". Résultat saisi le " + jour(dms(p.resolu_le || p.cloture)) + ".";
    return "Brouillon : seul l’admin le voit.";
  }

  function ancreType(t) {
    return { choix: "choix", oui_non: "oui-non", classement: "classement", estimation: "estimation", scores: "scores", nombres: "nombres", ralliements: "ralliements", top: "top", vote: "vote" }[t];
  }

  function explicationCourte(p) {
    const c = Number(p.coef) !== 1 ? " Les points de ce pari sont multipliés par " + String(p.coef).replace(".", ",") + "." : "";
    if (p.type === "choix") {
      const auto = LIENS_AUTO[(p.config || {}).lien];
      const fixes = pointsFixesDe(p);
      return (fixes !== null ? "Une seule réponse. Pas de cote ici : aucun sondage ne porte sur cet événement. Une bonne réponse rapporte " + nb(fixes) + " points." :
        "Une seule réponse. Si c’est la bonne, tu gagnes 10 ÷ sa probabilité : le gain est affiché sur chaque bulletin.") +
        (fixes === null && lienInverse((p.config || {}).lien) ? " Probabilités tirées des sondages, à l’inverse : un candidat bas dans les sondages a plus de chances de se désister. Elles suivent les sondages jusqu’à la clôture : le gain affiché peut encore changer après ton pari." : "") +
        (accepteNomLibre(p) ? " Tu peux aussi écrire un nom absent de la liste : s’il se présente le premier, il rapporte " + nb(pointsLibreDe(p)) + " points." : "") +
        (auto ? " Ce pari se clôt tout seul le jour " + auto + " : les réponses données ce jour-là ou après ne comptent pas." : "") + c;
    }
    if (p.type === "nombres") return "Donne un nombre pour les candidats de ton choix. Pour chacun, tu pars de 100 points et tu en perds selon l’écart, en proportion du vrai nombre. Tu gagnes la moyenne, plus " + nb(Number(p.config.bonus_pile === undefined ? 200 : p.config.bonus_pile)) + " points pour chaque nombre tout pile." + c;
    if (p.type === "ralliements") {
      const b = p.config || {};
      if ((p.options || []).some((o) => o.pct !== null && o.pct !== undefined)) {
        return "Pour les candidats de ton choix : ira-t-il au bout, se retirera-t-il, se ralliera-t-il ? Un retrait ou un ralliement juste rapporte les points affichés sur chaque candidat : plus il est haut dans les sondages, moins il a de chances de se retirer, plus il rapporte. Ces points suivent les sondages jusqu’à la clôture. « Reste » juste : " +
          (b.pts_reste === undefined ? 2 : b.pts_reste) + " points. Bon rallié : " + (b.bonus_rallie === undefined ? 60 : b.bonus_rallie) + " points en plus." + c;
      }
      return "Pour les candidats de ton choix : ira-t-il au bout, se retirera-t-il, se ralliera-t-il ? Bonne issue : " + (b.pts_reste === undefined ? 2 : b.pts_reste) + " points pour « reste », " +
        (b.pts_retrait === undefined ? 40 : b.pts_retrait) + " pour un retrait, " + (b.pts_ralliement === undefined ? 40 : b.pts_ralliement) + " pour un ralliement, plus " + (b.bonus_rallie === undefined ? 60 : b.bonus_rallie) + " si tu as trouvé à qui il se rallie." + c;
    }
    if (p.type === "top") {
      const b = p.config || {};
      return "Place " + placesDe(p) + " noms dans l’ordre. À la bonne place : " + (b.pts_place === undefined ? 30 : b.pts_place) + " points ; dans le top mais mal placé : " + (b.pts_present === undefined ? 10 : b.pts_present) +
        ". Bonus facultatif : donne le score de chacun, jusqu’à " + (b.pts_pct === undefined ? 20 : b.pts_pct) + " points de plus par nom, moins " + (b.pente_pct === undefined ? 10 : b.pente_pct) + " par point d’écart." + c;
    }
    if (p.type === "oui_non") return "Oui ou non pour autant de noms que tu veux. Chaque bonne réponse rapporte 10 ÷ la probabilité de ta réponse, une mauvaise ne coûte rien. La probabilité affichée est celle du oui." + c;
    if (p.type === "classement") return "Place les noms dans l’ordre. À la bonne place : 10 ÷ probabilité. Dans le classement mais mal placé : la moitié." + c;
    if (p.type === "estimation") {
      const pente = Number(p.config.pente) || 10;
      return "Donne un nombre. Tu pars de 100 points et tu en perds " + String(pente).replace(".", ",") + " par " + esc(p.config.unite === "%" ? "point de pourcentage" : "unité") + " d’écart avec le vrai résultat, sans descendre sous 0." + c;
    }
    if (p.type === "scores") {
      const pente = Number(p.config.pente) || 10;
      return "Donne le score de chaque candidat, en %. Chaque candidat est noté sur 100 : on retire " + String(pente).replace(".", ",") + " points par point d’écart avec son vrai score. Tu gagnes la moyenne des notes." + c;
    }
    return "Facultatif, sans points. Tes réponses ne sont dévoilées qu’une fois les résultats saisis.";
  }

  function champFiltre(p) {
    const n = (p.options || []).length;
    if (n < 10) return "";
    return '<div class="filtre"><input type="search" placeholder="Chercher un nom" aria-label="Chercher un nom" data-input="filtre" data-pari="' + esc(p.id) + '" data-cle="filtre-' + esc(p.id) + '" value="' + esc(S.filtres[p.id] || "") + '"></div>';
  }
  function appliquerFiltres() {
    app.querySelectorAll('[data-input="filtre"]').forEach((input) => filtrer(input));
  }
  function filtrer(input) {
    const q = norm(input.value.trim());
    S.filtres[input.dataset.pari] = input.value;
    app.querySelectorAll("[data-nom]").forEach((el) => {
      el.classList.toggle("cache", !!q && el.dataset.nom.indexOf(q) < 0);
    });
  }

  // Paris sur les parrainages : un candidat retiré ne compte pas, quelle que soit la date de son retrait.
  // On ne peut plus répondre pour lui, et ses réponses ne rapportent rien (même règle sur le serveur).
  // Un retrait après la fin des parrainages ne compte pas : le résultat des parrainages est alors connu.
  const LIENS_SANS_RETIRES = ["parrainages", "parrainages_nb"];
  function retireIgnore(p, id) {
    if (LIENS_SANS_RETIRES.indexOf((p.config || {}).lien) < 0) return false;
    const c = (S.etat.candidats || []).find((x) => x.id === id);
    if (!c || c.statut !== "retire") return false;
    const cal = calendrierServeur();
    return !c.date_retrait || !cal || dms(c.date_retrait + "T00:00") <= dms(cal.dates.fin_parrainages);
  }
  const MENTION_RETIRE = "Retiré, ne compte pas";

  function formulaire(p, s, desactive) {
    const dis = desactive ? " disabled" : "";
    const opts = p.options || [];
    if (p.type === "choix") {
      return champFiltre(p) + '<div class="bulletins" role="radiogroup" aria-label="Réponses possibles">' +
        opts.map((o) => {
          const sel = s.option === o.id;
          const fixes = pointsFixesDe(p);
          const ret = retireIgnore(p, o.id);
          return '<button type="button" class="bulletin' + (ret ? " retire" : "") + '" role="radio" aria-checked="' + sel + '" data-action="choisir" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="o-' + esc(o.id) + '" data-nom="' + esc(norm(o.label)) + '"' + (ret ? " disabled" : dis) + ">" +
            '<span class="bulletin-nom">' + esc(o.label) + '</span><span class="bulletin-parti">' + esc(ret ? MENTION_RETIRE : partiDe(o.id)) + "</span>" +
            (ret ? "" : fixes !== null ? '<span class="bulletin-gain"><b>+' + nb(avecCoef(p, fixes)) + "</b></span>"
              : o.pct !== null && o.pct !== undefined ? '<span class="bulletin-gain"><b>+' + nb(avecCoef(p, pointsProba(o.pct))) + "</b><small>" + pctTxt(o.pct) + "</small></span>" : "") +
            "</button>";
        }).join("") + "</div>" +
        (accepteNomLibre(p)
          ? '<div class="carte nom-libre"><label class="champ" style="margin:0"><span>Quelqu’un d’autre ?</span>' +
            '<input type="text" maxlength="60" autocomplete="off" placeholder="Prénom et nom" value="' + esc(s.libre || "") + '" data-input="nom-libre" data-pari="' + esc(p.id) + '" data-cle="libre-' + esc(p.id) + '"' + dis + ">" +
            "<small>Une personne absente de la liste. Si c’est elle qui se présente la première, tu gagnes <b>+" + nb(avecCoef(p, pointsLibreDe(p))) + "</b> points. Écrire un nom remplace le choix fait dans la liste.</small></label></div>"
          : "");
    }
    if (p.type === "oui_non") {
      const reps = s.reponses || {};
      const n = Object.keys(reps).length;
      return '<p class="discret petit">' + nb(n) + " réponse" + (n > 1 ? "s" : "") + " sur " + nb(opts.length) + " noms." + (n ? ' <button type="button" class="bouton-lien" data-action="on-effacer" data-pari="' + esc(p.id) + '"' + dis + ">Tout effacer</button>" : "") + "</p>" +
        champFiltre(p) + '<div class="oui-non">' +
        opts.map((o) => {
          const v = reps[o.id] || "";
          if (retireIgnore(p, o.id)) {
            return '<div class="ligne-on retire" data-nom="' + esc(norm(o.label)) + '"><span class="nom">' + esc(o.label) + "<small>" + MENTION_RETIRE + "</small></span>" +
              '<div class="segment" role="group" aria-label="' + esc(o.label) + '"><button type="button" aria-pressed="false" disabled>Oui</button><button type="button" aria-pressed="false" disabled>Non</button></div></div>';
          }
          const gOui = o.pct !== null && o.pct !== undefined ? "+" + nb(avecCoef(p, pointsProba(o.pct))) : "";
          const gNon = o.pct !== null && o.pct !== undefined ? "+" + nb(avecCoef(p, pointsProba(100 - o.pct))) : "";
          return '<div class="ligne-on" data-nom="' + esc(norm(o.label)) + '"><span class="nom">' + esc(o.label) + "<small>" + esc(partiDe(o.id)) + (o.pct !== null && o.pct !== undefined ? (partiDe(o.id) ? ", " : "") + "oui à " + pctTxt(o.pct) : "") + "</small></span>" +
            '<div class="segment" role="group" aria-label="' + esc(o.label) + '">' +
            '<button type="button" aria-pressed="' + (v === "oui") + '" data-action="on" data-val="oui" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="on-o-' + esc(o.id) + '"' + dis + ">Oui<small>" + gOui + "</small></button>" +
            '<button type="button" aria-pressed="' + (v === "non") + '" data-action="on" data-val="non" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="on-n-' + esc(o.id) + '"' + dis + ">Non<small>" + gNon + "</small></button>" +
            "</div></div>";
        }).join("") + "</div>";
    }
    if (p.type === "nombres") {
      const v = s.valeurs || {};
      const n = Object.keys(v).filter((k) => v[k] !== "" && v[k] !== null && v[k] !== undefined).length;
      return '<p class="discret petit">' + nb(n) + " nombre" + (n > 1 ? "s" : "") + " sur " + nb(opts.length) + " candidats. Tu réponds pour autant de noms que tu veux. Bonus pour un nombre tout pile : +" +
        nb(avecCoef(p, Number(p.config.bonus_pile === undefined ? 200 : p.config.bonus_pile))) + " points.</p>" +
        champFiltre(p) + '<div class="carte"><div class="defile"><table class="admin-table scores-saisie"><tbody>' +
        opts.map((o) => { const ret = retireIgnore(p, o.id); return '<tr data-nom="' + esc(norm(o.label)) + '"' + (ret ? ' class="retire"' : "") + '><td><strong>' + esc(o.label) + '</strong><br><small class="discret">' + esc(ret ? MENTION_RETIRE : partiDe(o.id)) + "</small></td>" +
          '<td class="pct"><input type="number" inputmode="numeric" step="1" min="0" max="5000" value="' + (ret ? "" : esc(v[o.id] === undefined || v[o.id] === null ? "" : v[o.id])) + '" data-input="nombre" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="nb-' + esc(o.id) + '" aria-label="Parrainages de ' + esc(o.label) + '"' + (ret ? " disabled" : dis) + "></td></tr>"; }
        ).join("") + "</tbody></table></div></div>";
    }
    if (p.type === "ralliements") {
      const c = s.choix || {};
      const vers = s.rallies || {};
      const n = Object.keys(c).length;
      const rallies = (S.etat.candidats || []).filter((x) => x.statut === "declare" || x.statut === "officiel").sort((a, b) => a.nom.localeCompare(b.nom));
      return '<p class="discret petit">' + nb(n) + " réponse" + (n > 1 ? "s" : "") + " sur " + nb(opts.length) + " candidats." + (n ? ' <button type="button" class="bouton-lien" data-action="ral-effacer" data-pari="' + esc(p.id) + '"' + dis + ">Tout effacer</button>" : "") + "</p>" +
        champFiltre(p) + '<div class="oui-non">' +
        opts.map((o) => {
          const v = c[o.id] || "";
          const gainRetrait = o.pct !== null && o.pct !== undefined ? " · se retire : +" + nb(avecCoef(p, pointsProba(o.pct))) + " (" + pctTxt(o.pct) + ")" : "";
          return '<div class="ligne-on ligne-ral" data-nom="' + esc(norm(o.label)) + '"><span class="nom">' + esc(o.label) + "<small>" + esc(partiDe(o.id)) + esc(gainRetrait) + "</small></span>" +
            '<div class="segment segment-3" role="group" aria-label="' + esc(o.label) + '">' +
            Object.keys(ISSUES_COURT).map((k) => '<button type="button" aria-pressed="' + (v === k) + '" data-action="ral" data-val="' + k + '" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="ral-' + k + "-" + esc(o.id) + '" title="' + esc(ISSUES[k]) + '"' + dis + ">" + ISSUES_COURT[k] + "</button>").join("") +
            "</div>" +
            (v === "ralliement" ? '<label class="ral-vers"><span>Se rallie à</span><select data-input="ral-vers" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="ralv-' + esc(o.id) + '"' + dis + '><option value="">Choisir…</option>' +
              rallies.filter((x) => x.id !== o.id).map((x) => '<option value="' + esc(x.id) + '"' + (vers[o.id] === x.id ? " selected" : "") + ">" + esc(x.nom) + "</option>").join("") + "</select></label>" : "") +
            "</div>";
        }).join("") + "</div>";
    }
    if (p.type === "classement" || p.type === "top") {
      const places = placesDe(p);
      const ordre = s.ordre || [];
      const estTop = p.type === "top";
      const vals = s.valeurs || {};
      let html = '<ol class="places" aria-label="Ton classement">';
      for (let i = 0; i < places; i++) {
        const id = ordre[i];
        html += '<li class="place' + (id ? " remplie" : "") + '"><span class="place-num">' + (i + 1) + "</span>" +
          (id
            ? '<button type="button" data-action="vider-place" data-pari="' + esc(p.id) + '" data-i="' + i + '" data-cle="place-' + i + '" aria-label="Retirer ' + esc(libelle(p, id)) + ' de la place ' + (i + 1) + '"' + dis + "><span>" + esc(libelle(p, id)) + "</span>" + ICONES.croix + "</button>" +
              (estTop ? '<span class="place-pct"><input type="number" inputmode="decimal" step="0.1" min="0" max="100" placeholder="score" value="' + esc(vals[id] === undefined || vals[id] === null ? "" : vals[id]) + '" data-input="top-pct" data-pari="' + esc(p.id) + '" data-option="' + esc(id) + '" data-cle="tp-' + esc(id) + '" aria-label="Score de ' + esc(libelle(p, id)) + ', facultatif"' + dis + '><span class="unite">%</span></span>' : "")
            : '<span class="libre">' + (i === ordre.length ? "Choisis un nom ci-dessous" : "") + "</span>") +
          "</li>";
      }
      html += "</ol>";
      if (p.config.sens === "bas") html += '<p class="discret petit">La place 1 est le tout dernier.</p>';
      html += champFiltre(p) + '<div class="bulletins">' +
        opts.map((o) => {
          const place = ordre.indexOf(o.id);
          const plein = ordre.length >= places;
          return '<button type="button" class="bulletin" aria-pressed="' + (place >= 0) + '" data-action="placer" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="o-' + esc(o.id) + '" data-nom="' + esc(norm(o.label)) + '"' + (desactive || (plein && place < 0) ? " disabled" : "") + ">" +
            '<span class="bulletin-nom">' + esc(o.label) + '</span><span class="bulletin-parti">' + (place >= 0 ? "Place " + (place + 1) : esc(partiDe(o.id))) + "</span>" +
            (o.pct !== null && o.pct !== undefined ? '<span class="bulletin-gain"><b>+' + nb(avecCoef(p, pointsProba(o.pct))) + "</b><small>" + pctTxt(o.pct) + "</small></span>" : "") +
            "</button>";
        }).join("") + "</div>";
      if (estTop) html = '<p class="discret petit">Le score de chacun est facultatif : il rapporte un bonus s’il est proche du vrai.</p>' + html;
      return html;
    }
    if (p.type === "estimation") {
      const cfg = p.config || {};
      const pas = cfg.decimales ? Math.pow(10, -cfg.decimales) : 1;
      const min = cfg.min !== undefined ? cfg.min : 0;
      const max = cfg.max !== undefined ? cfg.max : 100;
      const v = s.valeur === "" || s.valeur === null || s.valeur === undefined ? "" : String(s.valeur);
      return '<div class="carte"><div class="estimation">' +
        '<label class="champ" style="margin:0"><span>Ta réponse</span><span class="ligne" style="flex-wrap:nowrap"><input type="number" inputmode="decimal" step="' + pas + '" min="' + esc(min) + '" max="' + esc(max) + '" value="' + esc(v) + '" data-input="valeur" data-pari="' + esc(p.id) + '" data-cle="valeur"' + dis + '><span class="unite">' + esc(cfg.unite || "") + "</span></span></label>" +
        '<div><input type="range" aria-label="Ajuster ta réponse" step="' + pas + '" min="' + esc(min) + '" max="' + esc(max) + '" value="' + esc(v === "" ? (min + max) / 2 : v) + '" data-input="valeur-curseur" data-pari="' + esc(p.id) + '"' + dis + '><div class="ligne entre petit discret"><span>' + esc(min) + "</span><span>" + esc(max) + "</span></div></div>" +
        "</div></div>" + tableauEcarts(p);
    }
    if (p.type === "scores") {
      const v = s.valeurs || {};
      return champFiltre(p) + '<div class="carte"><div class="defile"><table class="admin-table scores-saisie"><tbody>' +
        opts.map((o) => '<tr data-nom="' + esc(norm(o.label)) + '"><td><strong>' + esc(o.label) + '</strong><br><small class="discret">' + esc(partiDe(o.id)) + "</small></td>" +
          '<td class="pct"><span class="ligne" style="flex-wrap:nowrap;gap:.375rem"><input type="number" inputmode="decimal" step="0.1" min="0" max="100" value="' + esc(v[o.id] === undefined || v[o.id] === null ? "" : v[o.id]) + '" data-input="score" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="sc-' + esc(o.id) + '" aria-label="Score de ' + esc(o.label) + '"' + dis + '><span class="unite">%</span></span></td></tr>'
        ).join("") + "</tbody></table></div>" +
        '<p class="petit discret" style="margin:.75rem 0 0" id="total-scores">' + texteTotalScores(p, s) + "</p></div>";
    }
    if (p.type === "vote") {
      const select = (champ, titre) =>
        '<div class="champ"><label><span>' + titre + '</span><select data-input="vote" data-champ="' + champ + '" data-pari="' + esc(p.id) + '" data-cle="vote-' + champ + '"' + dis + '><option value="">Je ne réponds pas, ou j’écris mon choix</option>' +
        opts.map((o) => '<option value="' + esc(o.id) + '"' + (s[champ] === o.id ? " selected" : "") + ">" + esc(o.label) + "</option>").join("") + "</select></label>" +
        '<label class="vote-libre"><small>Pas dans la liste ? Écris ton choix :</small><input type="text" maxlength="60" value="' + esc(s[champ + "_libre"] || "") + '" data-input="vote-libre" data-champ="' + champ + '" data-pari="' + esc(p.id) + '" data-cle="vote-libre-' + champ + '" placeholder="Choix libre"' + dis + "></label></div>";
      return '<div class="carte">' + select("vais", "Je vais voter pour") + select("voudrais", "J’aimerais voter pour") +
        '<p class="discret petit" style="margin:0">Facultatif. Personne ne vérifie : tu peux répondre ce que tu veux. Réponses dévoilées une fois les résultats saisis.</p></div>';
    }
    return "";
  }

  function texteTotalScores(p, s) {
    const v = (s && s.valeurs) || {};
    let total = 0;
    let n = 0;
    (p.options || []).forEach((o) => {
      const x = Number(String(v[o.id] === undefined ? "" : v[o.id]).replace(",", "."));
      if (v[o.id] !== "" && v[o.id] !== undefined && v[o.id] !== null && isFinite(x)) { total += x; n++; }
    });
    return "Total : " + pctTxt(Math.round(total * 10) / 10) + ", " + nb(n) + " score" + (n > 1 ? "s" : "") + " sur " + nb((p.options || []).length) + ". Les scores de tous les candidats font 100 %.";
  }

  function tableauEcarts(p) {
    const pente = Number(p.config.pente) || 10;
    const ecarts = [0, 0.5, 1, 2, 5].filter((x, i) => i === 0 || 100 - pente * x > 0 || x === 1);
    const unite = p.config.unite === "%" ? " pt" : "";
    return '<table class="exemples"><thead><tr><th>Écart avec le résultat</th><th>Points</th></tr></thead><tbody>' +
      ecarts.map((x) => "<tr><td>" + String(x).replace(".", ",") + unite + "</td><td>" + nb(avecCoef(p, Math.max(0, Math.round(100 - pente * x)))) + "</td></tr>").join("") +
      "<tr><td>" + String(Math.round((100 / pente) * 100) / 100).replace(".", ",") + unite + " ou plus</td><td>0</td></tr></tbody></table>";
  }

  function barreAction(p) {
    const s = saisieDe(p);
    const complet = saisieComplete(p, s);
    const enregistre = p.monProno && memeReponse(p.monProno.reponse, s);
    let statut;
    if (enregistre) statut = '<span class="mini-tampon">Parié</span> <span class="discret petit">Modifiable jusqu’à la clôture</span>';
    else if (p.monProno) statut = '<span class="a-faire-etiquette">Modification non enregistrée</span>';
    else statut = '<span class="discret petit">' + (complet ? "Prêt à valider" : "Pas encore de pari") + "</span>";
    return '<div class="action-pari"><div>' + statut +
      (p.monProno ? ' <button type="button" class="bouton-lien" data-action="retirer" data-pari="' + esc(p.id) + '">Retirer mon pari</button>' : "") + "</div>" +
      '<button type="button" class="bouton bouton-rouge" data-action="enregistrer" data-pari="' + esc(p.id) + '" data-cle="enregistrer"' + (complet && !enregistre ? "" : " disabled") + ">" +
      (p.monProno ? "Enregistrer la modification" : "Valider mon pari") + "</button></div>";
  }

  function resumeReponse(p, r) {
    if (!r) return "";
    if (p.type === "choix") return r.libre ? "« " + esc(r.libre) + " » <small class=\"discret\">(nom ajouté)</small>" : esc(libelle(p, r.option));
    if (p.type === "oui_non") {
      const reps = r.reponses || {};
      const oui = Object.keys(reps).filter((k) => reps[k] === "oui").length;
      const non = Object.keys(reps).filter((k) => reps[k] === "non").length;
      return pluriel(oui, "oui", "oui") + ", " + pluriel(non, "non", "non");
    }
    if (p.type === "classement") return (r.ordre || []).map((id, i) => (i + 1) + ". " + esc(libelle(p, id))).join("<br>");
    if (p.type === "estimation") return esc(String(r.valeur).replace(".", ",")) + " " + esc(p.config.unite || "");
    if (p.type === "scores") {
      const v = r.valeurs || {};
      return Object.keys(v).sort((a, b) => v[b] - v[a]).slice(0, 3).map((id) => esc(libelle(p, id)) + " " + pctTxt(v[id])).join(", ") + (Object.keys(v).length > 3 ? "…" : "");
    }
    if (p.type === "vote") {
      const vais = r.vais ? esc(libelle(p, r.vais)) : r.vais_libre ? "« " + esc(r.vais_libre) + " »" : "";
      const voudrais = r.voudrais ? esc(libelle(p, r.voudrais)) : r.voudrais_libre ? "« " + esc(r.voudrais_libre) + " »" : "";
      return (vais ? "Va voter : " + vais : "") + (vais && voudrais ? "<br>" : "") + (voudrais ? "Aimerait : " + voudrais : "");
    }
    if (p.type === "nombres") {
      const v = r.valeurs || {};
      const ids = Object.keys(v);
      return ids.slice(0, 3).map((id) => esc(libelle(p, id)) + " " + nb(v[id])).join(", ") + (ids.length > 3 ? " et " + (ids.length - 3) + " autre" + (ids.length > 4 ? "s" : "") : "");
    }
    if (p.type === "ralliements") {
      const c = r.choix || {};
      const vers = r.rallies || {};
      const ids = Object.keys(c);
      const nomDe = (id) => { const x = (S.etat.candidats || []).find((y) => y.id === id); return x ? x.nom : "?"; };
      return ids.slice(0, 3).map((id) => esc(libelle(p, id)) + " : " + (c[id] === "ralliement" ? "se rallie à " + esc(nomDe(vers[id])) : ISSUES[c[id]].toLowerCase())).join("<br>") +
        (ids.length > 3 ? "<br>et " + (ids.length - 3) + " autre" + (ids.length > 4 ? "s" : "") : "");
    }
    if (p.type === "top") {
      const v = r.valeurs || {};
      return (r.ordre || []).map((id, i) => (i + 1) + ". " + esc(libelle(p, id)) + (v[id] !== undefined ? " (" + pctTxt(v[id]) + ")" : "")).join("<br>");
    }
    return "";
  }

  // Historique des réponses du joueur, avec ce qui compte au regard de la clôture (même règle que pour l'admin).
  const STATUTS_HISTO = { compte: "Compte", remplacee: "Remplacée ensuite", apres: "Après la clôture : ne compte pas", retire: "Pari retiré" };
  function libelleStatutHisto(p, statut) {
    if (statut === "compte" && (p.etat === "ouvert" || p.etat === "a_venir")) return "Réponse actuelle";
    return STATUTS_HISTO[statut] || statut;
  }
  function tableHistorique(p, liste) {
    return '<div class="defile"><table class="admin-table historique"><thead><tr><th>Date</th><th>Réponse</th><th>Statut</th></tr></thead><tbody>' +
      liste.map((h) => '<tr class="h-' + esc(h.statut) + '"><td class="date">' + esc(heure(dms(h.le))) + "</td><td>" + (h.reponse ? resumeReponse(p, h.reponse) : '<span class="discret">Pari retiré</span>') +
        "</td><td>" + esc(libelleStatutHisto(p, h.statut)) + "</td></tr>").join("") + "</tbody></table></div>";
  }
  function blocHistorique(p) {
    const h = p.monHistorique || [];
    if (!h.length) return "";
    const apres = h.filter((x) => x.statut === "apres");
    const compte = h.filter((x) => x.statut === "compte")[0];
    let html = "";
    if (apres.length && (p.etat === "clos" || p.etat === "resolu")) {
      const premiere = apres[0];
      html += '<div class="message">' + (apres.length > 1 ? "Tes réponses à partir du " : "Ta réponse du ") + esc(heure(dms(premiere.le))) + " " + (apres.length > 1 ? "ont été données" : "a été donnée") +
        " après la clôture du pari, fixée au " + esc(heure(dms(p.cloture))) + (apres.length > 1 ? " : elles ne comptent pas. " : " : elle ne compte pas. ") +
        (compte ? "C’est ta réponse du " + esc(heure(dms(compte.le))) + " qui compte." : "Tu n’avais pas répondu avant la clôture : tu n’as pas parié sur celui-ci.") + "</div>";
    }
    return html + '<details class="carte bloc-historique"' + (apres.length ? " open" : "") + "><summary>Historique de tes réponses (" + h.length + ")</summary>" +
      '<p class="petit discret">Compte la dernière réponse donnée au plus tard à la clôture. Une réponse donnée après, par exemple après un événement connu en retard, ne compte pas.</p>' +
      tableHistorique(p, h) + "</details>";
  }

  function maReponse(p) {
    if (!p.monProno) return '<div class="message">Tu n’as pas parié sur celui-ci.</div>';
    const pts = p.etat === "resolu" && p.type !== "vote"
      ? '<div class="gain' + (p.monProno.points ? "" : " gain-nul") + '" style="font-size:2.5rem">+' + nb(p.monProno.points) + '</div><div class="discret petit">' + pluriel(p.monProno.points, "point gagné", "points gagnés") + "</div>"
      : "";
    return '<div class="ma-reponse"><div class="ligne entre" style="align-items:flex-start"><div><h3>Ton pari</h3><div>' + resumeReponse(p, p.monProno.reponse) + "</div>" +
      (p.monProno.modifs ? '<div class="discret petit" style="margin-top:.5rem">Modifié ' + pluriel(p.monProno.modifs, "fois", "fois") + "</div>" : "") +
      "</div><div style=\"text-align:right\">" + pts + "</div></div></div>";
  }

  function barres(lignes, max) {
    max = Math.max(1, max);
    return '<ul class="barres">' + lignes.map((l) =>
      '<li class="barre' + (l.juste ? " juste" : "") + (l.moi ? " moi" : "") + '"><span class="etiquette">' + esc(l.label) +
      (l.note ? "<small>" + l.note + "</small>" : "") + '</span><span class="piste"><span class="remplissage" style="width:' + Math.round((l.valeur / max) * 100) + '%"></span></span><span class="valeur">' + esc(l.valeurTxt !== undefined ? l.valeurTxt : nb(l.valeur)) + "</span></li>"
    ).join("") + "</ul>";
  }

  function devoilement(p) {
    if (!p.devoile) {
      if (p.type === "vote") return '<div class="message">Les réponses du groupe seront dévoilées une fois les résultats saisis.</div>';
      return "";
    }
    const st = p.stats || {};
    const res = p.resultat;
    const mien = p.monProno ? p.monProno.reponse : null;
    const joueurs = parId(S.etat.joueurs);
    let html = '<div class="section-titre"><h2>Ce qu’a parié le groupe</h2><span>' + pluriel(st.participants || 0, "participant") + "</span></div>";
    if (!st.participants) return html + '<div class="vide"><p>Personne n’a parié sur celui-ci.</p></div>';

    if (p.type === "choix") {
      const juste = (id) => !!res && (res.option === id || (res.ex_aequo || []).indexOf(id) >= 0);
      const lignes = p.options.map((o) => ({
        label: o.label, valeur: st.compte[o.id] || 0,
        juste: juste(o.id), moi: mien && mien.option === o.id,
        note: [juste(o.id) ? '<span class="marque-resultat">Bonne réponse</span>' : "", mien && mien.option === o.id ? "ton choix" : ""].filter(Boolean).join(", "),
      })).filter((l) => l.valeur > 0 || l.juste).sort((a, b) => b.valeur - a.valeur);
      // Noms écrits par les joueurs, et gagnant absent des réponses du pari.
      const valides = res && res.noms && res.noms.length ? res.noms.concat((p.config || {}).libres_valides || []).map(slugNom) : [];
      const libres = st.libres || {};
      Object.keys(libres).forEach((k) => {
        const ok = valides.indexOf(k) >= 0;
        const moi = mien && mien.libre && slugNom(mien.libre) === k;
        lignes.push({ label: libres[k].nom + " (nom ajouté)", valeur: libres[k].n, juste: ok, moi: moi,
          note: [ok ? '<span class="marque-resultat">Bonne réponse</span>' : "", moi ? "ton choix" : ""].filter(Boolean).join(", ") });
      });
      if (res && res.option && !p.options.some((o) => o.id === res.option) && !lignes.some((l) => l.juste)) {
        lignes.push({ label: libelle(p, res.option), valeur: 0, juste: true, note: '<span class="marque-resultat">Bonne réponse</span>' });
      }
      lignes.sort((a, b) => b.valeur - a.valeur);
      html += barres(lignes, Math.max.apply(null, [1].concat(lignes.map((l) => l.valeur))));
    } else if (p.type === "oui_non") {
      const oui = st.oui || {};
      const non = st.non || {};
      const lignes = p.options.filter((o) => oui[o.id] || non[o.id] || (res && (res.oui || []).indexOf(o.id) >= 0))
        .sort((a, b) => (oui[b.id] || 0) - (oui[a.id] || 0));
      const max = Math.max.apply(null, [1].concat(lignes.map((o) => (oui[o.id] || 0) + (non[o.id] || 0))));
      html += '<div class="legende"><span><i style="background:var(--encre-2)"></i>Oui</span><span><i style="background:var(--filet-fort)"></i>Non</span></div>';
      html += '<ul class="barres">' + lignes.map((o) => {
        const nO = oui[o.id] || 0;
        const nN = non[o.id] || 0;
        const verdict = (res && (res.retires || []).indexOf(o.id) >= 0) || (!res && retireIgnore(p, o.id)) ? MENTION_RETIRE : res ? ((res.oui || []).indexOf(o.id) >= 0 ? '<span class="marque-resultat">Résultat : oui</span>' : "Résultat : non") : "";
        return '<li class="barre barre-double"><span class="etiquette">' + esc(o.label) + (verdict ? "<small>" + verdict + "</small>" : "") + '</span><span class="piste">' +
          '<span class="oui" style="width:' + Math.round((nO / max) * 100) + '%"></span><span class="non" style="width:' + Math.round((nN / max) * 100) + '%"></span></span>' +
          '<span class="valeur">' + nO + "/" + nN + "</span></li>";
      }).join("") + "</ul>";
    } else if (p.type === "classement") {
      if (res) html += '<div class="carte" style="margin-bottom:1rem"><h3 style="margin-top:0">Résultat</h3><ol style="margin:0;padding-left:1.25rem">' + (res.ordre || []).map((id) => "<li><strong>" + esc(libelle(p, id)) + "</strong></li>").join("") + "</ol></div>";
      const compte = st.compte || {};
      const lignes = p.options.filter((o) => compte[o.id]).map((o) => {
        const parPlace = (st.parPlace && st.parPlace[o.id]) || [];
        const pos = res ? (res.ordre || []).indexOf(o.id) : -1;
        return {
          label: o.label, valeur: compte[o.id], juste: pos >= 0, moi: mien && (mien.ordre || []).indexOf(o.id) >= 0,
          note: (parPlace[0] ? parPlace[0] + " à la place 1" : "") + (pos >= 0 ? (parPlace[0] ? ", " : "") + '<span class="marque-resultat">place ' + (pos + 1) + " en vrai</span>" : ""),
        };
      }).sort((a, b) => b.valeur - a.valeur);
      html += '<p class="discret petit">Nombre de joueurs qui ont mis chaque nom dans leur classement.</p>' + barres(lignes, Math.max.apply(null, [1].concat(lignes.map((l) => l.valeur))));
    } else if (p.type === "estimation") {
      html += graphiqueEstimations(p);
    } else if (p.type === "scores") {
      const moy = st.moyennes || {};
      const reels = res && res.valeurs ? res.valeurs : {};
      const mes = mien && mien.valeurs ? mien.valeurs : {};
      const lignes = p.options.slice().sort((a, b) => (reels[b.id] !== undefined ? reels[b.id] : moy[b.id] || 0) - (reels[a.id] !== undefined ? reels[a.id] : moy[a.id] || 0));
      html += '<div class="defile"><table class="table-joueurs"><thead><tr><th>Candidat</th>' + (res ? '<th class="num">Résultat</th>' : "") + '<th class="num">Moyenne du groupe</th>' + (mien ? '<th class="num">Ton prono</th>' : "") + "</tr></thead><tbody>" +
        lignes.map((o) => "<tr><td>" + esc(o.label) + "</td>" + (res ? '<td class="num"><strong>' + (reels[o.id] !== undefined ? pctTxt(reels[o.id]) : "") + "</strong></td>" : "") +
          '<td class="num">' + (moy[o.id] !== undefined ? pctTxt(moy[o.id]) : "") + "</td>" + (mien ? '<td class="num">' + (mes[o.id] !== undefined ? pctTxt(mes[o.id]) : "") + "</td>" : "") + "</tr>").join("") +
        "</tbody></table></div>";
    } else if (p.type === "nombres") {
      const moy = st.moyennes || {};
      const nbs = st.nbs || {};
      const reels = res && res.valeurs ? res.valeurs : {};
      const mes = mien && mien.valeurs ? mien.valeurs : {};
      const lignes = p.options.filter((o) => moy[o.id] !== undefined).sort((a, b) => (nbs[b.id] || 0) - (nbs[a.id] || 0) || a.label.localeCompare(b.label));
      html += '<p class="discret petit">Les candidats pour lesquels au moins un joueur a donné un nombre.</p><div class="defile"><table class="table-joueurs"><thead><tr><th>Candidat</th>' + (res ? '<th class="num">Résultat</th>' : "") +
        '<th class="num">Moyenne du groupe</th><th class="num">Réponses</th>' + (mien ? '<th class="num">Ton nombre</th>' : "") + "</tr></thead><tbody>" +
        lignes.map((o) => "<tr><td>" + esc(o.label) + (retireIgnore(p, o.id) ? ' <small class="discret">' + MENTION_RETIRE + "</small>" : "") + "</td>" + (res ? '<td class="num"><strong>' + (reels[o.id] !== undefined ? nb(reels[o.id]) : "") + "</strong></td>" : "") +
          '<td class="num">' + nb(moy[o.id]) + '</td><td class="num">' + nb(nbs[o.id] || 0) + "</td>" +
          (mien ? '<td class="num">' + (mes[o.id] !== undefined ? nb(mes[o.id]) + (res && Number(mes[o.id]) === Number(reels[o.id]) ? ' <span class="marque-resultat">pile !</span>' : "") : "") + "</td>" : "") + "</tr>").join("") +
        "</tbody></table></div>";
    } else if (p.type === "ralliements") {
      const iss = st.issues || {};
      const rIss = res && res.issues ? res.issues : {};
      const rVers = res && res.rallies ? res.rallies : {};
      const nomDe = (id) => { const x = (S.etat.candidats || []).find((y) => y.id === id); return x ? x.nom : "?"; };
      const lignes = p.options.filter((o) => iss[o.id] || (rIss[o.id] && rIss[o.id] !== "reste"));
      html += '<div class="defile"><table class="table-joueurs"><thead><tr><th>Candidat</th><th class="num">Reste</th><th class="num">Se retire</th><th class="num">Se rallie</th>' + (res ? "<th>En vrai</th>" : "") + "</tr></thead><tbody>" +
        lignes.map((o) => { const x = iss[o.id] || {}; return "<tr><td>" + esc(o.label) + '</td><td class="num">' + (x.reste || 0) + '</td><td class="num">' + (x.retrait || 0) + '</td><td class="num">' + (x.ralliement || 0) + "</td>" +
          (res ? "<td>" + (rIss[o.id] === "ralliement" ? '<span class="marque-resultat">Rallié à ' + esc(nomDe(rVers[o.id])) + "</span>" : rIss[o.id] === "retrait" ? '<span class="marque-resultat">Retiré</span>' : "Reste") + "</td>" : "") + "</tr>"; }).join("") +
        "</tbody></table></div>";
    } else if (p.type === "top") {
      const vals = res && res.valeurs ? res.valeurs : {};
      if (res) html += '<div class="carte" style="margin-bottom:1rem"><h3 style="margin-top:0">Résultat du sondage</h3><ol style="margin:0;padding-left:1.25rem">' +
        (res.ordre || []).map((id) => "<li><strong>" + esc(libelle(p, id)) + "</strong>" + (vals[id] !== undefined ? " " + pctTxt(vals[id]) : "") + "</li>").join("") + "</ol></div>";
      const compte = st.compte || {};
      const lignes = p.options.filter((o) => compte[o.id]).map((o) => ({ label: o.label, valeur: compte[o.id], juste: !!res && (res.ordre || []).indexOf(o.id) >= 0, moi: mien && (mien.ordre || []).indexOf(o.id) >= 0 }))
        .sort((a, b) => b.valeur - a.valeur);
      html += '<p class="discret petit">Nombre de joueurs qui ont mis chaque nom dans leur top.</p>' + barres(lignes, Math.max.apply(null, [1].concat(lignes.map((l) => l.valeur))));
    } else if (p.type === "vote") {
      const bloc = (titre, compte) => {
        const lignes = p.options.filter((o) => compte[o.id]).map((o) => ({ label: o.label, valeur: compte[o.id] })).sort((a, b) => b.valeur - a.valeur);
        return "<h3>" + titre + "</h3>" + (lignes.length ? barres(lignes, lignes[0].valeur) : '<p class="discret">Aucune réponse.</p>');
      };
      html += bloc("Va voter pour", st.vais || {}) + bloc("Aimerait voter pour", st.voudrais || {});
      const libres = st.libres || { vais: {}, voudrais: {} };
      const listeLibre = (titre, o) => Object.keys(o).length ? "<h3>" + titre + '</h3><p class="petit">' + Object.keys(o).sort((a, b) => o[b] - o[a]).map((k) => "« " + esc(k) + " »" + (o[k] > 1 ? " ×" + o[k] : "")).join(", ") + "</p>" : "";
      html += listeLibre("Choix libres : va voter pour", libres.vais) + listeLibre("Choix libres : aimerait voter pour", libres.voudrais);
      const pcts = res && res.pourcentages ? res.pourcentages : {};
      const officiel = p.options.filter((o) => pcts[o.id] !== undefined).map((o) => ({ label: o.label, valeur: pcts[o.id], valeurTxt: pctTxt(pcts[o.id]) })).sort((a, b) => b.valeur - a.valeur);
      if (officiel.length) html += "<h3>Résultat officiel</h3>" + barres(officiel, officiel[0].valeur);
    }

    const lignes = (p.pronos || []).slice().sort((a, b) => (p.etat === "resolu" ? b.points - a.points : 0) || ((joueurs[a.joueur] || {}).pseudo || "").localeCompare((joueurs[b.joueur] || {}).pseudo || ""));
    html += '<h3>Le détail, joueur par joueur</h3><div class="defile"><table class="table-joueurs"><thead><tr><th>Joueur</th><th>Pari</th>' +
      (p.etat === "resolu" && p.type !== "vote" ? '<th class="num">Points</th>' : "") + "</tr></thead><tbody>" +
      lignes.map((l) => {
        const j = joueurs[l.joueur] || { pseudo: "?", guilde: "" };
        return '<tr class="' + (l.joueur === S.etat.moi.id ? "moi" : "") + '"><td>' + esc(j.pseudo) + "<br>" + badgeGuilde(j.guilde) + "</td><td>" + resumeReponse(p, l.reponse) + "</td>" +
          (p.etat === "resolu" && p.type !== "vote" ? '<td class="num">' + nb(l.points) + "</td>" : "") + "</tr>";
      }).join("") + "</tbody></table></div>";
    return html;
  }

  function graphiqueEstimations(p) {
    const st = p.stats || {};
    const valeurs = st.valeurs || [];
    const res = p.resultat ? Number(p.resultat.valeur) : null;
    const tous = valeurs.concat(res !== null ? [res] : []);
    let min = Math.min.apply(null, tous);
    let max = Math.max.apply(null, tous);
    if (min === max) { min -= 1; max += 1; }
    const marge = (max - min) * 0.08;
    min -= marge;
    max += marge;
    const L = largeurGraphique(), H = 150, g = 24, d = 24;
    const x = (v) => g + ((v - min) / (max - min)) * (L - g - d);
    const piles = {};
    let points = "";
    const mien = p.monProno ? Number(p.monProno.reponse.valeur) : null;
    let dejaMien = false;
    valeurs.forEach((v) => {
      const cle = Math.round(x(v) / 10);
      piles[cle] = (piles[cle] || 0) + 1;
      const cy = 100 - (piles[cle] - 1) * 12;
      const estMien = !dejaMien && mien !== null && v === mien;
      if (estMien) dejaMien = true;
      points += '<circle cx="' + x(v).toFixed(1) + '" cy="' + Math.max(8, cy) + '" r="5.5" fill="' + (estMien ? "var(--tampon)" : "var(--encre-2)") + '" opacity="' + (estMien ? 1 : 0.75) + '"><title>' + esc(String(v).replace(".", ",")) + "</title></circle>";
    });
    const graduations = [];
    const pasG = (max - min) / 4;
    for (let i = 0; i <= 4; i++) graduations.push(min + pasG * i);
    let svg = '<svg class="graphique" viewBox="0 0 ' + L + " " + H + '" role="img" aria-label="Répartition des réponses du groupe">' +
      '<line class="axe" x1="' + g + '" y1="112" x2="' + (L - d) + '" y2="112"/>' +
      graduations.map((v) => '<text x="' + x(v).toFixed(1) + '" y="130" text-anchor="middle">' + esc((Math.round(v * 10) / 10).toString().replace(".", ",")) + "</text>").join("") +
      points;
    if (res !== null) {
      svg += '<line x1="' + x(res).toFixed(1) + '" y1="4" x2="' + x(res).toFixed(1) + '" y2="116" stroke="var(--vert)" stroke-width="3"/>' +
        '<text x="' + x(res).toFixed(1) + '" y="146" text-anchor="middle" style="fill:var(--vert);font-weight:700">Résultat</text>';
    }
    svg += "</svg>";
    return '<div class="carte">' + svg + '<div class="legende"><span><i style="background:var(--encre-2)"></i>Une réponse</span>' +
      (mien !== null ? '<span><i style="background:var(--tampon)"></i>Ta réponse</span>' : "") +
      (res !== null ? '<span><i style="background:var(--vert)"></i>Résultat : ' + esc(String(res).replace(".", ",")) + " " + esc(p.config.unite || "") + "</span>" : "") + "</div>" +
      '<p class="petit discret" style="margin:0">Moyenne du groupe : ' + esc(String(st.moyenne).replace(".", ",")) + ", médiane : " + esc(String(st.mediane).replace(".", ",")) + ".</p></div>";
  }

  function sectionDuels(p, e) {
    const joueurs = parId(e.joueurs);
    const mes = p.duels || [];
    let html = '<div class="section-titre"><h2>Duels</h2></div>';
    // L'explication pour lancer un duel n'a de sens que tant que le pari est ouvert (ou bientôt ouvert).
    if (p.etat === "ouvert" || p.etat === "a_venir") {
      html += '<p class="discret petit">Tu peux lancer un seul duel par pari, contre un joueur qui a déjà parié : choisis bien ton adversaire. Celui de vous deux qui marque le plus de points sur ce pari ' + texteReglesDuel() + '. Si l’un de vous deux n’a pas parié, le duel est annulé.</p>';
    }
    if (mes.length) {
      html += '<ul class="barres" style="margin-bottom:1rem">' + mes.map((d) => {
        const autre = d.lanceur === e.moi.id ? d.adversaire : d.lanceur;
        const nom = (joueurs[autre] || {}).pseudo || "?";
        let issue = "En cours";
        if (d.statut === "annule") issue = "Annulé : l’un de vous deux n’a pas parié";
        if (d.statut === "nul") issue = "Égalité, " + nb(d.pointsLanceur) + " partout";
        if (d.statut === "termine") {
          const mesPts = d.lanceur === e.moi.id ? d.pointsLanceur : d.pointsAdversaire;
          const sesPts = d.lanceur === e.moi.id ? d.pointsAdversaire : d.pointsLanceur;
          issue = (d.gagnant === e.moi.id ? "Gagné " : "Perdu ") + nb(mesPts) + " à " + nb(sesPts) + (d.gagnant === e.moi.id ? ", +" + gainDuel() + " points" : perteDuel() ? ", −" + perteDuel() + " points" : "");
        }
        return '<li class="ligne entre carte" style="padding:.625rem .875rem"><span>Toi contre <strong>' + esc(nom) + "</strong>" +
          (d.lanceur === e.moi.id ? "" : ' <span class="discret petit">(il t’a défié)</span>') + "</span><strong>" + esc(issue) + "</strong></li>";
      }).join("") + "</ul>";
    }
    const dejaLance = mes.some((d) => d.lanceur === e.moi.id);
    if (p.etat === "ouvert" && dejaLance) {
      html += '<p class="discret">Tu as lancé ton duel sur ce pari.</p>';
    } else if (p.etat === "ouvert") {
      const exclus = {};
      exclus[e.moi.id] = true;
      mes.forEach((d) => { exclus[d.lanceur] = true; exclus[d.adversaire] = true; });
      const parieurs = {};
      (p.parieurs || []).forEach((id) => { parieurs[id] = true; });
      const dispo = e.joueurs.filter((j) => !exclus[j.id] && parieurs[j.id]);
      if (dispo.length) {
        html += '<div class="ligne"><select id="duel-adversaire" style="flex:1 1 12rem;width:auto" aria-label="Joueur à défier">' +
          dispo.map((j) => '<option value="' + esc(j.id) + '">' + esc(j.pseudo) + "</option>").join("") + "</select>" +
          '<button type="button" class="bouton bouton-clair" data-action="duel" data-pari="' + esc(p.id) + '">Lancer le duel</button></div>' +
          '<p class="discret petit" style="margin-top:.375rem">Seuls les joueurs qui ont déjà parié sur ce pari peuvent être défiés.</p>';
      } else {
        html += '<p class="discret">' + (e.joueurs.length <= 1
          ? "Personne à défier pour l’instant : tu es le seul joueur inscrit."
          : e.joueurs.some((j) => !exclus[j.id])
            ? "Personne à défier pour l’instant : seuls les joueurs qui ont déjà parié sur ce pari peuvent être défiés. Reviens plus tard."
            : "Personne d’autre à défier sur ce pari : tu as déjà un duel en cours avec chacun des autres joueurs.") + "</p>";
      }
    } else if (p.etat === "a_venir") {
      html += '<p class="discret">Les duels se lancent une fois le pari ouvert.</p>';
    } else if (!mes.length) {
      html += '<p class="discret">Aucun duel pour toi sur ce pari.</p>';
    }
    return html;
  }

  // ======================================================================
  // Classement
  // ======================================================================

  async function vueClassement(onglet) {
    const res = await Promise.all([chargerEtat(), chargerClassement(true)]);
    const e = res[0];
    const cl = res[1];
    const onglets = [["joueurs", "Joueurs"], ["guildes", "Guildes"], ["duels", "Duels"], ["evolution", "Évolution"], ["trophees", "Trophées"]];
    let html = "<h1>Classement</h1>" +
      '<nav class="onglets" aria-label="Vues du classement">' + onglets.map((o) => '<a href="#/classement/' + o[0] + '"' + (o[0] === onglet ? ' aria-current="page"' : "") + ">" + o[1] + "</a>").join("") + "</nav>";
    if (onglet === "guildes") html += vueGuildes(cl);
    else if (onglet === "evolution") html += vueEvolution(cl, e);
    else if (onglet === "trophees") html += vueTrophees(cl);
    else if (onglet === "duels") html += vueDuelsClassement(cl, e);
    else html += vueJoueurs(cl, e);
    rendre(html);
  }

  function vueJoueurs(cl, e) {
    if (!cl.joueurs.length) return '<div class="vide"><p>Aucun joueur pour l’instant.</p></div>';
    const max = Math.max(1, cl.joueurs[0].points);
    const guildes = parId(e.guildes);
    return '<p class="discret petit">Points cumulés sur tous les paris dont le résultat est connu. Les ex æquo partagent le même rang.</p><ol class="rangs">' +
      cl.joueurs.map((j) => {
        const g = guildes[j.guilde] || {};
        return '<li class="rang' + (j.id === e.moi.id ? " moi" : "") + '"><span class="rang-num">' + j.rang + '</span><span class="rang-nom"><strong>' + esc(j.pseudo) + "</strong>" + badgeGuilde(j.guilde) +
          '<span class="rang-piste" style="--c:' + esc(g.couleur || "") + '"><span style="width:' + Math.round((j.points / max) * 100) + '%"></span></span></span>' +
          '<span class="rang-points"><b>' + nb(j.points) + "</b><small>" + pluriel(j.nbParis, "pari") + "</small></span></li>";
      }).join("") + "</ol>";
  }

  // Classement des duels : bilan de chacun (duels terminés), et sa rivalité principale.
  function vueDuelsClassement(cl, e) {
    const joueurs = parId(e.joueurs);
    const lignes = Object.keys(cl.duels || {}).map((id) => Object.assign({ id: id, pseudo: (joueurs[id] || {}).pseudo || "?" }, cl.duels[id]))
      .filter((b) => b.gagnes + b.perdus + b.nuls + b.enCours > 0)
      .sort((a, b) => b.gagnes - a.gagnes || a.perdus - b.perdus || b.nuls - a.nuls || a.pseudo.localeCompare(b.pseudo));
    if (!lignes.length) return '<div class="vide"><p>Aucun duel pour l’instant. Sur un pari ouvert, défie un joueur qui a déjà parié : celui de vous deux qui marque le plus ' + texteReglesDuel() + ".</p></div>";
    return '<p class="discret petit">Bilan des duels terminés. Celui de vous deux qui marque le plus sur le pari ' + texteReglesDuel() + ". La rivalité est l’adversaire le plus affronté.</p>" +
      '<div class="defile"><table class="admin-table classement-duels"><thead><tr><th>Joueur</th><th class="num">Gagnés</th><th class="num">Perdus</th><th class="num">Nuls</th><th class="num">En cours</th><th>Rivalité</th></tr></thead><tbody>' +
      lignes.map((b) => '<tr class="' + (b.id === e.moi.id ? "moi" : "") + '"><td><strong>' + esc(b.pseudo) + "</strong></td>" +
        '<td class="num">' + nb(b.gagnes) + '</td><td class="num">' + nb(b.perdus) + '</td><td class="num">' + nb(b.nuls) + '</td><td class="num">' + nb(b.enCours) + "</td>" +
        "<td>" + (b.rival ? esc((joueurs[b.rival.id] || {}).pseudo || "?") + ' <span class="discret">· ' + pluriel(b.rival.duels, "duel") + ", " + nb(b.rival.gagnes) + "–" + nb(b.rival.perdus) + (b.rival.nuls ? "–" + nb(b.rival.nuls) : "") + "</span>" : '<span class="discret">—</span>') + "</td></tr>").join("") +
      "</tbody></table></div>";
  }

  function vueGuildes(cl) {
    const max = Math.max(1, Math.max.apply(null, cl.guildes.map((g) => g.moyenne)));
    return '<p class="discret petit">Classement sur la moyenne des points des membres : une petite guilde a autant de chances qu’une grande. Un joueur que l’admin a mis hors calcul ne compte pas dans la moyenne.</p><ol class="rangs">' +
      cl.guildes.map((g) =>
        '<li class="rang' + (S.etat && g.id === S.etat.moi.guilde ? " moi" : "") + '"><span class="rang-num">' + g.rang + '</span><span class="rang-nom"><strong>' + esc(g.nom) + '</strong><span class="guilde">' + pluriel(g.membres, "membre") + (g.horsCalcul ? " (plus " + nb(g.horsCalcul) + " hors calcul)" : "") + ", " + pluriel(g.total, "point") + " au total</span>" +
        '<span class="rang-piste" style="--c:' + esc(g.couleur) + '"><span style="width:' + Math.round((g.moyenne / max) * 100) + '%"></span></span></span>' +
        '<span class="rang-points"><b>' + nb(g.moyenne) + "</b><small>de moyenne</small></span></li>"
      ).join("") + "</ol>";
  }

  function vueEvolution(cl, e) {
    const etapes = cl.evolution.etapes;
    if (!etapes.length) return '<div class="vide"><p>La courbe apparaîtra dès que le premier résultat sera saisi.</p></div>';
    const series = cl.evolution.series;
    const top = cl.joueurs.slice(0, 5).map((j) => j.id);
    if (top.indexOf(e.moi.id) < 0 && series[e.moi.id]) top.push(e.moi.id);
    const pseudo = parId(e.joueurs);
    const L = largeurGraphique(), H = L < 500 ? 240 : 300, g = 44, d = 16, h = 16, b = 34;
    const n = etapes.length;
    let maxY = 0;
    top.forEach((id) => (series[id] || []).forEach((v) => { if (v > maxY) maxY = v; }));
    const brut = Math.max(10, maxY) / 4;
    const puissance = Math.pow(10, Math.floor(Math.log10(brut)));
    const r = brut / puissance;
    const pasY = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * puissance;
    maxY = Math.max(pasY, Math.ceil(maxY / pasY) * pasY);
    const x = (i) => g + (i / n) * (L - g - d);
    const y = (v) => h + (1 - v / maxY) * (H - h - b);
    let svg = '<svg class="graphique" viewBox="0 0 ' + L + " " + H + '" role="img" aria-label="Évolution des points des premiers du classement">';
    for (let v = 0; v <= maxY; v += pasY) {
      svg += '<line class="grille" x1="' + g + '" y1="' + y(v) + '" x2="' + (L - d) + '" y2="' + y(v) + '"/><text x="' + (g - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + nb(v) + "</text>";
    }
    const saut = Math.max(1, Math.ceil(n / Math.floor((L - g - d) / 34)));
    for (let i = 0; i <= n; i++) {
      if (i === 0 || i === n || i % saut === 0) svg += '<text x="' + x(i) + '" y="' + (H - 12) + '" text-anchor="' + (i === 0 ? "start" : "middle") + '">' + (i === 0 ? "Départ" : i) + "</text>";
    }
    let legende = "";
    top.forEach((id, k) => {
      const moi = id === e.moi.id;
      const couleur = moi ? "var(--tampon)" : COULEURS_COURBES[k % COULEURS_COURBES.length];
      const pts = [[x(0), y(0)]].concat((series[id] || []).map((v, i) => [x(i + 1), y(v)]));
      svg += '<polyline fill="none" stroke="' + couleur + '" stroke-width="' + (moi ? 4 : 2.5) + '" stroke-linejoin="round" stroke-linecap="round" points="' + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + '"/>';
      const dernier = pts[pts.length - 1];
      svg += '<circle cx="' + dernier[0].toFixed(1) + '" cy="' + dernier[1].toFixed(1) + '" r="' + (moi ? 5 : 4) + '" fill="' + couleur + '"/>';
      legende += '<span><i style="background:' + couleur + '"></i>' + esc((pseudo[id] || {}).pseudo || "?") + (moi ? " (toi)" : "") + "</span>";
    });
    svg += "</svg>";
    return '<div class="carte">' + svg + '<div class="legende">' + legende + "</div></div>" +
      '<h3>Les étapes</h3><ol class="petit discret">' + etapes.map((t) => "<li>" + esc(t.titre) + ", résultat du " + court(dms(t.date)) + "</li>").join("") + "</ol>";
  }

  // Largeur du dessin calée sur l'écran, pour que le texte des graphiques reste lisible sur mobile.
  function largeurGraphique() {
    return Math.round(Math.min(640, Math.max(300, (app.clientWidth || 640) - 44)));
  }

  function iconeMedaille(pleine) {
    return ICONES.medaille.replace(/MEDAILLE/g, pleine ? "medaille" : "medaille-vide").replace(/RUBAN/g, pleine ? "ruban" : "ruban-vide");
  }

  function vueTrophees(cl) {
    return '<div class="message message-info">' + (cl.termine ? "Le jeu est terminé : voici les trophées définitifs." : "Classement provisoire : les trophées seront remis après le second tour. Les ex æquo reçoivent tous le trophée.") + "</div>" +
      '<div class="trophees">' + cl.trophees.map((t) => {
        const tenants = t.gagnants.length
          ? t.gagnants.slice(0, 4).map((g) => esc(g.pseudo)).join(", ") + (t.gagnants.length > 4 ? " et " + (t.gagnants.length - 4) + " autres" : "")
          : "";
        return '<div class="trophee">' + iconeMedaille(!!t.gagnants.length) + "<div><h3>" + esc(t.nom) + "</h3><p>" + esc(t.description) + "</p>" +
          (tenants ? '<div class="tenant">' + (cl.termine ? "" : "En tête : ") + tenants + "<small>" + esc(t.detail) + "</small></div>" : '<div class="discret petit">Pas encore attribué</div>') +
          "</div></div>";
      }).join("") + "</div>";
  }

  // ======================================================================
  // Calendrier
  // ======================================================================

  // Les textes des étapes viennent de config.js, leurs dates du serveur (réglées dans l'admin, onglet Calendrier).
  // Chaque étape commence à la fin de la précédente.
  const BORNES_ETAPES = {
    campagne: ["debut_campagne", "decret"], parrainages: ["decret", "fin_parrainages"],
    premier_tour: ["fin_parrainages", "premier_tour"], second_tour: ["premier_tour", "second_tour"],
  };
  const JALONS = [
    ["cloture_parrainages", "Clôture des paris sur les parrainages"],
    ["decret", "Publication du décret de convocation"],
    ["fin_parrainages", "Fin de la collecte des parrainages"],
    ["premier_tour", "Premier tour : fermeture des bureaux de vote"],
    ["second_tour", "Second tour : fermeture des bureaux de vote"],
    ["trophees", "Remise des trophées"],
  ];
  function calendrierServeur() { return (S.etat && S.etat.calendrier) || S.etapes || null; }
  // Hors connexion (page des règles), le calendrier vient de la route publique d'accueil.
  async function chargerCalendrier() {
    if (calendrierServeur()) return calendrierServeur();
    try { S.etapes = (await api("/api/jeu/accueil")).calendrier || null; } catch (err) { S.etapes = null; }
    return S.etapes;
  }
  function etapesJeu() {
    const c = calendrierServeur();
    if (!c) return [];
    return JEU.calendrier.filter((ph) => BORNES_ETAPES[ph.phase]).map((ph) => {
      const b = BORNES_ETAPES[ph.phase];
      return { phase: ph.phase, nom: ph.nom, texte: ph.texte, debut: dms(c.dates[b[0]]), fin: dms(c.dates[b[1]]), estimation: !!(c.estimees[b[0]] || c.estimees[b[1]]) };
    });
  }
  function jalonsJeu() {
    const c = calendrierServeur();
    return c ? JALONS.map((j) => ({ t: dms(c.dates[j[0]]), label: j[1], estimation: !!c.estimees[j[0]] })) : [];
  }
  // L'étape en cours : la première qui n'est pas finie, sinon la dernière.
  function etapeEnCours() {
    const etapes = etapesJeu();
    const t = maintenant();
    const e = etapes.find((x) => t < x.fin);
    return e ? e.phase : etapes.length ? etapes[etapes.length - 1].phase : "campagne";
  }
  // Dates proposées pour un pari de cette étape : ouverture maintenant (ou au début de l'étape si elle n'a pas commencé),
  // clôture à la fin de l'étape. Étape Parrainages : ouverture maintenant, clôture à la « clôture des paris sur les
  // parrainages », avant le décret. null si cette clôture est passée.
  function datesEtape(phase) {
    const e = etapesJeu().find((x) => x.phase === phase);
    const t = Math.floor(maintenant() / 60000) * 60000;
    if (!e || !e.fin) return null;
    if (phase === "parrainages") {
      const c = dms(calendrierServeur().dates.cloture_parrainages);
      return c > t ? { ouverture: new Date(t).toISOString(), cloture: new Date(c).toISOString() } : null;
    }
    if (e.fin <= t) return null;
    return { ouverture: new Date(Math.max(t, e.debut)).toISOString(), cloture: new Date(e.fin).toISOString() };
  }

  // Chaque date clé est rangée dans une seule étape : celle qu'elle termine ou qu'elle traverse.
  function phaseDuJalon(phases, t) {
    for (let i = 0; i < phases.length; i++) {
      if (t > phases[i].debut && t <= phases[i].fin) return phases[i];
    }
    if (phases.length && t > phases[phases.length - 1].fin) return phases[phases.length - 1];
    return phases[0];
  }

  async function vueCalendrier() {
    const e = await chargerEtat();
    const phases = etapesJeu();
    const now = maintenant();
    const debut = phases.length ? phases[0].debut : 0;
    const fin = phases.length ? phases[phases.length - 1].fin : 0;
    const total = Math.max(1, fin - debut);
    let html = "<h1>Calendrier</h1><p class=\"discret\">Les grandes étapes de l’élection et les paris de chacune. Les dates marquées comme estimées seront confirmées par le décret de convocation des électeurs.</p>";

    html += '<div class="frise" role="img" aria-label="Avancement du jeu">' + phases.map((ph) => {
      const d = ph.debut;
      const f = ph.fin;
      const cls = now >= f ? "passee" : now >= d ? "en-cours" : "";
      return '<div class="frise-phase ' + cls + '" style="width:' + (((f - d) / total) * 100).toFixed(2) + '%">' + esc(ph.nom) + "</div>";
    }).join("");
    const pos = Math.min(100, Math.max(0, ((now - debut) / total) * 100));
    html += '<div class="frise-curseur" style="left:calc(' + pos.toFixed(2) + '% - 1px)"><span>Aujourd’hui</span></div></div>';

    html += '<ol class="chrono">' + phases.map((ph) => {
      const d = ph.debut;
      const f = ph.fin;
      const cls = now >= f ? "passee" : now >= d ? "en-cours" : "";
      const elements = [];
      jalonsJeu().forEach((j) => {
        const t = j.t;
        if (phaseDuJalon(phases, t) === ph) elements.push({ t: t, html: '<li class="jalon"><span class="quand">' + court(t) + "</span><span>" + esc(j.label) + (j.estimation ? ' <span class="estimee">date estimée</span>' : "") + "</span><span></span></li>" });
      });
      e.paris.filter((p) => p.phase === ph.phase && p.etat !== "brouillon").forEach((p) => {
        const t = dms(p.cloture);
        const evt = aLEvenement(p) && (p.etat === "ouvert" || p.etat === "a_venir");
        elements.push({ t: t, html: '<li><a href="#/pari/' + esc(p.id) + '"><span class="quand">' + (evt ? "au plus tard " : "") + court(t) + "</span><span>" + esc(p.titre) + (evt ? ' <span class="estimee">se clôt à l’événement</span>' : "") + "</span>" + puceEtat(p) + "</a></li>" });
      });
      elements.sort((a, b) => a.t - b.t);
      return '<li class="etape ' + cls + '"><h2>' + esc(ph.nom) + "</h2>" +
        '<div class="dates">Du ' + jour(d) + " au " + jour(f) + (ph.estimation ? ' <span class="estimee">dates estimées</span>' : "") + (cls === "en-cours" ? ", en cours" : "") + "</div>" +
        "<p>" + esc(ph.texte || "") + "</p>" +
        (elements.length ? '<p class="petit discret" style="margin:0">Les paris sont classés par date de clôture.</p><ul>' + elements.map((x) => x.html).join("") + "</ul>" : "") +
        "</li>";
    }).join("") + "</ol>";
    rendre(html);
  }

  // ======================================================================
  // Règles : la documentation intégrée
  // ======================================================================

  async function vueRegles(hash) {
    await chargerCalendrier();
    const exemples = [90, 50, 25, 10, 5, 1];
    const calendrier = etapesJeu().map((ph) =>
      "<li><strong>" + esc(ph.nom) + "</strong>, du " + jour(ph.debut) + " au " + jour(ph.fin) + (ph.estimation ? " (dates estimées)" : "") + ".<br>" + esc(ph.texte || "") + "</li>"
    ).join("");
    const trophees = [
      ["Le Champion", "Le plus de points au classement général."],
      ["Le Boulet d’or", "Le moins de points au classement général, parmi les joueurs qui ont parié."],
      ["Le Grand Déçu", "Son candidat de cœur du 1er tour, déclaré dans « Mon vote », a fait le plus petit score."],
      ["Le Visionnaire", "A trouvé la bonne réponse la moins probable."],
      ["Le Sniper", "Le plus de points sur les paris d’estimation, de scores et de nombres de parrainages."],
      ["Le Duelliste", "Le plus de duels gagnés."],
      ["Le Kamikaze", "Le plus de réponses sur des probabilités de moins de 10 %."],
      ["La Girouette", "Le plus de changements d’avis avant la clôture, tous paris confondus."],
      ["Le Mouton", "Le plus souvent du même avis que la majorité du groupe, sur les paris à un seul choix."],
      ["Le Retardataire", "Le plus de paris dont la dernière réponse a été donnée dans l’heure avant la clôture."],
      ["Le Malhonnête", "Le plus de paris avec une réponse enregistrée après la clôture, hors « Mon vote ». Ces réponses ne comptent pas, mais elles restent dans l’historique. En cas d’égalité, passe devant celui dont la réponse tardive aurait rapporté plus."],
      ["Le Pile-Poil", "Le plus de nombres de parrainages trouvés tout pile."],
    ];
    const connecte = pb.authStore.isValid;
    const html =
      (connecte ? "" : '<a class="retour" href="#/connexion">' + ICONES.retour + "Connexion</a>") +
      '<div class="regles"><h1>Comment ça marche</h1>' +
      '<ol class="sommaire">' +
      [["principe", "Le principe"], ["etapes", "Les étapes"], ["points", "Les points"], ["types", "Les types de paris"], ["cloture", "Clôture et secret"],
        ["duels", "Les duels"], ["guildes", "Les guildes"], ["grades", "Les grades"], ["trophees", "Les trophées"], ["questions", "Questions fréquentes"], ["donnees", "Tes données"]]
        .map((s) => '<li><a href="#/regles/' + s[0] + '">' + s[1] + "</a></li>").join("") + "</ol>" +

      '<section id="r-principe"><h2>Le principe</h2>' +
      "<p>Chaque joueur fait des pronostics sur la présidentielle 2027 : combien de parrainages aura chaque candidat, qui se désistera, qui finira sur le podium, les scores de chaque candidat, l’abstention, qui sera élu. Les paris ouvrent et ferment au fil du calendrier électoral.</p>" +
      "<p>Une bonne réponse rapporte des points, d’autant plus qu’elle était improbable. Une mauvaise réponse rapporte 0 : on ne perd jamais de points. Les points s’additionnent jusqu’au second tour, puis les trophées sont remis. Il n’y a ni argent, ni mise.</p></section>" +

      '<section id="r-etapes"><h2>Les étapes</h2><ol>' + calendrier + "</ol>" +
      '<p>Le <a href="#/calendrier">calendrier</a> montre les paris de chaque étape et leurs dates de clôture.</p></section>' +

      '<section id="r-points"><h2>Les points</h2>' +
      "<p>Chaque réponse possible a une probabilité, établie d’après les sondages. Pour les paris du 1er tour, le jeu la calcule à partir de la moyenne des intentions de vote. Elle est affichée sur chaque réponse, avec le nombre de points qu’elle rapporte.</p>" +
      '<div class="formule">Points gagnés = 10 ÷ <b>probabilité</b>, au plus ' + PLAFOND_POINTS + "</div>" +
      "<p>Une réponse donnée à 41 % rapporte 10 ÷ 0,41, soit 24 points. Plus la réponse est improbable, plus elle rapporte, jusqu’à " + PLAFOND_POINTS + " points : sous 3,4 % environ, le gain ne monte plus. Le classement ne se joue donc pas à la loterie sur un outsider.</p>" +
      '<div class="carte calculette"><label class="champ" style="margin:0"><span>Essaie avec une probabilité</span>' +
      '<input type="range" min="1" max="99" value="20" data-input="calc-pct" aria-describedby="calc-sortie"></label>' +
      '<output id="calc-sortie">50<small>points à 20 %</small></output></div>' +
      '<table class="exemples"><thead><tr><th>Probabilité</th><th>Points</th></tr></thead><tbody>' +
      exemples.map((p) => "<tr><td>" + pctTxt(p) + "</td><td>" + nb(pointsProba(p)) + "</td></tr>").join("") + "</tbody></table>" +
      "<p>Certains paris ont un <strong>coefficient</strong>, affiché sur le pari : les points sont multipliés par ce nombre. Un pari ×2 compte double, un pari ×0,2 compte cinq fois moins. Les gains affichés sur chaque réponse tiennent déjà compte du coefficient.</p>" +
      "<p>Les probabilités, comme le coefficient, sont figées dès qu’un premier joueur a parié : les gains affichés au moment où tu paries sont ceux que tu toucheras. Exception : « Le prochain qui se désiste », dont les probabilités suivent les sondages jusqu’à la clôture.</p></section>" +

      '<section id="r-types"><h2>Les types de paris</h2>' +
      '<h3 id="r-choix">Un seul choix</h3><p>Tu choisis une réponse parmi les bulletins. Si c’est la bonne, tu gagnes 10 ÷ sa probabilité.</p>' +
      '<p class="discret">Exemple : un candidat est donné à 5 %. S’il est la bonne réponse, tu gagnes 10 ÷ 0,05, soit 200 points.</p>' +
      '<h3 id="r-evenements">Les paris sur les coulisses de la campagne</h3><p>Trois paris à un seul choix portent sur des événements :</p>' +
      "<ul><li><strong>Le prochain qui se désiste</strong> : parmi les candidats en lice à l’ouverture du pari. Probabilité à l’inverse des sondages : plus un candidat est bas, plus il a de chances de se retirer, donc moins il rapporte. 25 % pour un absent des sondages (40 points), 20,2 % pour un candidat à 2 % (50 points), 14,6 % à 5 % (68 points), 8,5 % à 10 % (118 points), 5 % à 15 % (200 points), 300 points à partir de 20 %. « Personne avant la clôture » : 20 %, 50 points. Ces probabilités suivent les sondages jusqu’à la clôture : le gain affiché peut changer après ton pari.</li>" +
      "<li><strong>Le prochain qui se présente</strong> : parmi les personnalités pressenties, ou un nom que tu écris toi-même. Un nom écrit qui se présente le premier rapporte plus de points.</li>" +
      "<li><strong>Le prochain entarté</strong> : parmi tous les noms, même retirés ou pressentis.</li></ul>" +
      "<p>Pas de cote pour les deux autres : aucun sondage ne porte sur ces événements. Chaque bonne réponse rapporte le même nombre de points, affiché sur le pari.</p>" +
      "<p>Les deux premiers se clôturent tout seuls le jour où l’événement arrive : les réponses données ce jour-là ou après ne comptent pas, et chacun retrouve la réponse qu’il avait avant. S’il ne se passe rien avant la date de clôture prévue, la bonne réponse est « Personne avant la clôture ». Pour l’entartage, l’admin clôt le pari à la date de l’entartage. Sur ces paris, la date affichée est donc une date limite : « Clôture à l’événement, au plus tard le… ». D’autres paris peuvent être réglés de la même façon, par exemple un pari sur un sondage, clos à sa publication.</p>" +
      "<p>Une fois le résultat connu, l’admin peut relancer le pari en nouvelle manche, qui s’ouvre le lendemain. Ta réponse y est reprise telle qu’elle comptait à la clôture, sauf si c’était la bonne pour le désistement ou la candidature : on ne se désiste ou ne se déclare qu’une fois, il faut alors parier de nouveau. Pour l’entartage, toutes les réponses sont reprises.</p>" +
      "<p>Sur la page de chaque pari, l’historique de tes réponses indique celle qui compte : la dernière donnée au plus tard à la clôture.</p>" +
      '<h3 id="r-nombres">Nombres de parrainages</h3><p>Pour les candidats de ton choix, tu devines leur nombre de parrainages validés par le Conseil constitutionnel. Pour chacun, tu pars de 100 points et tu en perds selon l’écart, en proportion du vrai nombre : tu tombes à 0 quand tu te trompes de la moitié. Tu gagnes la moyenne de tes réponses, plus un gros bonus pour chaque nombre tout pile. Seuls sont proposés les candidats qui ont une chance réelle d’avoir leurs 500 signatures : pour un candidat sans soutien, répondre 0 serait trop facile.</p>' +
      '<p class="discret">Exemple : 900 pour un candidat qui en a 800, c’est 25 points de perdus, donc 75. Un nombre exact rapporte en plus le bonus affiché sur le pari, 200 points par défaut.</p>' +
      '<h3 id="r-ralliements">Ralliements</h3><p>Pour les candidats de ton choix : ira-t-il jusqu’au bout, se retirera-t-il sans soutenir personne, ou se retirera-t-il en se ralliant à un autre ? Si tu prévois un ralliement, dis à qui. Un retrait ou un ralliement juste rapporte les points affichés sur chaque candidat, calculés comme pour « Le prochain qui se désiste » : plus il est haut dans les sondages, moins il a de chances de se retirer, plus il rapporte (40 points pour un absent des sondages, 200 à 15 %, 300 à partir de 20 %). Ces points suivent les sondages jusqu’à la clôture. Un ralliement avec le bon rallié rapporte un bonus en plus, affiché sur le pari. « Ne se retire pas » rapporte peu, car c’est le plus probable.</p>' +
      '<h3 id="r-top">Top d’un sondage</h3><p>Tu places les premiers d’un prochain sondage dans l’ordre. Un nom à la bonne place et un nom présent mais mal placé rapportent les points affichés sur le pari. En bonus, tu peux donner le score de chacun : plus tu es proche, plus tu gagnes.</p>' +
      '<h3 id="r-oui-non">Oui ou non, par candidat</h3><p>Pour chaque nom de la liste, tu réponds oui ou non, ou tu passes. Tu réponds pour autant de noms que tu veux. La probabilité affichée est celle du oui ; celle du non est le reste jusqu’à 100 %. Chaque bonne réponse rapporte ses points, ils s’additionnent, et une mauvaise réponse ne coûte rien.</p>' +
      '<p class="discret">Exemple : un candidat est donné à 30 % d’avoir ses signatures. Un oui juste rapporte 10 ÷ 0,30, soit 33 points. Un non juste rapporte 10 ÷ 0,70, soit 14 points. Comme ce pari compte beaucoup de noms, il a souvent un coefficient réduit.</p>' +
      '<h3 id="r-classement">Classement</h3><p>Tu places des noms dans l’ordre, par exemple le podium ou le flop 3 du 1er tour. La probabilité affichée est celle que le nom figure dans ce classement.</p>' +
      "<ul><li>Nom à la bonne place : 10 ÷ probabilité.</li><li>Nom présent dans le classement mais mal placé : la moitié.</li><li>Nom absent du classement : 0.</li></ul>" +
      '<p class="discret">Pour le flop 3, la place 1 est le tout dernier.</p>' +
      '<h3 id="r-estimation">Estimation</h3><p>Tu donnes un nombre, par exemple un taux de participation. Tu pars de 100 points et tu en perds un certain nombre par unité d’écart avec le vrai résultat. Ce nombre est indiqué sur chaque pari. Tu ne descends jamais sous 0.</p>' +
      '<div class="carte calculette"><label class="champ" style="margin:0"><span>Écart avec le résultat, pour 10 points retirés par point d’écart</span>' +
      '<input type="range" min="0" max="12" step="0.1" value="1.5" data-input="calc-ecart" aria-describedby="calc-ecart-sortie"></label>' +
      '<output id="calc-ecart-sortie">85<small>points à 1,5 point d’écart</small></output></div>' +
      '<h3 id="r-scores">Scores</h3><p>Tu donnes le score de chaque candidat, en % des suffrages exprimés. Chaque candidat te rapporte une note sur 100 : 100 si tu tombes pile, puis on retire des points pour chaque point de % d’écart avec son vrai score, sans descendre sous 0. Le nombre de points retirés est indiqué sur chaque pari. L’écart compte au dixième près : 87,8 pour un vrai score de 88,2, c’est 0,4 point d’écart. Tu gagnes la moyenne de ces notes.</p>' +
      '<p class="discret">Exemple, à 10 points retirés par point d’écart : 30 % pour A qui fait 28 %, 2 points d’écart, note 80. 15 % pour B qui fait 15 %, note 100. 20 % pour C qui fait 24 %, 4 points d’écart, note 60. Moyenne : 80 points.</p>' +
      '<h3 id="r-vote">Mon vote</h3><p>Tous les noms sont proposés, même retirés ou pressentis, et tu peux écrire un choix libre. Facultatif et sans points. À chaque tour, tu peux dire pour qui tu vas voter et pour qui tu aimerais voter. Personne ne vérifie : tu peux répondre ce que tu veux. Les réponses du groupe ne sont dévoilées qu’une fois les résultats saisis. Elles servent au trophée du Grand Déçu.</p></section>' +

      '<section id="r-cloture"><h2>Clôture et secret des paris</h2>' +
      "<p>Chaque pari a une date d’ouverture et une date de clôture. Tant qu’il est ouvert, tu peux modifier ou retirer ton pari autant de fois que tu veux. Les paris sur les scrutins ferment à 20 h, à la fermeture des bureaux de vote.</p>" +
      "<p>Personne ne voit les paris des autres avant la clôture. À la clôture, tout est dévoilé, sauf « Mon vote », dévoilé une fois les résultats saisis.</p>" +
      "<p>L’admin peut clore un pari plus tôt que prévu, maintenant ou à une date passée. Dans ce cas, seules les réponses données avant cette date comptent : si tu as changé d’avis après, c’est ta réponse précédente qui est retenue, et un pari posé pour la première fois après cette date n’est pas compté.</p>" +
      "<p>Les points sont calculés quand l’admin saisit le résultat officiel. Si un résultat est corrigé, les points de tout le monde sont recalculés automatiquement.</p></section>" +

      '<section id="r-duels"><h2>Les duels</h2>' +
      "<p>Sur un pari ouvert, tu peux défier un autre joueur. Tu ne lances qu’un seul duel par pari, et seulement contre un joueur qui a déjà parié dessus ; les autres peuvent te défier autant qu’ils veulent, une fois que tu as parié. Une fois le résultat connu, celui de vous deux qui a marqué le plus de points sur ce pari gagne le duel et " + gainDuel() + " points de bonus. " + (perteDuel() ? "Le perdant perd " + perteDuel() + " points." : "Le perdant ne perd rien.") + " À points égaux, c’est un match nul, sans bonus ni perte. Si l’un de vous deux n’a pas parié, le duel est annulé et ne compte pour personne. Les duels gagnés comptent aussi pour le trophée du Duelliste. Sur l’accueil, le bloc « Tes duels » montre tes duels en cours et tes derniers résultats, et un bandeau te prévient quand on te défie ; le classement a un onglet « Duels », avec le bilan de chacun et sa rivalité principale.</p></section>" +

      '<section id="r-guildes"><h2>Les guildes</h2>' +
      "<p>À l’inscription, chaque joueur choisit sa guilde. Ensuite, seul l’admin du jeu peut la changer. Le classement des guildes se fait sur la moyenne des points de leurs membres : une petite guilde a autant de chances qu’une grande. L’admin peut mettre hors calcul un joueur inactif : ses points ne comptent plus dans la moyenne de sa guilde. Le classement général reste individuel.</p></section>" +

      '<section id="r-grades"><h2>Les grades</h2>' +
      "<p>Tes points te font monter en grade dans ta carrière politique. À chaque nouveau grade, une promotion t’attend à ta prochaine visite.</p>" +
      '<div class="defile"><table class="table-joueurs"><tbody>' + JEU.grades.map((g) => "<tr><td>" + esc(g[2]) + " <strong>" + esc(g[0]) + '</strong></td><td class="num">' + nb(g[1]) + " points</td></tr>").join("") + "</tbody></table></div>" +
      "<p>Le site fait des bruitages : un son quand tu choisis un candidat, selon son bord politique, un autre quand tu valides, une fanfare quand tu gagnes. Il peut aussi jouer une musique de fond. Le bouton en forme de haut-parleur, en haut de l’écran, règle le volume de la musique et celui des bruitages ; à zéro, ils sont coupés. Quand il y a plusieurs musiques, il affiche aussi le morceau en cours et un bouton « Morceau suivant ». Tes réglages sont gardés dans ton navigateur.</p></section>" +
      '<section id="r-trophees"><h2>Les trophées</h2><p>Remis après le second tour. Avant, le classement des trophées est provisoire. Les ex æquo reçoivent tous le trophée.</p>' +
      '<div class="defile"><table class="table-joueurs"><tbody>' + trophees.map((t) => "<tr><td><strong>" + esc(t[0]) + "</strong></td><td>" + esc(t[1]) + "</td></tr>").join("") + "</tbody></table></div></section>" +

      '<section id="r-questions"><h2>Questions fréquentes</h2>' +
      "<h3>Deux joueurs ont le même nombre de points ?</h3><p>Ils partagent le même rang.</p>" +
      "<h3>Un candidat se retire alors que j’ai parié sur lui ?</h3><p>Sur les paris des parrainages (les 500 signatures, le nombre de parrainages), un candidat qui se retire avant la fin de la collecte des parrainages ne compte pas, que ce soit avant ou après la clôture du pari : on ne peut plus répondre pour lui, tes réponses sur lui ne rapportent rien et ne pèsent pas dans ta moyenne. Parier avant ou après un retrait ne change donc rien. Un retrait après la fin de la collecte ne change plus le résultat des parrainages. Sur les autres paris, ton pari reste valable : un candidat qui n’est pas sur la liste officielle ne peut pas finir sur le podium, la réponse rapporte 0 point.</p>" +
      "<h3>C’est quoi, ces pubs ?</h3><p>De fausses publicités, sans rien de commercial. Tes préférences publicitaires se règlent dans ton profil.</p>" +
      "<h3>Qui fixe les probabilités ?</h3><p>L’admin du jeu saisit les intentions de vote, importées des sondages publiés et ajustées si besoin. Le jeu en déduit les probabilités de chaque pari du 1er tour en simulant 10 000 fois le scrutin, avec la marge d’erreur habituelle des sondages. Pour l’élu, il part des intentions de vote du 2nd tour. Les probabilités sont visibles par tout le monde sur chaque pari, et ne peuvent plus changer dès qu’un joueur a parié.</p>" +
      "<h3>Je peux changer de pseudo ?</h3><p>Oui, dans ton Profil. Tes paris, tes points et tes duels te suivent.</p>" +
      "<h3>Je peux changer de guilde ?</h3><p>Demande à l’admin du jeu : lui seul peut la changer. Tes points comptent alors pour ta nouvelle guilde.</p>" +
      "<h3>J’ai oublié mon mot de passe.</h3><p>Demande à l’admin du jeu : il peut le réinitialiser.</p>" +
      "<h3>Un résultat me semble faux.</h3><p>Signale-le à l’admin : il peut corriger le résultat, et les points sont recalculés.</p></section>" +

      '<section id="r-donnees"><h2>Tes données</h2>' +
      "<p>Le jeu enregistre ton email, ton pseudo, ta guilde et tes paris. L’email sert à te connecter et à t’envoyer deux sortes d’emails : le récapitulatif du dimanche et l’annonce des nouveaux paris. Tu peux arrêter chacun dans ton profil ou par le lien de chaque email. Ton email n’est visible que par l’admin. Le site est hébergé par l’admin du jeu, sans publicité ni outil de suivi. « Mon vote » est facultatif.</p></section>" +
      "</div>";
    rendre(html);
    const sous = (hash || "").split("/")[2];
    if (sous) {
      const cible = document.getElementById("r-" + sous);
      if (cible) cible.scrollIntoView();
    }
  }

  // ======================================================================
  // Profil
  // ======================================================================

  async function vueProfil() {
    const res = await Promise.all([chargerEtat(), chargerClassement().catch(() => null)]);
    const e = res[0];
    const cl = res[1];
    const moi = cl ? cl.joueurs.find((j) => j.id === e.moi.id) : null;
    const duels = cl && cl.duels[e.moi.id] ? cl.duels[e.moi.id] : { gagnes: 0, perdus: 0, nuls: 0, enCours: 0 };
    const mesParis = e.paris.filter((p) => p.monProno).sort((a, b) => dms(b.cloture) - dms(a.cloture));
    const parPhase = moi ? moi.parPhase : {};
    const maxPhase = Math.max(1, Math.max.apply(null, Object.keys(PHASES).map((k) => parPhase[k] || 0)));
    let html = "<h1>" + esc(e.moi.pseudo) + "</h1>" +
      '<div class="ligne" style="margin-bottom:1.5rem">' + badgeGuilde(e.moi.guilde) + '<span class="discret petit">' + esc(e.moi.email) + "</span>" +
      (e.moi.role === "admin" ? '<span class="puce">Admin</span>' : "") + "</div>";
    if (e.moi.role === "admin") html += '<p><a class="bouton" href="#/admin">Administration du jeu</a></p>';
    html += '<div class="grille-2 grille-stats"><div class="carte"><div class="gain" style="font-size:2.5rem">' + nb(moi ? moi.points : 0) + '</div><div class="discret petit">' +
      (moi ? pluriel(moi.points, "point") + ", " + moi.rang + (moi.rang === 1 ? "er" : "e") + " sur " + cl.joueurs.length : "points") + "</div></div>" +
      '<div class="carte"><div class="gain" style="font-size:2.5rem">' + duels.gagnes + "-" + duels.perdus + "-" + duels.nuls + '</div><div class="discret petit">Duels gagnés, perdus, nuls' + (duels.enCours ? ", " + duels.enCours + " en cours" : "") + "</div></div></div>";
    html += "<h2>Ta carrière politique</h2>" + echelleCarriere(moi ? moi.points : 0);
    html += "<h2>Tes points par étape</h2>" + barres(Object.keys(PHASES).map((k) => ({ label: PHASES[k], valeur: parPhase[k] || 0 })), maxPhase);
    html += "<h2>Tes paris</h2>" + (mesParis.length
      ? '<div class="defile"><table class="table-joueurs"><thead><tr><th>Pari</th><th>Ta réponse</th><th class="num">Points</th></tr></thead><tbody>' +
        mesParis.map((p) => '<tr><td><a href="#/pari/' + esc(p.id) + '">' + esc(p.titre) + "</a></td><td>" + resumeReponse(p, p.monProno.reponse) + '</td><td class="num">' +
          (p.etat === "resolu" && p.type !== "vote" ? nb(p.monProno.points) : '<span class="discret">' + (p.type === "vote" ? "sans points" : "en attente") + "</span>") + "</td></tr>").join("") +
        "</tbody></table></div>"
      : '<div class="vide"><p>Tu n’as encore parié sur rien.</p><p><a href="#/paris">Voir les paris ouverts</a></p></div>');
    // Préférences publicitaires, façon bandeau de cookies. Le fonctionnement réel n'est pas expliqué.
    const generales = !!e.moi.pubsGenerales;
    html += "<h2>Vos préférences publicitaires</h2>" +
      '<div class="carte carte-cookies"><p>Nous et nos 847 partenaires respectons votre vie privée. Nous utilisons vos pronostics pour vous proposer des publicités pertinentes, mesurer leur performance et améliorer votre expérience de jeu.</p>' +
      '<p class="cookies-legal">En continuant, vous acceptez le traitement de vos données de pronostic, de classement et d’humeur électorale conformément à notre politique de confidentialité (version 14.2, 212 pages), dans le respect de l’intérêt légitime de nos partenaires.</p>' +
      (generales
        ? '<p class="cookies-etat">Personnalisation désactivée. Vos publicités sont désormais moins pertinentes.</p>' +
          '<button type="button" class="bouton bouton-large" data-action="pubs-accepter">Tout accepter</button>'
        : '<p class="cookies-etat">✓ Vous avez tout accepté. Merci pour votre confiance.</p>' +
          '<button type="button" class="cookies-refus" data-action="pubs-refuser">Continuer sans personnalisation</button>') +
      "</div>";
    html += "<h2>Tes emails</h2>" +
      '<div class="carte"><label class="case"><input type="checkbox" data-pref-mail="recap"' + (e.moi.mailsRecap !== false ? " checked" : "") + "> Le récapitulatif du dimanche : les paris ouverts où il te manque une réponse, et les nouvelles de tes duels</label>" +
      '<label class="case"><input type="checkbox" data-pref-mail="nouveaux"' + (e.moi.mailsNouveaux !== false ? " checked" : "") + "> L’annonce des nouveaux paris, quand l’admin choisit de prévenir les joueurs</label>" +
      '<p class="petit discret" style="margin:.5rem 0 0">Envoyés à ' + esc(e.moi.email) + ". Chaque email contient aussi un lien pour arrêter.</p></div>";
    html += "<h2>Changer de pseudo</h2>" +
      '<form class="carte" data-form="pseudo" novalidate>' +
      '<label class="champ"><span>Pseudo</span><input type="text" name="pseudo" value="' + esc(e.moi.pseudo) + '" minlength="2" maxlength="30" autocomplete="nickname" required><small>Entre 2 et 30 caractères. Tes paris, tes points et tes duels te suivent.</small></label>' +
      '<div class="erreur-form" aria-live="polite"></div>' +
      '<button class="bouton" type="submit">Changer le pseudo</button></form>';
    html += "<h2>Changer de mot de passe</h2>" +
      '<form class="carte" data-form="motdepasse" novalidate>' +
      '<label class="champ"><span>Mot de passe actuel</span><input type="password" name="ancien" autocomplete="current-password" required></label>' +
      '<label class="champ"><span>Nouveau mot de passe</span><input type="password" name="nouveau" minlength="10" autocomplete="new-password" required><small>10 caractères minimum.</small></label>' +
      '<div class="erreur-form" aria-live="polite"></div>' +
      '<button class="bouton" type="submit">Changer le mot de passe</button></form>' +
      '<p style="margin-top:2rem"><button type="button" class="bouton bouton-clair" data-action="deconnexion">Se déconnecter</button></p>';
    rendre(html);
  }

  // ======================================================================
  // Administration
  // ======================================================================

  async function vueAdmin(onglet, id) {
    // Si l'admin change d'onglet pendant un chargement, la réponse arrivée trop tard est ignorée.
    const jeton = S.jetonRoute;
    const e = await chargerEtat();
    if (jeton !== S.jetonRoute) return;
    if (e.moi.role !== "admin") {
      rendre('<div class="message message-erreur">Réservé à l’admin du jeu.</div>');
      return;
    }
    if (onglet === "pari") return vueEditionPari(id);
    if (onglet === "resultat") return vueResultat(id);
    const onglets = [["paris", "Paris"], ["calendrier", "Calendrier"], ["candidats", "Candidats"], ["guildes", "Guildes"], ["medias", "Médias"], ["emails", "Emails"], ["invitations", "Invitations"], ["joueurs", "Joueurs"], ["guide", "Guide"]];

    let html = '<a class="retour" href="#/profil">' + ICONES.retour + "Profil</a><h1>Administration</h1>" +
      '<nav class="onglets onglets-admin" aria-label="Administration">' + onglets.map((o) => '<a href="#/admin/' + o[0] + '"' + (o[0] === onglet ? ' aria-current="page"' : "") + ">" + o[1] + "</a>").join("") + "</nav>";
    // L'onglet choisi s'affiche tout de suite, avant la réponse du serveur.
    if ((onglet === "candidats" && !S.tableauFrais) || onglet === "invitations" || onglet === "joueurs" || onglet === "guildes" || onglet === "medias" || onglet === "emails" || onglet === "guide") rendre(html + '<p class="chargement">Chargement…</p>');
    let corps;
    if (onglet === "candidats") corps = await adminTableau();
    else if (onglet === "guildes") corps = await adminGuildes();
    else if (onglet === "medias") corps = await adminMedias();
    else if (onglet === "emails") corps = await adminEmails();
    else if (onglet === "guide") corps = await adminGuide();
    else if (onglet === "invitations") corps = await adminInvitations();
    else if (onglet === "joueurs") corps = await adminJoueurs(e);
    else if (onglet === "calendrier") corps = adminCalendrier(e);
    else corps = adminParis(e);
    if (jeton !== S.jetonRoute) return;
    rendre(html + corps);
    if (onglet === "candidats") { S.correctionStatuts = null; trierTableau(); filtrerTableau(); }
    majControlesTableau();
  }

  // Tri de la liste des paris par colonne : un clic sur un en-tête trie, un second clic inverse.
  const TRIS_PARIS = {
    titre: (p) => norm(p.titre),
    phase: (p) => Object.keys(PHASES).indexOf(p.phase),
    etat: (p) => ["brouillon", "a_venir", "ouvert", "clos", "resolu"].indexOf(p.etat),
    cloture: (p) => dms(p.cloture),
    joueurs: (p) => p.nbParieurs,
    resultat: (p) => norm(resultatCourt(p)),
  };
  function adminParis(e) {
    const tri = S.triParis || { col: "cloture", sens: 1 };
    const cleTri = TRIS_PARIS[tri.col] || TRIS_PARIS.cloture;
    const liste = e.paris.slice().sort((a, b) => {
      const x = cleTri(a), y = cleTri(b);
      return (x < y ? -1 : x > y ? 1 : 0) * tri.sens || dms(a.cloture) - dms(b.cloture);
    });
    const enTete = (col, libelle) => '<th aria-sort="' + (tri.col === col ? (tri.sens > 0 ? "ascending" : "descending") : "none") + '">' +
      '<button type="button" class="tri" data-action="tri-paris" data-col="' + col + '">' + libelle + '<span aria-hidden="true">' + (tri.col === col ? (tri.sens > 0 ? " ▲" : " ▼") : " ↕") + "</span></button></th>";
    const aResoudre = liste.filter((p) => p.etat === "clos" && !resultatDuTableau(p));
    const attendentTableau = liste.filter((p) => p.etat === "clos" && resultatDuTableau(p));
    let html = '<div class="ligne entre" style="margin-bottom:1rem"><p class="discret" style="margin:0">Les brouillons ne sont visibles que par toi. Un pari publié apparaît aux joueurs à sa date d’ouverture.</p>' +
      '<a class="bouton" href="#/admin/pari/nouveau">Nouveau pari</a></div>';
    if (aResoudre.length) html += '<div class="message message-info">' + pluriel(aResoudre.length, "pari clos attend", "paris clos attendent") + " son résultat, à saisir à la main : " + aResoudre.map((p) => esc(p.titre)).join(", ") + ".</div>";
    if (attendentTableau.length) html += '<div class="message">' + pluriel(attendentTableau.length, "pari clos attend", "paris clos attendent") + " le <a href=\"#/admin/candidats\">tableau des candidats</a> : " + attendentTableau.map((p) => esc(p.titre) + " (" + esc(resultatCourt(p)) + ")").join(", ") + ".</div>";
    html += '<p class="petit discret">Colonne Résultat : « Tableau » = le résultat vient du tableau des candidats, il ne se saisit pas ici ; « À la main » = il se saisit dans la page Résultat du pari.</p>';
    html += '<div class="defile"><table class="admin-table"><thead><tr>' + enTete("titre", "Pari") + enTete("phase", "Étape") + enTete("etat", "État") + enTete("cloture", "Clôture") + enTete("joueurs", "Joueurs") + enTete("resultat", "Résultat") + '<th></th></tr></thead><tbody>' +
      liste.map((p) =>
        '<tr><td><a href="#/admin/pari/' + esc(p.id) + '"><strong>' + esc(p.titre) + "</strong></a><br><small class=\"discret\">" + esc(TYPES[p.type]) + (Number(p.coef) !== 1 ? ", " + coefTxt(p.coef) : "") + "</small></td>" +
        "<td>" + esc(PHASES[p.phase]) + "</td><td>" + puceEtat(p) + "</td><td class=\"date\">" + court(dms(p.cloture)) + "</td><td>" + p.nbParieurs + "</td>" +
        '<td class="petit">' + esc(resultatCourt(p)) + "</td>" +
        '<td class="actions"><a class="bouton bouton-petit bouton-clair" href="#/admin/pari/' + esc(p.id) + '">Modifier</a> ' +
        (p.etat === "ouvert" ? '<button type="button" class="bouton bouton-petit bouton-clair" data-action="clore-pari" data-pari="' + esc(p.id) + '">Clore</button> ' : "") +
        (p.etat === "clos" || p.etat === "resolu" ? '<a class="bouton bouton-petit' + (p.etat === "clos" && !resultatDuTableau(p) ? " bouton-rouge" : " bouton-clair") + '" href="#/admin/resultat/' + esc(p.id) + '">' + (resultatDuTableau(p) ? "Voir le résultat" : "Résultat") + "</a>" : "") + "</td></tr>"
      ).join("") + "</tbody></table></div>";
    const rd = e.reglesDuels || { gain: 20, perte: 0 };
    html += '<div class="carte" style="margin-top:2rem"><h3 style="margin-top:0">Duels</h3>' +
      '<p class="petit discret">Une fois le pari résolu, le joueur qui a le plus de points sur ce pari gagne le duel. À égalité, rien ne bouge. Ces réglages s’appliquent à tous les duels, y compris ceux déjà joués : le classement est recalculé tout de suite. Avec une perte, un joueur peut reculer au classement après un duel perdu.</p>' +
      '<div class="reglages-duels">' +
      '<label class="champ"><span>Gain du gagnant</span><input type="number" min="0" max="300" step="1" value="' + esc(rd.gain) + '" data-regle-duel="gain"></label>' +
      '<label class="champ"><span>Perte du perdant</span><input type="number" min="0" max="300" step="1" value="' + esc(rd.perte) + '" data-regle-duel="perte"></label>' +
      '<button type="button" class="bouton" data-action="regles-duels">Enregistrer</button></div>' +
      '<p class="petit discret" style="margin:.5rem 0 0">En points, de 0 à 300. Une perte de 0 : le perdant ne perd rien.</p></div>';
    html += '<div class="carte carte-danger" style="margin-top:2rem"><h3 style="margin-top:0">Remise à zéro des tests</h3>' +
      '<p class="petit">Efface tous les paris des joueurs, tous les duels, tous les points et tous les résultats. Les paris repassent en attente de résultat ; leurs cotes redeviennent modifiables. Les trois cases d’avancement du tableau des candidats sont décochées, sinon les paris reliés seraient aussitôt résolus de nouveau. ' +
      "Sont gardés : les paris eux-mêmes, les candidats et les chiffres du tableau, les joueurs, les guildes et les invitations. À faire avant d’ouvrir le jeu pour de vrai. Pour un seul pari : sa page Modifier, « Effacer les paris des joueurs ».</p>" +
      '<button type="button" class="bouton bouton-rouge" data-action="remise-a-zero">Tout remettre à zéro…</button></div>';
    return html;
  }

  function vueEditionPari(id) {
    const e = S.etat;
    S.calendrier = null;
    S.cibleDates = null;
    if (!S.edition || S.edition.cle !== id) {
      const p = e.paris.find((x) => x.id === id);
      if (p) {
        S.edition = { cle: id, id: p.id, titre: p.titre, description: p.description, type: p.type, phase: p.phase, ouverture: p.ouverture, cloture: p.cloture, coef: p.coef, options: copie(p.options), config: copie(p.config), statut: p.statut, nbParieurs: p.nbParieurs,
          publieAvant: p.statut === "publie" || p.statut === "resolu", prevenir: true };
      } else {
        // Nouveau pari : l'étape en cours, et ses dates.
        const phase = etapeEnCours();
        const dates = datesEtape(phase) || { ouverture: new Date(maintenant()).toISOString(), cloture: new Date(maintenant() + 86400000).toISOString() };
        S.edition = { cle: id, id: "", titre: "", description: "", type: "choix", phase: phase, ouverture: dates.ouverture, cloture: dates.cloture, coef: 1, options: [], config: {}, statut: "brouillon", nbParieurs: 0, publieAvant: false, prevenir: true };
      }
    }
    const ed = S.edition;
    const cfg = ed.config || {};
    const choixSelect = (champ, valeurs, actuel) => '<select data-ed="' + champ + '" data-cle="ed-' + champ + '">' + Object.keys(valeurs).map((k) => '<option value="' + k + '"' + (k === actuel ? " selected" : "") + ">" + esc(valeurs[k]) + "</option>").join("") + "</select>";
    let html = '<a class="retour" href="#/admin/paris">' + ICONES.retour + "Tous les paris</a><h1>" + (ed.id ? "Modifier le pari" : "Nouveau pari") + "</h1>";
    if (ed.nbParieurs) html += '<div class="message message-info">' + pluriel(ed.nbParieurs, "joueur a", "joueurs ont") + " déjà parié : le type et le lien avec le tableau ne peuvent plus changer, et une réponse choisie par un joueur ne peut plus être retirée. " +
      "Tu peux encore corriger le coefficient, le barème et les probabilités : une confirmation est demandée, car les joueurs ont parié sur les gains affichés. Si le pari a son résultat, les points de tous sont recalculés.</div>";
    const lien = cfg.lien || "";
    html += '<fieldset><legend>Le pari</legend>' +
      '<label class="champ"><span>Relié au tableau des candidats</span>' +
      (ed.nbParieurs ? '<input type="text" value="' + esc(lien ? LIENS[lien][0] : "Non relié") + '" disabled>' :
        '<select data-ed="lien" data-cle="ed-lien"><option value="">Non relié : réponses et cotes saisies à la main</option>' +
        Object.keys(LIENS).map((k) => '<option value="' + k + '"' + (k === lien ? " selected" : "") + ">" + esc(LIENS[k][0]) + " (" + esc(TYPES[LIENS[k][1]]) + ")</option>").join("") + "</select>") +
      "<small>" + (lien ? "Les réponses, les cotes et le résultat viennent du tableau des candidats." : "Un pari relié se remplit tout seul depuis le tableau des candidats.") + "</small></label>" +
      '<label class="champ"><span>Titre</span><input type="text" maxlength="150" value="' + esc(ed.titre) + '" data-ed="titre" data-cle="ed-titre"></label>' +
      '<label class="champ"><span>Description</span><textarea maxlength="2000" data-ed="description" data-cle="ed-description">' + esc(ed.description) + "</textarea><small>Ce que les joueurs doivent savoir pour parier : la question précise, la source du résultat.</small></label>" +
      '<div class="grille-2"><label class="champ"><span>Type</span>' + (ed.nbParieurs || lien ? '<input type="text" value="' + esc(TYPES[ed.type]) + '" disabled>' : choixSelect("type", TYPES, ed.type)) +
        (ed.type === "oui_non" ? "<small>Une liste de noms : pour chacun, le joueur répond oui ou non. Pour une seule question oui/non, choisis plutôt « Un seul choix » avec deux réponses, « Oui » et « Non », et leurs probabilités.</small>" : "") + "</label>" +
      '<div class="champ"><span>Étape</span>' + choixSelect("phase", PHASES, ed.phase).replace("<select ", '<select aria-label="Étape" ') + aideEtape(ed) + "</div>" +
      champDate("ouverture", "Ouverture", ed.ouverture, "") +
      champDate("cloture", aLEvenement(ed) ? "Clôture au plus tard" : "Clôture", ed.cloture, aLEvenement(ed)
        ? "Pari à l’événement : les joueurs voient « à l’événement, au plus tard le … ». Cette date reste la date limite ; le pari se clôt avant, à l’événement" +
          (lien === "entartage" || !lien ? " : bouton Clore de la liste, ou Clôture anticipée à la date de l’événement" : " (date saisie dans le tableau) ou avec le bouton Clore") + "."
        : "Pour un scrutin : 20:00 le jour du vote.") +
      (lien ? "" : '<div class="champ"><span>Mode de clôture</span><div class="radios" style="min-height:2.75rem">' +
        '<label><input type="radio" name="a_evenement" value="" data-edcfg="a_evenement"' + (aLEvenement(ed) ? "" : " checked") + "> À la date de clôture</label>" +
        '<label><input type="radio" name="a_evenement" value="1" data-edcfg="a_evenement"' + (aLEvenement(ed) ? " checked" : "") + "> À l’événement</label>" +
        "</div><small>À l’événement : pour un pari qui se clôt quand l’événement arrive (publication d’un sondage, par exemple). La date de clôture devient une date limite.</small></div>") +
      '<label class="champ"><span>Coefficient</span><input type="number" step="0.1" min="0.1" max="10" value="' + esc(ed.coef) + '" data-ed="coef" data-cle="ed-coef"><small>1 = normal, 2 = compte double, 0,2 = cinq fois moins.</small></label>' +
      '<div class="champ"><span>Statut</span><div class="radios" style="min-height:2.75rem">' +
      (ed.statut === "resolu" ? "<span>Résultat saisi</span>" :
        '<label><input type="radio" name="statut" value="brouillon" data-ed="statut"' + (ed.statut === "brouillon" ? " checked" : "") + "> Brouillon</label>" +
        '<label><input type="radio" name="statut" value="publie" data-ed="statut"' + (ed.statut === "publie" ? " checked" : "") + "> Publié</label>") +
      "</div></div></div>" + caseAnnonce(ed) + "</fieldset>" + blocOuAdministre(lien);

    if (ed.type === "estimation") {
      html += '<fieldset><legend>Réglages de l’estimation</legend><div class="grille-2">' +
        '<label class="champ"><span>Unité affichée</span><input type="text" maxlength="20" value="' + esc(cfg.unite || "") + '" data-edcfg="unite"></label>' +
        '<label class="champ"><span>Points retirés par unité d’écart</span><input type="number" step="0.5" min="0.5" value="' + esc(cfg.pente || 10) + '" data-edcfg="pente"></label>' +
        '<label class="champ"><span>Décimales acceptées</span><input type="number" min="0" max="2" value="' + esc(cfg.decimales || 0) + '" data-edcfg="decimales"></label><span></span>' +
        '<label class="champ"><span>Minimum</span><input type="number" value="' + esc(cfg.min !== undefined ? cfg.min : "") + '" data-edcfg="min"></label>' +
        '<label class="champ"><span>Maximum</span><input type="number" value="' + esc(cfg.max !== undefined ? cfg.max : "") + '" data-edcfg="max"></label>' +
        "</div></fieldset>";
    } else {
      if (ed.type === "scores") {
        html += '<fieldset><legend>Réglages des scores</legend><div class="grille-2">' +
          '<label class="champ"><span>Points retirés par point d’écart</span><input type="number" step="0.5" min="0.5" value="' + esc(cfg.pente || 10) + '" data-edcfg="pente"><small>Chaque candidat est noté sur 100. On retire ce nombre de points par point de % d’écart avec son vrai score, sans descendre sous 0. Le joueur gagne la moyenne des notes.</small></label>' +
          "</div></fieldset>";
      }
      const champCfg = (k, titre, aide, pas) => '<label class="champ"><span>' + titre + '</span><input type="number" step="' + (pas || 1) + '" min="0" value="' + esc(cfg[k] === undefined ? "" : cfg[k]) + '" data-edcfg="' + k + '">' + (aide ? "<small>" + aide + "</small>" : "") + "</label>";
      if (ed.type === "nombres") {
        html += '<fieldset><legend>Réglages des nombres</legend><div class="grille-2">' +
          champCfg("bonus_pile", "Bonus d’un nombre tout pile", "Ajouté pour chaque nombre exact, en plus de la moyenne (100 points au plus).") +
          (cfg.lien === "parrainages_nb"
            ? '<label class="champ"><span>Cote 500 sig. minimale, en %</span><input type="number" step="1" min="0" max="99" placeholder="10" value="' + esc(cfg.cote_min === undefined ? "" : cfg.cote_min) + '" data-edcfg="cote_min">' +
              "<small>Seuls les candidats dont la cote « 500 sig. » du tableau atteint ce seuil sont dans le pari. 10 % si le champ est vide, 0 pour tous les candidats en lice. " +
              "Pourquoi : un candidat sans soutien finit à 0 parrainage ou presque. Le garder permettrait de répondre 0 pour lui et de gagner presque à coup sûr, 100 points plus le bonus du tout pile, puisque chaque joueur choisit ses candidats et gagne la moyenne. " +
              "Tant que personne n’a parié, la liste suit le seuil à chaque enregistrement ; ensuite, un candidat qui passe le seuil est ajouté, aucun n’est retiré.</small></label>"
            : "") + "</div></fieldset>";
      }
      if (ed.type === "ralliements") {
        html += '<fieldset><legend>Barème des ralliements</legend><div class="grille-2">' +
          champCfg("pts_reste", "« Ne se retire pas » juste", "Faible : c’est l’issue la plus probable.") +
          (cfg.lien === "ralliements"
            ? '<p class="discret petit" style="grid-column:1/-1">Retrait ou ralliement juste : les points de la cote du candidat, la même que pour le prochain désistement (40 points pour un absent des sondages, 200 à 15 %, 300 à partir de 20 %). Les deux champs ci-dessous ne servent qu’à un ancien pari sans cotes.</p>'
            : "") +
          champCfg("pts_retrait", "« Se retire sans se rallier » juste") +
          champCfg("pts_ralliement", "« Se retire et se rallie » juste") +
          champCfg("bonus_rallie", "Bonus du bon rallié", "En plus, si le joueur a trouvé à qui il se rallie.") + "</div></fieldset>";
      }
      if (ed.type === "top") {
        html += '<fieldset><legend>Barème du top</legend><div class="grille-2">' +
          champCfg("places", "Nombre de places") +
          champCfg("pts_place", "Nom à la bonne place") +
          champCfg("pts_present", "Nom dans le top mais mal placé") +
          champCfg("pts_pct", "Score exact", "Bonus facultatif, par nom.") +
          champCfg("pente_pct", "Points retirés par point d’écart sur le score", "", "0.5") + "</div></fieldset>";
      }
      if (ed.type === "classement") {
        html += '<fieldset><legend>Réglages du classement</legend><div class="grille-2">' +
          '<label class="champ"><span>Nombre de places</span><input type="number" min="1" max="5" value="' + esc(cfg.places || 3) + '" data-edcfg="places"></label>' +
          '<label class="champ"><span>Sens</span><select data-edcfg="sens"><option value="haut"' + (cfg.sens !== "bas" ? " selected" : "") + '>Les premiers (podium)</option><option value="bas"' + (cfg.sens === "bas" ? " selected" : "") + ">Les derniers (flop)</option></select></label></div></fieldset>";
      }
      html += lien && LIENS[lien] ? optionsReliees(ed) : editeurOptions(ed, e);
    }
    // Clôture anticipée : un pari publié et ouvert peut être clos maintenant ou à une date passée.
    const pariEnregistre = ed.id ? e.paris.find((x) => x.id === ed.id) : null;
    if (pariEnregistre && pariEnregistre.etat === "ouvert") {
      if (!ed.cloture_anticipee) ed.cloture_anticipee = new Date(maintenant()).toISOString();
      html += '<fieldset><legend>Clôture anticipée</legend><p class="petit discret">Pour clore ce pari tout de suite, ou à une date passée : le jour d’un entartage, par exemple. Les réponses données après cette date ne comptent pas : chaque joueur retrouve celle qu’il avait avant. Les paris de tout le monde sont alors dévoilés.</p>' +
        '<div class="grille-2">' + champDate("cloture_anticipee", "Clore à", ed.cloture_anticipee, "Maintenant, ou une date passée.") +
        '<div class="champ"><span>&nbsp;</span><button type="button" class="bouton bouton-clair" data-action="clore-anticipee">Clore le pari</button></div></div></fieldset>';
    }
    if (pariEnregistre && (pariEnregistre.etat === "clos" || pariEnregistre.etat === "resolu")) {
      if (!ed.reouverture) {
        const d = new Date(maintenant() + 7 * 86400000);
        d.setHours(20, 0, 0, 0);
        ed.reouverture = d.toISOString();
      }
      html += '<fieldset><legend>Rouvrir le pari</legend><p class="petit discret">Pour un pari clos par erreur. Il redevient ouvert jusqu’à la nouvelle date de clôture. ' +
        "Son résultat et ses points sont retirés, et chaque joueur retrouve sa dernière réponse, même donnée après la clôture fautive. " +
        "Attention : pendant qu’il était clos, les paris de tout le monde étaient visibles.</p>" +
        '<div class="grille-2">' + champDate("reouverture", "Nouvelle clôture", ed.reouverture, "Une date dans le futur.") +
        '<div class="champ"><span>&nbsp;</span><button type="button" class="bouton bouton-clair" data-action="rouvrir-pari">Rouvrir le pari</button></div></div></fieldset>';
    }
    if (ed.id && ed.nbParieurs) {
      html += '<fieldset><legend>Paris des joueurs</legend><p class="petit discret">' + pluriel(ed.nbParieurs, "joueur a", "joueurs ont") + " parié sur ce pari. Pour repartir de zéro après des tests : leurs paris, leurs duels et leurs points sur ce pari sont effacés, le résultat aussi, et le pari repasse en brouillon. Le type, le barème et les cotes redeviennent modifiables. Le pari lui-même est gardé.</p>" +
        '<button type="button" class="bouton bouton-clair" data-action="effacer-pronos">Effacer les paris des joueurs</button></fieldset>';
    }
    html += '<div class="action-pari">' +
      (ed.id ? '<button type="button" class="bouton-lien" data-action="supprimer-pari">Supprimer ce pari</button>' : "<span></span>") +
      '<button type="button" class="bouton bouton-rouge" data-action="enregistrer-pari">Enregistrer</button></div>';
    rendre(html);
  }

  // Première publication : annonce du pari par email aux joueurs abonnés.
  function caseAnnonce(ed) {
    if (ed.publieAvant) return "";
    return '<label class="case" style="margin-top:.75rem"><input type="checkbox" data-ed-prevenir' + (ed.prevenir !== false ? " checked" : "") + "> Prévenir les joueurs par email</label>" +
      '<p class="petit discret" style="margin:.25rem 0 0">Seulement si tu choisis « Publié ». L’email part 10 minutes après la publication, aux joueurs abonnés aux annonces : les paris publiés entre-temps sont dans le même email.</p>';
  }

  // Sous le choix de l'étape : ses dates, et un bouton pour les reprendre dans le pari.
  function aideEtape(ed) {
    const e = etapesJeu().find((x) => x.phase === ed.phase);
    if (!e) return "";
    const parr = e.phase === "parrainages" ? " Ses paris ferment le " + jour(dms(calendrierServeur().dates.cloture_parrainages)) + ", avant le décret : les parrainages sont publiés dès le début de la collecte." : "";
    return "<small>Étape du " + jour(e.debut) + " au " + jour(e.fin) + "." + parr + (ed.id ? "" : " Changer d’étape remplit l’ouverture et la clôture.") +
      ' <button type="button" class="bouton-lien" data-action="dates-etape">Prendre les dates de l’étape</button></small>';
  }

  // ---------- Dates au format français : jj/mm/aaaa et hh:mm sur 24 heures ----------
  // Le champ natif « datetime-local » suit la langue du navigateur (mois/jour/année et AM/PM en anglais) :
  // on le remplace par deux champs texte et un petit calendrier.

  const MOIS_ANNEE = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
  function z2(n) { return String(n).padStart(2, "0"); }

  // Les champs de date écrivent dans l'éditeur de pari, ou dans le formulaire du calendrier (onglet Calendrier de l'admin).
  function cibleDates() { return S.cibleDates || S.edition; }

  function lireDateFr(jourTxt, heureTxt) {
    const j = String(jourTxt || "").trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
    const ht = String(heureTxt || "").trim();
    const h = ht.match(/^(\d{1,2})\s*(?:[:hH.]\s*(\d{2})?)?$/) || ht.match(/^(\d{2})(\d{2})$/);
    if (!j || !h) return 0;
    const jour = Number(j[1]);
    const mois = Number(j[2]);
    const annee = j[3].length === 2 ? 2000 + Number(j[3]) : Number(j[3]);
    const heure = Number(h[1]);
    const minute = h[2] ? Number(h[2]) : 0;
    if (heure > 23 || minute > 59) return 0;
    const d = new Date(annee, mois - 1, jour, heure, minute);
    if (d.getFullYear() !== annee || d.getMonth() !== mois - 1 || d.getDate() !== jour) return 0;
    return d.getTime();
  }

  function champDate(k, titre, iso, aide) {
    const ms = dms(iso);
    const d = ms ? new Date(ms) : null;
    const jour = d ? z2(d.getDate()) + "/" + z2(d.getMonth() + 1) + "/" + d.getFullYear() : "";
    const heure = d ? z2(d.getHours()) + ":" + z2(d.getMinutes()) : "";
    const cible = cibleDates();
    const invalide = cible && cible.datesInvalides && cible.datesInvalides[k];
    return '<div class="champ"><span>' + esc(titre) + '</span><div class="champ-date' + (invalide ? " invalide" : "") + '" data-champ-date="' + k + '">' +
      '<input type="text" inputmode="numeric" autocomplete="off" placeholder="jj/mm/aaaa" maxlength="10" value="' + jour + '" data-date="jour" data-champ="' + k + '" data-cle="ed-' + k + '-jour" aria-label="' + esc(titre) + ', date au format jour/mois/année">' +
      '<button type="button" class="bouton-calendrier" data-action="ouvrir-calendrier" data-champ="' + k + '" aria-label="Choisir la date dans le calendrier" aria-expanded="false">' + ICONES.calendrier + "</button>" +
      '<input type="text" inputmode="numeric" autocomplete="off" placeholder="hh:mm" maxlength="5" value="' + heure + '" data-date="heure" data-champ="' + k + '" data-cle="ed-' + k + '-heure" aria-label="' + esc(titre) + ', heure sur 24 heures">' +
      '<div class="calendrier" hidden></div></div>' +
      '<small class="date-erreur"' + (invalide ? "" : " hidden") + ">Date ou heure non valide. Exemple : 18/04/2027 et 20:00.</small>" +
      (aide ? "<small>" + esc(aide) + "</small>" : "") + "</div>";
  }

  // final : à la sortie du champ. On ne signale une erreur qu'à ce moment, pas pendant la frappe.
  function saisieDate(el, final) {
    const ed = cibleDates();
    if (!ed) return;
    const k = el.dataset.champ;
    const cont = el.closest("[data-champ-date]");
    const champJour = cont.querySelector('[data-date="jour"]');
    const champHeure = cont.querySelector('[data-date="heure"]');
    const ms = lireDateFr(champJour.value, champHeure.value);
    ed.datesInvalides = ed.datesInvalides || {};
    if (ms) {
      ed[k] = new Date(ms).toISOString();
      ed.datesInvalides[k] = false;
      if (final) {
        const d = new Date(ms);
        champJour.value = z2(d.getDate()) + "/" + z2(d.getMonth() + 1) + "/" + d.getFullYear();
        champHeure.value = z2(d.getHours()) + ":" + z2(d.getMinutes());
      }
    } else {
      ed.datesInvalides[k] = true;
    }
    if (final || ms) {
      cont.classList.toggle("invalide", !ms);
      const msg = cont.parentNode.querySelector(".date-erreur");
      if (msg) msg.hidden = !!ms;
    }
  }

  function dessinerCalendrier() {
    const c = S.calendrier;
    app.querySelectorAll(".calendrier").forEach((x) => { x.hidden = true; x.innerHTML = ""; });
    app.querySelectorAll(".bouton-calendrier").forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (!c) return;
    const cont = app.querySelector('[data-champ-date="' + c.champ + '"]');
    if (!cont) { S.calendrier = null; return; }
    const cible = cibleDates();
    const ms = dms(cible && cible[c.champ]);
    const choisi = ms ? new Date(ms) : null;
    const auj = new Date(maintenant());
    const premier = new Date(c.annee, c.mois, 1);
    const decalage = (premier.getDay() + 6) % 7;
    const nbJours = new Date(c.annee, c.mois + 1, 0).getDate();
    const memeJour = (d, a, m, j) => d && d.getFullYear() === a && d.getMonth() === m && d.getDate() === j;
    let grille = ["lu", "ma", "me", "je", "ve", "sa", "di"].map((x) => '<span class="cal-jsem">' + x + "</span>").join("");
    for (let i = 0; i < decalage; i++) grille += "<span></span>";
    for (let j = 1; j <= nbJours; j++) {
      const classes = (memeJour(choisi, c.annee, c.mois, j) ? " choisi" : "") + (memeJour(auj, c.annee, c.mois, j) ? " aujourdhui" : "");
      grille += '<button type="button" class="cal-jour' + classes + '" data-action="cal-jour" data-jour="' + z2(j) + "/" + z2(c.mois + 1) + "/" + c.annee + '"' +
        (memeJour(choisi, c.annee, c.mois, j) ? ' aria-current="date"' : "") + ">" + j + "</button>";
    }
    const cal = cont.querySelector(".calendrier");
    cal.innerHTML = '<div class="cal-entete"><button type="button" class="cal-nav" data-action="cal-mois" data-delta="-1" aria-label="Mois précédent">‹</button>' +
      "<strong>" + esc(MOIS_ANNEE.format(premier)) + '</strong><button type="button" class="cal-nav" data-action="cal-mois" data-delta="1" aria-label="Mois suivant">›</button></div>' +
      '<div class="cal-grille">' + grille + "</div>" +
      '<div class="cal-pied"><button type="button" class="bouton-lien" data-action="cal-jour" data-jour="' + z2(auj.getDate()) + "/" + z2(auj.getMonth() + 1) + "/" + auj.getFullYear() + '">Aujourd’hui</button>' +
      '<button type="button" class="bouton-lien" data-action="cal-mois" data-delta="-12">Année précédente</button><button type="button" class="bouton-lien" data-action="cal-mois" data-delta="12">Année suivante</button></div>';
    cal.hidden = false;
    cont.querySelector(".bouton-calendrier").setAttribute("aria-expanded", "true");
  }

  function fermerCalendrier() {
    S.calendrier = null;
    dessinerCalendrier();
  }

  // ---------- Paris reliés au tableau des candidats ----------

  function configParDefaut(type, lien) {
    let c = {};
    if (type === "estimation") c = { unite: "%", pente: 10, decimales: 1, min: 0, max: 100 };
    if (type === "classement") c = { places: 3, sens: lien === "flop_t1" ? "bas" : "haut" };
    if (type === "scores") c = { unite: "%", pente: 10 };
    if (type === "nombres") c = { bonus_pile: 200 };
    if (type === "ralliements") c = { pts_reste: 2, pts_retrait: 40, pts_ralliement: 40, bonus_rallie: 60 };
    if (type === "top") c = { places: 5, pts_place: 30, pts_present: 10, pts_pct: 20, pente_pct: 10 };
    if (lienManuel(lien)) c = { pct_ajout: 5 };
    if (lienFixe(lien)) c = { points_fixes: 100 };
    if (lien === "nb_officiels") c = { unite: "candidats", pente: 20, decimales: 0, min: 0, max: 60 };
    if (lien === "blanc_t1" || lien === "blanc_t2") c.pente = 20;
    if (lien === "blanc_t1" || lien === "blanc_t2") c.max = 30;
    if (lien === "score_vainqueur_t2") c.min = 50;
    if (lien) c.lien = lien;
    return c;
  }

  function optionsReliees(ed) {
    const lien = ed.config.lien;
    if (lienManuel(lien)) return optionsRelieesManuelles(ed);
    if (lienFixe(lien)) return optionsRelieesFixes(ed);
    const inverse = lienInverse(lien);
    const avecPct = ed.type === "choix" || ed.type === "oui_non" || ed.type === "classement" || inverse;
    let html = "<fieldset><legend>Réponses possibles (" + ed.options.length + ")</legend>" +
      '<p class="discret petit">Elles viennent du <a href="#/admin/candidats">tableau des candidats</a>' + (avecPct ? ", avec leurs cotes" : "") +
      (inverse
        ? (lien === "ralliements"
            ? ". Les candidats en lice à l’ouverture du pari. La cote est la probabilité de se retirer, la même que pour le prochain désistement : un retrait ou un ralliement juste rapporte les points de cette cote. "
            : ". Les candidats en lice à l’ouverture du pari, et « Personne avant la clôture » à 20 %. Le pari se clôt tout seul quand tu saisis une date de retrait pour l’un d’eux dans le tableau. ") +
          "Cotes à l’inverse des sondages du 1er tour : 25 % pour un absent des sondages, divisé par 5 tous les 15 points d’intention (5 % à 15 %, 2,9 % à 20 %). Elles ne dépendent pas du nombre de candidats et ne font pas 100 % au total. " +
          "Elles suivent le tableau à chaque enregistrement, même après les premiers paris, jusqu’à la clôture. Un pari plus ancien, déjà résolu sans cotes, garde son barème.</p>"
        : ". Elles sont remises à jour à chaque enregistrement du tableau ou de ce pari, tant que personne n’a parié." +
          (ed.type === "oui_non" || ed.type === "vote" ? " Ensuite, seuls les nouveaux noms sont ajoutés, jusqu’à la clôture." : " Ensuite, elles sont figées.") + "</p>");
    if (!ed.options.length) {
      html += '<p class="discret">' + (lien === "elu" || lien === "scores_t2" || lien === "vote_t2"
        ? "Les deux finalistes apparaîtront dès que les scores du 1er tour seront saisis dans le tableau."
        : "Les réponses apparaîtront à l’enregistrement.") + "</p>";
    } else {
      html += '<div class="defile"><table class="admin-table"><thead><tr><th>Réponse</th>' + (avecPct ? '<th class="num">Cote</th><th>Gain</th>' : "") + "</tr></thead><tbody>" +
        ed.options.map((o) => "<tr><td>" + esc(o.label) + "</td>" +
          (avecPct ? '<td class="num">' + (o.pct === null || o.pct === undefined ? '<span class="discret">à compléter</span>' : pctTxt(o.pct)) + '</td><td><span class="gain-apercu">' + apercuGain(ed, o.pct) + "</span></td>" : "") + "</tr>").join("") +
        "</tbody></table></div>";
    }
    return html + "</fieldset>";
  }

  // Réponses venues du tableau, cotes saisies dans le pari : prochain désistement, prochaine candidature,
  // entartage (liens « manuel »).
  function optionsRelieesManuelles(ed) {
    const lien = ed.config.lien;
    const fige = ed.nbParieurs > 0;
    const explications = {
    };
    let html = "<fieldset><legend>Réponses possibles (" + ed.options.length + ")</legend>" +
      '<p class="discret petit">' + esc(explications[lien] || "") + " La liste se remet à jour à chaque enregistrement. Les cotes se saisissent ici : probabilité de 1 à 99 %, environ 100 % au total." +
      (fige ? " Des joueurs ont parié : une correction des cotes demande une confirmation." : "") + "</p>";
    if (!ed.options.length) {
      html += '<p class="discret">Les réponses apparaîtront à l’enregistrement.</p>';
    } else {
      const total = Math.round(ed.options.reduce((t, o) => t + (Number(String(o.pct).replace(",", ".")) || 0), 0) * 10) / 10;
      html += '<p class="petit">Total des cotes : <strong id="total-cotes">' + pctTxt(total) + "</strong></p>" +
        '<div class="defile"><table class="admin-table"><thead><tr><th>Réponse</th><th>Probabilité</th><th>Gain</th></tr></thead><tbody>' +
        ed.options.map((o, i) => "<tr><td>" + esc(o.label) + '</td><td class="pct"><input type="number" min="1" max="99" step="0.5" value="' + esc(o.pct === null || o.pct === undefined ? "" : o.pct) + '" data-edopt="pct" data-i="' + i + '" data-cle="opt-p-' + i + '" aria-label="Probabilité de ' + esc(o.label) + '"></td>' +
          '<td><span class="gain-apercu" id="apercu-' + i + '">' + apercuGain(ed, o.pct) + "</span></td></tr>").join("") +
        "</tbody></table></div>";
    }
    if (lien === "candidature" || lien === "entartage") {
      html += '<label class="champ" style="max-width:20rem;margin-top:1rem"><span>Cote d’un nom ajouté en cours de pari</span><input type="number" min="1" max="99" step="0.5" value="' + esc(ed.config.pct_ajout === undefined ? 5 : ed.config.pct_ajout) + '" data-edcfg="pct_ajout"><small>Un nom ajouté après le premier pari reçoit cette cote.</small></label>';
    }
    return html + "</fieldset>";
  }

  // Réponses venues du tableau, sans cotes : prochain désistement, prochaine candidature, entartage.
  function optionsRelieesFixes(ed) {
    const lien = ed.config.lien;
    const fige = ed.nbParieurs > 0;
    const explications = {
      desistement: "Les candidats en lice à l’ouverture du pari, et « Personne avant la clôture ». Le pari se clôt tout seul quand tu saisis une date de retrait pour l’un d’eux dans le tableau.",
      candidature: "Les pressentis du tableau, et « Personne avant la clôture ». Un pressenti ajouté pendant que le pari est ouvert entre dans la liste. Chaque joueur peut aussi écrire un nom absent de la liste. Le pari se clôt tout seul dès qu’un candidat du tableau, pressenti ou non, reçoit une date de déclaration.",
      entartage: "Tous les noms du tableau, même retirés ou pressentis. Un nom ajouté pendant que le pari est ouvert entre dans la liste. Tu clos le pari à la date de l’entartage et tu saisis le résultat.",
    };
    let html = "<fieldset><legend>Points et réponses possibles</legend>" +
      '<p class="discret petit">Pas de cote : aucun sondage ne porte sur ces événements. Chaque bonne réponse rapporte le même nombre de points.</p>' +
      '<label class="champ" style="max-width:20rem"><span>Points d’une bonne réponse</span><input type="number" min="1" max="300" step="1" value="' + esc(ed.config.points_fixes === undefined ? 100 : ed.config.points_fixes) + '" data-edcfg="points_fixes">' +
      (fige ? "<small>Des joueurs ont parié : une correction demande une confirmation.</small>" : "") + "</label>" +
      (lien === "candidature"
        ? '<label class="champ" style="max-width:20rem"><span>Points d’un nom ajouté par le joueur</span><input type="number" min="1" max="600" step="1" value="' +
          esc(ed.config.points_libre === undefined ? 2 * (ed.config.points_fixes === undefined ? 100 : Number(ed.config.points_fixes)) : ed.config.points_libre) + '" data-edcfg="points_libre">' +
          "<small>Le joueur peut écrire un nom absent de la liste ; s’il se présente le premier, cette réponse rapporte ces points. Par défaut : le double d’une bonne réponse.</small></label>"
        : "") +
      '<p class="discret petit">' + esc(explications[lien] || "") + " La liste se remet à jour à chaque enregistrement.</p>";
    html += ed.options.length
      ? '<p class="petit">' + pluriel(ed.options.length, "réponse possible", "réponses possibles") + " : " + ed.options.map((o) => esc(o.label)).join(", ") + ".</p>"
      : '<p class="discret">Les réponses apparaîtront à l’enregistrement.</p>';
    return html + "</fieldset>";
  }

  // ---------- Où est administré quoi ----------
  // Pour chaque pari relié : d'où viennent ses réponses, ses cotes et son résultat. Un seul endroit par donnée.
  const COL = {
    statut: "colonne « Statut »", declare: "colonne « Déclaré le »", retire: "colonne « Retiré le »", rallie: "colonne « Rallié à »",
    nbParr: "colonne Parrainages « Nombre »", coteParr: "colonne Parrainages « Cote 500 sig. % »",
    sondT1: "colonne 1er tour « Sondage % »", resT1: "colonne 1er tour « Résultat % »",
    sondT2: "colonne 2nd tour « Sondage % »", resT2: "colonne 2nd tour « Résultat % »",
    caseListe: "case « La liste officielle est publiée »", caseT1: "case « Les résultats du 1er tour sont définitifs »", caseT2: "case « Les résultats du 2nd tour sont définitifs »",
  };
  const ICI = "la page Modifier de ce pari (onglet Paris)";
  // Doit rester égal à ETAPE_DES_LIENS dans pb_hooks/jeu_lib.js.
  const ETAPE_DES_LIENS = {
    parrainages: "liste_officielle", nb_officiels: "liste_officielle", parrainages_nb: "liste_officielle",
    podium_t1: "resultats_t1", flop_t1: "resultats_t1", boulet_t1: "resultats_t1", en_tete_t1: "resultats_t1", scores_t1: "resultats_t1",
    abstention_t1: "resultats_t1", participation_t1: "resultats_t1", blanc_t1: "resultats_t1", vote_t1: "resultats_t1",
    elu: "resultats_t2", score_vainqueur_t2: "resultats_t2", scores_t2: "resultats_t2", abstention_t2: "resultats_t2", blanc_t2: "resultats_t2", vote_t2: "resultats_t2",
  };
  // Pour chaque pari relié : d'où viennent ses réponses et ses cotes, et comment son résultat est calculé.
  // Tout ce qui est écrit « tableau » se règle dans l'onglet Candidats.
  function ouAdministre(lien) {
    const quand = (c) => " Calculé seulement quand la " + c + " est cochée dans le tableau, et une fois le pari clos.";
    const QL = quand(COL.caseListe), Q1 = quand(COL.caseT1), Q2 = quand(COL.caseT2);
    const bareme = "Pas de cote : le barème se règle dans " + ICI + ".";
    const fixes = "Pas de cote : les points fixes se règlent dans " + ICI + ".";
    const nombre = "Chaque joueur donne un nombre.";
    const candT1 = "Les candidats du tableau au statut « Officiel ». Tant qu’il n’y en a aucun : les « Déclaré ».";
    const finalistes = "Les deux candidats qui ont les meilleurs résultats du 1er tour (" + COL.resT1 + " du tableau).";
    const enLice = "Les candidats du tableau encore en lice à l’ouverture du pari : déclarés ou officiels, et pas retirés.";
    const enLiceAjouts = "Les candidats du tableau en lice à l’ouverture du pari (déclarés ou officiels, pas retirés), plus ceux qui se déclarent tant que le pari est ouvert. Un candidat retiré ne compte pas.";
    const cotesT1 = "Calculées par le jeu depuis la " + COL.sondT1 + " du tableau.";
    const parmi = " Seuls comptent les candidats qui sont des réponses du pari.";
    const map = {
      parrainages: {
        reponses: "Les candidats du tableau au statut « Déclaré », « Officiel » ou « Non retenu ».",
        cotes: "La " + COL.coteParr + " du tableau, une cote par candidat.",
        resultat: "Oui pour chaque candidat au statut « Officiel », non pour tous les autres. Le tableau n’accepte le statut « Officiel » qu’avec 500 parrainages ou plus dans la " + COL.nbParr + ". Une fois la liste cochée, il ne reste plus de « Déclaré » : chacun est passé en « Officiel », « Non retenu » ou « Retiré »." + QL,
      },
      nb_officiels: { reponses: nombre, cotes: bareme, resultat: "Le nombre de candidats au statut « Officiel » dans le tableau." + QL },
      parrainages_nb: { reponses: enLiceAjouts + " Seulement ceux dont la " + COL.coteParr + " atteint le seuil réglé dans " + ICI + ", 10 % par défaut.", cotes: bareme, resultat: "Pour chaque candidat, la " + COL.nbParr + " du tableau ; vide = 0." + QL },
      en_tete_t1: { reponses: candT1, cotes: cotesT1, resultat: "Le candidat qui a le plus haut chiffre dans la " + COL.resT1 + "." + parmi + Q1 },
      podium_t1: { reponses: candT1, cotes: cotesT1, resultat: "Les trois plus hauts chiffres de la " + COL.resT1 + ", dans l’ordre." + parmi + Q1 },
      flop_t1: { reponses: candT1, cotes: cotesT1, resultat: "Les trois plus bas chiffres de la " + COL.resT1 + ", du plus bas au moins bas." + parmi + Q1 },
      boulet_t1: { reponses: candT1, cotes: cotesT1, resultat: "Le candidat qui a le plus bas chiffre dans la " + COL.resT1 + "." + parmi + Q1 },
      scores_t1: { reponses: candT1, cotes: bareme, resultat: "Le chiffre de chaque candidat dans la " + COL.resT1 + "." + Q1 },
      abstention_t1: { reponses: nombre, cotes: bareme, resultat: "Le chiffre « Abstention », colonne 1er tour, du tableau « Hors candidats »." + Q1 },
      participation_t1: { reponses: nombre, cotes: bareme, resultat: "100 moins le chiffre « Abstention », colonne 1er tour, du tableau « Hors candidats »." + Q1 },
      blanc_t1: { reponses: nombre, cotes: bareme, resultat: "Le chiffre « Vote blanc », colonne 1er tour, du tableau « Hors candidats »." + Q1 },
      vote_t1: { reponses: "Tous les candidats du tableau, plus Vote blanc et Abstention.", cotes: "Pas de cote : ce pari ne rapporte pas de points.", resultat: "Affichage seulement : la " + COL.resT1 + ", le vote blanc et l’abstention du 1er tour." + Q1 },
      elu: { reponses: finalistes, cotes: "Calculées par le jeu depuis la " + COL.sondT2 + " du tableau.", resultat: "Le finaliste qui a le plus haut chiffre dans la " + COL.resT2 + "." + Q2 },
      score_vainqueur_t2: { reponses: nombre, cotes: bareme, resultat: "Le plus haut chiffre de la " + COL.resT2 + " entre les deux finalistes." + Q2 },
      scores_t2: { reponses: finalistes, cotes: bareme, resultat: "Le chiffre de chaque finaliste dans la " + COL.resT2 + "." + Q2 },
      abstention_t2: { reponses: nombre, cotes: bareme, resultat: "Le chiffre « Abstention », colonne 2nd tour, du tableau « Hors candidats »." + Q2 },
      blanc_t2: { reponses: nombre, cotes: bareme, resultat: "Le chiffre « Vote blanc », colonne 2nd tour, du tableau « Hors candidats »." + Q2 },
      vote_t2: { reponses: "Les deux finalistes, puis tous les autres candidats du tableau, plus Vote blanc et Abstention.", cotes: "Pas de cote : ce pari ne rapporte pas de points.", resultat: "Affichage seulement : la " + COL.resT2 + ", le vote blanc et l’abstention du 2nd tour." + Q2 },
      desistement: { reponses: enLice + " Plus « Personne ».", cotes: "Calculées par le jeu à l’inverse de la " + COL.sondT1 + " du tableau : 25 % pour un absent des sondages, divisé par 5 tous les 15 points d’intention ; « Personne » : 20 %. Elles suivent le tableau jusqu’à la clôture, même après les premiers paris.", resultat: "Le premier candidat qui reçoit une date dans la " + COL.retire + " du tableau, entre l’ouverture et la clôture du pari. Le pari se clôt tout seul à ce moment. Sans retrait à la clôture : « Personne »." },
      candidature: { reponses: "Les candidats du tableau au statut « Pressenti », plus « Personne ». Chaque joueur peut aussi écrire un nom absent de la liste.", cotes: fixes + " Un nom écrit par le joueur rapporte les points d’un nom ajouté, réglés au même endroit.", resultat: "Le premier candidat du tableau, pressenti ou non, qui reçoit une date de déclaration (" + COL.declare + ") entre l’ouverture et la clôture du pari. Le pari se clôt tout seul à ce moment. Un nom écrit par un joueur gagne s’il correspond à ce candidat (accents et majuscules ignorés) ou si tu le valides dans la page Résultat. Sans déclaration à la clôture : « Personne »." },
      ralliements: { reponses: enLice, cotes: "Retrait ou ralliement juste : les points de la cote du candidat, calculée comme pour le prochain désistement à l’inverse de la " + COL.sondT1 + " du tableau ; elles suivent le tableau jusqu’à la clôture. « Reste » et bonus du bon rallié : barème du pari (page Modifier).", resultat: "À la clôture du pari, pour chaque candidat : « reste » s’il n’a pas de date dans la " + COL.retire + " avant la clôture ; sinon « se rallie » à la personne indiquée dans la " + COL.rallie + ", ou « se retire » si elle est vide." },
      entartage: { reponses: "Tous les candidats du tableau. Les joueurs peuvent en ajouter.", cotes: fixes, resultat: "Saisi à la main dans la page Résultat de ce pari." },
    };
    return map[lien] || { reponses: "Saisies dans " + ICI + ".", cotes: "Saisies dans " + ICI + ".", resultat: "Saisi à la main dans la page Résultat de ce pari." };
  }
  // Un pari dont le résultat vient du tableau (tous les reliés sauf l'entartage).
  function resultatDuTableau(p) {
    const lien = (p.config || {}).lien;
    return !!lien && !!LIENS[lien] && lien !== "entartage";
  }
  function blocOuAdministre(lien) {
    const o = ouAdministre(lien);
    return '<div class="ou-admin"><h3>Où se règle ce pari</h3><dl>' +
      "<dt>D’où viennent les réponses</dt><dd>" + esc(o.reponses) + "</dd>" +
      "<dt>D’où viennent les cotes</dt><dd>" + esc(o.cotes) + "</dd>" +
      "<dt>Comment est calculé le résultat</dt><dd>" + esc(o.resultat) + "</dd></dl>" +
      (lien && LIENS[lien] ? '<p class="petit"><a href="#/admin/candidats">Ouvrir le tableau des candidats</a></p>' : "") + "</div>";
  }
  function resultatCourt(p) {
    const lien = (p.config || {}).lien;
    if (!resultatDuTableau(p)) return "À la main";
    const etapes = { liste_officielle: "case liste officielle", resultats_t1: "case 1er tour", resultats_t2: "case 2nd tour" };
    const e = ETAPE_DES_LIENS[lien] || "";
    if (etapes[e]) return "Tableau · " + etapes[e];
    if (lien === "desistement") return "Tableau · retraits";
    if (lien === "candidature") return "Tableau · déclarations";
    if (lien === "ralliements") return "Tableau · ralliements";
    return "Tableau";
  }

  // Le résultat d'un pari, lisible, sans formulaire.
  function resumeResultat(p, r) {
    if (!r) return "";
    const nom = (id) => esc(libelle(p, id));
    const liste = (ids) => "<ol>" + ids.map((id) => "<li>" + nom(id) + "</li>").join("") + "</ol>";
    const tableau = (obj, suffixe) => '<div class="defile"><table class="admin-table"><tbody>' +
      p.options.filter((o) => obj[o.id] !== undefined).map((o) => "<tr><td>" + esc(o.label) + '</td><td class="num">' + esc(String(obj[o.id]).replace(".", ",")) + (suffixe || "") + "</td></tr>").join("") + "</tbody></table></div>";
    if (p.type === "choix") return "<p><strong>" + nom(r.option) + "</strong>" + (r.ex_aequo && r.ex_aequo.length ? ", ex æquo avec " + r.ex_aequo.map(nom).join(", ") : "") + "</p>";
    if (p.type === "oui_non") return "<p>Oui pour " + ((r.oui || []).length ? (r.oui || []).map(nom).join(", ") : "personne") + ". Non pour tous les autres.</p>";
    if (p.type === "classement") return liste(r.ordre || []);
    if (p.type === "top") return liste(r.ordre || []) + tableau(r.valeurs || {}, " %");
    if (p.type === "estimation") return "<p><strong>" + esc(String(r.valeur).replace(".", ",")) + " " + esc(p.config.unite || "") + "</strong></p>";
    if (p.type === "scores") return tableau(r.valeurs || {}, " %");
    if (p.type === "nombres") return tableau(r.valeurs || {}, "");
    if (p.type === "vote") return tableau(r.pourcentages || {}, " %");
    if (p.type === "ralliements") {
      return '<div class="defile"><table class="admin-table"><tbody>' + p.options.map((o) => {
        const i = (r.issues || {})[o.id] || "reste";
        return "<tr><td>" + esc(o.label) + "</td><td>" + esc(ISSUES[i] || i) + (i === "ralliement" && (r.rallies || {})[o.id] ? " : " + esc(nomCandidat((r.rallies || {})[o.id])) : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    }
    return "";
  }
  function nomCandidat(id) {
    const c = ((S.etat && S.etat.candidats) || []).find((x) => x.id === id);
    return c ? c.nom : id;
  }

  // ---------- Contrôles du tableau des candidats ----------
  // Chaque ligne est vérifiée pendant la saisie. Deux niveaux : « erreur » (l'enregistrement sera refusé)
  // et « alerte » (à vérifier, l'enregistrement passe).
  function controlesLigne(tr, cases) {
    const v = (k) => { const el = tr.querySelector('[data-tab="' + k + '"]'); return el ? String(el.value).trim() : ""; };
    const nb = (k) => { const x = v(k); return x === "" ? null : Number(x.replace(",", ".")); };
    const statut = v("statut");
    const out = [];
    const erreur = (t) => out.push({ niveau: "erreur", texte: t });
    const alerte = (t) => out.push({ niveau: "alerte", texte: t });
    const parr = nb("parrainages");
    if (!v("nom")) return out;
    if (statut === "declare" && !v("date_declaration")) alerte("« Déclaré » sans date de déclaration.");
    if (statut === "officiel" && !v("date_declaration")) alerte("« Officiel » sans date de déclaration.");
    if (statut === "pressenti" && v("date_declaration")) alerte("Pressenti avec une date de déclaration : il passera en « Déclaré » à l’enregistrement.");
    if (statut !== "retire" && v("date_retrait")) alerte("Une date de retrait mais le statut « " + (STATUTS_CANDIDAT[statut] || statut) + " » : il passera en « Retiré » à l’enregistrement.");
    if (statut === "retire" && !v("date_retrait")) alerte("« Retiré » sans date de retrait.");
    if (v("rallie_a") && !v("date_retrait")) alerte("Rallié à un candidat sans date de retrait : le ralliement ne sera pas enregistré.");
    if (statut === "officiel") {
      if (parr === null) (cases.liste_officielle ? erreur : alerte)("« Officiel » sans nombre de parrainages.");
      else if (parr < 500) (cases.liste_officielle ? erreur : alerte)("« Officiel » avec " + parr + " parrainages : il en faut au moins 500.");
    }
    if ((statut === "non_retenu" || statut === "retire") && parr !== null && parr >= 500) alerte(parr + " parrainages mais pas « Officiel » : à vérifier (500 signatures de 30 départements, pas plus de 10 % par département).");
    if (cases.liste_officielle && statut === "declare") erreur("Encore « Déclaré » alors que la liste officielle est publiée : passe-le en « Officiel », « Non retenu » ou « Retiré ».");
    if (cases.resultats_t1 && statut === "officiel" && nb("score_t1") === null) erreur("Pas de résultat au 1er tour.");
    if (statut !== "officiel" && nb("score_t1") !== null && cases.liste_officielle) alerte("Un résultat au 1er tour mais pas « Officiel » : il ne compte pas.");
    return out;
  }
  function casesCochees() {
    const c = {};
    app.querySelectorAll("[data-etape]").forEach((x) => { c[x.dataset.etape] = x.checked; });
    return c;
  }
  // Messages de confirmation des cases d'avancement, à l'enregistrement du tableau.
  async function confirmerCases(nouveau) {
    const avant = (S.tableau && S.tableau.scrutin) || {};
    const t = S.tableau || { paris: [], liens: {} };
    const paris = (k) => t.paris.filter((p) => (t.liens[p.lien] || {}).etape === k && p.statut !== "brouillon");
    const listeParis = (k) => {
      const l = paris(k);
      return l.length ? l.map((p) => "  - " + p.titre + (dms(p.cloture) <= maintenant() ? " (clos : résolu tout de suite)" : " (résolu à sa clôture, le " + jour(dms(p.cloture)) + ")")).join("\n") : "  (aucun pari publié)";
    };
    const textes = {
      liste_officielle: {
        nom: "La liste officielle est publiée",
        verifs: ["chaque candidat de la liste du Conseil constitutionnel est passé en « Officiel », et tous les autres en « Non retenu » ou « Retiré » : plus aucun « Déclaré »",
          "le nombre de parrainages est saisi pour tous les candidats, au moins 500 pour chaque « Officiel »",
          "les dates de retrait sont saisies pour les candidats retirés"],
      },
      resultats_t1: {
        nom: "Les résultats du 1er tour sont définitifs",
        verifs: ["le résultat du 1er tour est saisi pour chaque candidat « Officiel », pour un total de 100 %", "le vote blanc et l’abstention du 1er tour sont saisis"],
      },
      resultats_t2: {
        nom: "Les résultats du 2nd tour sont définitifs",
        verifs: ["le résultat du 2nd tour est saisi pour les deux finalistes, pour un total de 100 %", "le vote blanc et l’abstention du 2nd tour sont saisis"],
      },
    };
    for (const k of ["liste_officielle", "resultats_t1", "resultats_t2"]) {
      const x = textes[k];
      if (nouveau[k] && !avant[k]) {
        const ok = await confirmer("Attention : tu coches « " + x.nom + " ».\n\nTous les paris liés à cette étape vont être résolus avec les données du tableau, et les points de chacun calculés :\n" +
          listeParis(k) + "\n\nAvant de valider, assure-toi que :\n" + x.verifs.map((v) => "  - " + v).join("\n") + "\n\nValider ?");
        if (!ok) return false;
      }
      if (!nouveau[k] && avant[k]) {
        const ok = await confirmer("Attention : tu décoches « " + x.nom + " ».\n\nLes paris résolus par cette case repasseront en attente de résultat, et les points qu’ils avaient rapportés seront retirés :\n" +
          listeParis(k) + "\n\nValider ?");
        if (!ok) return false;
      }
    }
    return true;
  }

  function majControlesTableau() {
    const zone = app.querySelector("#alertes-tableau");
    if (!zone) return;
    const cases = casesCochees();
    const toutes = [];
    app.querySelectorAll("[data-ligne-cand]").forEach((tr) => {
      if (tr.classList.contains("a-supprimer")) { tr.classList.remove("ligne-erreur", "ligne-alerte"); return; }
      const l = controlesLigne(tr, cases);
      const err = l.some((x) => x.niveau === "erreur");
      tr.classList.toggle("ligne-erreur", err);
      tr.classList.toggle("ligne-alerte", !err && l.length > 0);
      const cell = tr.querySelector(".controle");
      if (cell) {
        cell.innerHTML = l.length ? '<span class="pastille ' + (err ? "pastille-erreur" : "pastille-alerte") + '" title="' + esc(l.map((x) => x.texte).join(" ")) + '">' + (err ? "!" : "?") + "</span>" : "";
      }
      const nom = tr.querySelector('[data-tab="nom"]').value.trim() || "Nouveau candidat";
      l.forEach((x) => toutes.push({ niveau: x.niveau, texte: nom + " : " + x.texte }));
    });
    const erreurs = toutes.filter((x) => x.niveau === "erreur");
    const alertes = toutes.filter((x) => x.niveau === "alerte");
    // Correction automatique des statuts, proposée dès que la liste officielle est cochée et qu'un statut ne suit pas les parrainages.
    let aCorriger = 0;
    if (cases.liste_officielle) app.querySelectorAll("[data-ligne-cand]").forEach((tr) => { if (statutAttendu(tr)) aCorriger++; });
    const corr = S.correctionStatuts;
    const nbCorriges = app.querySelectorAll("tr.corrige-auto").length;
    const blocCorrection = (aCorriger
      ? '<div class="message message-info petit bloc-correction"><p style="margin:0 0 .5rem"><strong>' + pluriel(aCorriger, "statut ne correspond", "statuts ne correspondent") + " pas aux parrainages.</strong> La correction automatique passe en « Officiel » les candidats qui ont 500 parrainages ou plus, et en « Non retenu » tous les autres, sauf les « Retiré ». Elle ne touche pas aux scores. Rien n’est enregistré : tu vérifies les lignes surlignées, tu ajustes si besoin (un candidat qui s’est retiré, par exemple), puis tu enregistres.</p>" +
        '<button type="button" class="bouton bouton-petit" data-action="corriger-statuts">Corriger les statuts automatiquement</button></div>'
      : "") +
      (nbCorriges && corr
        ? '<div class="message petit bloc-correction"><strong>Statuts corrigés, pas encore enregistrés</strong> (lignes surlignées en vert) : ' +
          (corr.officiel.length ? pluriel(corr.officiel.length, "passe", "passent") + " en « Officiel » (" + esc(corr.officiel.join(", ")) + ")" : "") +
          (corr.officiel.length && corr.non_retenu.length ? " ; " : "") +
          (corr.non_retenu.length ? pluriel(corr.non_retenu.length, "passe", "passent") + " en « Non retenu » (" + esc(corr.non_retenu.join(", ")) + ")" : "") +
          ". Vérifie, ajuste si besoin, puis clique sur « Enregistrer le tableau ». Le filtre « Statut » et le tri des colonnes aident à relire.</div>"
        : "");
    // Pas de redessin si rien n'a changé : un clic sur un bouton de la zone suit souvent la sortie d'un champ.
    const html = blocCorrection + (!toutes.length ? '<p class="petit controle-ok">Aucune incohérence détectée.</p>' :
      (erreurs.length ? '<div class="message message-erreur petit"><strong>' + pluriel(erreurs.length, "erreur bloque", "erreurs bloquent") + " l’enregistrement :</strong><ul>" + erreurs.map((x) => "<li>" + esc(x.texte) + "</li>").join("") + "</ul></div>" : "") +
      (alertes.length ? '<details class="message message-info petit"><summary><strong>' + pluriel(alertes.length, "point à vérifier", "points à vérifier") + "</strong> (n’empêchent pas d’enregistrer)</summary><ul>" + alertes.map((x) => "<li>" + esc(x.texte) + "</li>").join("") + "</ul></details>" : ""));
    if (zone.dataset.html !== html) { zone.innerHTML = html; zone.dataset.html = html; }
  }

  // ---------- Tableau des candidats ----------

  function texteBilan(b) {
    if (!b) return "";
    const morceaux = [];
    if (b.majs) morceaux.push(pluriel(b.majs, "pari mis à jour", "paris mis à jour"));
    if (b.resolus) morceaux.push(pluriel(b.resolus, "pari résolu", "paris résolus"));
    if (b.corriges) morceaux.push(pluriel(b.corriges, "résultat corrigé", "résultats corrigés"));
    if (b.annules) morceaux.push(pluriel(b.annules, "pari repassé en attente de résultat", "paris repassés en attente de résultat"));
    return morceaux.length ? morceaux.join(", ") + "." : "Aucun pari à mettre à jour.";
  }

  function rangTxt(n) { return n === 1 ? "1er" : n + "e"; }

  // ---------- Tri des colonnes du tableau des candidats ----------
  // Le tri lit les valeurs en cours de saisie et réordonne les lignes sans rien enregistrer.
  // Les cases vides vont toujours en bas.
  function thTri(col, libelle, classe, titre) {
    const t = S.triCandidats || {};
    const actif = t.col === col;
    return '<th' + (classe ? ' class="' + classe + '"' : "") + (titre ? ' title="' + esc(titre) + '"' : "") + ' aria-sort="' + (actif ? (t.sens > 0 ? "ascending" : "descending") : "none") + '">' +
      '<button type="button" class="tri" data-action="tri-candidats" data-col="' + col + '">' + libelle + '<span aria-hidden="true">' + (actif ? (t.sens > 0 ? " ▲" : " ▼") : " ↕") + "</span></button></th>";
  }
  const ORDRE_STATUTS = { officiel: 0, declare: 1, pressenti: 2, non_retenu: 3, retire: 4 };
  function valeurTri(tr, col) {
    const el = tr.querySelector('[data-tab="' + col + '"]');
    if (!el) return null;
    const v = String(el.value).trim();
    if (v === "") return null;
    if (col === "statut") return ORDRE_STATUTS[v];
    if (el.tagName === "SELECT") return norm(el.options[el.selectedIndex].text);
    if (col === "date_declaration" || col === "date_retrait") {
      const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      return m ? m[3] + m[2] + m[1] : v;
    }
    if (el.type === "number") { const n = Number(v.replace(",", ".")); return isFinite(n) ? n : null; }
    return norm(v);
  }
  function trierTableau() {
    const t = S.triCandidats;
    const tbody = app.querySelector(".tableau-candidats tbody");
    if (!t || !tbody) return;
    const lignes = Array.from(tbody.querySelectorAll("tr[data-ligne-cand]"));
    lignes.map((tr, i) => ({ tr: tr, v: valeurTri(tr, t.col), i: i }))
      .sort((a, b) => {
        if (a.v === null && b.v === null) return a.i - b.i;
        if (a.v === null) return 1;
        if (b.v === null) return -1;
        return (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * t.sens || a.i - b.i;
      })
      .forEach((x) => tbody.appendChild(x.tr));
    app.querySelectorAll(".tableau-candidats th[aria-sort]").forEach((th) => {
      const b = th.querySelector("[data-col]");
      const actif = b && b.dataset.col === t.col;
      th.setAttribute("aria-sort", actif ? (t.sens > 0 ? "ascending" : "descending") : "none");
      const fl = b && b.querySelector("span");
      if (fl) fl.textContent = actif ? (t.sens > 0 ? " ▲" : " ▼") : " ↕";
    });
  }

  // ---------- Correction automatique des statuts ----------
  // Une fois la liste officielle publiée : 500 parrainages ou plus → « Officiel », sinon → « Non retenu ».
  // Tous les candidats sauf les « Retiré ». Les scores ne sont jamais modifiés. Rien n'est enregistré :
  // les lignes changées sont surlignées, à vérifier avant « Enregistrer le tableau ».
  const LIBELLES_STATUTS = { declare: "Déclaré", pressenti: "Pressenti", officiel: "Officiel", non_retenu: "Non retenu", retire: "Retiré" };
  function statutAttendu(tr) {
    if (tr.classList.contains("a-supprimer")) return null;
    const sel = tr.querySelector('[data-tab="statut"]');
    const nomEl = tr.querySelector('[data-tab="nom"]');
    if (!sel || !nomEl || !nomEl.value.trim() || sel.value === "retire") return null;
    const p = tr.querySelector('[data-tab="parrainages"]');
    const n = p && p.value !== "" ? Number(p.value) : null;
    const cible = n !== null && n >= 500 ? "officiel" : "non_retenu";
    return cible === sel.value ? null : cible;
  }
  function corrigerStatuts() {
    const bilan = { officiel: [], non_retenu: [] };
    app.querySelectorAll("[data-ligne-cand]").forEach((tr) => {
      const cible = statutAttendu(tr);
      if (!cible) return;
      const sel = tr.querySelector('[data-tab="statut"]');
      if (!tr.dataset.statutAvant) tr.dataset.statutAvant = sel.value;
      sel.value = cible;
      tr.className = tr.className.replace(/\bstatut-\w+/, "statut-" + cible);
      tr.classList.add("corrige-auto");
      bilan[cible].push(tr.querySelector('[data-tab="nom"]').value.trim());
    });
    S.correctionStatuts = bilan;
    return bilan;
  }

  function ligneCandidat(c, nouveau) {
    const val = (v) => (v === null || v === undefined ? "" : v);
    const num = (k, min, max, titre) => '<td class="pct"><input type="number" inputmode="decimal" step="0.1" min="' + min + '" max="' + max + '" value="' + esc(val(c[k])) + '" data-tab="' + k + '" data-input="tab-num" aria-label="' + esc(titre + (c.nom ? " de " + c.nom : "")) + '"></td>';
    const courts = { declare: "Déclaré", pressenti: "Pressenti", officiel: "Officiel", non_retenu: "Non retenu", retire: "Retiré" };
    const statut = '<select data-tab="statut" aria-label="Statut' + esc(c.nom ? " de " + c.nom : "") + '">' + Object.keys(courts).map((k) => '<option value="' + k + '"' + (k === c.statut ? " selected" : "") + ">" + courts[k] + "</option>").join("") + "</select>";
    const bord = '<select data-tab="bord" aria-label="Bord politique' + esc(c.nom ? " de " + c.nom : "") + '"><option value="">Non renseigné</option>' + Object.keys(BORDS).map((k) => '<option value="' + k + '"' + (k === c.bord ? " selected" : "") + ">" + BORDS[k] + "</option>").join("") + "</select>";
    const jourFr = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(8, 10) + "/" + v.slice(5, 7) + "/" + v.slice(0, 4) : "");
    const date = (k, titre) => '<td class="date-cand"><input type="text" inputmode="numeric" placeholder="jj/mm/aaaa" maxlength="10" value="' + esc(jourFr(c[k])) + '" data-tab="' + k + '" aria-label="' + esc(titre + (c.nom ? " de " + c.nom : "")) + '"></td>';
    const autres = ((S.tableau && S.tableau.candidats) || []).filter((x) => x.id !== c.id && x.statut !== "pressenti").sort((a, b) => a.nom.localeCompare(b.nom));
    const rallie = '<select data-tab="rallie_a" aria-label="Rallié à' + esc(c.nom ? ", pour " + c.nom : "") + '"><option value="">Personne</option>' +
      autres.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === c.rallie_a ? " selected" : "") + ">" + esc(x.nom) + "</option>").join("") + "</select>";
    return '<tr data-ligne-cand="' + esc(c.id || "") + '" data-nom-cand="' + esc(c.nom || "") + '" class="statut-' + esc(c.statut) + (nouveau ? " nouveau" : "") + '">' +
      '<td class="controle"></td>' +
      '<td class="nom"><input type="text" value="' + esc(c.nom || "") + '" data-tab="nom" maxlength="80" aria-label="Nom" placeholder="Nom du candidat"></td>' +
      '<td><input type="text" value="' + esc(c.parti || "") + '" data-tab="parti" maxlength="120" aria-label="Parti' + esc(c.nom ? " de " + c.nom : "") + '"></td>' +
      "<td>" + statut + "</td><td>" + bord + "</td>" +
      date("date_declaration", "Date de déclaration") + date("date_retrait", "Date de retrait") + "<td>" + rallie + "</td>" +
      '<td class="pct"><input type="number" inputmode="numeric" step="1" min="0" max="5000" value="' + esc(val(c.parrainages)) + '" data-tab="parrainages" aria-label="Parrainages' + esc(c.nom ? " de " + c.nom : "") + '"></td>' +
      num("cote_parrainages", 1, 99, "Cote des 500 signatures, en %") +
      num("intention_t1", 0, 100, "1er tour, sondage en %") + num("score_t1", 0, 100, "1er tour, résultat en %") +
      num("intention_t2", 0, 100, "2nd tour, sondage en %") + num("score_t2", 0, 100, "2nd tour, résultat en %") +
      '<td class="actions"><button type="button" class="bouton-lien" data-action="supprimer-candidat">Supprimer</button></td></tr>';
  }

  async function adminTableau() {
    const t = S.tableauFrais && S.tableau ? S.tableau : await api("/api/jeu/admin/tableau");
    S.tableau = t;
    S.tableauFrais = false;
    const sc = t.scrutin || {};
    const cotes = t.cotes || {};
    const parIdC = parId(t.candidats);
    const ordreStatut = { officiel: 0, declare: 1, pressenti: 2, non_retenu: 3, retire: 4 };
    const liste = t.candidats.slice().sort((a, b) =>
      (ordreStatut[a.statut] - ordreStatut[b.statut]) ||
      ((b.intention_t1 === null ? -1 : b.intention_t1) - (a.intention_t1 === null ? -1 : a.intention_t1)) ||
      a.nom.localeCompare(b.nom));
    const val = (v) => (v === null || v === undefined ? "" : v);
    const somme = (k) => Math.round(t.candidats.reduce((s, c) => s + (c[k] === null ? 0 : c[k]), 0) * 10) / 10;

    let html = '<div class="ou-admin"><h3>Ce qui s’administre ici</h3><p class="petit">Ce tableau est la source unique des candidats et des résultats des parrainages et des deux tours : statuts, dates, parrainages, sondages, résultats, vote blanc, abstention et les trois cases d’avancement. Les paris reliés y prennent leurs réponses, leurs cotes calculées et leur résultat ; leur page Résultat ne fait que l’afficher. ' +
      "Ailleurs : les dates, le coefficient et les barèmes d’un pari, ainsi que les points fixes, dans l’onglet Paris ; les résultats des paris non reliés (top d’un sondage, paris ponctuels) et de l’entartage, dans leur page Résultat. Les cotes d’un pari sont figées dès qu’un premier joueur a parié dessus, sauf celles de « Le prochain qui se désiste », qui suivent le tableau jusqu’à la clôture.</p></div>";

    // Étapes : chaque case liste les données qu'elle utilise et les paris qu'elle résout.
    const parisDe = (k) => t.paris.filter((p) => (t.liens[p.lien] || {}).etape === k);
    const etat = (p) => p.statut === "resolu" ? "résolu" : p.statut === "brouillon" ? "brouillon" : dms(p.cloture) <= maintenant() ? "clos" : "ouvert jusqu’au " + court(dms(p.cloture));
    const etape = (k, titre, donnees) => {
      const l = parisDe(k);
      return '<div class="etape-scrutin"><label><input type="checkbox" data-etape="' + k + '"' + (sc[k] ? " checked" : "") + "><strong>" + titre + "</strong></label>" +
        "<small><b>Données utilisées :</b> " + donnees + "</small>" +
        "<small><b>Paris résolus :</b> " + (l.length ? l.map((p) => '<a href="#/admin/resultat/' + esc(p.id) + '">' + esc(p.titre) + "</a> (" + esc(etat(p)) + ")").join(", ") : "aucun pari relié") + ".</small></div>";
    };
    html += '<fieldset><legend>Avancement du scrutin</legend>' +
      '<p class="petit discret">Ces trois cases sont le seul endroit où se déclenchent les résultats des parrainages et des deux tours. Une case cochée résout les paris concernés déjà clos ; les autres sont résolus à leur clôture. Décocher une case remet ces paris en attente de résultat et retire leurs points. Une confirmation est demandée à l’enregistrement.</p>' +
      etape("liste_officielle", "La liste officielle est publiée", "statuts (« Officiel », « Non retenu », « Retiré »), colonne « Parrainages : nombre », dates de retrait") +
      etape("resultats_t1", "Les résultats du 1er tour sont définitifs", "colonne « 1er tour : résultat % » des candidats officiels, vote blanc et abstention du 1er tour") +
      etape("resultats_t2", "Les résultats du 2nd tour sont définitifs", "colonne « 2nd tour : résultat % » des deux finalistes, vote blanc et abstention du 2nd tour") +
      "</fieldset>";

    // Candidats
    const finalistes = (cotes.finalistes || []).map((id) => (parIdC[id] || {}).nom).filter(Boolean);
    html += '<div class="ligne entre" style="margin:1.5rem 0 .75rem"><h2 style="margin:0">Candidats</h2>' +
      '<div class="ligne filtres-tableau"><input type="search" placeholder="Chercher un nom" aria-label="Chercher un candidat" data-input="tab-filtre" value="' + esc(S.filtreTableau || "") + '">' +
      '<select data-input="tab-statut" aria-label="Filtrer par statut"><option value="">Tous les statuts</option>' +
      [["officiel", "Officiel"], ["declare", "Déclaré"], ["pressenti", "Pressenti"], ["non_retenu", "Non retenu"], ["retire", "Retiré"]].map((o) => '<option value="' + o[0] + '"' + (S.filtreStatut === o[0] ? " selected" : "") + ">" + o[1] + "</option>").join("") + "</select>" +
      '<span id="compte-candidats" class="petit discret"></span>' +
      '<button type="button" class="bouton bouton-petit bouton-clair" data-action="supprimer-affiches" title="Marque pour suppression tous les candidats que le filtre affiche">Supprimer les candidats affichés</button>' +
      '<button type="button" class="bouton bouton-petit bouton-clair" data-action="ajouter-ligne">Ajouter un candidat</button></div></div>' +
      '<p class="petit discret">' + (finalistes.length === 2
        ? "Qualifiés pour le 2nd tour, d’après les scores du 1er tour : " + esc(finalistes[0]) + " et " + esc(finalistes[1]) + "."
        : "Les deux qualifiés pour le 2nd tour seront les deux meilleurs scores du 1er tour.") +
      " Le bord politique sert aux sons joués quand un joueur choisit ce candidat.</p>" +
      '<p class="petit discret">Dates au format jj/mm/aaaa. Une date de retrait passe le candidat en « Retiré » ; « Retiré » sans date prend la date du jour. Un pressenti passé en « Déclaré » sans date est déclaré du jour. ' +
      "Si un retrait ou une déclaration clôt un pari ouvert (prochain désistement, prochaine candidature), une confirmation t’est demandée avant d’enregistrer. Les parrainages servent aux paris des signatures, une fois la liste officielle cochée.</p>" +
      '<div id="erreurs-tableau"></div><div id="alertes-tableau"></div>' +
      '<p class="petit discret">Le tableau défile dans son cadre : l’en-tête et le nom du candidat restent visibles. Pour faire défiler de côté : la barre sous le tableau, Maj + molette, ou le pavé tactile.</p>' +
      '<div class="defile defile-tableau"><table class="admin-table tableau-candidats"><thead>' +
      '<tr class="groupes"><th class="controle"></th><th class="nom"></th><th colspan="6"></th><th colspan="2">Parrainages</th><th colspan="2">1er tour</th><th colspan="2">2nd tour</th><th></th></tr>' +
      '<tr><th class="controle" title="Contrôles"><span class="visuellement-cache">Contrôles</span></th>' +
      thTri("nom", "Candidat", "nom") + thTri("parti", "Parti") + thTri("statut", "Statut") + thTri("bord", "Bord") + thTri("date_declaration", "Déclaré le") + thTri("date_retrait", "Retiré le") + thTri("rallie_a", "Rallié à") +
      thTri("parrainages", "Nombre", "num", "Nombre de parrainages validés par le Conseil constitutionnel") + thTri("cote_parrainages", "Cote 500 sig. %", "num", "Cote du pari oui ou non des 500 signatures, de 1 à 99 %") +
      thTri("intention_t1", "Sondage % <small>(cotes)</small>", "num", "Moyenne des sondages : sert à calculer les cotes du 1er tour") + thTri("score_t1", "Résultat %", "num", "Résultat officiel, en % des exprimés") +
      thTri("intention_t2", "Sondage % <small>(cotes)</small>", "num", "Moyenne des sondages : sert à calculer la cote de l’élu") + thTri("score_t2", "Résultat %", "num", "Résultat officiel, en % des exprimés") + "<th></th>" +
      "</tr></thead><tbody>" + liste.map((c) => ligneCandidat(c, false)).join("") +
      '</tbody><tfoot><tr><th class="controle"></th><th class="nom">Total</th><th colspan="8"></th>' +
      ["intention_t1", "score_t1", "intention_t2", "score_t2"].map((k) => '<th class="num" data-total="' + k + '">' + pctTxt(somme(k)) + "</th>").join("") + "<th></th></tr></tfoot></table></div>";

    // Hors candidats
    const champScrutin = (tour, k, titre) => '<td class="pct"><input type="number" inputmode="decimal" step="0.01" min="0" max="100" value="' + esc(val((sc[tour] || {})[k])) + '" data-scrutin="' + tour + "." + k + '" aria-label="' + esc(titre) + '"></td>';
    html += '<div class="defile" style="margin-top:1rem"><table class="admin-table" style="max-width:34rem"><thead><tr><th>Hors candidats</th><th class="num">1er tour</th><th class="num">2nd tour</th></tr></thead><tbody>' +
      "<tr><td>Vote blanc, en % des votants</td>" + champScrutin("t1", "blanc", "Vote blanc au 1er tour") + champScrutin("t2", "blanc", "Vote blanc au 2nd tour") + "</tr>" +
      "<tr><td>Abstention, en % des inscrits</td>" + champScrutin("t1", "abstention", "Abstention au 1er tour") + champScrutin("t2", "abstention", "Abstention au 2nd tour") + "</tr>" +
      "</tbody></table></div>";

    html += '<div class="action-pari"><span class="petit discret">Cote 500 sig. : de 1 à 99 %. Sondages et résultats : en % des suffrages exprimés. Ajouts, suppressions et cases sont appliqués à l’enregistrement, après contrôle.</span>' +
      '<button type="button" class="bouton bouton-rouge" data-action="enregistrer-tableau">Enregistrer le tableau</button></div>';

    // Cotes calculées
    const ids = (cotes.candidatsT1 || []);
    const c1 = (m, id) => (m && m[id] !== undefined ? pctTxt(m[id]) : "");
    html += '<h2>Cotes calculées</h2><p class="petit discret">Pour les paris du 1er tour, le jeu simule 10 000 fois le scrutin à partir des intentions de vote, avec une marge d’erreur d’environ 4 points pour un candidat à 30 % et d’1 point pour un candidat à 4 %. ' +
      "Un candidat sans intention de vote compte pour 0,5 %. Une cote ne descend jamais sous 1 % ni ne dépasse 99 %. " +
      "Pour l’élu, la cote vient de l’écart entre les deux finalistes dans les intentions du 2nd tour. Les candidats du 1er tour sont ceux de la liste officielle, ou à défaut les déclarés. Ce tableau se met à jour à l’enregistrement.</p>" +
      (ids.length ? '<div class="defile"><table class="admin-table"><thead><tr><th>Candidat</th><th class="num">En tête</th><th class="num">Qualifié</th><th class="num">Podium</th><th class="num">Flop 3</th><th class="num">Dernier</th><th class="num">Élu</th></tr></thead><tbody>' +
        ids.slice().sort((a, b) => ((parIdC[b] || {}).intention_t1 || 0) - ((parIdC[a] || {}).intention_t1 || 0)).map((id) =>
          "<tr><td>" + esc((parIdC[id] || {}).nom || "") + '</td><td class="num">' + c1(cotes.premier, id) + '</td><td class="num">' + c1(cotes.qualifie, id) + '</td><td class="num">' + c1(cotes.podium, id) +
          '</td><td class="num">' + c1(cotes.flop, id) + '</td><td class="num">' + c1(cotes.dernier, id) + '</td><td class="num">' + c1(cotes.elu, id) + "</td></tr>").join("") +
        "</tbody></table></div>" : '<p class="discret">Aucun candidat déclaré ou officiel.</p>');

    // Paris reliés
    html += "<h2>Paris reliés au tableau</h2>" + (t.paris.length
      ? '<div class="defile"><table class="admin-table"><thead><tr><th>Pari</th><th>Relié à</th><th>Statut</th><th class="num">Réponses</th><th class="num">Joueurs</th></tr></thead><tbody>' +
        t.paris.map((p) => '<tr><td><a href="#/admin/pari/' + esc(p.id) + '">' + esc(p.titre) + "</a></td><td>" + esc((t.liens[p.lien] || {}).nom || p.lien) + "</td><td>" +
          esc({ brouillon: "Brouillon", publie: "Publié", resolu: "Résolu" }[p.statut] || p.statut) + '</td><td class="num">' + (p.nbOptions || "") + '</td><td class="num">' + p.nbPronos + (p.nbPronos ? ' <small class="discret">cotes figées</small>' : "") + "</td></tr>").join("") +
        "</tbody></table></div>"
      : '<p class="discret">Aucun pari relié. Dans un pari, choisis « Relié au tableau des candidats ».</p>');

    // Imports : en bas, car ils ne servent qu'à l'occasion.
    const so = sc.sondage;
    html += '<div class="carte carte-import" style="margin-top:1.5rem"><h3 style="margin-top:0">Imports</h3>' +
      '<p class="petit discret">Source : <a href="https://github.com/2027etmoi/2027etmoi" target="_blank" rel="noopener">2027 et moi</a>, données ouvertes (Licence ouverte) qui reprennent les notices de la Commission des sondages et des déclarations de candidature sourcées. Il n’existe pas de liste officielle avant celle du Conseil constitutionnel, attendue mi-mars 2027. Pense à enregistrer le tableau avant un import : un import recharge le tableau.</p>' +

      '<h4>1. Candidats</h4><p class="petit">Ajoute les candidats déclarés et pressentis absents du tableau, avec leur parti, leur bord et leur date de déclaration. Renseigne aussi les dates de déclaration manquantes. Passe en « Retiré » ceux qui ont renoncé. Ne touche pas aux candidats « Officiel » ou « Non retenu », ni aux candidats absents de la source.</p>' +
      '<p class="petit">Un candidat supprimé du tableau n’est plus rajouté par l’import.' + ((t.ignores || []).length
        ? " Candidats concernés : " + t.ignores.map(esc).join(", ") + '. <button type="button" class="bouton-lien" data-action="vider-ignores">Vider cette liste</button>'
        : " Aucun pour l’instant.") + "</p>" +
      (S.rapportCandidats ? rapportCandidats(S.rapportCandidats) : "") +
      '<button type="button" class="bouton bouton-clair" data-action="importer-candidats">Importer les candidats</button>' +

      '<h4>2. Intentions de vote</h4><p class="petit">Moyenne des sondages du 1er tour des dernières semaines : pour chaque candidat, la moyenne des hypothèses de chaque sondage, puis la moyenne des sondages. Renseigne aussi le bord des candidats qui n’en ont pas.</p>' +
      (so ? '<p class="petit discret">Dernier import le ' + esc(jour(dms(so.importe_le))) + " : " + pluriel(so.nb || 0, "sondage") + (so.du ? " réalisés du " + esc(jour(dms(so.du))) + " au " + esc(jour(dms(so.au))) : "") + ", données mises à jour le " + esc(jour(dms(so.mise_a_jour))) + ".</p>" : "") +
      (S.rapportImport ? rapportImport(S.rapportImport) : "") +
      '<button type="button" class="bouton bouton-clair" data-action="importer-sondages">Importer les intentions de vote</button>' +
      '<p class="petit discret">Les sondages du 2nd tour testent des duels hypothétiques : les intentions du 2nd tour se saisissent à la main, une fois les finalistes connus.</p>' +

      '<h4>3. Cotes des 500 signatures</h4><p class="petit">Il n’existe pas de pronostic publié des parrainages : la cote est estimée par une règle tirée des présidentielles 2017 et 2022, appliquée aux candidats déclarés et pressentis. À faire après l’import des intentions de vote, puis à ajuster à la main.</p>' +
      '<ul class="petit"><li>Intention de vote de 5 % ou plus : 95 %. De 2 à 5 % : 80 %. De 1 à 2 % : 60 %. Moins de 1 % : 40 %. Absent des sondages : 10 %.</li>' +
      "<li>Qualifié à sa dernière présidentielle : au moins 85 %.</li>" +
      "<li>Non qualifié à sa dernière présidentielle : au plus 50 % s’il avait réuni 200 parrainages ou plus, au plus 20 % sinon.</li></ul>" +
      (S.rapportCotes ? rapportCotes(S.rapportCotes) : "") +
      '<button type="button" class="bouton bouton-clair" data-action="cotes-parrainages">Calculer les cotes des 500 signatures</button>' +
      '<p class="petit discret" style="margin-bottom:0">Les cotes du pari des 500 signatures sont figées dès le premier pari d’un joueur : à régler avant de le publier. Pendant la collecte, le Conseil constitutionnel publie les parrainages validés deux fois par semaine ; ils servent à suivre la course, pas à changer les cotes.</p></div>';
    S.rapportCandidats = null;
    S.rapportCotes = null;
    S.rapportImport = null;
    return html;
  }

  // Filtre du tableau des candidats : par nom et par statut. Le statut lu est celui choisi dans la ligne.
  function filtrerTableau() {
    const q = norm(String(S.filtreTableau || "").trim());
    const st = S.filtreStatut || "";
    let n = 0;
    app.querySelectorAll("[data-ligne-cand]").forEach((tr) => {
      const sel = tr.querySelector('[data-tab="statut"]');
      const nomEl = tr.querySelector('[data-tab="nom"]');
      const nom = nomEl ? nomEl.value : tr.dataset.nomCand || "";
      const cache = (!!q && norm(nom).indexOf(q) < 0) || (!!st && (!sel || sel.value !== st));
      tr.classList.toggle("cache", cache);
      if (!cache) n++;
    });
    const compte = app.querySelector("#compte-candidats");
    if (compte) compte.textContent = (q || st ? pluriel(n, "candidat affiché", "candidats affichés") : pluriel(n, "candidat", "candidats"));
  }

  function rapportCandidats(r) {
    const lignes = [];
    lignes.push(r.ajoutes.length ? pluriel(r.ajoutes.length, "candidat ajouté", "candidats ajoutés") + " : " + r.ajoutes.join(", ") + "." : "Aucun candidat à ajouter.");
    if (r.retires.length) lignes.push("Passés en « Retiré » : " + r.retires.join(", ") + ".");
    if (r.statuts.length) lignes.push("Statut mis à jour : " + r.statuts.join(", ") + ".");
    if (r.absents.length) lignes.push("Déclarés ou pressentis dans le tableau mais absents de la source, non modifiés : " + r.absents.join(", ") + ".");
    if (r.nonRajoutes && r.nonRajoutes.length) lignes.push("Supprimés du tableau, donc pas rajoutés : " + r.nonRajoutes.join(", ") + ".");
    if (r.dates) lignes.push(pluriel(r.dates, "date de déclaration renseignée", "dates de déclaration renseignées") + " d’après la source.");
    if (r.mise_a_jour) lignes.push("Source mise à jour le " + jour(dms(r.mise_a_jour)) + ".");
    return '<div class="message message-info petit">' + lignes.map(esc).join("<br>") + "</div>";
  }

  function rapportCotes(r) {
    return '<div class="message message-info petit">' + (r.sansHistorique ? "Historique des candidatures indisponible : cotes calculées sur les seuls sondages.<br>" : "") +
      r.lignes.map((l) => "<strong>" + esc(l.nom) + "</strong> : " + l.cote + " % <span class=\"discret\">(" + esc(l.raison) + ")</span>").join("<br>") + "</div>";
  }

  function rapportImport(r) {
    const lignes = [];
    lignes.push(pluriel(r.trouves.length, "candidat mis à jour", "candidats mis à jour") + ".");
    if (r.horsTableau.length) lignes.push("Dans les sondages mais pas dans le tableau, donc ignorés : " + r.horsTableau.join(", ") + ".");
    if (r.sansSondage.length) lignes.push("Déclarés ou officiels mais absents des sondages, intention inchangée : " + r.sansSondage.join(", ") + ".");
    if (r.bordsAjoutes) lignes.push(pluriel(r.bordsAjoutes, "bord politique renseigné", "bords politiques renseignés") + ".");
    return '<div class="message message-info petit">' + lignes.map(esc).join("<br>") + "</div>";
  }

  function lireTableau() {
    const lignes = Array.prototype.slice.call(app.querySelectorAll("[data-ligne-cand]"));
    const supprimes = lignes.filter((tr) => tr.classList.contains("a-supprimer") && tr.dataset.ligneCand).map((tr) => tr.dataset.ligneCand);
    const candidats = lignes.filter((tr) => !tr.classList.contains("a-supprimer") && (tr.dataset.ligneCand || tr.querySelector('[data-tab="nom"]').value.trim())).map((tr) => {
      const v = (k) => tr.querySelector('[data-tab="' + k + '"]').value;
      return {
        id: tr.dataset.ligneCand, nom: v("nom"), parti: v("parti"), statut: v("statut"), bord: v("bord"),
        date_declaration: v("date_declaration"), date_retrait: v("date_retrait"), rallie_a: v("rallie_a"), parrainages: v("parrainages"),
        cote_parrainages: v("cote_parrainages"), intention_t1: v("intention_t1"), intention_t2: v("intention_t2"), score_t1: v("score_t1"), score_t2: v("score_t2"),
      };
    });
    const scrutin = { t1: {}, t2: {} };
    app.querySelectorAll("[data-etape]").forEach((c) => { scrutin[c.dataset.etape] = c.checked; });
    app.querySelectorAll("[data-scrutin]").forEach((i) => {
      const k = i.dataset.scrutin.split(".");
      scrutin[k[0]][k[1]] = i.value;
    });
    return { candidats: candidats, supprimes: supprimes, scrutin: scrutin };
  }

  function majTotauxTableau() {
    ["intention_t1", "intention_t2", "score_t1", "score_t2"].forEach((k) => {
      let s = 0;
      app.querySelectorAll('[data-tab="' + k + '"]').forEach((i) => {
        const v = Number(String(i.value).replace(",", "."));
        if (i.value !== "" && isFinite(v)) s += v;
      });
      const cell = app.querySelector('[data-total="' + k + '"]');
      if (cell) cell.textContent = pctTxt(Math.round(s * 10) / 10);
    });
  }

  function aidePct(type) {
    if (type === "oui_non") return "Probabilité du oui, de 1 à 99 %.";
    if (type === "classement") return "Probabilité que le nom figure dans ce classement, de 1 à 99 %.";
    if (type === "choix") return "Probabilité que ce soit la bonne réponse, de 1 à 99 %. Le total peut dépasser ou ne pas atteindre 100 %.";
    return "";
  }

  function apercuGain(ed, pct) {
    if (pct === null || pct === undefined || pct === "") return "";
    const p = Number(String(pct).replace(",", "."));
    if (!isFinite(p) || p < 1 || p > 99) return "hors limites";
    const c = Number(String(ed.coef).replace(",", ".")) || 1;
    if (ed.type === "oui_non") return "oui +" + Math.round(pointsProba(p) * c) + ", non +" + Math.round(pointsProba(100 - p) * c);
    if (ed.type === "classement") return "+" + Math.round(pointsProba(p) * c) + " ou +" + Math.round(Math.round(pointsProba(p) / 2) * c);
    return "+" + Math.round(pointsProba(p) * c) + " points";
  }

  function editeurOptions(ed, e) {
    const avecPct = ["vote", "scores", "nombres", "ralliements", "top"].indexOf(ed.type) < 0;
    const dejaLa = {};
    ed.options.forEach((o) => { dejaLa[o.id] = true; });
    const candidatsLibres = e.candidats.filter((c) => !dejaLa[c.id]);
    let html = "<fieldset><legend>Réponses possibles (" + ed.options.length + ")</legend>" +
      (avecPct ? '<p class="discret petit">' + aidePct(ed.type) + "</p>" : "") +
      '<div class="ligne" style="margin-bottom:.75rem">' +
      '<button type="button" class="bouton bouton-petit bouton-clair" data-action="ajouter-candidats" data-filtre="actifs">Ajouter les candidats déclarés et officiels</button>' +
      '<button type="button" class="bouton bouton-petit bouton-clair" data-action="ajouter-candidats" data-filtre="officiels">Ajouter les officiels seulement</button>' +
      (ed.options.length ? '<button type="button" class="bouton-lien" data-action="vider-options">Tout retirer</button>' : "") + "</div>";
    if (ed.options.length) {
      html += '<div class="defile"><table class="admin-table"><thead><tr><th>Réponse</th>' + (avecPct ? '<th>Probabilité</th><th>Gain</th>' : "") + "<th></th></tr></thead><tbody>" +
        ed.options.map((o, i) =>
          '<tr><td><input type="text" value="' + esc(o.label) + '" data-edopt="label" data-i="' + i + '" data-cle="opt-l-' + i + '"' + (o.id && o.id.indexOf("x_") !== 0 && o.id ? ' title="Candidat : renommer depuis l’onglet Candidats"' : "") + "></td>" +
          (avecPct ? '<td class="pct"><input type="number" min="1" max="99" step="0.5" value="' + esc(o.pct === null || o.pct === undefined ? "" : o.pct) + '" data-edopt="pct" data-i="' + i + '" data-cle="opt-p-' + i + '" aria-label="Probabilité de ' + esc(o.label) + '"></td><td><span class="gain-apercu" id="apercu-' + i + '">' + apercuGain(ed, o.pct) + "</span></td>" : "") +
          '<td class="actions"><button type="button" class="bouton bouton-petit bouton-clair" data-action="retirer-option" data-i="' + i + '" aria-label="Retirer ' + esc(o.label) + '">Retirer</button></td></tr>'
        ).join("") + "</tbody></table></div>";
    } else {
      html += '<p class="discret">Aucune réponse pour l’instant.</p>';
    }
    html += '<div class="grille-2" style="margin-top:1rem"><div class="champ"><span>Ajouter un candidat</span><div class="ligne" style="flex-wrap:nowrap"><select id="ajout-candidat">' +
      candidatsLibres.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.nom) + " (" + esc(STATUTS_CANDIDAT[c.statut]) + ")</option>").join("") +
      '</select><button type="button" class="bouton bouton-petit" data-action="ajouter-candidat"' + (candidatsLibres.length ? "" : " disabled") + ">Ajouter</button></div></div>" +
      '<div class="champ"><span>Ajouter une autre réponse</span><div class="ligne" style="flex-wrap:nowrap"><input type="text" id="ajout-libre" placeholder="Vote blanc, Abstention…" maxlength="80">' +
      '<button type="button" class="bouton bouton-petit" data-action="ajouter-libre">Ajouter</button></div></div></div>' +
      "</fieldset>";
    return html;
  }

  // Noms écrits par les joueurs : reconnus automatiquement s'ils correspondent au gagnant, sinon validés par l'admin.
  function blocNomsLibres(p, apercu) {
    const res = p.resultat || (apercu && apercu.resultat) || null;
    const auto = ((res && res.noms) || []).map(slugNom);
    const valides = ((p.config || {}).libres_valides || []).map(slugNom);
    const groupes = {};
    (p.pronos || []).forEach((pr) => {
      const l = pr.reponse && pr.reponse.libre;
      if (!l) return;
      const k = slugNom(l);
      if (!groupes[k]) groupes[k] = { nom: l, n: 0 };
      groupes[k].n++;
    });
    const cles = Object.keys(groupes).sort((a, b) => groupes[b].n - groupes[a].n);
    let html = "<h2>Noms écrits par les joueurs</h2>";
    if (!cles.length) return html + '<p class="discret">Aucun joueur n’a écrit de nom.</p>';
    if (!res || !res.noms || !res.noms.length) {
      return html + '<p class="discret">' + (res ? "Personne ne s’est présenté avant la clôture : aucun nom écrit n’est juste." : "Pas encore de résultat : les noms écrits se valident une fois le candidat déclaré dans le tableau.") +
        " Noms écrits : " + cles.map((k) => esc(groupes[k].nom) + " (" + groupes[k].n + ")").join(", ") + ".</p>";
    }
    html += '<p class="petit discret">' + (res && res.noms && res.noms.length ? "Gagnant d’après le tableau : " + esc(res.noms.join(", ")) + ". " : "") +
      "Un nom identique (accents et majuscules ignorés) est reconnu tout seul. Coche aussi ceux qui désignent la même personne avec une autre écriture (faute de frappe, surnom). Chaque nom juste rapporte " + nb(pointsLibreDe(p)) + " points.</p>" +
      '<div class="defile"><table class="admin-table" data-libres="' + esc(p.id) + '"><thead><tr><th>Nom écrit</th><th class="num">Joueurs</th><th>Bonne réponse</th></tr></thead><tbody>' +
      cles.map((k) => {
        const g = groupes[k];
        const estAuto = auto.indexOf(k) >= 0;
        return "<tr><td>" + esc(g.nom) + '</td><td class="num">' + g.n + "</td><td>" +
          (estAuto ? '<span class="marque-resultat">Reconnu automatiquement</span>'
            : '<label class="case" style="margin:0"><input type="checkbox" data-libre="' + esc(g.nom) + '"' + (valides.indexOf(k) >= 0 ? " checked" : "") + "> Valider</label>") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p><button type="button" class="bouton" data-action="libres-valider" data-pari="' + esc(p.id) + '">Enregistrer les noms validés</button></p>';
    return html;
  }

  async function vueResultat(id) {
    const e = S.etat;
    const p = e.paris.find((x) => x.id === id);
    if (!p) { rendre('<div class="message message-erreur">Pari introuvable.</div>'); return; }
    const lien = (p.config || {}).lien;
    // Pari relié : ce que le tableau donne comme résultat, pour le montrer et pré-remplir le formulaire.
    S.apercus = S.apercus || {};
    if (lien && !S.apercus[id]) {
      try { S.apercus[id] = await api("/api/jeu/admin/apercu-resultat?pari=" + encodeURIComponent(id)); } catch (err) { S.apercus[id] = { relie: true, resultat: null }; }
    }
    const apercu = lien ? S.apercus[id] : null;
    if (!S.resolution[id]) {
      const r = p.resultat ? copie(p.resultat) : apercu && apercu.resultat ? copie(apercu.resultat) : null;
      S.resolution[id] = r || { choix: { option: null }, oui_non: { oui: [] }, classement: { ordre: [] }, estimation: { valeur: "" }, scores: { valeurs: {} },
        nombres: { valeurs: {} }, ralliements: { issues: {}, rallies: {} }, top: { ordre: [], valeurs: {} }, vote: { pourcentages: {} } }[p.type];
    }
    const r = S.resolution[id];
    let html = '<a class="retour" href="#/admin/paris">' + ICONES.retour + "Tous les paris</a><h1>Résultat : " + esc(p.titre) + "</h1>";
    // Pari dont le résultat vient du tableau : affichage seul, aucun formulaire. Un seul endroit par résultat.
    if (resultatDuTableau(p)) {
      html += blocOuAdministre(lien);
      if (p.etat === "resolu") {
        html += '<h2>Résultat appliqué</h2>' + resumeResultat(p, p.resultat) + '<p class="petit discret">Calculé depuis le tableau le ' + esc(jour(dms(p.resolu_le || p.cloture))) + ". " + pluriel(p.nbParieurs, "joueur a parié", "joueurs ont parié") + ". Pour le corriger, corrige le tableau : les points sont recalculés. " + (ETAPE_DES_LIENS[lien]
          ? "Pour le retirer, décoche la case d’avancement correspondante."
          : lien === "ralliements" ? "Il suit les dates de retrait et la colonne « Rallié à » du tableau."
          : "Si la date qui l’a déclenché est une erreur, efface-la dans le tableau : sans autre événement avant la clôture, le résultat devient « Personne ». Pour laisser les joueurs parier de nouveau, rouvre le pari (page Modifier).") + "</p>";
      } else if (p.etat !== "clos") {
        html += '<div class="message">Ce pari n’est pas encore clos (clôture le ' + esc(heure(dms(p.cloture))) + "). Son résultat sera calculé depuis le tableau après la clôture.</div>";
      } else if (apercu && apercu.resultat) {
        html += '<h2>Résultat donné par le tableau</h2>' + resumeResultat(p, apercu.resultat) + '<p class="petit discret">Il est appliqué à chaque enregistrement du tableau et toutes les 10 minutes.</p>' +
          '<p><button type="button" class="bouton bouton-clair" data-action="synchroniser">Appliquer maintenant</button></p>';
      } else {
        html += '<div class="message message-info">Le tableau ne donne pas encore de résultat : ' + esc(conditionResultat(lien)) + ".</div>";
      }
      if (accepteNomLibre(p) && (p.etat === "clos" || p.etat === "resolu")) html += blocNomsLibres(p, apercu);
      html += '<p><a class="bouton bouton-clair" href="#/admin/candidats">Ouvrir le tableau des candidats</a></p>';
      html += blocRelance(p) + await blocJournal(p);
      rendre(html);
      return;
    }
    if (p.etat !== "clos" && p.etat !== "resolu") html += '<div class="message message-erreur">Ce pari n’est pas encore clos. Le résultat pourra être saisi après le ' + heure(dms(p.cloture)) + ". Pour le clore maintenant, utilise le bouton Clore de la liste des paris.</div>";
    html += '<p class="discret">' + pluriel(p.nbParieurs, "joueur a parié", "joueurs ont parié") + ". En enregistrant, les points de chacun sont calculés. Tu pourras corriger le résultat ensuite : tout sera recalculé.</p>";
    html += blocOuAdministre(lien);

    if (p.type === "choix") {
      html += '<div class="bulletins" role="radiogroup" aria-label="Bonne réponse">' + p.options.map((o) =>
        '<button type="button" class="bulletin" role="radio" aria-checked="' + (r.option === o.id) + '" data-action="res-choix" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="r-' + esc(o.id) + '"><span class="bulletin-nom">' + esc(o.label) + "</span></button>"
      ).join("") + "</div>";
    } else if (p.type === "oui_non") {
      html += '<p>Coche les noms pour lesquels la réponse est oui. Les autres comptent comme non.</p><div class="ligne" style="margin-bottom:.75rem">' +
        '<button type="button" class="bouton bouton-petit bouton-clair" data-action="res-tout" data-pari="' + esc(p.id) + '" data-val="1">Tout cocher</button>' +
        '<button type="button" class="bouton bouton-petit bouton-clair" data-action="res-tout" data-pari="' + esc(p.id) + '" data-val="0">Tout décocher</button></div>' +
        '<div class="bulletins">' + p.options.map((o) =>
          '<button type="button" class="bulletin" aria-pressed="' + ((r.oui || []).indexOf(o.id) >= 0) + '" data-action="res-oui" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" data-cle="r-' + esc(o.id) + '"><span class="bulletin-nom">' + esc(o.label) + "</span></button>"
        ).join("") + "</div>";
    } else if (p.type === "classement") {
      const places = Number(p.config.places) || 3;
      for (let i = 0; i < places; i++) {
        html += '<label class="champ"><span>Place ' + (i + 1) + (p.config.sens === "bas" && i === 0 ? ", le tout dernier" : "") + '</span><select data-input="res-place" data-pari="' + esc(p.id) + '" data-i="' + i + '"><option value="">Choisir</option>' +
          p.options.map((o) => '<option value="' + esc(o.id) + '"' + ((r.ordre || [])[i] === o.id ? " selected" : "") + ">" + esc(o.label) + "</option>").join("") + "</select></label>";
      }
    } else if (p.type === "estimation") {
      html += '<label class="champ" style="max-width:16rem"><span>Valeur officielle (' + esc(p.config.unite || "") + ')</span><input type="number" step="any" value="' + esc(r.valeur) + '" data-input="res-valeur" data-pari="' + esc(p.id) + '"></label>';
    } else if (p.type === "scores") {
      html += '<p>Le score officiel de chaque candidat, en % des suffrages exprimés.</p><div class="defile"><table class="admin-table"><tbody>' + p.options.map((o) =>
        "<tr><td>" + esc(o.label) + '</td><td class="pct"><input type="number" step="0.01" min="0" max="100" value="' + esc((r.valeurs || {})[o.id] !== undefined ? r.valeurs[o.id] : "") + '" data-input="res-score" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" aria-label="Score de ' + esc(o.label) + '"></td></tr>'
      ).join("") + "</tbody></table></div>";
    } else if (p.type === "nombres") {
      html += '<p>Le nombre réel de chaque candidat, 0 s’il n’en a aucun.</p><div class="defile"><table class="admin-table"><tbody>' + p.options.map((o) =>
        "<tr><td>" + esc(o.label) + '</td><td class="pct"><input type="number" step="1" min="0" value="' + esc((r.valeurs || {})[o.id] !== undefined ? r.valeurs[o.id] : "") + '" data-input="res-nombre" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" aria-label="Nombre de ' + esc(o.label) + '"></td></tr>'
      ).join("") + "</tbody></table></div>";
    } else if (p.type === "ralliements") {
      const rallies = (e.candidats || []).filter((x) => x.statut !== "pressenti").sort((a, b) => a.nom.localeCompare(b.nom));
      html += '<p>Pour chaque candidat, ce qui s’est passé avant la clôture du pari.</p><div class="defile"><table class="admin-table"><thead><tr><th>Candidat</th><th>Issue</th><th>Rallié à</th></tr></thead><tbody>' + p.options.map((o) => {
        const v = (r.issues || {})[o.id] || "reste";
        return "<tr><td>" + esc(o.label) + '</td><td><select data-input="res-issue" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" aria-label="Issue pour ' + esc(o.label) + '">' +
          Object.keys(ISSUES).map((k) => '<option value="' + k + '"' + (k === v ? " selected" : "") + ">" + ISSUES[k] + "</option>").join("") + "</select></td><td>" +
          (v === "ralliement" ? '<select data-input="res-rallie" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" aria-label="Rallié à"><option value="">Choisir…</option>' +
            rallies.filter((x) => x.id !== o.id).map((x) => '<option value="' + esc(x.id) + '"' + ((r.rallies || {})[o.id] === x.id ? " selected" : "") + ">" + esc(x.nom) + "</option>").join("") + "</select>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    } else if (p.type === "top") {
      const places = placesDe(p);
      html += '<p>Le top du sondage, dans l’ordre, avec le score de chacun pour le bonus.</p>';
      for (let i = 0; i < places; i++) {
        const choisi = (r.ordre || [])[i] || "";
        html += '<div class="grille-2"><label class="champ"><span>Place ' + (i + 1) + '</span><select data-input="res-place" data-pari="' + esc(p.id) + '" data-i="' + i + '"><option value="">Choisir</option>' +
          p.options.map((o) => '<option value="' + esc(o.id) + '"' + (choisi === o.id ? " selected" : "") + ">" + esc(o.label) + "</option>").join("") + "</select></label>" +
          '<label class="champ"><span>Score</span><input type="number" step="0.1" min="0" max="100" value="' + esc(choisi && (r.valeurs || {})[choisi] !== undefined ? r.valeurs[choisi] : "") + '" data-input="res-top-pct" data-pari="' + esc(p.id) + '" data-option="' + esc(choisi) + '"' + (choisi ? "" : " disabled") + ' aria-label="Score de la place ' + (i + 1) + '"></label></div>';
      }
    } else if (p.type === "vote") {
      html += '<p>Facultatif : les pourcentages officiels de chaque candidat. Ils s’affichent aux joueurs et servent au trophée du Grand Déçu (pour le 1er tour). Laisse vide ce que tu ne connais pas.</p>' +
        '<div class="defile"><table class="admin-table"><tbody>' + p.options.map((o) =>
          "<tr><td>" + esc(o.label) + '</td><td class="pct"><input type="number" step="0.01" min="0" max="100" value="' + esc((r.pourcentages || {})[o.id] !== undefined ? r.pourcentages[o.id] : "") + '" data-input="res-pct" data-pari="' + esc(p.id) + '" data-option="' + esc(o.id) + '" aria-label="Pourcentage de ' + esc(o.label) + '"></td></tr>'
        ).join("") + "</tbody></table></div>";
    }
    html += '<div class="action-pari">' + (p.etat === "resolu" ? '<button type="button" class="bouton-lien" data-action="annuler-resultat" data-pari="' + esc(p.id) + '">Annuler le résultat</button>' : "<span></span>") +
      '<button type="button" class="bouton bouton-rouge" data-action="enregistrer-resultat" data-pari="' + esc(p.id) + '"' + (p.etat === "clos" || p.etat === "resolu" ? "" : " disabled") + ">Enregistrer le résultat et calculer les points</button></div>";
    html += blocRelance(p) + await blocJournal(p);
    rendre(html);
  }

  // « Le prochain qui… » résolu : bouton de relance en nouvelle manche.
  function blocRelance(p) {
    if (LIENS_EVENEMENT.indexOf((p.config || {}).lien) < 0 || p.statut === "brouillon") return "";
    const entartage = p.config.lien === "entartage";
    const suite = ((S.etat && S.etat.paris) || []).find((x) => x.config && x.config.suite_de === p.id);
    return '<div class="carte" style="margin-top:1.5rem"><h3 style="margin-top:0">Nouvelle manche</h3>' +
      '<p class="petit discret">Crée le même pari en brouillon, avec la réponse de chaque joueur à la clôture' +
      (entartage ? " (y compris le bon nom : on peut être entarté deux fois)" : ", sauf le gagnant : il ne peut pas se déclarer ou se désister deux fois") +
      ". Ouverture le lendemain de la clôture de cette manche. Tu vérifies les dates, puis tu publies.</p>" +
      (suite
        ? '<p class="petit">Manche suivante déjà créée : <a href="#/admin/pari/' + esc(suite.id) + '">' + esc(suite.titre) + "</a>" + (suite.statut === "brouillon" ? " (brouillon)" : "") + ".</p>"
        : p.statut === "resolu"
        ? '<button type="button" class="bouton bouton-clair" data-action="relancer-pari" data-pari="' + esc(p.id) + '">Relancer en nouvelle manche</button>'
        : '<p class="petit">Disponible une fois le résultat connu.</p>') + "</div>";
  }

  // Journal des réponses de tous les joueurs : ce qui compte au regard de la clôture.
  async function blocJournal(p) {
    if (p.statut === "brouillon") return "";
    let r;
    try { r = await api("/api/jeu/admin/journal?pari=" + encodeURIComponent(p.id)); } catch (err) { return ""; }
    if (!r.joueurs.length) return '<h2>Journal des réponses</h2><p class="discret">Aucune réponse.</p>';
    const tard = r.joueurs.filter((j) => j.reponses.some((x) => x.statut === "apres"));
    return '<h2>Journal des réponses</h2><p class="petit discret">Clôture : ' + esc(heure(dms(r.cloture))) + ". Pour chaque joueur, toutes ses réponses, avec ce qui compte : la dernière donnée au plus tard à la clôture. " +
      (tard.length ? pluriel(tard.length, "joueur a répondu", "joueurs ont répondu") + " après la clôture : " + tard.map((j) => esc(j.pseudo)).join(", ") + "." : "Personne n’a répondu après la clôture.") + "</p>" +
      r.joueurs.map((j) => '<details class="bloc-historique"' + (j.reponses.some((x) => x.statut === "apres") ? " open" : "") + "><summary><strong>" + esc(j.pseudo) + "</strong> : " + pluriel(j.reponses.length, "réponse") +
        (j.reponses.some((x) => x.statut === "apres") ? ' <span class="estimee">dont après la clôture</span>' : "") + "</summary>" + tableHistorique(p, j.reponses) + "</details>").join("");
  }

  function conditionResultat(lien) {
    if (lien === "parrainages" || lien === "nb_officiels" || lien === "parrainages_nb") return "coche « La liste officielle est publiée » et saisis les parrainages dans le tableau";
    if (lien === "desistement") return "saisis la date de retrait du candidat dans le tableau, ou attends la clôture pour « Personne avant la clôture »";
    if (lien === "candidature") return "donne une date de déclaration au candidat dans le tableau (pressenti ou nouveau candidat), ou attends la clôture pour « Personne avant la clôture »";
    if (lien === "ralliements") return "le résultat se calcule à la clôture, d’après les dates de retrait et les ralliements du tableau";
    if (/_t2$|^elu$/.test(lien)) return "coche « Les résultats du 2nd tour sont définitifs » dans le tableau";
    return "coche « Les résultats du 1er tour sont définitifs » dans le tableau";
  }

  // ---------- Guildes : nom, couleur et fausses pubs ----------
  async function adminGuildes() {
    const res = await api("/api/jeu/admin/guildes");
    S.guildesAdmin = res.guildes;
    const reglagesPub = (pu) => '<div class="pub-reglages" data-pub-fichier="' + esc(pu.fichier) + '">' +
      '<label class="champ"><span>Lien (facultatif)</span><input type="url" placeholder="https://…" maxlength="500" value="' + esc(pu.lien) + '" data-pub-champ="lien"></label>' +
      '<label class="case"><input type="checkbox" data-pub-champ="adresse"' + (pu.adresse ? " checked" : "") + "> Afficher l’adresse</label>" +
      '<label class="case"><input type="checkbox" data-pub-champ="bouton"' + (pu.bouton ? " checked" : "") + "> Afficher le bouton</label>" +
      '<label class="champ"><span>Texte du bouton</span><input type="text" maxlength="40" value="' + esc(pu.texte) + '" data-pub-champ="texte"></label>' +
      '<div class="ligne"><button type="button" class="bouton bouton-petit bouton-clair" data-action="guilde-pub-infos">Enregistrer</button>' +
      '<button type="button" class="bouton-lien" data-action="guilde-pub-supprimer" data-fichier="' + esc(pu.fichier) + '">Supprimer la pub</button></div></div>';
    return '<p class="discret">Une seule pub par page, sur toutes les pages des joueurs, tirée au hasard. Images PNG, JPEG, WebP ou GIF animé, 5 Mo au plus chacune, 30 par guilde. ' +
      "Pour chaque pub : un lien facultatif, ouvert dans un nouvel onglet, et le choix d’afficher l’adresse et un bouton. Sans lien, l’adresse affichée est inventée à partir du nom de la guilde et le bouton affiche un message humoristique.</p>" +
      '<div class="carte"><h3 style="margin-top:0">Nouvelle guilde</h3><div class="ligne" style="align-items:flex-end;gap:1rem">' +
      '<label class="champ" style="margin:0;flex:1"><span>Nom</span><input type="text" maxlength="80" data-nouvelle-guilde="nom"></label>' +
      '<label class="champ" style="margin:0"><span>Couleur</span><input type="color" value="#5A6A85" data-nouvelle-guilde="couleur"></label>' +
      '<button type="button" class="bouton bouton-petit" data-action="guilde-ajouter">Créer la guilde</button></div></div>' +
      res.guildes.map((g) =>
        '<div class="carte carte-guilde" data-guilde="' + esc(g.id) + '" style="--c:' + esc(g.couleur) + '">' +
        '<div class="grille-2"><label class="champ"><span>Nom</span><input type="text" maxlength="80" value="' + esc(g.nom) + '" data-guilde-champ="nom"></label>' +
        '<div class="ligne" style="align-items:flex-end;gap:1rem"><label class="champ" style="margin:0"><span>Couleur</span><input type="color" value="' + esc(g.couleur || "#5A6A85") + '" data-guilde-champ="couleur"></label>' +
        '<button type="button" class="bouton bouton-petit bouton-clair" data-action="guilde-sauver">Enregistrer</button></div></div>' +
        '<p class="petit discret">' + pluriel(g.membres, "membre") + ", " + pluriel(g.pubs.length, "pub") + ".</p>" +
        (g.pubs.length ? '<div class="liste-pubs-admin">' + g.pubs.map((pu) =>
          '<div class="pub-admin"><img src="' + esc(pu.url) + '" alt="Pub de la guilde ' + esc(g.nom) + '" loading="lazy">' + reglagesPub(pu) + "</div>").join("") + "</div>" : "") +
        '<div class="ligne"><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple data-guilde-fichiers aria-label="Images à ajouter pour ' + esc(g.nom) + '">' +
        '<button type="button" class="bouton bouton-petit" data-action="guilde-pub-ajouter">Ajouter des pubs</button></div>' +
        (res.guildes.length > 1 ? '<p style="margin:1rem 0 0;text-align:right"><button type="button" class="bouton-lien" data-action="guilde-supprimer">Supprimer la guilde</button></p>' : "") +
        "</div>"
      ).join("");
  }

  // ---------- Médias : image d'accueil, musique et sons ----------
  // ---------- Calendrier de l'élection : dates des étapes ----------
  const CHAMPS_CALENDRIER = [
    ["debut_campagne", "Début de la campagne", "Début de l’étape Campagne et du jeu."],
    ["cloture_parrainages", "Clôture des paris sur les parrainages", "Proposée pour les paris de l’étape Parrainages. Avant le décret : les parrainages sont publiés dès le début de la collecte."],
    ["decret", "Décret de convocation", "Fin de la campagne, début des parrainages."],
    ["fin_parrainages", "Fin des parrainages", "Fin de la collecte, début de l’étape 1er tour."],
    ["premier_tour", "1er tour", "Fermeture des bureaux de vote, 20:00. Début de l’étape 2nd tour."],
    ["second_tour", "2nd tour", "Fermeture des bureaux de vote, 20:00. Fin de la dernière étape."],
    ["trophees", "Remise des trophées", "Affichée dans le calendrier."],
  ];

  function adminCalendrier(e) {
    const c = e.calendrier;
    S.calendrier = null;
    S.calEdit = { dates: Object.assign({}, c.dates), estimees: Object.assign({}, c.estimees) };
    S.cibleDates = S.calEdit.dates;
    let html = '<p class="discret">Les dates de l’élection, affichées dans le calendrier et les règles. Chaque étape commence à la fin de la précédente. ' +
      "À la création d’un pari, l’étape choisie remplit son ouverture et sa clôture. Les paris existants ne changent pas : leurs dates se règlent pari par pari, avec « Prendre les dates de l’étape » sur la page Modifier.</p>" +
      '<div class="carte"><div class="grille-2">' +
      CHAMPS_CALENDRIER.map((x) => '<div class="champ-calendrier">' + champDate(x[0], x[1], c.dates[x[0]], x[2]) +
        '<label class="case"><input type="checkbox" data-cal-estimee="' + x[0] + '"' + (c.estimees[x[0]] ? " checked" : "") + "> Date estimée</label></div>").join("") +
      "</div>" +
      '<div class="action-pari"><button type="button" class="bouton-lien" data-action="calendrier-defaut">Revenir aux dates 2027</button>' +
      '<button type="button" class="bouton bouton-rouge" data-action="enregistrer-calendrier">Enregistrer</button></div></div>';
    const etapes = etapesJeu();
    html += '<h3>Étapes enregistrées</h3><div class="defile"><table class="admin-table"><thead><tr><th>Étape</th><th>Début</th><th>Fin</th><th></th></tr></thead><tbody>' +
      etapes.map((x) => "<tr><td>" + esc(x.nom) + "</td><td>" + esc(fmtComplet.format(new Date(x.debut))) + "</td><td>" + esc(fmtComplet.format(new Date(x.fin))) + "</td><td>" + (x.estimation ? '<span class="estimee">dates estimées</span>' : "") + "</td></tr>").join("") +
      "</tbody></table></div>" +
      '<p class="petit">Paris de l’étape Parrainages : clôture proposée le ' + esc(fmtComplet.format(new Date(dms(c.dates.cloture_parrainages)))) + ".</p>" +
      (c.parDefaut ? '<p class="petit discret">Ce sont les dates par défaut, celles de la présidentielle 2027.</p>' : "");
    return html;
  }

  function apresCalendrier(cal, message) {
    if (S.etat) S.etat.calendrier = cal;
    S.etapes = cal;
    notifier(message, false, { succes: true });
    vueAdmin("calendrier");
  }

  // ---------- Joueurs comptés ou non dans la moyenne de leur guilde ----------
  async function horsGuilde(el) {
    const hors = !el.checked;
    try {
      await api("/api/jeu/admin/hors-guilde", { method: "POST", body: { id: el.dataset.horsGuilde, hors: hors } });
      S.classement = null;
      invalider();
      notifier(hors ? "Joueur hors calcul : ses points ne comptent plus pour sa guilde." : "Joueur de nouveau compté dans sa guilde.", false, { succes: true });
      vueAdmin("joueurs");
    } catch (err) {
      el.checked = !el.checked;
      throw err;
    }
  }

  // ---------- Emails aux joueurs ----------
  async function preferenceMail(el) {
    const k = el.dataset.prefMail;
    const corps = {};
    corps[k] = el.checked;
    try {
      const r = await api("/api/jeu/preferences-mails", { method: "POST", body: corps });
      if (S.etat && S.etat.moi) { S.etat.moi.mailsRecap = r.mailsRecap; S.etat.moi.mailsNouveaux = r.mailsNouveaux; }
      notifier((el.checked ? "Tu recevras " : "Tu ne recevras plus ") + TYPES_MAILS[k] + ".", false, { succes: true });
    } catch (err) {
      el.checked = !el.checked;
      throw err;
    }
  }

  const STATUTS_MAILS = { attente: "En attente", envoye: "Envoyé", echec: "En échec", annule: "Annulé" };
  const NOMS_MAILS = { recap: "Récapitulatif", nouveaux: "Nouveaux paris" };
  async function adminEmails() {
    const r = await api("/api/jeu/admin/mails");
    const c = r.compte || {};
    let html = '<p class="discret">Deux sortes d’emails partent aux joueurs. Le <strong>récapitulatif</strong>, chaque dimanche à 18 h : les paris ouverts où il manque une réponse au joueur (pas encore parié, ou un nom ajouté depuis sa réponse) ; « Mon vote » n’y figure pas, et un joueur à qui il ne manque rien ne reçoit rien. ' +
      "L’<strong>annonce</strong> d’un pari, si tu coches « Prévenir les joueurs par email » à sa première publication ; les paris publiés dans les 10 minutes sont regroupés. " +
      "Les emails partent par paquets de 10 par minute. En cas d’erreur, nouvel essai plus tard, puis « En échec » après 5 essais. Chaque joueur peut se désabonner de l’un ou de l’autre dans son profil ou par le lien de chaque email.</p>";
    if (!r.smtp) html += '<div class="message message-erreur">Aucun serveur d’envoi n’est réglé dans PocketBase (<code>/_/</code>, Settings, Mail settings) : les emails ne peuvent pas partir.</div>';
    if (!r.site || /localhost|127\.0\.0\.1/.test(r.site)) html += '<div class="message">L’adresse du site n’est pas réglée dans PocketBase (Settings, Application URL) : les emails partiraient sans lien vers les paris.</div>';
    html += '<div class="grille-stats grille-4">' +
      [["attente", c.attente], ["envoye", c.envoye], ["echec", c.echec], ["annule", c.annule]].map((x) =>
        '<div class="carte"><div class="gain" style="font-size:2rem">' + nb(x[1] || 0) + '</div><div class="discret petit">' + STATUTS_MAILS[x[0]] + "</div></div>").join("") + "</div>";
    html += '<div class="carte" style="margin-top:1rem"><p style="margin-top:0">Prochain récapitulatif : <strong>' + esc(fmtComplet.format(new Date(dms(r.prochainRecap)))) + "</strong>.</p>" +
      '<p class="petit discret">Abonnés au récapitulatif : ' + nb(r.abonnes.recap) + " sur " + nb(r.joueurs) + ". Abonnés aux annonces : " + nb(r.abonnes.nouveaux) + " sur " + nb(r.joueurs) + ". Expéditeur : " + esc(r.expediteur || "non réglé") + ".</p>" +
      '<div class="ligne"><button type="button" class="bouton bouton-clair" data-action="mails-recap">Préparer le récapitulatif maintenant</button>' +
      (c.echec ? '<button type="button" class="bouton bouton-clair" data-action="mails-relancer">Relancer les emails en échec</button>' : "") + "</div></div>";
    html += "<h3>Derniers emails</h3>" + (r.derniers.length
      ? '<div class="defile"><table class="admin-table"><thead><tr><th>Joueur</th><th>Email</th><th class="num">Paris</th><th>Statut</th><th>Date</th><th>Détail</th></tr></thead><tbody>' +
        r.derniers.map((x) => "<tr><td>" + esc(x.joueur) + "</td><td>" + esc(NOMS_MAILS[x.type] || x.type) + '</td><td class="num">' + nb(x.paris) + "</td><td>" + esc(STATUTS_MAILS[x.statut] || x.statut) + '</td><td class="date">' +
          (x.quand ? esc(heure(dms(x.quand))) : "") + '</td><td class="petit">' + esc(x.erreur || "") + "</td></tr>").join("") + "</tbody></table></div>"
      : '<p class="discret">Aucun email pour l’instant.</p>');
    return html;
  }

  async function adminMedias() {
    const m = (await api("/api/jeu/admin/medias")).medias;
    const SONS = "audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/x-m4a,audio/aac,.mp3,.ogg,.wav,.m4a,.aac";
    const IMAGES = "image/png,image/jpeg,image/webp,image/gif";
    const carte = (cle, titre, aide, image, unique) => {
      const liste = m[cle] || [];
      const nom = (f) => f.fichier.replace(/_[a-z0-9]{10}(\.[a-z0-9]+)$/i, "$1");
      return '<div class="carte carte-media" data-media="' + esc(cle) + '"><h3>' + esc(titre) + "</h3>" +
        (aide ? '<p class="petit discret">' + aide + "</p>" : "") +
        (liste.length
          ? (image
            ? '<div class="galerie-pubs">' + liste.map((f) => '<figure><img src="' + esc(f.url) + '" alt="" loading="lazy"><figcaption><button type="button" class="bouton-lien" data-action="media-supprimer" data-fichier="' + esc(f.fichier) + '">Supprimer</button></figcaption></figure>').join("") + "</div>"
            : '<ul class="liste-medias">' + liste.map((f) => '<li><span class="petit nom-media" title="' + esc(nom(f)) + '">' + esc(nom(f)) + '</span><audio controls preload="none" src="' + esc(f.url) + '"></audio>' +
              '<button type="button" class="bouton-lien" data-action="media-supprimer" data-fichier="' + esc(f.fichier) + '">Supprimer</button></li>').join("") + "</ul>")
          : '<p class="petit">Aucun fichier.</p>') +
        '<div class="ligne"><input type="file" accept="' + (image ? IMAGES : SONS) + '"' + (unique ? "" : " multiple") + ' data-media-fichiers aria-label="Fichiers à ajouter : ' + esc(titre) + '">' +
        '<button type="button" class="bouton bouton-petit" data-action="media-ajouter">' + (unique && liste.length ? "Remplacer" : "Ajouter") + "</button></div></div>";
    };
    return '<p class="discret">Les fichiers sont gardés dans la base du jeu et servis aux joueurs tout de suite, sans reconstruire l’image Docker. Un joueur déjà connecté les reçoit en rechargeant la page. ' +
      "Sons : MP3, OGG, WAV, M4A ou AAC. Images : PNG, JPEG, WebP ou GIF. 20 Mo au plus par fichier, 50 fichiers par emplacement. Utilise des fichiers libres de droits ou faits par toi.</p>" +
      carte("affiche", "Image d’accueil", "Affichée en haut de l’accueil et de la page de connexion. Format conseillé : portrait, environ 900 × 1100 pixels, moins de 500 Ko. Un nouveau fichier remplace l’ancien. Sans fichier, l’accueil s’affiche sans image.", true, true) +
      carte("musique", "Musique de fond", "Un seul morceau : joué en boucle. Plusieurs : lecture aléatoire, sans jouer deux fois de suite le même, et sans commencer par le même morceau qu’à la visite précédente. À faible volume par défaut ; chaque joueur règle son volume avec le bouton haut-parleur. Elle démarre au premier clic sur la page. Pour changer un morceau : supprime-le, puis ajoute le nouveau.", false, false) +
      carte("valider", "Son « Valider mon pari »", "Un fichier tiré au hasard à chaque validation. Sans fichier : le bruit de tampon habituel.", false, false) +
      '<h2>Sons des bords politiques</h2><p class="discret petit">Quand un joueur choisit un candidat (bulletin, oui ou non, classement, menu de « Mon vote »), le jeu joue un fichier tiré au hasard parmi ceux du bord de ce candidat. Le bord se règle dans le tableau des candidats. Sans fichier, ou candidat sans bord : le petit « pop » habituel. Durée conseillée : une à deux secondes, volumes harmonisés entre fichiers.</p>' +
      Object.keys(BORDS).map((b) => carte(b, BORDS[b], "", false, false)).join("");
  }

  // ---------- Guide d'administration : le fichier guide-admin.md, mis en page ----------
  async function adminGuide() {
    let texte = "";
    try {
      const r = await fetch("guide-admin.md", { cache: "no-cache" });
      texte = await r.text();
    } catch (err) {
      return '<div class="message message-erreur">Le guide n’a pas pu être chargé.</div>';
    }
    return '<div class="guide-admin regles">' + mdEnHtml(texte) + "</div>";
  }

  // Markdown réduit : titres, paragraphes, listes, tableaux, gras, code et liens.
  function mdEnHtml(md) {
    const enLigne = (t) => esc(t)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\((#[^)\s]*|https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    const lignes = md.replace(/\r/g, "").split("\n");
    let html = "";
    let i = 0;
    while (i < lignes.length) {
      const l = lignes[i];
      if (!l.trim()) { i++; continue; }
      const t = l.match(/^(#{1,4})\s+(.*)$/);
      if (t) {
        const niveau = Math.min(4, t[1].length + 1);
        const ancre = norm(t[2]).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        html += "<h" + niveau + ' id="g-' + ancre + '">' + enLigne(t[2]) + "</h" + niveau + ">";
        i++;
        continue;
      }
      if (/^\|/.test(l)) {
        const rangs = [];
        while (i < lignes.length && /^\|/.test(lignes[i])) { rangs.push(lignes[i]); i++; }
        const cellules = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        const corps = rangs.filter((r) => !/^\|[\s:|-]+\|?$/.test(r));
        html += '<div class="defile"><table class="table-joueurs"><thead><tr>' + cellules(corps[0]).map((c) => "<th>" + enLigne(c) + "</th>").join("") + "</tr></thead><tbody>" +
          corps.slice(1).map((r) => "<tr>" + cellules(r).map((c) => "<td>" + enLigne(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
        continue;
      }
      if (/^\s*[-*]\s+/.test(l) || /^\s*\d+\.\s+/.test(l)) {
        const ordonnee = /^\s*\d+\./.test(l);
        const items = [];
        while (i < lignes.length && (/^\s*[-*]\s+/.test(lignes[i]) || /^\s*\d+\.\s+/.test(lignes[i]))) {
          items.push(lignes[i].replace(/^\s*([-*]|\d+\.)\s+/, ""));
          i++;
        }
        html += (ordonnee ? "<ol>" : "<ul>") + items.map((x) => "<li>" + enLigne(x) + "</li>").join("") + (ordonnee ? "</ol>" : "</ul>");
        continue;
      }
      const para = [];
      while (i < lignes.length && lignes[i].trim() && !/^(#{1,4}\s|\||\s*[-*]\s+|\s*\d+\.\s+)/.test(lignes[i])) { para.push(lignes[i].trim()); i++; }
      html += "<p>" + enLigne(para.join(" ")) + "</p>";
    }
    return html;
  }

  async function adminInvitations() {
    const res = await api("/api/jeu/admin/invitations");
    const lien = (code) => location.origin + location.pathname + "#/inscription/" + code;
    return '<form class="carte" data-form="invitation" novalidate style="margin-bottom:1.5rem"><h3 style="margin-top:0">Créer un code</h3>' +
      '<p class="discret petit">Un code à usage unique par personne, ou un code de groupe utilisable plusieurs fois : à toi de voir.</p><div class="grille-2">' +
      '<label class="champ"><span>Nombre d’utilisations</span><input type="number" name="utilisations_max" min="1" max="200" value="1"></label>' +
      '<label class="champ"><span>Note pour toi</span><input type="text" name="note" maxlength="200" placeholder="Pour qui ?"></label></div>' +
      '<button class="bouton" type="submit">Créer le code</button></form>' +
      (res.invitations.length
        ? '<div class="defile"><table class="admin-table"><thead><tr><th>Code</th><th>Utilisé</th><th>Note</th><th></th></tr></thead><tbody>' +
          res.invitations.map((i) =>
            '<tr><td><span class="code-invit">' + esc(i.code) + '</span></td><td class="chiffre">' + i.utilisations + " / " + i.utilisations_max + "</td><td>" + esc(i.note) + "</td>" +
            '<td class="actions"><button type="button" class="bouton bouton-petit bouton-clair" data-action="copier" data-texte="' + esc("Rejoins « " + JEU.nom + " », le jeu de pronostics sur la présidentielle 2027 : " + lien(i.code) + " (code : " + i.code + ")") + '">Copier l’invitation</button> ' +
            '<button type="button" class="bouton-lien" data-action="supprimer-invitation" data-id="' + esc(i.id) + '">Supprimer</button></td></tr>'
          ).join("") + "</tbody></table></div>"
        : '<div class="vide"><p>Aucun code pour l’instant.</p></div>');
  }

  // Tri de la liste des joueurs par colonne : un clic sur un en-tête trie, un second inverse.
  const TRIS_JOUEURS = {
    pseudo: (j) => norm(j.pseudo),
    guilde: (j, noms) => norm(noms[j.guilde] || ""),
    email: (j) => norm(j.email),
    paris: (j) => j.nbParis,
    dernier: (j) => dms(j.dernierPari),
    points: (j, noms, pts) => pts[j.id] || 0,
    compte: (j) => (j.horsGuilde ? 1 : 0),
    role: (j) => (j.role === "admin" ? 0 : 1),
  };
  async function adminJoueurs(e) {
    const res = await Promise.all([api("/api/jeu/admin/joueurs"), chargerClassement().catch(() => null)]);
    const joueurs = res[0].joueurs;
    const pts = {};
    if (res[1]) res[1].joueurs.forEach((j) => { pts[j.id] = j.points; });
    const noms = {};
    e.guildes.forEach((g) => { noms[g.id] = g.nom; });
    const tri = S.triJoueurs || { col: "pseudo", sens: 1 };
    const cle = TRIS_JOUEURS[tri.col] || TRIS_JOUEURS.pseudo;
    joueurs.sort((a, b) => {
      const x = cle(a, noms, pts);
      const y = cle(b, noms, pts);
      return (x < y ? -1 : x > y ? 1 : 0) * tri.sens || norm(a.pseudo).localeCompare(norm(b.pseudo));
    });
    const enTete = (col, libelle, classe) => '<th' + (classe ? ' class="' + classe + '"' : "") + ' aria-sort="' + (tri.col === col ? (tri.sens > 0 ? "ascending" : "descending") : "none") + '">' +
      '<button type="button" class="tri" data-action="tri-joueurs" data-col="' + col + '">' + libelle + '<span aria-hidden="true">' + (tri.col === col ? (tri.sens > 0 ? " ▲" : " ▼") : " ↕") + "</span></button></th>";
    const hors = joueurs.filter((j) => j.horsGuilde).length;
    return '<p class="discret">Changer la guilde d’un joueur déplace tous ses points vers sa nouvelle guilde. Pour réinitialiser un mot de passe ou supprimer un compte, passe par le tableau de bord PocketBase, collection users (voir le README du projet).</p>' +
      '<p class="discret petit">Colonne « Compte pour sa guilde » : décoche-la pour un joueur inactif. Ses points ne comptent plus dans la moyenne de sa guilde ; il reste dans le classement général et peut toujours jouer. Recoche-la pour le compter de nouveau.' +
      (hors ? " " + pluriel(hors, "joueur est hors calcul", "joueurs sont hors calcul") + "." : "") + "</p>" +
      '<div class="defile"><table class="admin-table"><thead><tr>' + enTete("pseudo", "Joueur") + enTete("guilde", "Guilde") + enTete("email", "Email") +
      enTete("paris", "Paris", "num") + enTete("dernier", "Dernier pari") + enTete("points", "Points", "num") + enTete("compte", "Compte pour sa guilde") + enTete("role", "Rôle") + "</tr></thead><tbody>" +
      joueurs.map((j) =>
        "<tr" + (j.horsGuilde ? ' class="hors-guilde"' : "") + "><td><strong>" + esc(j.pseudo) + "</strong></td>" +
        '<td><select data-guilde-joueur="' + esc(j.id) + '" aria-label="Guilde de ' + esc(j.pseudo) + '">' + e.guildes.map((g) => '<option value="' + esc(g.id) + '"' + (g.id === j.guilde ? " selected" : "") + ">" + esc(g.nom) + "</option>").join("") + "</select></td>" +
        "<td>" + esc(j.email) + '</td><td class="num">' + j.nbParis + "</td>" +
        '<td class="date">' + (j.dernierPari ? esc(court(dms(j.dernierPari))) : '<span class="discret">aucun</span>') + "</td>" +
        '<td class="num">' + (pts[j.id] !== undefined ? nb(pts[j.id]) : "") + "</td>" +
        '<td><label class="case" style="margin:0"><input type="checkbox" data-hors-guilde="' + esc(j.id) + '"' + (j.horsGuilde ? "" : " checked") + "> " + (j.horsGuilde ? "Non" : "Oui") + "</label></td>" +
        "<td>" + (j.id === e.moi.id ? "Admin (toi)" :
          '<button type="button" class="bouton bouton-petit bouton-clair" data-action="role" data-id="' + esc(j.id) + '" data-role="' + (j.role === "admin" ? "joueur" : "admin") + '">' + (j.role === "admin" ? "Retirer l’admin" : "Rendre admin") + "</button>") + "</td></tr>"
      ).join("") + "</tbody></table></div>";
  }

  // ======================================================================
  // Actions (clics)
  // ======================================================================

  function pariCourant(el) {
    return S.etat.paris.find((p) => p.id === el.dataset.pari);
  }
  function rafraichirPari(p) { vuePari(p.id); }

  const ACTIONS = {
    "defis-vus": (el) => {
      marquerDuelsVus(String(el.dataset.ids || "").split(",").filter(Boolean));
      const s = el.closest(".defis");
      if (s) s.remove();
    },
    badge: (el) => {
      if (el.dataset.ok === "true") Son.carillon();
      else Son.refus();
    },
    "choisir-guilde": (el) => {
      Son.pop();
      S.inscriptionGuilde = el.dataset.id;
      el.closest(".choix-guildes").querySelectorAll(".choix-guilde").forEach((b) => b.setAttribute("aria-checked", String(b === el)));
    },
    choisir: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.option = el.dataset.option;
      delete s.libre;
      sonCandidat(el.dataset.option);
      rafraichirPari(p);
    },
    on: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.reponses = s.reponses || {};
      if (s.reponses[el.dataset.option] === el.dataset.val) {
        delete s.reponses[el.dataset.option];
        Son.pop();
      } else {
        s.reponses[el.dataset.option] = el.dataset.val;
        sonCandidat(el.dataset.option);
      }
      rafraichirPari(p);
    },
    "on-effacer": (el) => {
      const p = pariCourant(el);
      saisieDe(p).reponses = {};
      rafraichirPari(p);
    },
    placer: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.ordre = s.ordre || [];
      const i = s.ordre.indexOf(el.dataset.option);
      if (i >= 0) {
        s.ordre.splice(i, 1);
        if (s.valeurs) delete s.valeurs[el.dataset.option];
        Son.pop();
      } else if (s.ordre.length < placesDe(p)) {
        s.ordre.push(el.dataset.option);
        sonCandidat(el.dataset.option);
      }
      rafraichirPari(p);
    },
    ral: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.choix = s.choix || {};
      s.rallies = s.rallies || {};
      const id = el.dataset.option;
      if (s.choix[id] === el.dataset.val) { delete s.choix[id]; delete s.rallies[id]; }
      else {
        s.choix[id] = el.dataset.val;
        if (el.dataset.val !== "ralliement") delete s.rallies[id];
      }
      Son.pop();
      rafraichirPari(p);
    },
    "ral-effacer": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.choix = {};
      s.rallies = {};
      rafraichirPari(p);
    },
    "vider-place": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      const parti = s.ordre[Number(el.dataset.i)];
      s.ordre.splice(Number(el.dataset.i), 1);
      if (s.valeurs && parti) delete s.valeurs[parti];
      rafraichirPari(p);
    },
    enregistrer: async (el) => {
      const p = pariCourant(el);
      el.disabled = true;
      const s = saisieDe(p);
      try {
        await api("/api/jeu/parier", { method: "POST", body: { pari: p.id, reponse: s } });
        coupDeTampon();
        sonValider();
        notifier(p.monProno ? "Modification enregistrée." : "Pari enregistré.");
        delete S.saisie[p.id];
        await chargerEtat(true);
        vuePari(p.id);
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    retirer: async (el) => {
      const p = pariCourant(el);
      if (!await confirmer("Retirer ton pari « " + p.titre + " » ?")) return;
      await api("/api/jeu/retirer", { method: "POST", body: { pari: p.id } });
      delete S.saisie[p.id];
      await chargerEtat(true);
      notifier("Pari retiré.");
      vuePari(p.id);
    },
    duel: async (el) => {
      const p = pariCourant(el);
      const sel = document.getElementById("duel-adversaire");
      await api("/api/jeu/duel", { method: "POST", body: { pari: p.id, adversaire: sel.value } });
      await chargerEtat(true);
      Son.carillon();
      notifier("Duel lancé contre " + sel.options[sel.selectedIndex].text + " : +" + gainDuel() + " points si tu gagnes" + (perteDuel() ? ", −" + perteDuel() + " si tu perds." : ", rien à perdre."), false, { duree: 5000 });
      vuePari(p.id);
    },
    deconnexion: () => {
      pb.authStore.clear();
      S.etat = null;
      S.classement = null;
      S.saisie = {};
      aller("#/connexion");
    },
    // --- Administration ---
    "ajouter-candidats": (el) => {
      const ed = S.edition;
      const deja = {};
      ed.options.forEach((o) => { deja[o.id] = true; });
      S.etat.candidats
        .filter((c) => el.dataset.filtre === "officiels" ? c.statut === "officiel" : c.statut === "declare" || c.statut === "officiel")
        .filter((c) => !deja[c.id])
        .forEach((c) => ed.options.push({ id: c.id, label: c.nom, pct: null }));
      vueEditionPari(ed.cle);
    },
    "ajouter-candidat": () => {
      const sel = document.getElementById("ajout-candidat");
      const c = S.etat.candidats.find((x) => x.id === sel.value);
      if (c) S.edition.options.push({ id: c.id, label: c.nom, pct: null });
      vueEditionPari(S.edition.cle);
    },
    "ajouter-libre": () => {
      const input = document.getElementById("ajout-libre");
      const label = input.value.trim();
      if (!label) return;
      S.edition.options.push({ id: "", label: label, pct: null });
      vueEditionPari(S.edition.cle);
    },
    "retirer-option": (el) => {
      S.edition.options.splice(Number(el.dataset.i), 1);
      vueEditionPari(S.edition.cle);
    },
    "vider-options": async () => {
      if (!await confirmer("Retirer toutes les réponses possibles ?")) return;
      S.edition.options = [];
      vueEditionPari(S.edition.cle);
    },
    "enregistrer-pari": async (el) => {
      const invalide = ["ouverture", "cloture"].find((k) => S.edition && S.edition.datesInvalides && S.edition.datesInvalides[k]);
      if (invalide) throw new Error("La date " + (invalide === "ouverture" ? "d’ouverture" : "de clôture") + " n’est pas valide : jj/mm/aaaa et hh:mm, par exemple 18/04/2027 et 20:00.");
      el.disabled = true;
      try {
        const ed = S.edition;
        let res = await api("/api/jeu/admin/pari", { method: "POST", body: ed });
        // Correction de ce qui compte pour les points alors que des joueurs ont parié : confirmation, puis recalcul.
        if (res.aConfirmer) {
          const ok = await confirmer(pluriel(res.nbParieurs, "joueur a", "joueurs ont") + " déjà parié sur les gains affichés. Tu modifies :\n\n- " + res.aConfirmer.join("\n- ") +
            "\n\n" + (res.resolu ? "Le pari a son résultat : les points de tous les joueurs seront recalculés." : "Les gains changent pour tous les joueurs, y compris ceux qui ont déjà parié.") +
            "\n\nEnregistrer quand même ?");
          if (!ok) { el.disabled = false; notifier("Rien n’a été enregistré."); return; }
          res = await api("/api/jeu/admin/pari", { method: "POST", body: Object.assign({}, ed, { forcer: true }) });
        }
        notifier(ed.statut === "publie" ? (res.annonces ? "Pari publié. Email d’annonce prévu pour " + pluriel(res.annonces, "joueur") + ", dans 10 minutes." : "Pari enregistré et publié.") : "Pari enregistré.", false, { succes: true });
        S.edition = null;
        await chargerEtat(true);
        location.hash = "#/admin/paris";
        if (!res.ok) throw new Error("Enregistrement impossible.");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "supprimer-pari": async () => {
      const n = S.edition.nbParieurs || 0;
      if (!await confirmer(n ? "Supprimer définitivement ce pari ? " + pluriel(n, "joueur a parié", "joueurs ont parié") + " dessus : leurs paris, leurs duels et leurs points sur ce pari seront effacés aussi." : "Supprimer définitivement ce pari ?")) return;
      await api("/api/jeu/admin/supprimer-pari", { method: "POST", body: { pari: S.edition.id, forcer: n > 0 } });
      S.edition = null;
      await chargerEtat(true);
      notifier("Pari supprimé.");
      location.hash = "#/admin/paris";
    },
    "effacer-pronos": async (el) => {
      const n = S.edition.nbParieurs || 0;
      if (!await confirmer("Effacer les paris de " + pluriel(n, "joueur", "joueurs") + " sur ce pari ? Leurs duels et leurs points sur ce pari sont effacés, le résultat aussi, et le pari repasse en brouillon. C’est définitif.")) return;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/effacer-pronos", { method: "POST", body: { pari: S.edition.id } });
        const id = S.edition.id;
        S.edition = null;
        invalider();
        await chargerEtat(true);
        notifier(pluriel(res.pronos, "pari de joueur effacé", "paris de joueurs effacés") + ". Le pari est en brouillon.");
        vueEditionPari(id);
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "remise-a-zero": async (el) => {
      const mot = await saisirTexte("Sont effacés :\n- tous les paris des joueurs\n- tous les duels\n- tous les points et tous les résultats\n\nLes trois cases d’avancement du tableau sont décochées. Les paris, les candidats et leurs chiffres, les joueurs et les guildes sont gardés. C’est définitif.",
        { titre: "Tout remettre à zéro ?", libelle: "Pour confirmer, tape EFFACER", ok: "Tout remettre à zéro", danger: true });
      if (mot === null) return;
      if (mot.trim().toUpperCase() !== "EFFACER") { notifier("Remise à zéro annulée : il fallait taper EFFACER.", true); return; }
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/remise-a-zero", { method: "POST", body: { confirmation: "EFFACER" } });
        S.edition = null;
        S.tableau = null;
        S.tableauFrais = false;
        invalider();
        await chargerEtat(true);
        notifier("Remise à zéro faite : " + pluriel(res.pronos, "pari de joueur effacé", "paris de joueurs effacés") + ", " + pluriel(res.duels, "duel", "duels") + ", " + pluriel(res.resultats, "résultat retiré", "résultats retirés") + (res.cases ? ", " + pluriel(res.cases, "case d’avancement décochée", "cases d’avancement décochées") : "") + ".");
        vueAdmin("paris");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "vider-ignores": async (el) => {
      if (!await confirmer("Vider la liste ? L’import des candidats pourra de nouveau ajouter ces candidats.")) return;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/import-ignores-vider", { method: "POST" });
        S.tableau = res;
        S.tableauFrais = true;
        notifier("Liste vidée.");
        vueAdmin("candidats");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "supprimer-affiches": async () => {
      const lignes = Array.from(app.querySelectorAll("[data-ligne-cand]")).filter((tr) => !tr.classList.contains("cache") && !tr.classList.contains("a-supprimer"));
      if (!lignes.length) { notifier("Aucun candidat affiché à supprimer.", true); return; }
      const noms = lignes.map((tr) => tr.dataset.nomCand || "(sans nom)");
      if (!await confirmer("Marquer " + pluriel(lignes.length, "candidat", "candidats") + " pour suppression ?\n\n" + noms.slice(0, 30).join(", ") + (noms.length > 30 ? "…" : "") + "\n\nRien n’est supprimé avant « Enregistrer le tableau ». « Annuler » sur une ligne la garde.")) return;
      lignes.forEach((tr) => {
        if (!tr.dataset.ligneCand) { tr.remove(); return; }
        tr.classList.add("a-supprimer");
        const b = tr.querySelector('[data-action="supprimer-candidat"]');
        if (b) b.textContent = "Annuler";
      });
      majTotauxTableau();
      majControlesTableau();
      notifier(pluriel(lignes.length, "candidat marqué", "candidats marqués") + " pour suppression. Enregistre le tableau pour appliquer.");
    },
    "guilde-sauver": async (el) => {
      const carte = el.closest("[data-guilde]");
      const v = (k) => carte.querySelector('[data-guilde-champ="' + k + '"]').value;
      await api("/api/jeu/admin/guilde-maj", { method: "POST", body: { id: carte.dataset.guilde, nom: v("nom"), couleur: v("couleur") } });
      invalider();
      await chargerEtat(true);
      notifier("Guilde enregistrée.");
      vueAdmin("guildes");
    },
    "guilde-pub-ajouter": async (el) => {
      const carte = el.closest("[data-guilde]");
      const champ = carte.querySelector("[data-guilde-fichiers]");
      if (!champ.files.length) throw new Error("Choisis d’abord une ou plusieurs images.");
      const donnees = new FormData();
      donnees.append("id", carte.dataset.guilde);
      Array.prototype.forEach.call(champ.files, (f) => donnees.append("fichiers", f));
      el.disabled = true;
      try {
        await api("/api/jeu/admin/guilde-pub", { method: "POST", body: donnees });
      } finally {
        el.disabled = false;
      }
      invalider();
      await chargerEtat(true);
      notifier(pluriel(champ.files.length, "pub ajoutée", "pubs ajoutées") + ".");
      vueAdmin("guildes");
    },
    "media-ajouter": async (el) => {
      const carte = el.closest("[data-media]");
      const champ = carte.querySelector("[data-media-fichiers]");
      if (!champ.files.length) throw new Error("Choisis d’abord un ou plusieurs fichiers.");
      const donnees = new FormData();
      donnees.append("cle", carte.dataset.media);
      Array.prototype.forEach.call(champ.files, (f) => donnees.append("fichiers", f));
      el.disabled = true;
      try {
        await api("/api/jeu/admin/media-ajouter", { method: "POST", body: donnees });
      } finally {
        el.disabled = false;
      }
      notifier(pluriel(champ.files.length, "fichier ajouté", "fichiers ajoutés") + ".");
      await chargerSons();
      vueAdmin("medias");
    },
    "media-supprimer": async (el) => {
      if (!await confirmer("Supprimer ce fichier ?")) return;
      const carte = el.closest("[data-media]");
      await api("/api/jeu/admin/media-supprimer", { method: "POST", body: { cle: carte.dataset.media, fichier: el.dataset.fichier } });
      notifier("Fichier supprimé.");
      await chargerSons();
      vueAdmin("medias");
    },
    "pub-pourquoi": (el) => {
      const bulle = el.closest("[data-pub]").querySelector(".pub-bulle");
      if (bulle) bulle.hidden = !bulle.hidden;
    },
    "pub-fermer": () => notifier(auHasard(MESSAGES_FERMER)),
    "pub-cta": () => notifier(auHasard(MESSAGES_CTA)),
    "pubs-refuser": async () => {
      const choix = await boiteDialogue({
        titre: "Êtes-vous sûr ?",
        html: "<p>Nos annonceurs comptent sur vous. Sans personnalisation, vos publicités seront moins pertinentes, mais tout aussi nombreuses.</p>",
        boutons: [
          { valeur: "garder", libelle: "Non, garder mes pubs pertinentes", classe: "bouton bouton-large" },
          { valeur: "refuser", libelle: "Oui, je préfère des pubs au hasard", classe: "cookies-refus" },
        ],
      });
      if (choix !== "refuser") { notifier("Excellent choix. Vos publicités restent pertinentes."); return; }
      await api("/api/jeu/preferences-pubs", { method: "POST", body: { generales: true } });
      S.pubPage = null;
      invalider();
      await chargerEtat(true);
      notifier("Vos préférences seront prises en compte sous 30 jours ouvrés.", false, { duree: 5000 });
      vueProfil();
    },
    "pubs-accepter": async () => {
      await api("/api/jeu/preferences-pubs", { method: "POST", body: { generales: false } });
      S.pubPage = null;
      invalider();
      await chargerEtat(true);
      notifier("Merci ! Nos 847 partenaires vous remercient chaleureusement.", false, { duree: 5000 });
      vueProfil();
    },
    "libres-valider": async (el) => {
      const noms = Array.from(app.querySelectorAll("[data-libre]")).filter((c) => c.checked).map((c) => c.dataset.libre);
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/libres-valider", { method: "POST", body: { pari: el.dataset.pari, noms: noms } });
        invalider();
        await chargerEtat(true);
        notifier(pluriel(noms.length, "nom validé", "noms validés") + "." + (res.recalcules ? " Points recalculés." : ""), false, { succes: true });
        vueResultat(el.dataset.pari);
      } finally {
        el.disabled = false;
      }
    },
    "tri-candidats": (el) => {
      const col = el.dataset.col;
      const t = S.triCandidats || {};
      S.triCandidats = { col: col, sens: t.col === col ? -t.sens : 1 };
      trierTableau();
    },
    "corriger-statuts": () => {
      const b = corrigerStatuts();
      majControlesTableau();
      filtrerTableau();
      notifier(pluriel(b.officiel.length + b.non_retenu.length, "statut corrigé", "statuts corrigés") + " : " + b.officiel.length + " en « Officiel », " + b.non_retenu.length + " en « Non retenu ». Rien n’est enregistré : vérifie puis enregistre.", false, { succes: true, duree: 7000 });
    },
    "enregistrer-calendrier": async (el) => {
      const ed = S.calEdit;
      if (!ed) return;
      const invalides = ed.dates.datesInvalides || {};
      const fautive = CHAMPS_CALENDRIER.find((x) => invalides[x[0]]);
      if (fautive) { notifier(fautive[1] + " : date ou heure non valide.", true); return; }
      const dates = {};
      CHAMPS_CALENDRIER.forEach((x) => { dates[x[0]] = ed.dates[x[0]]; });
      el.disabled = true;
      try {
        const r = await api("/api/jeu/admin/calendrier", { method: "POST", body: { dates: dates, estimees: ed.estimees } });
        apresCalendrier(r.calendrier, "Calendrier enregistré.");
      } finally {
        el.disabled = false;
      }
    },
    "calendrier-defaut": async () => {
      if (!await confirmer("Remettre les dates de la présidentielle 2027 ?\n\nLes dates des paris ne changent pas.", { ok: "Remettre les dates 2027" })) return;
      const r = await api("/api/jeu/admin/calendrier", { method: "POST", body: { defaut: true } });
      apresCalendrier(r.calendrier, "Dates de 2027 remises.");
    },
    "dates-etape": () => {
      const ed = S.edition;
      if (!ed) return;
      const d = datesEtape(ed.phase);
      if (!d) { notifier("Cette étape est terminée : l’ouverture et la clôture ne changent pas.", true); return; }
      ed.ouverture = d.ouverture;
      ed.cloture = d.cloture;
      ed.datesInvalides = {};
      vueEditionPari(ed.cle);
      notifier("Dates de l’étape reprises. Enregistre le pari pour les garder.", false, { succes: true });
    },
    "mail-desabonner": (el) => vueDesabonnement(el.dataset.jeton, el.dataset.type, false),
    "mail-reabonner": (el) => vueDesabonnement(el.dataset.jeton, el.dataset.type, true),
    "mails-recap": async (el) => {
      if (!await confirmer("Préparer le récapitulatif maintenant, sans attendre dimanche ?\n\nChaque joueur abonné à qui il manque un pari ouvert reçoit un email dans les minutes qui viennent. Le récapitulatif de dimanche partira quand même.", { ok: "Préparer" })) return;
      el.disabled = true;
      try {
        const r = await api("/api/jeu/admin/mails-recap", { method: "POST", body: {} });
        notifier(r.prepares ? "Récapitulatif prévu pour " + pluriel(r.prepares, "joueur") + "." : "Aucun joueur abonné n’a de pari en attente : rien à envoyer.", false, { succes: true });
        vueAdmin("emails");
      } finally {
        el.disabled = false;
      }
    },
    "mails-relancer": async () => {
      const r = await api("/api/jeu/admin/mails-relancer", { method: "POST", body: {} });
      notifier(pluriel(r.relances, "email relancé", "emails relancés") + ".", false, { succes: true });
      vueAdmin("emails");
    },
    "regles-duels": async (el) => {
      const val = (k) => app.querySelector('[data-regle-duel="' + k + '"]').value;
      const gain = val("gain"), perte = val("perte");
      if (!await confirmer("Duels : le gagnant gagne " + gain + " points, le perdant " + (Number(perte) ? "perd " + perte + " points" : "ne perd rien") + ".\n\nÇa s’applique à tous les duels, y compris ceux déjà joués : le classement change tout de suite. Enregistrer ?")) return;
      el.disabled = true;
      try {
        await api("/api/jeu/admin/regles-duels", { method: "POST", body: { gain: gain, perte: perte } });
        invalider();
        S.classement = null;
        await chargerEtat(true);
        notifier("Règles des duels enregistrées.", false, { succes: true });
        vueAdmin("paris");
      } finally {
        el.disabled = false;
      }
    },
    "tri-joueurs": (el) => {
      const col = el.dataset.col;
      const t = S.triJoueurs || { col: "pseudo", sens: 1 };
      S.triJoueurs = { col: col, sens: t.col === col ? -t.sens : 1 };
      vueAdmin("joueurs");
    },
    "tri-paris": (el) => {
      const col = el.dataset.col;
      const t = S.triParis || { col: "cloture", sens: 1 };
      S.triParis = { col: col, sens: t.col === col ? -t.sens : 1 };
      vueAdmin("paris");
    },
    "guilde-ajouter": async (el) => {
      const carte = el.closest(".carte");
      const nom = carte.querySelector("[data-nouvelle-guilde=nom]").value.trim();
      const couleur = carte.querySelector("[data-nouvelle-guilde=couleur]").value;
      if (!nom) throw new Error("Donne un nom à la guilde.");
      await api("/api/jeu/admin/guilde-ajouter", { method: "POST", body: { nom: nom, couleur: couleur } });
      invalider();
      await chargerEtat(true);
      notifier("Guilde « " + nom + " » créée.", false, { succes: true });
      vueAdmin("guildes");
    },
    "guilde-supprimer": async (el) => {
      const carte = el.closest("[data-guilde]");
      const id = carte.dataset.guilde;
      const g = (S.guildesAdmin || []).find((x) => x.id === id);
      if (!g) return;
      const autres = S.guildesAdmin.filter((x) => x.id !== id);
      if (!autres.length) throw new Error("Il faut garder au moins une guilde.");
      const avecMembres = g.membres > 0;
      const r = await boiteDialogue({
        titre: "Supprimer la guilde « " + g.nom + " » ?",
        html: (avecMembres
          ? "<p>" + pluriel(g.membres, "joueur en fait partie", "joueurs en font partie") + ". Choisis la guilde qui " + (g.membres > 1 ? "les" : "l’") + " accueille : leurs points, leurs paris et leurs duels sont gardés.</p>" +
            '<label class="champ"><span>Nouvelle guilde</span><select data-vers>' + autres.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.nom) + "</option>").join("") + "</select></label>"
          : "<p>Aucun joueur n’en fait partie.</p>") +
          (g.pubs.length ? "<p>Ses " + pluriel(g.pubs.length, "pub", "pubs") + " seront supprimées avec elle.</p>" : "") + "<p>C’est définitif.</p>",
        boutons: [
          { valeur: "oui", libelle: "Supprimer la guilde", classe: "bouton bouton-rouge" },
          { valeur: "non", libelle: "Annuler", classe: "bouton bouton-clair" },
        ],
        lire: (racine) => { const sel = racine.querySelector("[data-vers]"); return sel ? sel.value : ""; },
      });
      if (r.valeur !== "oui") return;
      const res = await api("/api/jeu/admin/guilde-supprimer", { method: "POST", body: { id: id, vers: r.lu } });
      invalider();
      await chargerEtat(true);
      notifier("Guilde « " + g.nom + " » supprimée." + (res.transferes ? " " + pluriel(res.transferes, "joueur transféré", "joueurs transférés") + "." : ""), false, { succes: true });
      vueAdmin("guildes");
    },
    "guilde-pub-infos": async (el) => {
      const bloc = el.closest("[data-pub-fichier]");
      const carte = el.closest("[data-guilde]");
      const val = (k) => bloc.querySelector('[data-pub-champ="' + k + '"]');
      await api("/api/jeu/admin/guilde-pub-infos", { method: "POST", body: {
        id: carte.dataset.guilde, fichier: bloc.dataset.pubFichier,
        lien: val("lien").value, texte: val("texte").value, adresse: val("adresse").checked, bouton: val("bouton").checked,
      } });
      invalider();
      await chargerEtat(true);
      notifier("Réglages de la pub enregistrés.");
    },
    "guilde-pub-supprimer": async (el) => {
      if (!await confirmer("Supprimer cette pub ?")) return;
      const carte = el.closest("[data-guilde]");
      await api("/api/jeu/admin/guilde-pub-supprimer", { method: "POST", body: { id: carte.dataset.guilde, fichier: el.dataset.fichier } });
      invalider();
      await chargerEtat(true);
      notifier("Pub supprimée.");
      vueAdmin("guildes");
    },
    "relancer-pari": async (el) => {
      const p = S.etat.paris.find((x) => x.id === el.dataset.pari);
      if (!await confirmer("Relancer « " + p.titre + " » en nouvelle manche ?\n\nLe nouveau pari est créé en brouillon, avec la réponse de chaque joueur à la clôture de celui-ci" +
        (p.config.lien === "entartage" ? "." : ", sauf les bonnes réponses.") + " Ce pari-ci ne change pas.", { ok: "Créer la nouvelle manche" })) return;
      el.disabled = true;
      try {
        const r = await api("/api/jeu/admin/relancer", { method: "POST", body: { pari: p.id } });
        await chargerEtat(true);
        S.edition = null;
        notifier("« " + r.titre + " » créé en brouillon : " + pluriel(r.repris, "réponse reprise", "réponses reprises") + (r.aRefaire ? ", " + pluriel(r.aRefaire, "joueur devra", "joueurs devront") + " choisir de nouveau" : "") + "." +
          (r.evenement ? " Le tableau contient déjà un événement le " + r.evenement.jour + " (" + r.evenement.noms.join(", ") + ") : la clôture est fixée à ce jour." : " Vérifie les dates, puis publie."), false, { succes: true, duree: 9000 });
        location.hash = "#/admin/pari/" + r.id;
      } finally {
        el.disabled = false;
      }
    },
    "clore-pari": async (el) => {
      const p = pariCourant(el);
      if (!await confirmer("Clore maintenant le pari « " + p.titre + " » ?\n\nPlus personne ne pourra parier, et les paris de tout le monde seront dévoilés.")) return;
      const res = await api("/api/jeu/admin/clore", { method: "POST", body: { pari: p.id } });
      invalider();
      await chargerEtat(true);
      notifier("Pari « " + p.titre + " » clos. " + texteBilan(res.bilan), false, { succes: true });
      vueAdmin("paris");
    },
    "rouvrir-pari": async (el) => {
      const ed = S.edition;
      const quand = ed.reouverture;
      if (!quand || (ed.datesInvalides && ed.datesInvalides.reouverture)) throw new Error("Indique une date et une heure valides.");
      if (!await confirmer("Rouvrir le pari « " + ed.titre + " » jusqu’au " + heure(dms(quand)) + " ?\n\nSon résultat et ses points sont retirés, et chaque joueur retrouve sa dernière réponse. Pendant la clôture, les paris de tout le monde étaient visibles.")) return;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/rouvrir", { method: "POST", body: { pari: ed.id, cloture: quand } });
        S.edition = null;
        S.resolution = {};
        S.apercus = {};
        invalider();
        await chargerEtat(true);
        notifier("Pari « " + ed.titre + " » rouvert jusqu’au " + heure(dms(quand)) + "." + (res.retablis ? " " + pluriel(res.retablis, "réponse de joueur rétablie", "réponses de joueurs rétablies") + "." : ""), false, { succes: true });
        location.hash = "#/admin/paris";
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "clore-anticipee": async () => {
      const ed = S.edition;
      const quand = ed.cloture_anticipee;
      if (!quand || (ed.datesInvalides && ed.datesInvalides.cloture_anticipee)) throw new Error("Indique une date et une heure valides.");
      if (!await confirmer("Clore le pari « " + ed.titre + " » au " + heure(dms(quand)) + " ?\n\nLes réponses données après cette date ne compteront pas, et les paris de tout le monde seront dévoilés.")) return;
      const res = await api("/api/jeu/admin/clore", { method: "POST", body: { pari: ed.id, date: quand } });
      S.edition = null;
      invalider();
      await chargerEtat(true);
      notifier("Pari « " + ed.titre + " » clos." + (res.rembobines ? " " + pluriel(res.rembobines, "réponse ramenée", "réponses ramenées") + " à la date de clôture." : "") + " " + texteBilan(res.bilan), false, { succes: true });
      location.hash = "#/admin/paris";
    },
    synchroniser: async () => {
      const res = await api("/api/jeu/admin/synchroniser", { method: "POST" });
      S.apercus = {};
      S.resolution = {};
      invalider();
      await chargerEtat(true);
      notifier(texteBilan(res.bilan));
      location.hash = "#/admin/paris";
    },
    "res-choix": (el) => {
      S.resolution[el.dataset.pari].option = el.dataset.option;
      vueResultat(el.dataset.pari);
    },
    "res-oui": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.oui = r.oui || [];
      const i = r.oui.indexOf(el.dataset.option);
      if (i >= 0) r.oui.splice(i, 1);
      else r.oui.push(el.dataset.option);
      vueResultat(el.dataset.pari);
    },
    "res-tout": (el) => {
      const p = pariCourant(el);
      S.resolution[p.id].oui = el.dataset.val === "1" ? p.options.map((o) => o.id) : [];
      vueResultat(p.id);
    },
    "enregistrer-resultat": async (el) => {
      const id = el.dataset.pari;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/resoudre", { method: "POST", body: { pari: id, resultat: S.resolution[id] } });
        delete S.resolution[id];
        if (S.apercus) delete S.apercus[id];
        invalider();
        await chargerEtat(true);
        notifier("Résultat enregistré : " + pluriel(res.pronos, "pari recalculé", "paris recalculés") + ".");
        location.hash = "#/admin/paris";
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "annuler-resultat": async (el) => {
      if (!await confirmer("Les points de ce pari repasseront à 0 pour tout le monde.", { titre: "Annuler le résultat ?", ok: "Annuler le résultat", annuler: "Garder le résultat", danger: true })) return;
      await api("/api/jeu/admin/annuler-resultat", { method: "POST", body: { pari: el.dataset.pari } });
      delete S.resolution[el.dataset.pari];
      invalider();
      await chargerEtat(true);
      notifier("Résultat annulé.");
      vueResultat(el.dataset.pari);
    },
    "enregistrer-tableau": async (el) => {
      const corps = lireTableau();
      // Une case d'avancement cochée ou décochée : confirmation avec ce qui va se passer et ce qu'il faut vérifier.
      if (!(await confirmerCases(corps.scrutin))) { notifier("Rien n’a été enregistré."); return; }
      el.disabled = true;
      const zoneErreurs = app.querySelector("#erreurs-tableau");
      if (zoneErreurs) zoneErreurs.innerHTML = "";
      try {
        let res = await api("/api/jeu/admin/tableau", { method: "POST", body: corps });
        if (res.erreurs) {
          el.disabled = false;
          if (zoneErreurs) {
            zoneErreurs.innerHTML = '<div class="message message-erreur"><strong>Rien n’a été enregistré : ' + pluriel(res.erreurs.length, "incohérence à corriger", "incohérences à corriger") + ".</strong><ul>" + res.erreurs.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul></div>";
            zoneErreurs.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          notifier("Rien n’a été enregistré : corrige les incohérences signalées.", true);
          return;
        }
        // Un retrait ou une déclaration va clore un pari ouvert : l'admin confirme, sinon rien n'est enregistré.
        if (res.aConfirmer) {
          const lignes = res.aConfirmer.map((i) => "« " + i.titre + " » sera clos au " + jour(dms(i.cloture)) + " (" + (i.quoi === "retrait" ? "retrait" : "déclaration") + " de " + i.candidats.join(" et ") + ").");
          const message = lignes.map((l) => "- " + l).join("\n") +
            "\n\nLes réponses données ce jour-là ou après ne compteront pas, et le résultat sera calculé tout de suite.";
          if (!await confirmer(message, { titre: "Attention, cet enregistrement va clore " + (lignes.length > 1 ? "des paris" : "un pari"), ok: "Enregistrer et clore" })) {
            el.disabled = false;
            notifier("Rien n’a été enregistré.");
            return;
          }
          corps.confirmer = true;
          res = await api("/api/jeu/admin/tableau", { method: "POST", body: corps });
          S.parisClosTitres = lignes;
        }
        S.tableau = res;
        S.tableauFrais = true;
        invalider();
        await chargerEtat(true);
        const clos = corps.confirmer && res.bilan && res.bilan.clos ? res.bilan.clos : 0;
        notifier("Tableau enregistré. " + (clos ? pluriel(clos, "pari clos", "paris clos") + " : " + S.parisClosTitres.map((l) => l.split(" sera clos")[0]).join(", ") + ". " : "") + texteBilan(res.bilan), false, { succes: true, duree: clos ? 8000 : 6000 });
        vueAdmin("candidats");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "ajouter-ligne": () => {
      const tbody = app.querySelector(".tableau-candidats tbody");
      if (!tbody) return;
      const tmp = document.createElement("tbody");
      tmp.innerHTML = ligneCandidat({ id: "", nom: "", parti: "", statut: "declare", bord: "", date_declaration: null, date_retrait: null, rallie_a: null, parrainages: null }, true);
      const tr = tmp.firstChild;
      tbody.insertBefore(tr, tbody.firstChild);
      tr.querySelector('[data-tab="nom"]').focus();
    },
    "supprimer-candidat": (el) => {
      const tr = el.closest("tr");
      if (!tr.dataset.ligneCand) { tr.remove(); majTotauxTableau(); return; }
      const oui = tr.classList.toggle("a-supprimer");
      el.textContent = oui ? "Annuler" : "Supprimer";
      if (oui) notifier("« " + tr.dataset.nomCand + " » sera supprimé à l’enregistrement du tableau.");
    },
    "importer-candidats": async (el) => {
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/import-candidats", { method: "POST" });
        S.tableau = res;
        S.tableauFrais = true;
        S.rapportCandidats = res.rapportCandidats;
        invalider();
        await chargerEtat(true);
        notifier(pluriel(res.rapportCandidats.ajoutes.length, "candidat ajouté", "candidats ajoutés") + ". " + texteBilan(res.bilan));
        vueAdmin("candidats");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "cotes-parrainages": async (el) => {
      if (S.tableau && S.tableau.candidats.some((c) => (c.statut === "declare" || c.statut === "pressenti") && c.cote_parrainages !== null) &&
        !await confirmer("Remplacer les cotes des 500 signatures de tous les candidats déclarés et pressentis ? Tes ajustements seront écrasés.")) return;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/cotes-parrainages", { method: "POST" });
        S.tableau = res;
        S.tableauFrais = true;
        S.rapportCotes = res.rapportCotes;
        invalider();
        await chargerEtat(true);
        notifier(pluriel(res.rapportCotes.lignes.length, "cote calculée", "cotes calculées") + ". " + texteBilan(res.bilan));
        vueAdmin("candidats");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "importer-sondages": async (el) => {
      if (S.tableau && S.tableau.candidats.some((c) => c.intention_t1 !== null) &&
        !await confirmer("Remplacer les intentions de vote du 1er tour par la moyenne des derniers sondages ? Tes ajustements sur les candidats trouvés dans les sondages seront écrasés.")) return;
      el.disabled = true;
      try {
        const res = await api("/api/jeu/admin/import-sondages", { method: "POST" });
        S.tableau = res;
        S.tableauFrais = true;
        S.rapportImport = res.rapport;
        invalider();
        await chargerEtat(true);
        notifier(pluriel(res.rapport.trouves.length, "intention de vote importée", "intentions de vote importées") + ". " + texteBilan(res.bilan));
        vueAdmin("candidats");
      } catch (err) {
        el.disabled = false;
        throw err;
      }
    },
    "ouvrir-calendrier": (el) => {
      const champ = el.dataset.champ;
      if (S.calendrier && S.calendrier.champ === champ) { fermerCalendrier(); return; }
      const cible = cibleDates();
      const ms = dms(cible && cible[champ]) || maintenant();
      const d = new Date(ms);
      S.calendrier = { champ: champ, annee: d.getFullYear(), mois: d.getMonth() };
      dessinerCalendrier();
    },
    "cal-mois": (el) => {
      const c = S.calendrier;
      if (!c) return;
      const d = new Date(c.annee, c.mois + Number(el.dataset.delta), 1);
      c.annee = d.getFullYear();
      c.mois = d.getMonth();
      dessinerCalendrier();
    },
    "cal-jour": (el) => {
      const c = S.calendrier;
      if (!c) return;
      const conteneur = app.querySelector('[data-champ-date="' + c.champ + '"]');
      const champJour = conteneur.querySelector('[data-date="jour"]');
      champJour.value = el.dataset.jour;
      saisieDate(champJour, true);
      fermerCalendrier();
      const heure = conteneur.querySelector('[data-date="heure"]');
      if (heure) heure.focus();
    },
    copier: async (el) => {
      const texte = el.dataset.texte;
      try {
        await navigator.clipboard.writeText(texte);
        notifier("Invitation copiée : colle-la dans ta messagerie.");
      } catch (err) {
        await boiteDialogue({
          titre: "Copie ce message",
          html: '<p class="petit discret">La copie automatique n’a pas marché : sélectionne le texte et copie-le.</p><textarea readonly rows="6" style="width:100%" data-a-copier>' + esc(texte) + "</textarea>",
          enLigne: true,
          boutons: [{ valeur: "ok", libelle: "Fermer", classe: "bouton", defaut: true }],
        });
      }
    },
    "supprimer-invitation": async (el) => {
      if (!await confirmer("Supprimer ce code ? Les comptes déjà créés avec ne sont pas touchés.")) return;
      await api("/api/jeu/admin/invitation-supprimer", { method: "POST", body: { id: el.dataset.id } });
      vueAdmin("invitations");
    },
    role: async (el) => {
      await api("/api/jeu/admin/role", { method: "POST", body: { id: el.dataset.id, role: el.dataset.role } });
      notifier(el.dataset.role === "admin" ? "Ce joueur est maintenant admin." : "Rôle d’admin retiré.");
      vueAdmin("joueurs");
    },
  };

  // ======================================================================
  // Saisies (champs modifiés sans tout redessiner)
  // ======================================================================

  const SAISIES = {
    // Nom écrit par le joueur : il remplace le choix fait dans la liste. Pas de redessin, pour garder la saisie.
    "nom-libre": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      if (el.value.trim()) {
        s.libre = el.value;
        delete s.option;
        app.querySelectorAll('.bulletins [data-action="choisir"]').forEach((b) => b.setAttribute("aria-checked", "false"));
      } else {
        delete s.libre;
      }
      const barre = app.querySelector(".action-pari");
      if (barre) barre.outerHTML = barreAction(p);
    },
    filtre: (el) => filtrer(el),
    valeur: (el) => {
      const p = pariCourant(el);
      saisieDe(p).valeur = el.value;
      const curseur = app.querySelector('[data-input="valeur-curseur"]');
      if (curseur && el.value !== "") curseur.value = el.value;
      majBarreAction(p);
    },
    "valeur-curseur": (el) => {
      const p = pariCourant(el);
      saisieDe(p).valeur = el.value;
      const champ = app.querySelector('[data-input="valeur"]');
      if (champ) champ.value = el.value;
      majBarreAction(p);
    },
    vote: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      // Le menu déclenche « input » puis « change » : un seul son.
      if (s[el.dataset.champ] !== el.value && el.value) sonCandidat(el.value);
      s[el.dataset.champ] = el.value;
      // Un nom choisi dans la liste remplace le choix libre.
      if (el.value) {
        delete s[el.dataset.champ + "_libre"];
        const libre = app.querySelector('[data-input="vote-libre"][data-champ="' + el.dataset.champ + '"]');
        if (libre) libre.value = "";
      }
      majBarreAction(p);
    },
    "vote-libre": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s[el.dataset.champ + "_libre"] = el.value;
      if (el.value.trim()) {
        s[el.dataset.champ] = "";
        const menu = app.querySelector('[data-input="vote"][data-champ="' + el.dataset.champ + '"]');
        if (menu) menu.value = "";
      }
      majBarreAction(p);
    },
    nombre: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.valeurs = s.valeurs || {};
      if (el.value === "") delete s.valeurs[el.dataset.option];
      else s.valeurs[el.dataset.option] = el.value;
      majBarreAction(p);
    },
    "ral-vers": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.rallies = s.rallies || {};
      if (el.value) s.rallies[el.dataset.option] = el.value;
      else delete s.rallies[el.dataset.option];
      majBarreAction(p);
    },
    "top-pct": (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.valeurs = s.valeurs || {};
      if (el.value === "") delete s.valeurs[el.dataset.option];
      else s.valeurs[el.dataset.option] = el.value;
      majBarreAction(p);
    },
    "res-nombre": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.valeurs = r.valeurs || {};
      if (el.value === "") delete r.valeurs[el.dataset.option];
      else r.valeurs[el.dataset.option] = el.value;
    },
    "res-issue": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.issues = r.issues || {};
      r.issues[el.dataset.option] = el.value;
      vueResultat(el.dataset.pari);
    },
    "res-rallie": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.rallies = r.rallies || {};
      r.rallies[el.dataset.option] = el.value;
    },
    score: (el) => {
      const p = pariCourant(el);
      const s = saisieDe(p);
      s.valeurs = s.valeurs || {};
      if (el.value === "") delete s.valeurs[el.dataset.option];
      else s.valeurs[el.dataset.option] = el.value;
      const t = document.getElementById("total-scores");
      if (t) t.textContent = texteTotalScores(p, s);
      majBarreAction(p);
    },
    "calc-pct": (el) => {
      const v = Number(el.value);
      document.getElementById("calc-sortie").innerHTML = nb(pointsProba(v)) + "<small>points à " + pctTxt(v) + "</small>";
    },
    "calc-ecart": (el) => {
      const v = Number(el.value);
      document.getElementById("calc-ecart-sortie").innerHTML = nb(Math.max(0, Math.round(100 - 10 * v))) + "<small>points à " + String(v).replace(".", ",") + " point" + (v >= 2 ? "s" : "") + " d’écart</small>";
    },
    "res-place": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.ordre = r.ordre || [];
      r.ordre[Number(el.dataset.i)] = el.value;
      if (app.querySelector('[data-input="res-top-pct"]')) vueResultat(el.dataset.pari);
    },
    "res-top-pct": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.valeurs = r.valeurs || {};
      if (el.value === "") delete r.valeurs[el.dataset.option];
      else r.valeurs[el.dataset.option] = el.value;
    },
    "res-valeur": (el) => { S.resolution[el.dataset.pari].valeur = el.value; },
    "tab-num": () => majTotauxTableau(),
    "res-score": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.valeurs = r.valeurs || {};
      if (el.value === "") delete r.valeurs[el.dataset.option];
      else r.valeurs[el.dataset.option] = el.value;
    },
    "tab-filtre": (el) => {
      S.filtreTableau = el.value;
      filtrerTableau();
    },
    "tab-statut": (el) => {
      S.filtreStatut = el.value;
      filtrerTableau();
    },
    "res-pct": (el) => {
      const r = S.resolution[el.dataset.pari];
      r.pourcentages = r.pourcentages || {};
      if (el.value === "") delete r.pourcentages[el.dataset.option];
      else r.pourcentages[el.dataset.option] = el.value;
    },
  };

  async function changerGuilde(el) {
    el.disabled = true;
    try {
      await api("/api/jeu/admin/guilde", { method: "POST", body: { id: el.dataset.guildeJoueur, guilde: el.value } });
      invalider();
      notifier("Guilde changée : " + el.options[el.selectedIndex].text + ".");
    } catch (err) {
      notifier(err.message, true);
    } finally {
      el.disabled = false;
    }
  }

  function majBarreAction(p) {
    const barre = app.querySelector(".action-pari");
    if (!barre) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = barreAction(p);
    barre.replaceWith(tmp.firstChild);
  }

  // Champs de l'éditeur de pari.
  function saisieEdition(el) {
    const ed = S.edition;
    if (!ed) return false;
    if (el.dataset.ed) {
      const k = el.dataset.ed;
      if (k === "lien") {
        ed.config = configParDefaut(el.value ? LIENS[el.value][1] : ed.type, el.value);
        if (el.value) ed.type = LIENS[el.value][1];
        ed.options = [];
        vueEditionPari(ed.cle);
        return true;
      }
      const avant = ed[k];
      ed[k] = el.value;
      // Nouveau pari : changer d'étape reprend ses dates (le sélecteur déclenche « input » puis « change »).
      if (k === "phase" && avant !== el.value) {
        if (!ed.id) {
          const d = datesEtape(ed.phase);
          if (d) { ed.ouverture = d.ouverture; ed.cloture = d.cloture; ed.datesInvalides = {}; }
          else notifier("Cette étape est terminée : l’ouverture et la clôture ne changent pas.", true);
        }
        vueEditionPari(ed.cle);
        return true;
      }
      if (k === "type") {
        const evt = (ed.config || {}).a_evenement;
        ed.config = configParDefaut(ed.type, "");
        if (evt) ed.config.a_evenement = evt;
        vueEditionPari(ed.cle);
      }
      if (k === "coef") ed.options.forEach((o, i) => { const a = document.getElementById("apercu-" + i); if (a) a.textContent = apercuGain(ed, o.pct); });
      return true;
    }
    if (el.dataset.edcfg) {
      ed.config = ed.config || {};
      ed.config[el.dataset.edcfg] = el.value;
      // Clôture à l'événement : le libellé et l'aide de la date changent.
      if (el.dataset.edcfg === "a_evenement" && el.type === "radio") vueEditionPari(ed.cle);
      return true;
    }
    if (el.dataset.edopt) {
      const i = Number(el.dataset.i);
      const o = ed.options[i];
      if (el.dataset.edopt === "pct") {
        o.pct = el.value === "" ? null : el.value;
        const a = document.getElementById("apercu-" + i);
        if (a) a.textContent = apercuGain(ed, o.pct);
        const t = document.getElementById("total-cotes");
        if (t) t.textContent = pctTxt(Math.round(ed.options.reduce((x, y) => x + (Number(String(y.pct).replace(",", ".")) || 0), 0) * 10) / 10);
      } else {
        o.label = el.value;
      }
      return true;
    }
    return false;
  }

  // ======================================================================
  // Formulaires
  // ======================================================================

  function erreurForm(form, message) {
    const z = form.querySelector(".erreur-form");
    if (z) z.innerHTML = message ? '<div class="message message-erreur">' + esc(message) + "</div>" : "";
  }

  const FORMULAIRES = {
    connexion: async (f) => {
      const email = f.email.value.trim();
      const mdp = f.mdp.value;
      if (!email || !mdp) return erreurForm(f, "Renseigne ton email et ton mot de passe.");
      try {
        await pb.collection("users").authWithPassword(email, mdp);
        invalider();
        aller("#/paris");
      } catch (err) {
        erreurForm(f, err.status === 429 ? "Trop de tentatives : patiente une minute." : "Email ou mot de passe incorrect.");
      }
    },
    inscription: async (f) => {
      const corps = {
        code: f.code ? f.code.value.trim() : "",
        pseudo: f.pseudo.value.trim(),
        email: f.email.value.trim(),
        motDePasse: f.mdp.value,
        guilde: S.inscriptionGuilde || "",
      };
      if (!corps.guilde) return erreurForm(f, "Choisis ta guilde.");
      try {
        await api("/api/jeu/inscription", { method: "POST", body: corps });
        await pb.collection("users").authWithPassword(corps.email, corps.motDePasse);
        S.inscriptionGuilde = "";
        notifier("Bienvenue dans le jeu !");
        aller("#/paris");
      } catch (err) {
        erreurForm(f, err.message);
      }
    },
    pseudo: async (f) => {
      const pseudo = f.pseudo.value.trim().replace(/\s+/g, " ");
      if (pseudo.length < 2 || pseudo.length > 30) return erreurForm(f, "Le pseudo doit faire entre 2 et 30 caractères.");
      try {
        const res = await api("/api/jeu/pseudo", { method: "POST", body: { pseudo: pseudo } });
        invalider();
        notifier(res.inchange ? "C’est déjà ton pseudo." : "Tu t’appelles désormais " + res.pseudo + ".");
        await vueProfil();
      } catch (err) {
        erreurForm(f, err.message);
      }
    },
    motdepasse: async (f) => {
      const ancien = f.ancien.value;
      const nouveau = f.nouveau.value;
      if (nouveau.length < 10) return erreurForm(f, "Le nouveau mot de passe doit faire au moins 10 caractères.");
      const moi = pb.authStore.record;
      try {
        await pb.collection("users").update(moi.id, { oldPassword: ancien, password: nouveau, passwordConfirm: nouveau });
        await pb.collection("users").authWithPassword(moi.email, nouveau);
        f.reset();
        erreurForm(f, "");
        notifier("Mot de passe changé.");
      } catch (err) {
        erreurForm(f, "Le mot de passe actuel est incorrect.");
      }
    },
    candidat: async (f) => {
      await api("/api/jeu/admin/candidat", { method: "POST", body: { nom: f.nom.value, parti: f.parti.value, statut: "declare" } });
      await chargerEtat(true);
      S.tableau = null;
      notifier("Candidat ajouté.");
      vueAdmin("candidats");
    },
    invitation: async (f) => {
      const res = await api("/api/jeu/admin/invitation", { method: "POST", body: { utilisations_max: f.utilisations_max.value, note: f.note.value } });
      notifier("Code créé : " + res.code);
      vueAdmin("invitations");
    },
  };

  // ======================================================================
  // Écouteurs
  // ======================================================================

  document.addEventListener("click", async (ev) => {
    const el = ev.target.closest("[data-action]");
    if (!el || !app.contains(el)) return;
    const action = ACTIONS[el.dataset.action];
    if (!action) return;
    ev.preventDefault();
    try {
      await action(el, ev);
    } catch (err) {
      notifier(err.message, true);
    }
  });

  // En phase de capture, avant les actions : un clic hors du champ de date ferme le calendrier.
  document.addEventListener("click", (ev) => {
    if (S.calendrier && !ev.target.closest(".champ-date")) fermerCalendrier();
  }, true);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && S.calendrier) {
      const bouton = app.querySelector('[data-champ-date="' + S.calendrier.champ + '"] .bouton-calendrier');
      fermerCalendrier();
      if (bouton) bouton.focus();
    }
  });

  document.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.dataset && el.dataset.input && SAISIES[el.dataset.input]) {
      try { SAISIES[el.dataset.input](el); } catch (err) { notifier(err.message, true); }
      return;
    }
    if (el.dataset && el.dataset.date) { saisieDate(el, false); return; }
    if (el.dataset && (el.dataset.ed || el.dataset.edcfg || el.dataset.edopt)) saisieEdition(el);
    if (el.closest && el.closest(".tableau-candidats")) majControlesTableau();
  });

  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el.tagName === "SELECT" && el.dataset && el.dataset.input && SAISIES[el.dataset.input]) SAISIES[el.dataset.input](el);
    if (el.dataset && (el.dataset.ed === "type" || el.dataset.ed === "lien" || el.dataset.ed === "phase" || el.dataset.ed === "statut" || el.dataset.edcfg)) saisieEdition(el);
    if (el.dataset && el.dataset.date) saisieDate(el, true);
    if (el.dataset && el.dataset.guildeJoueur) changerGuilde(el);
    if (el.dataset && el.dataset.calEstimee && S.calEdit) S.calEdit.estimees[el.dataset.calEstimee] = el.checked;
    if (el.dataset && el.dataset.edPrevenir !== undefined && S.edition) S.edition.prevenir = el.checked;
    if (el.dataset && el.dataset.prefMail) preferenceMail(el);
    if (el.dataset && el.dataset.horsGuilde) horsGuilde(el);
    if (el.closest && (el.closest(".tableau-candidats") || el.dataset.etape)) majControlesTableau();
  });

  document.addEventListener("submit", async (ev) => {
    const f = ev.target.closest("form[data-form]");
    if (!f) return;
    ev.preventDefault();
    const bouton = f.querySelector('button[type="submit"]');
    if (bouton) bouton.disabled = true;
    try {
      await FORMULAIRES[f.dataset.form](f);
    } catch (err) {
      erreurForm(f, err.message);
      notifier(err.message, true);
    } finally {
      if (bouton && document.body.contains(bouton)) bouton.disabled = false;
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !pb.authStore.isValid) return;
    if (Date.now() - S.etatLe > 60000 && /^#\/(paris|classement)?/.test(location.hash || "#/paris") && !S.edition) {
      invalider();
      router();
    }
  });

  window.addEventListener("hashchange", router);

  // Bouton de l'en-tête : ouvre le réglage des volumes.
  const boutonSon = document.getElementById("bouton-son");
  const panneauSon = document.getElementById("reglage-son");
  const curseurMusique = document.getElementById("volume-musique");
  const curseurBruitages = document.getElementById("volume-bruitages");
  function majBoutonSon() {
    const muet = !Volumes.musique && !Volumes.bruitages;
    boutonSon.classList.toggle("muet", muet);
    boutonSon.setAttribute("aria-expanded", String(!panneauSon.hidden));
    curseurMusique.value = Volumes.musique;
    curseurBruitages.value = Volumes.bruitages;
    document.getElementById("valeur-musique").textContent = Banque.musique.length ? (Volumes.musique ? Volumes.musique + " %" : "coupée") : "aucune";
    document.getElementById("valeur-bruitages").textContent = Volumes.bruitages ? Volumes.bruitages + " %" : "coupés";
    curseurMusique.disabled = !Banque.musique.length;
    // Plusieurs morceaux : le titre en cours et le bouton « Morceau suivant ».
    const plusieurs = Banque.musique.length > 1;
    document.getElementById("musique-suivante-zone").hidden = !plusieurs;
    const enCours = Musique.enCours();
    document.getElementById("musique-titre").textContent = enCours && Volumes.musique ? "En cours : " + nomMorceau(enCours) : "";
    document.getElementById("musique-suivante").disabled = !plusieurs || !Volumes.musique;
  }
  function fermerPanneauSon() {
    if (panneauSon.hidden) return;
    panneauSon.hidden = true;
    majBoutonSon();
  }
  boutonSon.addEventListener("click", () => {
    panneauSon.hidden = !panneauSon.hidden;
    majBoutonSon();
    if (!panneauSon.hidden) (Banque.musique.length ? curseurMusique : curseurBruitages).focus();
  });
  curseurMusique.addEventListener("input", () => {
    Volumes.regler("musique", curseurMusique.value);
    Musique.appliquer();
    majBoutonSon();
  });
  document.getElementById("musique-suivante").addEventListener("click", () => Musique.suivante());
  curseurBruitages.addEventListener("input", () => {
    Volumes.regler("bruitages", curseurBruitages.value);
    majBoutonSon();
  });
  // Un petit son à la fin du réglage, pour entendre le niveau choisi.
  curseurBruitages.addEventListener("change", () => Son.pop());
  document.addEventListener("click", (ev) => {
    if (!panneauSon.hidden && !ev.target.closest("#reglage-son") && !ev.target.closest("#bouton-son")) fermerPanneauSon();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !panneauSon.hidden) { fermerPanneauSon(); boutonSon.focus(); }
  });
  majBoutonSon();
  // Les navigateurs n'autorisent le son qu'après une première action : la musique démarre au premier clic.
  ["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => Musique.appliquer(), { once: true }));
  chargerSons();


  document.getElementById("promo-ok").addEventListener("click", () => {
    Son.pop();
    document.getElementById("promo").classList.remove("visible");
  });
  document.getElementById("promo").addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") document.getElementById("promo").classList.remove("visible");
  });

  nav.addEventListener("click", (ev) => { if (ev.target.closest("a")) Son.clic(); });

  setInterval(() => {
    document.querySelectorAll(".decompte[data-cible]").forEach((d) => { d.innerHTML = texteDecompte(d.dataset.cible); });
  }, 30000);

  document.getElementById("nom-jeu").textContent = JEU.nom;
  document.title = JEU.nom;
  if (pb.authStore.isValid) {
    pb.collection("users").authRefresh().catch(() => { pb.authStore.clear(); router(); });
  }
  router();
})();
