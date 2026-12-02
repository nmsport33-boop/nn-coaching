/* © 2026 Nathanael Neuville, NN Coaching. Tous droits réservés.
   Jauges de progression par aptitude, âge physique et tableau d'objectifs (demande de Nathanael du 02/12/2026).
   - Les résultats sont REMPLIS PAR CLAUDE (aptitudes.py, à chaque passage du déblocage) dans members/<id>.aptitudes :
       {maj, tests: {<test>: [{d:"AAAA-MM-JJ", v, sac?, complet?, src, sid?}]},
        objectifs: {titre, liste:[{id, test, titre, emoji, depart, debut?, dates:[…], cases:[{lbl, v?, sac?}]}]}}
     L'adhérent ne peut pas écrire ce champ (règles) : il le lit seulement.
   - À la fin de chaque séance, le questionnaire pose les questions de performance (bilan.perf) :
       rer = reps en réserve sur les charges ; un résultat par test présent dans la séance (Luc Léger, EAP3, grand écart…).
   - Âge physique : âge auquel le résultat est la moyenne (repères approximatifs, hommes / femmes), moyenne des tests. */
(function(){
"use strict";
const r1 = n => Math.round(n * 10) / 10;
const nb = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : null; };
/* « 5'30 », « 5:30 », « 330 » → secondes */
const secs = v => { const t = String(v ?? "").trim(); if (!t) return null; const m = t.match(/^(\d+)\s*(?:'|:|min|m)\s*(\d{1,2})?/i); if (m) return +m[1] * 60 + (+m[2] || 0); return nb(t); };
const mmss = s => s == null ? "–" : `${Math.floor(s / 60)}'${String(Math.round(s % 60)).padStart(2, "0")}`;

/* ============ Catalogue des tests ============
   sens +1 = plus c'est haut mieux c'est ; -1 = plus c'est bas mieux c'est (chrono).
   ech[sexe] = [niveau 0, niveau 100] pour la jauge. norme[sexe] = [[âge, résultat moyen]…] pour l'âge physique. */
const TESTS = {
  luc:      {apt: "endurance", nom: "Luc Léger 20 m", unite: "palier", sens: 1, ech: {F: [2, 11], H: [3, 13]},
             norme: {F: [[20, 6.5], [30, 6], [40, 5], [50, 4], [60, 3], [70, 2]], H: [[20, 9], [30, 8], [40, 7], [50, 6], [60, 4.5], [70, 3]]},
             re: /luc\s*l[ée]ger/i, q: "Dernier palier terminé en entier", pas: 1, aff: v => "palier " + String(v).replace(".", ",")},
  nage50:   {apt: "endurance", nom: "50 m nage", unite: "chrono", sens: -1, ech: {F: [120, 45], H: [110, 40]},
             re: /(test|chrono).*50 ?m|50 ?m.*(test|chrono)/i, re2: /nag|natation|crawl|brasse|piscine/i, q: "Ton chrono sur 50 m (ex. 1'12)", chrono: true, aff: mmss},
  pompes:   {apt: "force", nom: "Pompes d'affilée", unite: "reps", sens: 1, ech: {F: [0, 30], H: [0, 45]},
             norme: {F: [[25, 12], [35, 10], [45, 8], [55, 5], [65, 3]], H: [[25, 25], [35, 19], [45, 15], [55, 11], [65, 9]]},
             re: /test.*pompes|pompes.*max/i, q: "Nombre de pompes bien faites", aff: v => v + " pompes"},
  traction: {apt: "force", nom: "Tractions", unite: "reps", sens: 1, ech: {F: [0, 10], H: [0, 20]},
             re: /test.*traction|tractions?.*max/i, q: "Nombre de tractions", aff: v => v + " tractions"},
  hip:      {apt: "force", nom: "Hip thrust (6 reps)", unite: "× poids du corps", sens: 1, ech: {F: [.3, 2], H: [.5, 2.5]}, rel: true,
             aff: v => v + " kg"},
  planche:  {apt: "gainage", nom: "Planche (gainage)", unite: "s", sens: 1, ech: {F: [15, 180], H: [15, 180]},
             re: /test.*(planche|gainage)/i, q: "Temps tenu (ex. 1'20)", chrono: true, aff: mmss},
  straddle: {apt: "souplesse", nom: "Grand écart au mur", unite: "cm entre les talons", sens: 1, ech: {F: [80, 200], H: [70, 180]},
             re: /test.*(grand [ée]cart|straddle)/i, q: "Écart entre tes talons (cm)", aff: v => v + " cm"},
  flexion:  {apt: "souplesse", nom: "Flexion avant (toucher les pieds)", unite: "cm", sens: 1, ech: {F: [-20, 20], H: [-25, 15]},
             norme: {F: [[25, 6], [35, 5], [45, 4], [55, 3], [65, 1]], H: [[25, 1], [35, 0], [45, -2], [55, -3], [65, -5]]},
             re: /test.*(flexion|toucher (les|ses) pieds)/i, q: "Distance doigts-orteils en cm (0 = tu touches, + = tu dépasses)", aff: v => (v > 0 ? "+" : "") + v + " cm"},
  equilibre:{apt: "equilibre", nom: "Équilibre sur un pied, yeux fermés", unite: "s", sens: 1, ech: {F: [0, 30], H: [0, 30]},
             norme: {F: [[30, 9.5], [45, 7.3], [55, 5], [65, 2.5], [75, 1.5]], H: [[30, 9.5], [45, 7.3], [55, 5], [65, 2.5], [75, 1.5]]},
             re: /test.*[ée]quilibre/i, q: "Temps tenu yeux fermés (s)", aff: v => v + " s"},
  eap3:     {apt: "eap3", nom: "Parcours EAP3", unite: "chrono", sens: -1, ech: {F: [600, 330], H: [600, 330]},
             re: /eap3/i, q: "Parcours", chrono: true, sac: true, aff: mmss}
};
const APTS = [["endurance", "Endurance", "❤️"], ["force", "Force", "💪"], ["gainage", "Gainage", "🧱"], ["souplesse", "Souplesse", "🤸"], ["equilibre", "Équilibre", "⚖️"], ["eap3", "Épreuve pompiers", "🚒"]];
const NIVEAUX = [[0, "Éveil"], [20, "En route"], [40, "Solide"], [60, "Costaud"], [80, "Élite"]];
const niveau = p => NIVEAUX.filter(x => p >= x[0]).pop();

/* tests présents dans une séance (nom des exos, titre pour l'EAP3) */
function testsDe(s){
  const out = [], noms = (s.blocs || []).flatMap(b => (b.exos || []).map(e => e.n || ""));
  for (const [id, t] of Object.entries(TESTS)) {
    if (!t.re || !t.q) continue;
    if (id === "eap3") { if (/eap3/i.test(s.titre || "") || noms.some(n => /eap3/i.test(n))) out.push(id); continue; }
    if (noms.some(n => t.re.test(n) && (!t.re2 || t.re2.test(n)))) out.push(id);
  }
  return out;
}
/* séance avec des charges (blocs B / FIN) : on demande les reps en réserve */
const aCharges = s => (s.blocs || []).some(b => /^(B|FIN)/.test(b.code || "") && (b.exos || []).length) && !/stretch|mobilit|étirement|pilates/i.test(s.titre || "");
const RER = [["3+", "Facile : il m'en restait 3 ou plus"], ["1-2", "Parfait : il m'en restait 1 ou 2"], ["0", "À fond : 0 en réserve"], ["rate", "Je n'ai pas fini toutes les reps"], ["sans", "Pas de charges aujourd'hui"]];

/* ============ Questions de performance (questionnaire de fin de séance) ============ */
function perfHTML(sid, s, k){
  const ts = testsDe(s), ch = aCharges(s);
  if (!ts.length && !ch) return "";
  const optP = (f, v, l) => opt(k, f, v, l);
  let h = `<label class="f" style="margin-top:6px">⚡ Tes performances</label><span class="small muted">Ces réponses remplissent tes jauges de progression et ton tableau d'objectifs.</span>`;
  if (ch) h += `<label class="f">Sur tes exercices avec charge, à la dernière série ?</label><div class="opts">${RER.map(([v, l]) => optP("rer", v, l)).join("")}</div>`;
  for (const id of ts) {
    const t = TESTS[id];
    if (id === "eap3") {
      h += `<label class="f">🎒 Parcours EAP3 : poids du sac sur le dos aujourd'hui</label><div class="opts">${[0, 5, 10, 15, 20].map(x => optP("eap3_sac", String(x), x ? x + " kg" : "Sans sac")).join("")}</div>
        <label class="f">Tous les ateliers faits sans sauter d'étape ?</label><div class="opts">${optP("eap3_complet", "oui", "Oui")}${optP("eap3_complet", "non", "Pas tous")}</div>
        <label class="f">Parcours complet chronométré ? (facultatif)<input type="text" inputmode="numeric" placeholder="Ex. 6'45" data-d="${k}eap3_v" value="${esc(d(k + "eap3_v", ""))}"></label>`;
      continue;
    }
    h += `<label class="f">${esc(t.nom)} : ${esc(t.q)}<input type="${t.chrono ? "text" : "number"}" inputmode="decimal" ${t.pas ? `step="${t.pas}"` : ""} data-d="${k}${id}_v" value="${esc(d(k + id + "_v", ""))}"></label>`;
    if (id === "luc") h += `<label class="f">Navettes faites dans le palier suivant (avant d'arrêter)<input type="number" inputmode="numeric" min="0" max="15" data-d="${k}luc_n" value="${esc(d(k + "luc_n", ""))}"></label>
      <label class="f">Comment s'est passé l'arrêt ?</label><div class="opts">${optP("luc_arret", "souffle", "À bout de souffle")}${optP("luc_arret", "jambes", "Jambes lourdes")}${optP("luc_arret", "rythme", "Pas tenu le rythme du bip")}${optP("luc_arret", "douleur", "Une douleur")}</div>`;
  }
  return h;
}
/* lit les réponses ; renvoie {perf} ou {err} */
function perfLire(s, k){
  const ts = testsDe(s), g = f => S.drafts[k + f], perf = {};
  if (aCharges(s)) { if (!g("rer")) return {err: "Dis-moi comment s'est passée ta dernière série (question performances)."}; perf.rer = g("rer"); }
  for (const id of ts) {
    const t = TESTS[id];
    if (id === "eap3") { if (g("eap3_sac") == null) return {err: "Indique le poids de ton sac pour le parcours EAP3."}; if (!g("eap3_complet")) return {err: "Dis-moi si tu as fait tous les ateliers EAP3."};
      perf.eap3 = {sac: +g("eap3_sac"), complet: g("eap3_complet") === "oui"}; const c = secs(g("eap3_v")); if (c) perf.eap3.v = c; continue; }
    const raw = g(id + "_v"), v = t.chrono ? secs(raw) : nb(raw);
    if (v == null) { if (id === "luc") return {err: "Note ton palier du Luc Léger."}; continue; }
    perf[id] = {v};
    if (id === "luc") { const n = nb(g("luc_n")); if (n != null) perf.luc.navettes = n; if (g("luc_arret")) perf.luc.arret = g("luc_arret"); }
  }
  return {perf: Object.keys(perf).length ? perf : null};
}
function perfInit(k, b){ const p = b?.perf; if (!p) return;
  const set = (f, v) => { if (v != null && !((k + f) in S.drafts)) S.drafts[k + f] = v; };
  set("rer", p.rer);
  for (const [id, x] of Object.entries(p)) { if (id === "rer" || !x) continue;
    if (id === "eap3") { set("eap3_sac", String(x.sac)); set("eap3_complet", x.complet ? "oui" : "non"); if (x.v) set("eap3_v", mmss(x.v)); continue; }
    set(id + "_v", TESTS[id]?.chrono ? mmss(x.v) : x.v); if (id === "luc") { set("luc_n", x.navettes); set("luc_arret", x.arret); } }
}
function perfResume(b){ const p = b?.perf; if (!p) return "";
  const xs = [];
  if (p.rer) xs.push("Charges : " + ((RER.find(r => r[0] === p.rer) || [, p.rer])[1]).split(" :")[0].toLowerCase());
  for (const [id, x] of Object.entries(p)) { if (id === "rer" || !x || !TESTS[id]) continue;
    xs.push(id === "eap3" ? `EAP3 sac ${x.sac} kg${x.complet ? "" : " (incomplet)"}${x.v ? " · " + mmss(x.v) : ""}` : `${TESTS[id].nom} : ${TESTS[id].aff(x.v)}`); }
  return xs.length ? `<span>⚡ ${esc(xs.join(" · "))}</span>` : "";
}

/* ============ Calculs ============ */
function infos(){
  const notes = S.cur?.notes || [], pr = notes.find(n => n.id === "profil") || {}, ob = notes.filter(n => n.type === "objectifs").pop()?.reponses || {};
  const sexe = (pr.sexe || ob.sexe || "") === "F" ? "F" : (pr.sexe || ob.sexe) ? "H" : "";
  let age = nb(ob.age); const nais = pr.naissance || ob.naissance;
  if (nais) { const b = parseIso(nais), n = new Date(); age = n.getFullYear() - b.getFullYear() - ((n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) ? 1 : 0); }
  const ms = notes.filter(n => n.type === "mesure" && n.poids).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  return {sexe, age, poids: ms.length ? ms[ms.length - 1].poids : (pr.poids || nb(ob.poids))};
}
const apt = () => S.cur?.member?.aptitudes || {};
function histo(id){ return ((apt().tests || {})[id] || []).filter(x => x && x.v != null).slice().sort((a, b) => (a.d || "").localeCompare(b.d || "")); }
function valeurJauge(id, v, inf){ const t = TESTS[id]; return t.rel ? (inf.poids ? v / inf.poids : null) : v; }
function pct(id, v, inf){
  const t = TESTS[id], [lo, hi] = t.ech[inf.sexe || "F"], x = valeurJauge(id, v, inf);
  if (x == null) return null; return Math.max(0, Math.min(100, Math.round((x - lo) / (hi - lo) * 100)));
}
/* âge auquel ce résultat est la moyenne */
function ageTest(id, v, sexe){
  const tb = TESTS[id].norme?.[sexe]; if (!tb) return null;
  if (v >= tb[0][1]) return tb[0][0];
  for (let i = 1; i < tb.length; i++) { const [a0, m0] = tb[i - 1], [a1, m1] = tb[i];
    if (v >= m1) return a0 + (m0 - v) / (m0 - m1) * (a1 - a0); }
  return tb[tb.length - 1][0];
}
function agePhysique(inf){
  if (!inf.sexe || !inf.age) return null;
  const xs = [];
  for (const id of Object.keys(TESTS)) { const h = histo(id); if (!h.length) continue; const a = ageTest(id, h[h.length - 1].v, inf.sexe); if (a != null) xs.push([id, a]); }
  if (!xs.length) return null;
  const a = Math.round(xs.reduce((s, x) => s + x[1], 0) / xs.length);
  return {age: a, tests: xs.map(x => x[0]), plafond: xs.every(([id, v]) => v === TESTS[id].norme[inf.sexe][0][0])};
}
function aptitudes(inf){
  return APTS.map(([k, l, e]) => {
    const ids = Object.keys(TESTS).filter(id => TESTS[id].apt === k && histo(id).length);
    if (!ids.length) return null;
    const lines = ids.map(id => { const h = histo(id), last = h[h.length - 1], first = h[0];
      return {id, last, first, n: h.length, p: pct(id, last.v, inf), p0: pct(id, first.v, inf)}; }).filter(x => x.p != null);
    if (!lines.length) return null;
    const p = Math.round(lines.reduce((s, x) => s + x.p, 0) / lines.length), p0 = Math.round(lines.reduce((s, x) => s + x.p0, 0) / lines.length);
    return {k, l, e, p, p0, lines};
  }).filter(Boolean);
}
/* une case du tableau d'objectifs est cochée quand un résultat l'atteint */
function caseOk(o, c){
  const t = TESTS[o.test]; return histo(o.test).find(x => (c.sac == null || (x.sac ?? 0) >= c.sac) && (o.test !== "eap3" || x.complet !== false)
    && (c.v == null || (t.sens > 0 ? x.v >= c.v : x.v <= c.v))) || null;
}
/* EAP3 : on garde aussi les séances sans chrono (sac + ateliers complets) */
function histoEap3(){ return ((apt().tests || {}).eap3 || []).slice().sort((a, b) => (a.d || "").localeCompare(b.d || "")); }
function caseOkE(o, c){
  if (o.test !== "eap3") return caseOk(o, c);
  return histoEap3().find(x => x.complet !== false && (x.sac ?? 0) >= (c.sac ?? 0) && (c.v == null || (x.v != null && x.v <= c.v))) || null;
}
function objectifs(){
  const O = apt().objectifs; if (!O || !(O.liste || []).length) return null;
  const t = iso(new Date());
  const liste = O.liste.map(o => { const cs = (o.cases || []).map(c => ({...c, ok: caseOkE(o, c)})), n = cs.filter(c => c.ok).length;
    const h = o.test === "eap3" ? histoEap3() : histo(o.test), last = h[h.length - 1] || null;
    return {...o, cs, n, tot: cs.length, last, prochain: (o.dates || []).find(x => x >= t) || null, attente: o.debut && o.debut > t}; });
  const n = liste.reduce((s, o) => s + o.n, 0), tot = liste.reduce((s, o) => s + o.tot, 0);
  return {titre: O.titre || "Mes objectifs", liste, n, tot, p: tot ? Math.round(n / tot * 100) : 0};
}

/* ============ Affichage ============ */
const jour = x => x ? fmtDay(parseIso(x)) : "";
function jaugeSeg(p, p0){
  return `<div class="ap-jauge" role="img" aria-label="${p} sur 100">${[0, 1, 2, 3, 4].map(i => { const f = Math.max(0, Math.min(1, (p - i * 20) / 20));
    return `<i class="ap-s${i}"><b style="width:${f * 100}%"></b></i>`; }).join("")}${p0 != null && p0 !== p ? `<em style="left:${p0}%" title="Au départ"></em>` : ""}</div>`;
}
function ringAge(ap, inf){
  const ecart = inf.age - ap.age, size = 150, st = 12, r = (size - st) / 2, c = 2 * Math.PI * r, f = Math.max(.08, Math.min(1, ap.age / 80));
  return `<svg class="ap-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><defs><linearGradient id="apg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--a4)"/><stop offset="1" stop-color="var(--a1)"/></linearGradient></defs>
    <circle cx="75" cy="75" r="${r}" fill="none" stroke="rgba(var(--ov),.1)" stroke-width="${st}"/>
    <circle cx="75" cy="75" r="${r}" fill="none" stroke="url(#apg)" stroke-width="${st}" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 75 75)"/>
    <text x="75" y="76" text-anchor="middle" class="ap-rv">${ap.plafond ? "≤ " : ""}${ap.age}</text><text x="75" y="100" text-anchor="middle" class="ap-rl">ans</text></svg>
    <div class="ap-age-t"><span class="eyebrow">Ton âge physique</span>
      <b>${ecart >= 1 ? `${ap.plafond ? "Au moins " : ""}${ecart} an${ecart > 1 ? "s" : ""} de moins que ton âge 🎉` : ecart <= -1 ? `Ton corps peut rajeunir : on s'y met 💪` : "Pile ton âge : on vise plus jeune 😉"}</b>
      <span class="small muted">Âge réel ${inf.age} ans · calculé sur ${ap.tests.length} test${ap.tests.length > 1 ? "s" : ""} (${esc(ap.tests.map(id => TESTS[id].nom).join(", "))})</span></div>`;
}
function tableauObjectifs(O, compact){
  if (compact) return `<button class="card tap ap-acc" data-a="tab" data-v="corps" data-seg="progres">
      <div class="ap-acc-h"><span class="eyebrow">${esc(O.titre)}</span><b class="ap-pc">${O.p} %</b></div>${jaugeSeg(O.p)}
      <div class="ap-acc-l">${O.liste.map(o => `<span>${o.emoji || "🎯"} ${o.n}/${o.tot}</span>`).join("")}<span class="ap-go">Voir ›</span></div></button>`;
  return `<div class="card ap-obj"><div class="ap-obj-h"><div><span class="eyebrow">Mon tableau d'objectifs</span><b>${esc(O.titre)}</b></div><b class="ap-pc">${O.p} %</b></div>
    ${jaugeSeg(O.p)}<span class="small muted">${O.n} case${O.n > 1 ? "s" : ""} sur ${O.tot} · Nathanael remplit ton tableau après chaque séance et chaque test.</span>
    ${O.liste.map(o => `<div class="ap-ob ${o.attente ? "attente" : ""}"><div class="ap-ob-h"><span class="ap-emo">${o.emoji || "🎯"}</span><span><b>${esc(o.titre)}</b>
        <span class="small muted">${o.attente ? `À partir du ${esc(jour(o.debut))}` : o.last ? `Dernier résultat : ${esc(o.test === "eap3" ? `sac ${o.last.sac ?? 0} kg${o.last.v ? " · " + mmss(o.last.v) : ""}` : TESTS[o.test].aff(o.last.v))} (${esc(jour(o.last.d))})` : o.depart != null ? `Départ : ${esc(TESTS[o.test].aff(o.depart))}` : "Premier test à venir"}${o.prochain && !o.attente ? ` · prochain test ${esc(jour(o.prochain))}` : ""}</span></span><b class="ap-n">${o.n}/${o.tot}</b></div>
      <div class="ap-cases">${o.cs.map((c, i) => `<div class="ap-case ${c.ok ? "ok" : ""} ${i === o.cs.length - 1 ? "fin" : ""}" title="${c.ok ? "Atteint le " + esc(jour(c.ok.d)) : "À atteindre"}"><i>${c.ok ? "✓" : i === o.cs.length - 1 ? "🏆" : ""}</i><span>${esc(c.lbl)}</span>${c.ok ? `<small>${esc(jour(c.ok.d))}</small>` : ""}</div>`).join("")}</div></div>`).join("")}</div>`;
}
function vue(){
  const inf = infos(), ap = agePhysique(inf), as = aptitudes(inf), O = objectifs();
  const vide = !ap && !as.length && !O;
  return `<section class="sec ap">
    ${O ? tableauObjectifs(O) : ""}
    ${ap ? `<div class="card ap-age">${ringAge(ap, inf)}</div>` : ""}
    ${as.length ? `<div class="sec-h"><h2>Mes aptitudes</h2></div>
      ${as.map(a => { const nv = niveau(a.p), up = a.p - a.p0;
        return `<div class="card ap-apt"><div class="ap-apt-h"><span class="ap-emo">${a.e}</span><b>${esc(a.l)}</b><span class="ap-niv ap-n${NIVEAUX.indexOf(nv)}">Niv. ${NIVEAUX.indexOf(nv) + 1} · ${nv[1]}</span></div>
          ${jaugeSeg(a.p, a.p0)}
          <div class="ap-lines">${a.lines.map(x => { const d0 = x.n > 1 ? x.p - x.p0 : 0;
            return `<span class="small"><b>${esc(TESTS[x.id].nom)}</b> ${esc(TESTS[x.id].aff(x.last.v))}${x.id === "hip" && inf.poids ? ` (${String(r1(x.last.v / inf.poids)).replace(".", ",")} × ton poids)` : ""}
              <span class="muted">· ${esc(jour(x.last.d))}</span>${d0 > 0 ? ` <span class="ap-up">▲ +${d0}</span>` : d0 < 0 ? ` <span class="muted">▼ ${d0}</span>` : ""}</span>`; }).join("")}</div>
          ${up > 0 ? `<span class="small ap-up">+${up} points depuis ton premier test 🔥</span>` : ""}</div>`; }).join("")}` : ""}
    ${vide ? `<div class="card ap-vide"><span class="ap-emo">📈</span><b>Tes jauges arrivent bientôt</b><span class="small muted">Nathanael place des petits tests dans tes séances (endurance, force, souplesse, équilibre…). À chaque test, tes jauges se remplissent et ton âge physique s'affiche ici.</span></div>`
      : `<details class="px-why"><summary>Comment c'est calculé ?</summary><p>Chaque jauge va de « Éveil » à « Élite » selon tes derniers résultats (le petit trait montre ton point de départ). L'âge physique compare tes résultats à la moyenne des gens de ton sexe à chaque âge : ce sont des repères approximatifs, pas un bilan médical. Plus tu fais de tests, plus il est précis.</p></details>`}
  </section>`;
}
/* carte d'accueil : seulement s'il y a des objectifs ou un âge physique */
function carteAccueil(){
  const O = objectifs(), inf = infos(), ap = agePhysique(inf);
  if (!O && !ap) return "";
  return `<section class="sec"><div class="sec-h"><h2>Ma progression</h2>${ap ? `<span class="small ap-up">Âge physique ${ap.plafond ? "≤ " : ""}${ap.age} ans</span>` : ""}</div>
    ${O ? tableauObjectifs(O, true) : `<button class="card tap" data-a="tab" data-v="corps" data-seg="progres"><b>Voir mes jauges ›</b></button>`}</section>`;
}
/* fiche coach */
function ficheCoach(){
  const m = S.cur?.member; if (!m) return "";
  const inf = infos(), ap = agePhysique(inf), as = aptitudes(inf), O = objectifs();
  if (!ap && !as.length && !O) return `<section class="sec"><div class="sec-h"><h2>Progression</h2></div><div class="card"><span class="small muted">Pas encore de test. Ajoute un exercice dont le nom commence par « Test » (Luc Léger, pompes, planche, grand écart, équilibre, flexion avant…) : la question apparaît dans son questionnaire de fin de séance et Claude remplit ses jauges.</span></div></section>`;
  return `<section class="sec"><div class="sec-h"><h2>Progression</h2>${m.aptitudes?.maj ? `<span class="small muted">maj ${esc(new Date(m.aptitudes.maj).toLocaleString("fr-FR", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}))}</span>` : ""}</div></section>` + vue();
}
window.NNA = {TESTS, testsDe, aCharges, perfHTML, perfLire, perfInit, perfResume, vue, carteAccueil, ficheCoach, secs, mmss};
})();
