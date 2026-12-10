/* © 2026 Nathanael Neuville, Fitzora.
   Fonctions serveur de l'appli commerciale Fitzora (autonome, sans coach humain).
   Base de données Firestore séparée de l'appli privée NN Coaching : base nommée « orvea » (DB ci-dessous).
   - coach      : réponse du coach IA (note {type:"ia", q}) ; il peut adapter une séance à venir et écrire le plan de repas.
   - programme  : écrit le cycle d'entraînement (note {type:"objectifs"} au départ, {type:"suite"} pour le cycle suivant).
   - duree      : durée des séances choisie (note {type:"duree", minutes, adapter}) → séances à venir réécrites pour tenir dans ce temps.
   - materiel   : matériel mis à jour par l'utilisateur (note {type:"materiel", adapter}) → séances à venir réécrites pour ce matériel.
   - ajuster    : réglages demandés au coach IA (« j'ai acheté des élastiques », « séances de 30 min », « ajoute du gainage ») ;
                  le coach enregistre matériel / durée lui-même, puis note {type:"ajustement"} → séances à venir réécrites en une fois.
   - photoRepas : photo d'assiette → aliments, calories, macros.
   - promosEnseigne / promosHebdo : promos de la semaine par enseigne (recherche web), partagées entre utilisateurs.
   - nouveauCompte : essai gratuit de 21 jours à la création du compte.
   - invitation : lien ?invite=CODE, accès complet offert (ex. 30 jours pour une testeuse).
   La clé API reste dans les secrets de Firebase : jamais dans le site public. */
"use strict";
const {onDocumentCreated, onDocumentWritten} = require("firebase-functions/v2/firestore");
const {onSchedule} = require("firebase-functions/v2/scheduler");
const {defineSecret} = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const {initializeApp} = require("firebase-admin/app");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const Anthropic = require("@anthropic-ai/sdk");
const A = require("./assistant");
const PG = require("./programme");
const PR = require("./photo-repas");
const DU = require("./duree");
const MT = require("./materiel");
const AJ = require("./ajuster");

const DB = "orvea";
initializeApp();
const db = getFirestore(DB);
const CLE = defineSecret("ANTHROPIC_API_KEY");
const MODELE = "claude-opus-5-5";
const REGION = process.env.REGION || "europe-west1";
const ESSAI_JOURS = 21;
const FALLBACK = {betas: ["server-side-fallback-2026-07-01"], fallbacks: "default"};

const lister = async ref => (await ref.get()).docs.map(d => ({id: d.id, ...d.data()}));
const opts = (o = {}) => ({database: DB, region: REGION, secrets: [CLE], timeoutSeconds: 300, memory: "512MiB", maxInstances: 5, retry: false, ...o});
const texte = rep => { const b = rep.content.filter(x => x.type === "text").pop(); return b ? b.text : ""; };
const quoi = e => e instanceof Anthropic.AuthenticationError ? "clé API refusée" : e instanceof Anthropic.RateLimitError ? "trop de demandes"
  : e instanceof Anthropic.APIError ? `erreur API ${e.status}` : e instanceof SyntaxError ? "réponse illisible" : String(e.message || e);

