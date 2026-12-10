/* © 2026 Nathanael Neuville, NN Coaching / Fitzora. Tous droits réservés.
   Bilan postural par photos (10/12/2026), commun aux deux applis.
   4 photos (face, dos, profil gauche, profil droit), tutoriel de prise de vue, appareil photo intégré (grille, silhouette, niveau, retardateur),
   repères posés automatiquement par MediaPipe Pose Landmarker (Google, open source, Apache 2.0, calcul sur le téléphone : la photo ne part nulle part pour ça),
   repères déplaçables au doigt, lignes visuelles, mesures (degrés, mm, axe des genoux, alignement de profil).
   Trois modes :
     "lignes"  : l'adhérent NN voit ses photos et les lignes, AUCUN chiffre ni résultat (les mesures ne sont même pas calculées dans ce mode).
     "coach"   : Nathanael voit tout (chiffres, niveaux, comparaison) et écrit son analyse.
     "complet" : Fitzora, l'utilisateur voit ses résultats chiffrés et des pistes de travail.
   Données d'une vue : {vue, img (dataURL JPEG), w, h, pts {id: [x, y] entre 0 et 1}, sens (profil : 1 = regarde vers la droite de l'image), auto}.
   L'appli hôte fournit l'enregistrement (save) : ce module ne touche pas à la base. */