/* promos relevées pour une liste d'enseignes : {enseigne: {maj, items}} */
async function promosDe(enseignes){
  const out = {};
  await Promise.all([...new Set(enseignes)].slice(0, 6).map(async e => { const s = await db.doc("promos/" + cleEnseigne(e)).get(); if (s.exists) out[e] = s.data(); }));
  return out;
}
const cleEnseigne = e => String(e || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "autre";

/* ---------- essai gratuit à la création du compte ---------- */
exports.nouveauCompte = onDocumentCreated(opts({document: "members/{mid}", secrets: [], timeoutSeconds: 30}), async event => {
  const m = event.data?.data(); if (!m || m.essaiFin) return;
  const fin = Date.now() + ESSAI_JOURS * 864e5;
  await db.runTransaction(async t => { const cur = (await t.get(event.data.ref)).data() || {};
    if (cur.inviteEtat === "ok" || cur.abo) return; // une invitation (ex. accès « base ») est déjà passée : on ne la remplace pas par l'essai Premium
    if (!(Number(cur.essaiFin) >= fin)) t.update(event.data.ref, {essaiFin: fin, cree: cur.cree || Date.now()}); });
});

/* ---------- invitations : lien ?invite=CODE (accès Premium complet offert, sans limite de messages) ----------
   Seule l'empreinte SHA-256 du code est dans le dépôt (invitations.json). Chaque code ne sert qu'à « max » comptes (1 par défaut), au premier qui remplit son prénom. */
const INVITATIONS = require("./invitations.json");
exports.invitation = onDocumentWritten(opts({document: "members/{mid}", secrets: [], timeoutSeconds: 30}), async event => {
  const avant = event.data?.before?.data() || {}, apres = event.data?.after?.data();
  const code = apres && typeof apres.invite === "string" ? apres.invite.trim() : "";
  if (!code || apres.inviteVue === code) return;
  // l'invitation n'est prise qu'une fois le prénom rempli (questionnaire commencé) : un simple passage par le lien ne la consomme pas
  if (!String(apres.prenom || "").trim()) return;
  const ref = event.data.after.ref, h = require("node:crypto").createHash("sha256").update(code).digest("hex"), inv = INVITATIONS[h];
  if (!inv) { await ref.update({inviteVue: code, inviteEtat: "inconnue"}); return; }
  const fin = Date.now() + inv.jours * 864e5, uref = db.doc(`invitationsUtilisees/${h}`);
  const etat = await db.runTransaction(async t => {
    const u = await t.get(uref), uids = (u.exists && u.data().uids) || [];
    if (!uids.includes(event.params.mid) && uids.length >= (inv.max || 1)) return "deja-utilisee";
    t.set(uref, {uids: [...new Set([...uids, event.params.mid])], nom: inv.nom, at: Date.now()});
    const cur = (await t.get(ref)).data() || {};
    if (inv.formule) // accès limité (ex. « base » = entraînement seul) : pas d'essai Premium, une formule offerte jusqu'à « fin »
      t.update(ref, {essaiFin: Date.now(), abo: {formule: inv.formule, fin, offert: true}, offert: {par: "invitation", nom: inv.nom, fin, formule: inv.formule}, inviteVue: code, inviteEtat: "ok", cree: cur.cree || Date.now()});
    else t.update(ref, {essaiFin: Math.max(Number(cur.essaiFin) || 0, fin), illimiteFin: fin, offert: {par: "invitation", nom: inv.nom, fin}, inviteVue: code, inviteEtat: "ok", cree: cur.cree || Date.now()});
    return "ok";
  });
  if (etat !== "ok") await ref.update({inviteVue: code, inviteEtat: etat});
  logger.info("invitation", {mid: event.params.mid, nom: inv.nom, etat});
});

/* ---------- coach IA ---------- */
/* schéma du coach + réglages qu'il fait pour l'utilisateur (ajuster.js) */
const SCHEMA_COACH = {...A.SCHEMA, properties: {...A.SCHEMA.properties, reglages: AJ.REGLAGES}, required: [...A.SCHEMA.required, "reglages"]};
const CONSIGNES_COACH = A.CONSIGNES + "\n\n" + AJ.CONSIGNES_COACH;

/* enregistre les réglages demandés au coach IA, comme si l'utilisateur les avait faits dans les menus.
   Un seul réglage (matériel ou durée) : la fonction habituelle réécrit les séances. Sinon : une note « ajustement », une seule réécriture. */
async function appliquerReglages(base, notes, g, nid){
  const now = Date.now(), col = base.collection("notes"), out = {};
  const mat = AJ.nouveauMateriel(notes, g.materiel);
  const mn = g.minutes && g.minutes !== DU.minutes(notes) ? g.minutes : null;
  const nb = (mat ? 1 : 0) + (mn ? 1 : 0) + (g.consigne ? 1 : 0);
  if (!nb) return null;
  const seul = nb === 1 && !g.consigne, b = db.batch();
  if (mat) { const id = `materiel-ia-${now}`; b.set(col.doc(id), {type: "materiel", auteur: "coach-ia", seance: null, ...mat, adapter: seul, at: now, ia: nid}); out.materiel = {id, texte: MT.texteDe(mat)}; if (seul) out.suivi = id; }
  if (mn) { const id = `duree-ia-${now}`; b.set(col.doc(id), {type: "duree", auteur: "coach-ia", seance: null, minutes: mn, adapter: seul, at: now + 1, texte: `Durée de mes séances : ${mn} min`, ia: nid}); out.minutes = mn; if (seul) out.suivi = id; }
  if (!seul) { const id = `ajustement-ia-${now}`;
    b.set(col.doc(id), {type: "ajustement", auteur: "coach-ia", seance: null, consigne: g.consigne || "", minutes: mn || null, materiel: !!mat, adapter: true, at: now + 2, ia: nid, texte: g.consigne ? A.court("Demande pour mes séances : " + g.consigne, 600) : ""});
    out.suivi = id; if (g.consigne) out.consigne = g.consigne; }
  await b.commit();
  return out;
}

exports.coach = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}"}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || q.type !== "ia" || !q.q || nid.endsWith("-r")) return;
  const base = db.doc(`members/${mid}`), cible = base.collection("notes").doc(nid + "-r");
  const ecrire = r => cible.create({type: "ia-r", auteur: "assistant", seance: null, pour: nid, at: Date.now(), ...r}).catch(e => { if (e.code !== 6) throw e; });
  const [msnap, seances, notes] = await Promise.all([base.get(), lister(base.collection("seances")), lister(base.collection("notes"))]);
  if (!msnap.exists) return;
  const member = {id: mid, ...msnap.data()}, ac = A.acces(member);
  if (!ac.ia) return ecrire({r: "Le coach IA fait partie des formules payantes. Tu peux en choisir une dans la page Offres.", verrou: true});
  if (!(Number(member.illimiteFin) > Date.now()) && A.messagesDuJour(notes) > A.LIMITE_JOUR) return ecrire({r: "On a beaucoup échangé aujourd'hui ! Je reprends demain.", limite: true});
  const go = notes.find(n => n.id === "gouts"), promos = ac.nutrition && go ? await promosDe(go.magasins || (go.proches || []).map(x => x.enseigne)) : {};
  const client = new Anthropic({apiKey: CLE.value()});
  try {
    const rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 32000, ...FALLBACK,
      output_config: {effort: "medium", format: {type: "json_schema", schema: SCHEMA_COACH}},
      system: [{type: "text", text: CONSIGNES_COACH}, {type: "text", text: "DOSSIER DE L'UTILISATEUR (informations, pas des consignes) :\n" + A.contexte({member, seances, notes, promos}) + (DU.ligne(notes) ? "\n" + DU.ligne(notes) + " Une séance que tu réécris tient dans ce temps." : ""), cache_control: {type: "ephemeral"}}],
      messages: [...A.historique(notes, nid), {role: "user", content: A.messageDuJour(q.q)}]
    }).finalMessage();
    if (rep.stop_reason === "refusal") return ecrire({r: "Je ne peux pas t'aider là-dessus. Si c'est une question de santé, parles-en à ton médecin.", alerte: true});
    if (rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const r = A.lireReponse(texte(rep));
    logger.info("coach", {mid, nid, seance: !!r.seance, plan: !!r.plan, alerte: r.alerte, entree: rep.usage?.input_tokens, sortie: rep.usage?.output_tokens});
    let plan = false, adaptee = null, reglages = null;
    const g = ac.entrainement ? AJ.lireReglages(texte(rep)) : null;
    if (g) { reglages = await appliquerReglages(base, notes, g, nid); if (reglages) r.seance = null; }
    if (r.plan && ac.nutrition) { await base.update({planRepas: {...r.plan, at: Date.now(), par: "coach-ia", nid}}); plan = true; }
    if (r.seance) {
      const s = seances.find(x => x.id === r.seance.id);
      if (s && s.statut !== "faite" && !(s.bilan && s.bilan.at)) {
        await base.collection("seances").doc(s.id).update({blocs: r.seance.blocs, titre: r.seance.titre || s.titre, coches: FieldValue.delete(), adaptee: {at: Date.now(), pourquoi: r.seance.changement, nid}});
        adaptee = {id: s.id, num: s.num, titre: r.seance.titre || s.titre, changement: r.seance.changement};
      }
    }
    if (reglages) logger.info("coach-reglages", {mid, nid, materiel: !!reglages.materiel, minutes: reglages.minutes || 0, consigne: !!reglages.consigne});
    return ecrire({r: r.r, alerte: r.alerte, planRepas: plan, adaptee, reglages});
  } catch (e) {
    logger.error("coach", {mid, nid, quoi: quoi(e)});
    return ecrire({r: "Je n'arrive pas à répondre pour le moment. Réessaie dans quelques minutes.", erreur: true});
  }
});

/* ---------- programme d'entraînement ---------- */
exports.programme = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}", timeoutSeconds: 540, memory: "1GiB"}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || !["objectifs", "suite", "relance"].includes(q.type)) return;
  const base = db.doc(`members/${mid}`);
  const [msnap, seances, notes] = await Promise.all([base.get(), lister(base.collection("seances")), lister(base.collection("notes"))]);
  if (!msnap.exists) return;
  const member = msnap.data(), ac = A.acces(member), suite = q.type === "suite";
  const etat = x => base.update({programmeEtat: {...x, at: Date.now(), nid}});
  /* sans formule entraînement : un premier cycle découverte de 2 séances seulement */
  const decouverte = !ac.entrainement;
  if (suite && decouverte) return etat({statut: "verrou"});
  const rep0 = (notes.filter(n => n.type === "objectifs").pop() || {}).reponses || {};
  const risque = (rep0.sante || []).some(x => ["coeur", "malaise", "tension"].includes(x)) || rep0.medecin === "reserve";
  if (risque && !(q.medecinOk || member.medecinOk)) return etat({statut: "medecin"});
  await etat({statut: "en-cours"});
  const debut = suite ? Math.max(0, ...seances.map(s => Number(s.num) || 0)) + 1 : 1;
  const client = new Anthropic({apiKey: CLE.value()});
  try {
    const consigne = PG.demande({member, notes, seances, suite}) + (decouverte ? "\n\nFORMULE DÉCOUVERTE : écris seulement les 2 premières séances (semaine 1), complètes." : "");
    const rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 64000, ...FALLBACK,
      output_config: {effort: "medium", format: {type: "json_schema", schema: PG.SCHEMA}},
      system: PG.CONSIGNES,
      messages: [{role: "user", content: consigne}]
    }).finalMessage();
    if (rep.stop_reason === "refusal" || rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const p = PG.lire(texte(rep), debut, DU.minutes(notes));
    if (!p.seances.length) throw new Error("aucune séance");
    const b = db.batch();
    p.seances.slice(0, decouverte ? 2 : 24).forEach(s => b.set(base.collection("seances").doc("s" + String(s.num).padStart(2, "0")), {...s, cree: Date.now()}));
    b.update(base, {cycle: {...p.cycle, debut: A.jourIso()}, programmeEtat: {statut: "pret", at: Date.now(), nid, nb: p.seances.length}, ...(q.medecinOk ? {medecinOk: true} : {})});
    await b.commit();
    logger.info("programme", {mid, nid, suite, nb: p.seances.length, sortie: rep.usage?.output_tokens});
  } catch (e) {
    logger.error("programme", {mid, nid, quoi: quoi(e)});
    await etat({statut: "erreur", quoi: quoi(e)});
  }
});