(function(){
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fr = (n, d = 0) => Number(n || 0).toLocaleString("fr-FR", {maximumFractionDigits: d, minimumFractionDigits: d});
const deg = r => r * 180 / Math.PI;

/* ================= les 4 vues et leurs repères (indices MediaPipe) ================= */
const VUES = {
  face: {nom: "De face", court: "Face", consigne: "Face à l'appareil, pieds écartés largeur de hanches, bras le long du corps, regard droit devant.",
    pts: [["oeilD", "Œil droit", 5], ["oeilG", "Œil gauche", 2], ["epauleD", "Épaule droite", 12], ["epauleG", "Épaule gauche", 11], ["bassinD", "Hanche droite", 24], ["bassinG", "Hanche gauche", 23],
      ["genouD", "Genou droit (milieu de la rotule)", 26], ["genouG", "Genou gauche (milieu de la rotule)", 25], ["chevilleD", "Cheville droite", 28], ["chevilleG", "Cheville gauche", 27]],
    paires: [["oeilG", "oeilD"], ["epauleG", "epauleD"], ["bassinG", "bassinD"], ["genouG", "genouD"]], base: ["chevilleG", "chevilleD"], haut: ["oeilG", "oeilD"]},
  dos: {nom: "De dos", court: "Dos", consigne: "Dos à l'appareil, même position : pieds écartés largeur de hanches, bras le long du corps, cheveux attachés.",
    pts: [["oreilleG", "Oreille gauche", 7], ["oreilleD", "Oreille droite", 8], ["epauleG", "Épaule gauche", 11], ["epauleD", "Épaule droite", 12], ["bassinG", "Hanche gauche", 23], ["bassinD", "Hanche droite", 24],
      ["genouG", "Creux du genou gauche", 25], ["genouD", "Creux du genou droit", 26], ["talonG", "Talon gauche", 29], ["talonD", "Talon droit", 30]],
    paires: [["oreilleG", "oreilleD"], ["epauleG", "epauleD"], ["bassinG", "bassinD"], ["genouG", "genouD"]], base: ["talonG", "talonD"], haut: ["oreilleG", "oreilleD"]},
  profilG: {nom: "Profil gauche", court: "Profil G", consigne: "Côté gauche vers l'appareil, regard droit devant, bras le long du corps (ne les croise pas devant le bassin).",
    pts: [["oreille", "Oreille (lobe)", 7], ["epaule", "Épaule (pointe)", 11], ["hanche", "Hanche (os sur le côté)", 23], ["genou", "Genou (côté)", 25], ["cheville", "Cheville (malléole)", 27]], cote: "G"},
  profilD: {nom: "Profil droit", court: "Profil D", consigne: "Côté droit vers l'appareil, regard droit devant, bras le long du corps.",
    pts: [["oreille", "Oreille (lobe)", 8], ["epaule", "Épaule (pointe)", 12], ["hanche", "Hanche (os sur le côté)", 24], ["genou", "Genou (côté)", 26], ["cheville", "Cheville (malléole)", 28]], cote: "D"}};
const ORDRE = ["face", "dos", "profilG", "profilD"];
const profil = v => v === "profilG" || v === "profilD";

/* ================= détection des repères (MediaPipe, chargé à la demande) ================= */
let BASE = "vendor/posture/", detecteur = null;
async function chargerDetecteur(){
  if (detecteur) return detecteur;
  detecteur = (async () => {
    const mp = await import(new URL(BASE + "vision_bundle.mjs", location.href).href);
    const fs = await mp.FilesetResolver.forVisionTasks(new URL(BASE, location.href).href.replace(/\/$/, ""));
    const opt = d => ({baseOptions: {modelAssetPath: new URL(BASE + "pose_landmarker_full.task", location.href).href, delegate: d}, runningMode: "IMAGE", numPoses: 1, minPoseDetectionConfidence: .4});
    try { return await mp.PoseLandmarker.createFromOptions(fs, opt("GPU")); } catch (e) { return await mp.PoseLandmarker.createFromOptions(fs, opt("CPU")); }
  })();
  try { return await detecteur; } catch (e) { detecteur = null; throw e; }
}
/* repères par défaut (proportions moyennes) si la détection échoue : la personne les place au doigt */
const DEFAUT = {oeilD: [.47, .1], oeilG: [.53, .1], oreilleG: [.46, .11], oreilleD: [.54, .11], epauleD: [.4, .2], epauleG: [.6, .2], bassinD: [.44, .5], bassinG: [.56, .5],
  genouD: [.45, .72], genouG: [.55, .72], chevilleD: [.45, .93], chevilleG: [.55, .93], talonD: [.46, .95], talonG: [.54, .95],
  oreille: [.5, .11], epaule: [.5, .2], hanche: [.5, .5], genou: [.5, .72], cheville: [.5, .93]};
const DEFAUT_DOS = {epauleG: [.4, .2], epauleD: [.6, .2], bassinG: [.44, .5], bassinD: [.56, .5], genouG: [.45, .72], genouD: [.55, .72], talonG: [.46, .95], talonD: [.54, .95], oreilleG: [.46, .11], oreilleD: [.54, .11]};
async function detecter(canvas, vue){
  const V = VUES[vue], pts = {}; let sens = vue === "profilD" ? -1 : 1, auto = false;
  try {
    const d = await chargerDetecteur(), r = d.detect(canvas), lm = r && r.landmarks && r.landmarks[0];
    if (lm) { auto = true;
      for (const [id, , i] of V.pts) pts[id] = [Math.min(.99, Math.max(.01, lm[i].x)), Math.min(.99, Math.max(.01, lm[i].y))];
      if (profil(vue)) sens = lm[0].x >= lm[V.cote === "G" ? 7 : 8].x ? 1 : -1; }
  } catch (e) { console.warn("posture: détection indisponible", e); }
  if (!auto) for (const [id] of V.pts) pts[id] = (vue === "dos" ? DEFAUT_DOS[id] : null) || DEFAUT[id];
  return {pts, sens, auto};
}

/* ================= mesures (jamais appelées en mode « lignes ») ================= */
// Hauteurs anthropométriques moyennes (fraction de la taille) : œil 0,936, oreille 0,925, malléole 0,039, talon (repère arrière) 0,025.
const HAUT = {oeil: .936, oreille: .925, cheville: .039, talon: .025};
const NIV = {ok: "Bon", leger: "Léger", marque: "Marqué"};
const niveau = (v, a, b) => Math.abs(v) < a ? "ok" : Math.abs(v) < b ? "leger" : "marque";
function mesurerVue(d, tailleCm){
  const V = VUES[d.vue], P = {}; if (!V || !d.pts) return [];
  for (const [id] of V.pts) if (d.pts[id]) P[id] = {x: d.pts[id][0] * d.w, y: d.pts[id][1] * d.h};
  const taille = Number(tailleCm) > 100 && Number(tailleCm) < 230 ? Number(tailleCm) : 170, approx = !(Number(tailleCm) > 100);
  const mid = (a, b) => ({x: (P[a].x + P[b].x) / 2, y: (P[a].y + P[b].y) / 2});
  let mmpx;
  if (profil(d.vue)) mmpx = taille * 10 * (HAUT.oreille - HAUT.cheville) / Math.max(1, P.cheville.y - P.oreille.y);
  else { const [h1, h2] = V.haut, [b1, b2] = V.base, top = mid(h1, h2), bot = mid(b1, b2);
    const fh = d.vue === "face" ? HAUT.oeil : HAUT.oreille, fb = d.vue === "face" ? HAUT.cheville : HAUT.talon;
    mmpx = taille * 10 * (fh - fb) / Math.max(1, bot.y - top.y); }
  const out = [], add = (k, label, val, unite, txt, niv, extra = {}) => out.push({vue: d.vue, k, label, val: unite === "mm" ? Math.round(val) : Math.round(val * 10) / 10, unite, txt, niveau: niv, approx, ...extra});
  // côté de l'image où se trouve la gauche de la personne : à droite de face, à gauche de dos
  const gaucheImage = d.vue === "face" ? 1 : -1;
  const cote = dx => (dx * gaucheImage > 0 ? "gauche" : "droite");
  const pair = (g, dd, k, label, seuils, mot) => {
    if (!P[g] || !P[dd]) return;
    const dy = (P[g].y - P[dd].y) * mmpx, haut = dy < 0 ? "gauche" : "droite";
    add(k, label, Math.abs(dy), "mm", Math.abs(dy) < 2 ? "Bien de niveau" : `${mot} ${haut === "gauche" ? "gauche" : "droite"} plus haute de ${Math.round(Math.abs(dy))} mm`, niveau(dy, ...seuils), {cote: Math.abs(dy) < 2 ? "" : haut});
  };
  if (!profil(d.vue)) {
    const [a, b] = d.vue === "face" ? ["oeilG", "oeilD"] : ["oreilleG", "oreilleD"];
    if (P[a] && P[b]) { const ang = deg(Math.atan2(P[a].y - P[b].y, Math.abs(P[a].x - P[b].x))), bas = ang > 0 ? "gauche" : "droite";
      add("tete", d.vue === "face" ? "Horizontalité du regard" : "Inclinaison de la tête", Math.abs(ang), "°", Math.abs(ang) < .3 ? "Tête droite" : `Tête penchée vers la ${bas}`, niveau(ang, 1.5, 3), {cote: Math.abs(ang) < .3 ? "" : bas}); }
    pair("epauleG", "epauleD", "epaules", "Équilibre des épaules", [8, 15], "Épaule");
    pair("bassinG", "bassinD", "bassin", "Équilibre du bassin", [5, 10], "Hanche");
    if (d.vue === "face") {
      for (const s of ["G", "D"]) { const H = P["bassin" + s], K = P["genou" + s], A = P["cheville" + s]; if (!H || !K || !A) continue;
        const a1 = Math.atan2(H.y - K.y, H.x - K.x), a2 = Math.atan2(A.y - K.y, A.x - K.x);
        let ang = Math.abs(deg(a1 - a2)); if (ang > 180) ang = 360 - ang; const dev = 180 - ang;
        const t = (K.y - H.y) / Math.max(1, A.y - H.y), xl = H.x + (A.x - H.x) * t, milieu = (P.bassinG.x + P.bassinD.x) / 2;
        const dedans = Math.abs(K.x - milieu) < Math.abs(xl - milieu);
        add("genou" + s, `Axe du genou ${s === "G" ? "gauche" : "droit"}`, dev, "°", dev < 1.5 ? "Genou dans l'axe hanche-cheville" : dedans ? `Genou qui rentre vers l'intérieur (valgus)` : `Genou qui part vers l'extérieur (varus)`,
          niveau(dev, 5, 10), {sens: dev < 1.5 ? "" : dedans ? "valgus" : "varus"}); }
    } else pair("genouG", "genouD", "genoux", "Hauteur des creux de genoux", [6, 12], "Genou");
    const base = mid(...V.base);
    if (P.epauleG && P.epauleD) { const dx = (mid("epauleG", "epauleD").x - base.x) * mmpx;
      add("axe", "Axe vertical (épaules / pieds)", Math.abs(dx), "mm", Math.abs(dx) < 5 ? "Épaules bien au-dessus des pieds" : `Haut du corps décalé vers la ${cote(dx)}`, niveau(dx, 10, 20), {cote: Math.abs(dx) < 5 ? "" : cote(dx)}); }
    if (P.bassinG && P.bassinD) { const dx = (mid("bassinG", "bassinD").x - base.x) * mmpx;
      add("axeBassin", "Bassin / pieds", Math.abs(dx), "mm", Math.abs(dx) < 5 ? "Bassin centré" : `Bassin décalé vers la ${cote(dx)}`, niveau(dx, 10, 20), {cote: Math.abs(dx) < 5 ? "" : cote(dx)}); }
  } else {
    const s = d.sens || 1, av = p => (P[p].x - P.cheville.x) * s * mmpx;
    const t = deg(Math.atan2((P.oreille.x - P.epaule.x) * s, P.epaule.y - P.oreille.y));
    add("tete", "Position de la tête", Math.abs(t), "°", Math.abs(t) < 3 ? "Oreille au-dessus de l'épaule" : t > 0 ? "Tête en avant des épaules" : "Tête en arrière des épaules", niveau(t, 8, 15), {sens: t > 0 ? "avant" : "arriere"});
    const ep = (P.epaule.x - P.hanche.x) * s * mmpx;
    add("epaule", "Épaule / hanche", Math.abs(ep), "mm", Math.abs(ep) < 8 ? "Épaule au-dessus de la hanche" : ep > 0 ? "Épaules en avant (enroulées)" : "Épaules en arrière de la hanche", niveau(ep, 25, 50), {sens: ep > 0 ? "avant" : "arriere"});
    const hb = av("hanche"), hbc = hb - 15; // le fil à plomb passe normalement un peu en avant de la malléole
    add("bassin", "Hanche / cheville", Math.abs(hb), "mm", Math.abs(hbc) < 15 ? "Bassin au-dessus des pieds" : hbc > 0 ? "Bassin poussé vers l'avant" : "Bassin en arrière des pieds", niveau(hbc, 30, 60), {sens: hbc > 0 ? "avant" : "arriere"});
    const H = P.hanche, K = P.genou, A = P.cheville, tt = (K.y - H.y) / Math.max(1, A.y - H.y), xl = H.x + (A.x - H.x) * tt, devant = (K.x - xl) * s;
    const a1 = Math.atan2(H.y - K.y, H.x - K.x), a2 = Math.atan2(A.y - K.y, A.x - K.x); let ang = Math.abs(deg(a1 - a2)); if (ang > 180) ang = 360 - ang; const dev = 180 - ang;
    add("genou", "Genou (de profil)", dev, "°", dev < 2 ? "Genou tendu, sans blocage" : devant < 0 ? "Genou en hyperextension (recurvatum)" : "Genou légèrement fléchi (flessum)", niveau(dev, 5, 10), {sens: devant < 0 ? "recurvatum" : "flessum"});
    const og = av("oreille");
    add("global", "Alignement oreille / cheville", Math.abs(og), "mm", Math.abs(og - 20) < 25 ? "Bon alignement global" : og > 20 ? "Corps penché vers l'avant" : "Corps penché vers l'arrière", niveau(og - 20, 30, 60), {sens: og > 20 ? "avant" : "arriere"});
  }
  return out;
}
const mesurer = (vues, taille) => ORDRE.flatMap(v => vues[v] ? mesurerVue(vues[v], taille) : []);

/* pistes (Fitzora, mode complet) : repères de la méthode NN, jamais un diagnostic */
function piste(m){
  if (m.niveau === "ok") return "";
  const k = m.k;
  if (k === "tete" && !profil(m.vue)) return "Souvent lié à une épaule plus haute ou à la vue. Mobilité du cou douce (inclinaisons lentes), et vérifie ton écran : en face des yeux.";
  if (k === "tete") return "Rentre le menton (double menton, 10 × 5 s), extension du haut du dos sur une chaise, et remonte ton écran à hauteur des yeux.";
  if (k === "epaules") return "Côté haut : étire le trapèze supérieur. Côté bas : renforce le bas des trapèzes (Y couché sur le ventre). Mobilité thoracique d'abord, puis omoplates, puis coiffe.";
  if (k === "epaule") return "Ouvre la poitrine (étirement des pecs à la porte) et renforce le haut du dos : rowing, face pull, Y-T-W. Mobilité thoracique en quadrupédie avant chaque séance.";
  if (k === "bassin" && !profil(m.vue)) return "Renforce le moyen fessier du côté le plus bas (abduction couché sur le côté, pont sur une jambe) et étire le flanc du côté haut. Si ça persiste, vérifie la longueur des jambes avec un professionnel.";
  if (k === "bassin") return m.sens === "avant" ? "Bassin poussé en avant : gainage (planche, dead bug) et fessiers (pont, hip thrust). Évite de te tenir « en appui sur les hanches »." : "Renforce les abdos profonds et étire l'arrière des cuisses.";
  if (k.startsWith("genou") && m.sens === "valgus") return "Genou qui rentre : renforce le moyen fessier (marche latérale avec élastique, abduction) et garde le genou au-dessus du 2e orteil en squat et en fente.";
  if (k.startsWith("genou") && m.sens === "varus") return "Genou qui part vers l'extérieur : renforce les adducteurs (pont avec ballon entre les genoux) et travaille l'appui sur tout le pied.";
  if (k === "genou" && m.sens === "recurvatum") return "Ne verrouille pas tes genoux debout (garde-les « souples ») et renforce les ischios (pont pieds loin, soulevé de terre jambes tendues léger).";
  if (k === "genou") return "Genou fléchi debout : étire les ischios et les mollets, et vérifie ta mobilité de cheville (test genou-mur).";
  if (k === "genoux") return "Un creux de genou plus haut va souvent avec le bassin : regarde la ligne du bassin juste au-dessus.";
  if (k === "axe" || k === "axeBassin") return "Ton poids est plus sur un pied : répartis-le sur les deux pieds debout, et ajoute du travail sur une jambe (fente, step-up) en commençant par le côté faible.";
  if (k === "global") return "Gainage et renfo du dos (rowing, superman), plus la mobilité du haut du dos.";
  return "";
}

/* ================= dessin : photo + grille + lignes + points ================= */
const COUL = {ligne: "#2ee6d6", ref: "rgba(255,255,255,.55)", ok: "#3ddc84", leger: "#ffb020", marque: "#ff4d5e"};
function svgVue(d, o = {}){
  const V = VUES[d.vue], w = d.w, h = d.h, P = {}, r = Math.max(w, h) / 110, sw = Math.max(w, h) / 420;
  for (const [id] of V.pts) if (d.pts && d.pts[id]) P[id] = [d.pts[id][0] * w, d.pts[id][1] * h];
  let s = "";
  if (o.grille !== false) { const pas = h / 24;
    for (let y = pas; y < h; y += pas) s += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="rgba(255,255,255,.16)" stroke-width="${sw * .7}"/>`;
    for (let x = (w / 2) % pas; x < w; x += pas) s += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="rgba(255,255,255,.16)" stroke-width="${sw * .7}"/>`; }
  const ligne = (a, b, c = COUL.ligne, ep = 1.6, extra = "") => P[a] && P[b] ? `<line x1="${P[a][0]}" y1="${P[a][1]}" x2="${P[b][0]}" y2="${P[b][1]}" stroke="${c}" stroke-width="${sw * ep}" stroke-linecap="round" ${extra}/>` : "";
  // couleur par mesure seulement si on a le droit de voir les résultats (coach, complet)
  const cm = {}; if (o.mesures) for (const m of o.mesures) cm[m.k] = COUL[m.niveau];
  if (!profil(d.vue)) {
    const [b1, b2] = V.base; if (P[b1] && P[b2]) { const x = (P[b1][0] + P[b2][0]) / 2;
      s += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${COUL.ligne}" stroke-width="${sw * 1.2}" stroke-dasharray="${sw * 6} ${sw * 5}" opacity=".9"/>`; }
    if (d.vue === "face") for (const c of ["G", "D"]) { s += ligne("bassin" + c, "genou" + c, cm["genou" + c] || COUL.ligne, 1.1, `opacity=".8"`) + ligne("genou" + c, "cheville" + c, cm["genou" + c] || COUL.ligne, 1.1, `opacity=".8"`); }
    const kp = {oeilG: "tete", oreilleG: "tete", epauleG: "epaules", bassinG: "bassin", genouG: "genoux"};
    for (const [a, b] of V.paires) { if (!P[a] || !P[b]) continue;
      const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], L = Math.hypot(dx, dy) || 1, e = L * .12;
      const A = [P[a][0] - dx / L * e, P[a][1] - dy / L * e], B = [P[b][0] + dx / L * e, P[b][1] + dy / L * e];
      if (o.reference) { const yy = (P[a][1] + P[b][1]) / 2; s += `<line x1="${A[0]}" y1="${yy}" x2="${B[0]}" y2="${yy}" stroke="${COUL.ref}" stroke-width="${sw * .8}" stroke-dasharray="${sw * 3} ${sw * 3}"/>`; }
      s += `<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="${cm[kp[a]] || COUL.ligne}" stroke-width="${sw * 1.8}" stroke-linecap="round"/>`; }
  } else if (P.cheville) {
    const x = P.cheville[0]; s += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${COUL.ligne}" stroke-width="${sw * 1.2}" stroke-dasharray="${sw * 6} ${sw * 5}" opacity=".9"/>`;
    const ch = ["oreille", "epaule", "hanche", "genou", "cheville"].filter(k => P[k]);
    s += `<polyline points="${ch.map(k => P[k].join(",")).join(" ")}" fill="none" stroke="${COUL.ligne}" stroke-width="${sw * 1.8}" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  for (const [id, label] of V.pts) if (P[id]) s += `<g class="pst-pt${o.edit ? " ed" : ""}" data-id="${id}"><circle cx="${P[id][0]}" cy="${P[id][1]}" r="${r * (o.edit ? 3.2 : 0)}" fill="transparent"/>
    <circle cx="${P[id][0]}" cy="${P[id][1]}" r="${r}" fill="${COUL.ligne}" stroke="#fff" stroke-width="${sw}"><title>${esc(label)}</title></circle></g>`;
  return `<svg class="pst-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${s}</svg>`;
}
const figure = (d, o = {}) => `<div class="pst-fig" style="aspect-ratio:${d.w}/${d.h};width:min(100%, calc(62vh * ${d.w} / ${d.h}))"><img src="${d.img}" alt="${esc(VUES[d.vue].nom)}">${svgVue(d, o)}</div>`;

/* silhouettes guides pour l'appareil photo (contour simple, pas de visuel d'une autre marque) */
const SIL_FACE = `M50 6c6 0 10 5 10 11s-4 12-10 12-10-6-10-12 4-11 10-11zM34 33h32c6 0 9 3 10 9l5 42c0 3-4 4-5 1l-6-34v40l3 60c0 4-6 4-7 0l-6-52-6 52c-1 4-7 4-7 0l3-60V51l-6 34c-1 3-5 2-5-1l5-42c1-6 4-9 10-9z`;
const SIL_PROFIL = `M52 6c6 0 10 5 9 11 0 3 2 6 1 8l-3 1v3c-1 3-4 3-6 3l-1 3c5 2 8 6 8 12l1 36c0 3-4 3-4 0l-2-26-1 16 3 63c0 4-6 4-7 0l-4-50-3 50c0 4-6 4-6 0l1-63-1-30c0-12 4-16 9-18l-1-4c-4-3-5-7-5-12 0-6 4-11 10-11z`;
function silhouette(v){ return `<svg class="pst-sil" viewBox="0 0 100 200" preserveAspectRatio="xMidYMid meet"><path d="${profil(v) ? SIL_PROFIL : SIL_FACE}" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="1.2" stroke-dasharray="3 2" ${v === "profilD" ? `transform="translate(100 0) scale(-1 1)"` : ""}/></svg>`; }

/* ================= tutoriel ================= */
const TUTO = [
  ["👕", "Ta tenue", "Short et brassière (ou torse nu), ou des vêtements bien près du corps. Pieds nus, cheveux attachés : les repères doivent se voir (oreilles, épaules, hanches, genoux, chevilles)."],
  ["🧱", "Le lieu", "Devant un mur uni et clair, sol bien plat, bonne lumière qui vient de face (pas de fenêtre derrière toi). Rien autour de toi sur la photo."],
  ["📱", "Le téléphone", "À 2,5-3 m de toi, à hauteur du nombril, bien droit (ni penché en avant ni sur le côté : l'appli te le dit). Posé sur un meuble avec le retardateur, ou tenu par quelqu'un. Tout ton corps doit rentrer, de la tête aux pieds."],
  ["🧍", "Ta position", "Pieds écartés largeur de hanches, bras le long du corps, regard droit devant. Tiens-toi comme d'habitude : ne te redresse pas exprès, sinon le bilan ne montre pas ta vraie posture."],
  ["🔄", "Les 4 photos", "Face, dos, profil gauche, profil droit, sans bouger les pieds de place : tu tournes d'un quart de tour à chaque fois. Toujours le même endroit et la même distance pour comparer d'un bilan à l'autre."],
  ["✋", "Tu vérifies", "L'appli pose les repères toute seule. Si un point n'est pas au bon endroit, fais-le glisser avec le doigt."]];

/* ================= CSS (injecté une fois) ================= */
const CSS = `
#pst{position:fixed;inset:0;z-index:9999;background:#0b0d12;color:#f3f5f8;font-family:var(--body,system-ui,sans-serif);display:flex;flex-direction:column;overflow:hidden;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}
#pst *{box-sizing:border-box}
#pst .pst-top{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)}
#pst .pst-top b{flex:1;font-size:16px}
#pst .pst-x{background:rgba(255,255,255,.1);color:#fff;border:0;border-radius:999px;padding:7px 12px;font:inherit;font-size:13px}
#pst .pst-body{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;-webkit-overflow-scrolling:touch}
#pst .pst-bar{display:flex;gap:8px;padding:12px 14px;border-top:1px solid rgba(255,255,255,.08);flex-wrap:wrap}
#pst .pst-b{flex:1;min-width:120px;border:0;border-radius:14px;padding:13px 14px;font:inherit;font-weight:700;font-size:15px;background:#2ee6d6;color:#062a27;cursor:pointer}
#pst .pst-b.g{background:rgba(255,255,255,.1);color:#fff}
#pst .pst-b[disabled]{opacity:.4}
#pst .pst-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:6px}
#pst .pst-m{font-size:13px;color:#a9b0bc;line-height:1.45}
#pst .pst-eb{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#2ee6d6;font-weight:700}
#pst .pst-tuto{display:grid;grid-template-columns:38px 1fr;gap:4px 10px;align-items:start}
#pst .pst-tuto span{font-size:26px;grid-row:span 2}
#pst .pst-dots{display:flex;gap:6px;justify-content:center}
#pst .pst-dots i{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.25)}
#pst .pst-dots i.on{background:#2ee6d6}
#pst .pst-fig{position:relative;flex:none;margin:0 auto;background:#000;border-radius:14px;overflow:hidden}
#pst .pst-fig img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#pst .pst-svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
#pst .pst-pt.ed{cursor:grab}
#pst .pst-hint{min-height:20px;text-align:center;font-size:13px;color:#2ee6d6;font-weight:600}
#pst .pst-cam{position:relative;flex:1;background:#000;overflow:hidden}
#pst .pst-cam video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#pst .pst-cam video.mir{transform:scaleX(-1)}
#pst .pst-sil{position:absolute;left:50%;top:4%;height:92%;transform:translateX(-50%);pointer-events:none}
#pst .pst-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(255,255,255,.14) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.14) 1px,transparent 1px);background-size:100% 4.166%,8.33% 100%}
#pst .pst-axe{position:absolute;left:50%;top:0;bottom:0;border-left:2px dashed rgba(46,230,214,.8);pointer-events:none}
#pst .pst-lvl{position:absolute;left:50%;top:12px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;font-size:13px;font-weight:700;background:rgba(0,0,0,.6)}
#pst .pst-lvl.ok{color:#3ddc84}#pst .pst-lvl.ko{color:#ffb020}
#pst .pst-cd{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:120px;font-weight:800;color:#fff;text-shadow:0 4px 30px rgba(0,0,0,.8);pointer-events:none}
#pst .pst-cons{position:absolute;left:10px;right:10px;bottom:10px;background:rgba(0,0,0,.6);border-radius:12px;padding:8px 10px;font-size:13px;text-align:center}
#pst .pst-thumbs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
#pst .pst-thumbs button{background:none;border:2px solid transparent;border-radius:12px;padding:0;color:#fff;font:inherit;font-size:11px;display:flex;flex-direction:column;gap:3px;align-items:stretch}
#pst .pst-thumbs button.on{border-color:#2ee6d6}
#pst .pst-thumbs .pst-fig{border-radius:10px;width:100%!important}
#pst .pst-thumbs .vide{aspect-ratio:3/4;border-radius:10px;background:rgba(255,255,255,.06);display:flex;align-items:center;justify-content:center;font-size:22px}
#pst .pst-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07)}
#pst .pst-row:last-child{border-bottom:0}
#pst .pst-row i{width:9px;height:9px;border-radius:50%;flex:none}
#pst .pst-row .l{flex:1;display:flex;flex-direction:column;gap:2px}
#pst .pst-row .l small{color:#a9b0bc;font-size:12px}
#pst .pst-row b.v{font-size:16px;white-space:nowrap}
#pst .pst-row .av{font-size:11px;color:#a9b0bc;white-space:nowrap}
#pst .pst-piste{font-size:12px;color:#d7dce4;background:rgba(46,230,214,.08);border-radius:10px;padding:8px 10px;margin-top:4px}
#pst textarea{width:100%;min-height:110px;border-radius:12px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);color:#fff;font:inherit;font-size:14px;padding:10px}
#pst .pst-tabs{display:flex;gap:6px;overflow:auto}
#pst .pst-tabs button{border:1px solid rgba(255,255,255,.15);background:none;color:#fff;border-radius:999px;padding:7px 12px;font:inherit;font-size:13px;white-space:nowrap}
#pst .pst-tabs button.on{background:#2ee6d6;color:#062a27;border-color:#2ee6d6;font-weight:700}
#pst .pst-spin{width:42px;height:42px;border-radius:50%;border:4px solid rgba(255,255,255,.15);border-top-color:#2ee6d6;animation:pstsp 1s linear infinite;margin:20px auto}
@keyframes pstsp{to{transform:rotate(360deg)}}
#pst .pst-ok{display:inline-flex;align-self:flex-start;background:rgba(61,220,132,.14);color:#3ddc84;border-radius:999px;padding:5px 11px;font-size:13px;font-weight:700}
#pst .pst-lbl{font-size:12px;color:#a9b0bc}
`;
function css(){ if (document.getElementById("pst-css")) return; const s = document.createElement("style"); s.id = "pst-css"; s.textContent = CSS; document.head.appendChild(s); }

/* ================= état et écran ================= */
let X = null; // {mode, opts, etape, i, vues, cur, stream, ...}
function el(){ let e = document.getElementById("pst"); if (!e) { e = document.createElement("div"); e.id = "pst"; document.body.appendChild(e); } return e; }
function fermer(){ stopCam(); stopNiveau(); const e = document.getElementById("pst"); if (e) e.remove(); document.documentElement.style.overflow = ""; const cb = X && X.opts.onClose; X = null; if (cb) cb(); }
function dessiner(){ if (!X) return; const e = el(); e.innerHTML = ecran(); brancher(e); }

function ecran(){
  const o = X.opts, top = t => `<div class="pst-top"><b>${esc(t)}</b><button class="pst-x" data-p="fermer">Fermer</button></div>`;
  if (X.etape === "tuto") { const i = X.ti || 0, t = TUTO[i];
    return top("Bilan postural") + `<div class="pst-body">
      ${i === 0 ? `<div class="pst-card"><span class="pst-eb">4 photos · 5 minutes</span><b style="font-size:18px">Comment bien prendre tes photos</b>
        <span class="pst-m">${o.mode === "complet" ? "Tes repères et tes résultats s'affichent dès les 4 photos validées." : o.mode === "coach" ? "Bilan fait par toi pour l'adhérent : les chiffres s'affichent à la fin." : "Tu vois tes photos avec les lignes. Nathanael regarde les mesures et vous en parlez ensemble à ta prochaine séance."}</span></div>` : ""}
      <div class="pst-card pst-tuto"><span>${t[0]}</span><b>${i + 1}. ${esc(t[1])}</b><span class="pst-m" style="font-size:14px;grid-row:auto">${esc(t[2])}</span></div>
      ${i === 4 ? `<div class="pst-thumbs">${ORDRE.map(v => `<button disabled><div class="vide" style="font-size:12px;text-align:center;padding:4px">${esc(VUES[v].nom)}</div></button>`).join("")}</div>` : ""}
      <div class="pst-dots">${TUTO.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div></div>
      <div class="pst-bar">${i ? `<button class="pst-b g" data-p="tuto" data-v="${i - 1}">Retour</button>` : ""}${i < TUTO.length - 1 ? `<button class="pst-b" data-p="tuto" data-v="${i + 1}">Suivant</button>` : `<button class="pst-b" data-p="go">C'est parti</button>`}</div>`; }
  if (X.etape === "cam") { const v = ORDRE[X.i], V = VUES[v];
    return top(`Photo ${X.i + 1}/4 · ${V.nom}`) + `<div class="pst-cam">${X.camErr ? `<div class="pst-body"><div class="pst-card"><b>Appareil photo indisponible ici</b><span class="pst-m">${esc(X.camErr)} Prends la photo avec l'appareil photo du téléphone puis choisis-la ci-dessous.</span></div><div class="pst-card"><b>${esc(V.nom)}</b><span class="pst-m">${esc(V.consigne)}</span></div></div>`
        : `<video playsinline muted autoplay class="${X.facing === "user" ? "mir" : ""}"></video><div class="pst-grid"></div>${silhouette(v)}<div class="pst-axe"></div>
          <div class="pst-lvl" id="pst-lvl" ${X.niveau ? "" : "hidden"}></div>${X.cd ? `<div class="pst-cd">${X.cd}</div>` : ""}<div class="pst-cons">${esc(V.consigne)} Cale-toi dans la silhouette.</div>`}</div>
      <div class="pst-bar">${X.camErr ? "" : `<button class="pst-b" data-p="shoot" data-v="10" ${X.cd ? "disabled" : ""}>⏱ Retardateur 10 s</button><button class="pst-b g" data-p="shoot" data-v="0" ${X.cd ? "disabled" : ""}>Photo</button><button class="pst-b g" data-p="flip" style="flex:0;min-width:56px" aria-label="Changer de caméra">↻</button>`}
        <label class="pst-b g" style="text-align:center">🖼️ Choisir une photo<input type="file" accept="image/*" data-pf="1" hidden></label></div>`; }
  if (X.etape === "calc") return top("Bilan postural") + `<div class="pst-body"><div class="pst-spin"></div><div class="pst-hint">${esc(X.msg || "On pose les repères…")}</div><span class="pst-m" style="text-align:center">La première fois, l'appli télécharge l'outil de détection (quelques secondes).</span></div>`;
  if (X.etape === "ajuste") { const d = X.cur;
    return top(`${VUES[d.vue].nom} · vérifie les repères`) + `<div class="pst-body">
      <div class="pst-hint" id="pst-hint">${d.auto ? "Repères posés automatiquement. Un point mal placé ? Fais-le glisser." : "Place chaque point au bon endroit en le faisant glisser."}</div>
      ${figure(d, {edit: true, mesures: null})}
      <span class="pst-m" style="text-align:center">${VUES[d.vue].pts.map(p => p[1]).join(" · ")}</span></div>
      <div class="pst-bar"><button class="pst-b g" data-p="reprendre">Reprendre</button><button class="pst-b" data-p="valider">Repères validés ✓</button></div>`; }
  if (X.etape === "fin") return finEcran(top);
  if (X.etape === "envoye") return top("Bilan postural") + `<div class="pst-body"><div class="pst-card" style="text-align:center;align-items:center"><span style="font-size:40px">✅</span><b style="font-size:18px">C'est envoyé !</b>
      <span class="pst-m">${esc(o.envoyeTexte || "Ton coach a reçu tes 4 photos. Vous regarderez le bilan ensemble.")}</span></div>
      <div class="pst-thumbs">${ORDRE.map(v => X.vues[v] ? `<button disabled>${figure(X.vues[v], {grille: false})}<span>${esc(VUES[v].court)}</span></button>` : "").join("")}</div></div>
      <div class="pst-bar"><button class="pst-b" data-p="fermer">Terminer</button></div>`;
  return "";
}

/* écran de fin / de consultation : lignes seules (adhérent) ou chiffres (coach, complet) */
function finEcran(top){
  const o = X.opts, voit = o.mode !== "lignes", v = X.sel || ORDRE.find(k => X.vues[k]) || "face", d = X.vues[v];
  const ms = voit ? mesurer(X.vues, o.taille) : null, avant = voit && o.precedent ? mesurer(o.precedent.vues || {}, o.taille) : null;
  const msv = ms ? ms.filter(m => m.vue === v) : null;
  const ligneMesure = m => { const a = avant && avant.find(x => x.vue === m.vue && x.k === m.k);
    return `<div><div class="pst-row"><i style="background:${COUL[m.niveau]}"></i><span class="l"><b>${esc(m.label)}</b><small>${esc(m.txt)}</small></span>
      ${a ? `<span class="av">avant ${fr(a.val, m.unite === "°" ? 1 : 0)}${m.unite === "°" ? "°" : " mm"}</span>` : ""}<b class="v">${fr(m.val, m.unite === "°" ? 1 : 0)}${m.unite === "°" ? "°" : " mm"}</b></div>
      ${o.mode === "complet" && piste(m) ? `<div class="pst-piste">💡 ${esc(piste(m))}</div>` : ""}</div>`; };
  const nbV = ORDRE.filter(k => X.vues[k]).length, manque = ORDRE.filter(k => !X.vues[k]);
  const synth = ms ? (() => { const a = ms.filter(m => m.niveau !== "ok"); return `<div class="pst-card"><span class="pst-eb">Synthèse</span>
      ${a.length ? `<span class="pst-m">${a.filter(m => m.niveau === "marque").length} point(s) marqué(s), ${a.filter(m => m.niveau === "leger").length} léger(s) sur ${ms.length} repères.</span>${a.sort((x, y) => (y.niveau === "marque") - (x.niveau === "marque")).slice(0, 5).map(m => `<span class="pst-m">• <b style="color:${COUL[m.niveau]}">${esc(VUES[m.vue].court)}</b> ${esc(m.txt)}</span>`).join("")}`
        : `<span class="pst-m">Tous les repères sont dans les normes. Belle posture !</span>`}
      ${ms.some(m => m.approx) ? `<span class="pst-m">Taille non renseignée : les mm sont calculés pour 1,70 m (les degrés restent justes).</span>` : ""}</div>`; })() : "";
  return top(o.titre || "Bilan postural") + `<div class="pst-body">
    ${o.mode === "lignes" && !o.consulter ? `<span class="pst-ok">Repères validés</span>` : ""}
    <div class="pst-thumbs">${ORDRE.map(k => X.vues[k] ? `<button class="${k === v ? "on" : ""}" data-p="sel" data-v="${k}">${figure(X.vues[k], {grille: false})}<span>${esc(VUES[k].court)}</span></button>`
      : `<button ${o.consulter ? "disabled" : `data-p="refaire" data-v="${k}"`}><div class="vide">＋</div><span>${esc(VUES[k].court)}</span></button>`).join("")}</div>
    ${d ? figure(d, {mesures: msv, reference: voit, edit: !!o.editable}) : ""}
    ${d && o.editable ? `<div class="pst-hint" id="pst-hint">Tu peux déplacer un point : les chiffres se recalculent.</div>` : ""}
    ${msv ? `<div class="pst-card"><span class="pst-eb">${esc(VUES[v].nom)}</span>${msv.map(ligneMesure).join("")}</div>${synth}` : ""}
    ${o.mode === "lignes" ? `<div class="pst-card"><span class="pst-m">${esc(o.lignesTexte || "Les lignes montrent tes repères : yeux, épaules, bassin, genoux et l'axe de ton corps. Ton coach analyse le bilan et vous en parlez ensemble.")}</span></div>` : ""}
    ${o.mode === "complet" && ms ? `<div class="pst-card"><span class="pst-m">Repères visuels indicatifs, pas un diagnostic médical. Une douleur ou un doute : demande l'avis d'un professionnel de santé. Refais ton bilan toutes les 4 à 6 semaines, au même endroit, pour voir ta progression.</span></div>` : ""}
    ${o.mode === "coach" ? `<div class="pst-card"><span class="pst-eb">Ton analyse (vue par toi seul)</span><textarea data-pa="1" placeholder="Ce que tu retiens, ce qu'on travaille ensemble…">${esc(X.analyse || "")}</textarea></div>` : ""}
    ${!o.consulter && manque.length ? `<span class="pst-m" style="text-align:center">Il manque ${manque.map(k => VUES[k].nom.toLowerCase()).join(", ")} : touche ＋ pour la prendre, ou enregistre comme ça.</span>` : ""}</div>
    <div class="pst-bar">${o.consulter && !o.editable ? `<button class="pst-b" data-p="fermer">Fermer</button>`
      : `<button class="pst-b" data-p="enregistrer" ${nbV ? "" : "disabled"} ${X.saving ? "disabled" : ""}>${X.saving ? "Enregistrement…" : esc(o.boutonFin || (o.mode === "lignes" ? "Envoyer à mon coach" : "Enregistrer le bilan"))}</button>`}</div>`;
}

/* ================= interactions ================= */
function brancher(e){
  e.querySelectorAll("[data-p]").forEach(b => b.addEventListener("click", ev => { ev.preventDefault(); action(b.dataset.p, b.dataset.v); }));
  const f = e.querySelector("[data-pf]"); if (f) f.addEventListener("change", () => { if (f.files && f.files[0]) depuisFichier(f.files[0]); });
  const ta = e.querySelector("[data-pa]"); if (ta) ta.addEventListener("input", () => { X.analyse = ta.value; });
  const vid = e.querySelector("video"); if (vid && X.stream) { vid.srcObject = X.stream; vid.play().catch(() => {}); }
  const svg = e.querySelector(".pst-fig .pst-svg"); const dEdit = X.etape === "ajuste" ? X.cur : (X.etape === "fin" && X.opts.editable ? X.vues[X.sel || ORDRE.find(k => X.vues[k])] : null);
  if (svg && dEdit && svg.querySelector(".pst-pt.ed")) glisser(svg, dEdit);
  majNiveau();
}
function glisser(svg, d){
  // les gestes sont écoutés sur le cadre de la photo : le dessin peut être remplacé pendant qu'on glisse
  const fig = svg.parentNode, V = VUES[d.vue]; let id = null;
  const pos = ev => { const r = fig.getBoundingClientRect(), k = Math.min(r.width / d.w, r.height / d.h), ox = (r.width - d.w * k) / 2, oy = (r.height - d.h * k) / 2;
    return [Math.min(.995, Math.max(.005, (ev.clientX - r.left - ox) / k / d.w)), Math.min(.995, Math.max(.005, (ev.clientY - r.top - oy) / k / d.h))]; };
  const redessiner = () => { const o = X.etape === "ajuste" ? {edit: true} : {edit: true, reference: true, mesures: X.opts.mode !== "lignes" ? mesurerVue(d, X.opts.taille) : null};
    const old = fig.querySelector(".pst-svg"), nv = document.createElement("div"); nv.innerHTML = svgVue(d, o); fig.replaceChild(nv.firstChild, old); };
  fig.addEventListener("pointerdown", ev => { const g = ev.target.closest && ev.target.closest(".pst-pt"); if (!g) return; id = g.dataset.id; ev.preventDefault();
    try { fig.setPointerCapture(ev.pointerId); } catch (x) {}
    const h = document.getElementById("pst-hint"); if (h) h.textContent = (V.pts.find(p => p[0] === id) || [])[1] || ""; });
  fig.addEventListener("pointermove", ev => { if (!id) return; ev.preventDefault(); d.pts[id] = pos(ev); d.modifie = true; redessiner(); });
  const fin = () => { if (!id) return; id = null; if (X && X.etape === "fin") dessiner(); };
  fig.addEventListener("pointerup", fin); fig.addEventListener("pointercancel", fin);
  fig.style.touchAction = "none";
}

async function action(p, v){
  if (!X) return;
  if (p === "fermer") return fermer();
  if (p === "tuto") { X.ti = Number(v); return dessiner(); }
  if (p === "go") { demanderNiveau(); X.i = X.opts.depuis ? ORDRE.indexOf(X.opts.depuis) : 0; return ouvrirCam(); }
  if (p === "flip") { X.facing = X.facing === "user" ? "environment" : "user"; stopCam(); return ouvrirCam(); }
  if (p === "shoot") return declencher(Number(v));
  if (p === "reprendre") { X.cur = null; return ouvrirCam(); }
  if (p === "valider") { const d = X.cur; X.vues[d.vue] = d; X.cur = null;
    const suiv = X.seul ? -1 : ORDRE.findIndex((k, j) => j > X.i && !X.vues[k]);
    if (suiv >= 0) { X.i = suiv; return ouvrirCam(); }
    X.seul = false; X.sel = X.vues.face ? "face" : d.vue; X.etape = "fin"; return dessiner(); }
  if (p === "sel") { X.sel = v; return dessiner(); }
  if (p === "refaire") { X.i = ORDRE.indexOf(v); X.seul = true; return ouvrirCam(); }
  if (p === "enregistrer") { if (X.saving) return; X.saving = true; dessiner();
    try {
      const ms = X.opts.mode === "lignes" ? null : mesurer(X.vues, X.opts.taille);
      await X.opts.save({vues: X.vues, mesures: ms, analyse: X.analyse || "", date: X.date});
      X.saving = false; if (X.opts.mode === "lignes") { X.etape = "envoye"; return dessiner(); } return fermer();
    } catch (e) { X.saving = false; dessiner(); alerte(e && e.message ? e.message : "Enregistrement impossible pour l'instant."); }
  }
}
function alerte(t){ const e = el(), d = document.createElement("div"); d.style.cssText = "position:absolute;left:12px;right:12px;bottom:80px;background:#ff4d5e;color:#fff;border-radius:12px;padding:10px 12px;font-size:14px;z-index:2"; d.textContent = t; e.appendChild(d); setTimeout(() => d.remove(), 4500); }

/* ---------- appareil photo ---------- */
async function ouvrirCam(){
  X.etape = "cam"; X.cd = 0; X.camErr = null; dessiner();
  if (X.stream) return dessiner();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { X.camErr = "Ce navigateur ne donne pas accès à l'appareil photo."; return dessiner(); }
  try { X.stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: X.facing || "environment", width: {ideal: 1920}, height: {ideal: 1920}}}); }
  catch (e) { X.camErr = e && e.name === "NotAllowedError" ? "Accès à l'appareil photo refusé." : "Appareil photo inaccessible."; }
  if (X && X.etape === "cam") dessiner();
}
function stopCam(){ if (X && X.stream) { X.stream.getTracks().forEach(t => t.stop()); X.stream = null; } if (X && X.timer) { clearInterval(X.timer); X.timer = null; } }
function bip(f = 880, ms = 120){ try { const A = bip.ctx || (bip.ctx = new (window.AudioContext || window.webkitAudioContext)()), o = A.createOscillator(), g = A.createGain();
  o.frequency.value = f; g.gain.value = .15; o.connect(g); g.connect(A.destination); o.start(); o.stop(A.currentTime + ms / 1000); } catch (e) {} }
function declencher(sec){
  if (!sec) return capturer();
  bip(660, 60); X.cd = sec; dessiner();
  X.timer = setInterval(() => { if (!X) return; X.cd--; if (X.cd <= 0) { clearInterval(X.timer); X.timer = null; bip(1320, 250); capturer(); return; }
    bip(X.cd <= 3 ? 990 : 660, 80); const c = document.querySelector("#pst .pst-cd"); if (c) c.textContent = X.cd; }, 1000);
}
function capturer(){
  const vid = document.querySelector("#pst video"); if (!vid || !vid.videoWidth) { X.cd = 0; return dessiner(); }
  const c = document.createElement("canvas"); c.width = vid.videoWidth; c.height = vid.videoHeight; c.getContext("2d").drawImage(vid, 0, 0);
  X.cd = 0; traiter(c);
}
async function depuisFichier(file){
  try { const url = URL.createObjectURL(file), img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0); URL.revokeObjectURL(url); traiter(c); }
  catch (e) { alerte("Cette image ne s'ouvre pas. Essaie une photo JPEG ou HEIC de ton appareil."); }
}
async function traiter(src){
  const v = ORDRE[X.i]; X.etape = "calc"; X.msg = "On pose les repères…"; dessiner();
  // photo réduite (1280 px max), JPEG < 650 Ko pour la base
  const k = Math.min(1, 1280 / Math.max(src.width, src.height)), c = document.createElement("canvas");
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  let q = .82, img = c.toDataURL("image/jpeg", q); while (img.length > 650000 && q > .35) { q -= .08; img = c.toDataURL("image/jpeg", q); }
  const r = await detecter(c, v);
  if (!X) return;
  X.cur = {vue: v, img, w: c.width, h: c.height, pts: r.pts, sens: r.sens, auto: r.auto, at: Date.now()};
  X.etape = "ajuste"; dessiner();
}

/* ---------- niveau (téléphone droit) ---------- */
function demanderNiveau(){
  const go = () => { window.addEventListener("devicemotion", surMouvement); };
  try { if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") DeviceMotionEvent.requestPermission().then(s => { if (s === "granted") go(); }).catch(() => {}); else go(); } catch (e) {}
}
function stopNiveau(){ window.removeEventListener("devicemotion", surMouvement); }
function surMouvement(ev){
  const g = ev.accelerationIncludingGravity; if (!X || !g || g.x == null) return;
  const vert = Math.max(.1, Math.abs(g.y)), roulis = Math.abs(deg(Math.atan2(g.x, vert))), tangage = Math.abs(deg(Math.atan2(g.z, vert)));
  X.niveau = {roulis, tangage}; majNiveau();
}
function majNiveau(){
  const e = document.getElementById("pst-lvl"); if (!e || !X || !X.niveau) return; e.hidden = false;
  const {roulis, tangage} = X.niveau, ok = roulis < 2 && tangage < 6;
  e.className = "pst-lvl " + (ok ? "ok" : "ko");
  e.textContent = ok ? "✓ Téléphone bien droit" : roulis >= 2 ? "Redresse le téléphone (penché sur le côté)" : "Redresse le téléphone (penché en avant/arrière)";
}

/* ================= API ================= */
window.NNPosture = {
  VUES, ORDRE, mesurer, mesurerVue, svgVue, figure, piste, TUTO,
  /* opts : {mode: "lignes"|"coach"|"complet", base, taille, save(bilan) → Promise, onClose, titre, boutonFin, envoyeTexte, lignesTexte, precedent: {vues}} */
  nouveau(opts){ css(); X = {opts, etape: "tuto", ti: 0, i: 0, vues: {}, facing: "environment", date: new Date().toISOString().slice(0, 10)}; if (opts.base) BASE = opts.base;
    document.documentElement.style.overflow = "hidden"; dessiner(); if (window.requestIdleCallback) requestIdleCallback(() => chargerDetecteur().catch(() => {})); },
  /* consulter un bilan existant : opts + {vues, analyse, editable (points déplaçables + bouton d'enregistrement)} */
  ouvrir(opts){ css(); if (opts.base) BASE = opts.base;
    X = {opts: {...opts, consulter: true}, etape: "fin", vues: JSON.parse(JSON.stringify(opts.vues || {})), analyse: opts.analyse || "", sel: null, date: opts.date};
    document.documentElement.style.overflow = "hidden"; dessiner(); },
  prechauffer(base){ if (base) BASE = base; return chargerDetecteur(); },
  fermer
};
})();