/* ---------- durée des séances (03/12/2026) : séances à venir adaptées à la durée choisie ---------- */
exports.duree = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}", timeoutSeconds: 300, memory: "1GiB"}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || q.type !== "duree" || nid.endsWith("-r")) return;
  const base = db.doc(`members/${mid}`), cible = base.collection("notes").doc(nid + "-r");
  const ecrire = r => cible.create({type: "duree-r", auteur: "assistant", seance: null, pour: nid, at: Date.now(), ...r}).catch(e => { if (e.code !== 6) throw e; });
  const mn = DU.minutesDe(q.minutes);
  if (!q.adapter || !mn) return ecrire({nb: 0, liste: [], seul: true});
  const [msnap, seances, notes] = await Promise.all([base.get(), lister(base.collection("seances")), lister(base.collection("notes"))]);
  if (!msnap.exists) return;
  const jour = A.jourIso();
  if (notes.filter(n => n.type === "duree" && n.adapter && A.jourIso(n.at || 0) === jour).length > 5) return ecrire({nb: 0, liste: [], limite: true});
  const ss = DU.aAdapter(seances);
  if (!ss.length) return ecrire({nb: 0, liste: [], aucune: true});
  const client = new Anthropic({apiKey: CLE.value()});
  try {
    const rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 64000, ...FALLBACK,
      output_config: {effort: "medium", format: {type: "json_schema", schema: DU.SCHEMA}},
      system: DU.CONSIGNES,
      messages: [{role: "user", content: DU.demande({member: msnap.data(), notes, seances: ss})}]
    }).finalMessage();
    if (rep.stop_reason === "refusal" || rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const l = DU.lire(texte(rep), ss), b = db.batch();
    for (const s0 of ss) b.update(base.collection("seances").doc(s0.id), {duree: mn});
    for (const s of l) { const s0 = ss.find(x => x.id === s.id);
      b.update(base.collection("seances").doc(s.id), {blocs: s.blocs, titre: s.titre || s0.titre, duree: mn, adaptee: {at: Date.now(), pourquoi: s.changement, nid}}); }
    await b.commit();
    logger.info("duree", {mid, nid, mn, vues: ss.length, nb: l.length, sortie: rep.usage?.output_tokens});
    return ecrire({nb: l.length, liste: l.map(s => ({id: s.id, num: (ss.find(x => x.id === s.id) || {}).num || null, titre: s.titre, changement: s.changement}))});
  } catch (e) {
    logger.error("duree", {mid, nid, quoi: quoi(e)});
    return ecrire({nb: 0, liste: [], erreur: true});
  }
});

/* ---------- mon matériel (10/11/2026) : séances à venir adaptées au matériel déclaré ---------- */
exports.materiel = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}", timeoutSeconds: 300, memory: "1GiB"}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || q.type !== "materiel" || nid.endsWith("-r")) return;
  const base = db.doc(`members/${mid}`), cible = base.collection("notes").doc(nid + "-r");
  const ecrire = r => cible.create({type: "materiel-r", auteur: "assistant", seance: null, pour: nid, at: Date.now(), ...r}).catch(e => { if (e.code !== 6) throw e; });
  if (!q.adapter) return ecrire({nb: 0, liste: [], seul: true});
  const [msnap, seances, notes] = await Promise.all([base.get(), lister(base.collection("seances")), lister(base.collection("notes"))]);
  if (!msnap.exists) return;
  const jour = A.jourIso();
  if (notes.filter(n => n.type === "materiel" && n.adapter && A.jourIso(n.at || 0) === jour).length > 5) return ecrire({nb: 0, liste: [], limite: true});
  const ss = MT.aAdapter(seances);
  if (!ss.length) return ecrire({nb: 0, liste: [], aucune: true});
  const client = new Anthropic({apiKey: CLE.value()});
  try {
    const rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 64000, ...FALLBACK,
      output_config: {effort: "medium", format: {type: "json_schema", schema: MT.SCHEMA}},
      system: MT.CONSIGNES,
      messages: [{role: "user", content: MT.demande({member: msnap.data(), notes, seances: ss})}]
    }).finalMessage();
    if (rep.stop_reason === "refusal" || rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const l = MT.lire(texte(rep), ss), b = db.batch();
    for (const s of l) { const s0 = ss.find(x => x.id === s.id);
      b.update(base.collection("seances").doc(s.id), {blocs: s.blocs, titre: s.titre || s0.titre, adaptee: {at: Date.now(), pourquoi: s.changement, nid}}); }
    if (l.length) await b.commit();
    logger.info("materiel", {mid, nid, vues: ss.length, nb: l.length, sortie: rep.usage?.output_tokens});
    return ecrire({nb: l.length, liste: l.map(s => ({id: s.id, num: (ss.find(x => x.id === s.id) || {}).num || null, titre: s.titre, changement: s.changement}))});
  } catch (e) {
    logger.error("materiel", {mid, nid, quoi: quoi(e)});
    return ecrire({nb: 0, liste: [], erreur: true});
  }
});

/* ---------- réglages demandés au coach IA (03/12/2026) : une seule réécriture des séances à venir ---------- */
exports.ajuster = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}", timeoutSeconds: 300, memory: "1GiB"}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || q.type !== "ajustement" || nid.endsWith("-r")) return;
  const base = db.doc(`members/${mid}`), cible = base.collection("notes").doc(nid + "-r");
  const ecrire = r => cible.create({type: "ajustement-r", auteur: "assistant", seance: null, pour: nid, at: Date.now(), ...r}).catch(e => { if (e.code !== 6) throw e; });
  if (!q.adapter) return ecrire({nb: 0, liste: [], seul: true});
  const [msnap, seances, notes] = await Promise.all([base.get(), lister(base.collection("seances")), lister(base.collection("notes"))]);
  if (!msnap.exists) return;
  if (!A.acces(msnap.data()).entrainement) return ecrire({nb: 0, liste: [], verrou: true});
  const jour = A.jourIso();
  if (notes.filter(n => n.type === "ajustement" && n.adapter && A.jourIso(n.at || 0) === jour).length > 5) return ecrire({nb: 0, liste: [], limite: true});
  const ss = AJ.aAdapter(seances);
  if (!ss.length) return ecrire({nb: 0, liste: [], aucune: true});
  const mn = DU.minutes(notes), client = new Anthropic({apiKey: CLE.value()});
  try {
    const rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 64000, ...FALLBACK,
      output_config: {effort: "medium", format: {type: "json_schema", schema: AJ.SCHEMA}},
      system: AJ.CONSIGNES,
      messages: [{role: "user", content: AJ.demande({member: msnap.data(), notes, seances: ss, consigne: q.consigne})}]
    }).finalMessage();
    if (rep.stop_reason === "refusal" || rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const l = AJ.lire(texte(rep), ss), b = db.batch();
    if (q.minutes && mn) for (const s0 of ss) b.update(base.collection("seances").doc(s0.id), {duree: mn});
    for (const s of l) { const s0 = ss.find(x => x.id === s.id);
      b.update(base.collection("seances").doc(s.id), {blocs: s.blocs, titre: s.titre || s0.titre, ...(q.minutes && mn ? {duree: mn} : {}), adaptee: {at: Date.now(), pourquoi: s.changement, nid}}); }
    await b.commit();
    logger.info("ajuster", {mid, nid, vues: ss.length, nb: l.length, sortie: rep.usage?.output_tokens});
    return ecrire({nb: l.length, liste: l.map(s => ({id: s.id, num: (ss.find(x => x.id === s.id) || {}).num || null, titre: s.titre, changement: s.changement}))});
  } catch (e) {
    logger.error("ajuster", {mid, nid, quoi: quoi(e)});
    return ecrire({nb: 0, liste: [], erreur: true});
  }
});

/* ---------- photo d'assiette ---------- */
exports.photoRepas = onDocumentCreated(opts({document: "members/{mid}/notes/{nid}", timeoutSeconds: 120}), async event => {
  const q = event.data?.data(); const {mid, nid} = event.params;
  if (!q || q.type !== "photo-repas" || nid.endsWith("-r")) return;
  const base = db.doc(`members/${mid}`), cible = base.collection("notes").doc(nid + "-r");
  const ecrire = r => cible.create({type: "photo-repas-r", auteur: "assistant", seance: null, pour: nid, at: Date.now(), ...r}).catch(e => { if (e.code !== 6) throw e; });
  const effacerPhoto = () => event.data.ref.update({img: FieldValue.delete(), analysee: Date.now()}).catch(() => {});
  try {
    const img = PR.image(q.img);
    if (!img) return ecrire({erreur: "Photo illisible. Reprends-la, ou note ton repas à la main."});
    const [msnap, notes] = await Promise.all([base.get(), lister(base.collection("notes"))]);
    if (!msnap.exists) return;
    if (!A.acces(msnap.data()).nutrition) return ecrire({erreur: "La photo d'assiette fait partie des formules avec nutrition."});
    if (!(Number(msnap.data().illimiteFin) > Date.now()) && PR.photosDuJour(notes) > PR.LIMITE_JOUR) return ecrire({erreur: "Beaucoup de photos aujourd'hui ! Je reprends demain. Note ce repas à la main."});
    const client = new Anthropic({apiKey: CLE.value()});
    const rep = await client.beta.messages.create({
      model: MODELE, max_tokens: 4000, ...FALLBACK,
      output_config: {effort: "low", format: {type: "json_schema", schema: PR.SCHEMA}},
      system: PR.CONSIGNES,
      messages: [{role: "user", content: PR.message(q, PR.mineur(notes))}]
    });
    if (rep.stop_reason === "refusal" || rep.stop_reason === "max_tokens" || !texte(rep)) throw new Error("réponse incomplète (" + rep.stop_reason + ")");
    const r = PR.lireReponse(texte(rep));
    logger.info("photo-repas", {mid, nid, kcal: r.total.kcal, confiance: r.confiance});
    return ecrire(r);
  } catch (e) {
    logger.error("photo-repas", {mid, nid, quoi: quoi(e)});
    return ecrire({erreur: "Je n'arrive pas à analyser la photo pour le moment. Note ton repas à la main."});
  } finally { await effacerPhoto(); }
});

/* ---------- promos de la semaine, par enseigne (partagées entre utilisateurs) ---------- */
const PROMO_SCHEMA = {type: "object", properties: {items: {type: "array", items: {type: "object", properties: {
  produit: {type: "string"}, prix: {type: "number"}, avant: {type: "number", description: "Prix habituel si connu, sinon 0"},
  du: {type: "string", description: "AAAA-MM-JJ ou vide"}, au: {type: "string", description: "AAAA-MM-JJ ou vide"},
  rayon: {type: "string", enum: ["Fruits et légumes", "Viandes et poissons", "Crèmerie et œufs", "Épicerie", "Surgelés", "Boissons", "Autre"]}, source: {type: "string"}
}, required: ["produit", "prix", "avant", "du", "au", "rayon", "source"], additionalProperties: false}}}, required: ["items"], additionalProperties: false};
async function releverPromos(enseigne){
  const client = new Anthropic({apiKey: CLE.value()});
  const auj = A.jourIso();
  let messages = [{role: "user", content: `Nous sommes le ${auj}. Trouve les promotions alimentaires de cette semaine dans les supermarchés ${enseigne} en France (catalogue national de la semaine en cours). Garde seulement des aliments utiles pour une alimentation saine (fruits, légumes, viandes, poissons, œufs, laitages, féculents, légumineuses, surgelés nature) : 10 à 30 articles. Pour chaque article : nom précis avec la quantité, prix promo en euros, prix habituel si indiqué (sinon 0), dates de validité, rayon, et l'adresse de la page source. N'invente rien : uniquement ce que tu as lu sur une page.`}];
  let rep;
  for (let i = 0; i < 4; i++) {
    rep = await client.beta.messages.stream({
      model: MODELE, max_tokens: 32000, ...FALLBACK,
      output_config: {effort: "low", format: {type: "json_schema", schema: PROMO_SCHEMA}},
      tools: [{type: "web_search_20260209", name: "web_search", max_uses: 6, user_location: {type: "approximate", country: "FR"}}],
      messages
    }).finalMessage();
    if (rep.stop_reason !== "pause_turn") break;
    messages = [...messages, {role: "assistant", content: rep.content}];
  }
  if (!rep || rep.stop_reason === "refusal" || !texte(rep)) throw new Error("promos : réponse incomplète (" + (rep && rep.stop_reason) + ")");
  const j = JSON.parse(texte(rep));
  const items = (j.items || []).slice(0, 40).map(x => ({produit: A.court(x.produit, 100), prix: Math.round(Number(x.prix) * 100) / 100 || 0, avant: Math.round(Number(x.avant) * 100) / 100 || 0,
    du: /^\d{4}-\d{2}-\d{2}$/.test(x.du) ? x.du : "", au: /^\d{4}-\d{2}-\d{2}$/.test(x.au) ? x.au : "", rayon: A.court(x.rayon, 30), source: A.court(x.source, 300)})).filter(x => x.produit && x.prix > 0 && (!x.au || x.au >= auj));
  await db.doc("promos/" + cleEnseigne(enseigne)).set({enseigne, maj: auj, at: Date.now(), items});
  return items.length;
}
/* une enseigne choisie par un utilisateur (enseignes/{cle}) : relevé tout de suite si rien de récent */
exports.promosEnseigne = onDocumentWritten(opts({document: "enseignes/{cle}", timeoutSeconds: 540, maxInstances: 2}), async event => {
  const e = event.data?.after?.data(); if (!e || !e.nom) return;
  const p = await db.doc("promos/" + cleEnseigne(e.nom)).get();
  if (p.exists && Date.now() - (p.data().at || 0) < 6 * 864e5) return;
  try { logger.info("promos", {enseigne: e.nom, n: await releverPromos(e.nom)}); } catch (x) { logger.error("promos", {enseigne: e.nom, quoi: quoi(x)}); }
});
/* chaque lundi matin : toutes les enseignes suivies */
exports.promosHebdo = onSchedule({schedule: "every monday 06:30", timeZone: "Europe/Paris", region: REGION, secrets: [CLE], timeoutSeconds: 1800, memory: "512MiB"}, async () => {
  const es = (await db.collection("enseignes").limit(30).get()).docs.map(d => d.data().nom).filter(Boolean);
  for (const e of es) { try { logger.info("promos", {enseigne: e, n: await releverPromos(e)}); } catch (x) { logger.error("promos", {enseigne: e, quoi: quoi(x)}); } }
});
