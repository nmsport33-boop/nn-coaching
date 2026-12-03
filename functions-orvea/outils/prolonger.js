/* © 2026 Nathanael Neuville, Fitzora.
   Prolonge l'accès offert par une invitation, sans nouveau lien à ouvrir.
   prolongations.json : { "<empreinte SHA-256 du code d'invitation>": { nom, jusqua: "AAAA-MM-JJ" } }
   Les comptes qui ont utilisé ce code (invitationsUtilisees/<empreinte>.uids) gardent l'accès complet
   jusqu'au soir du jour « jusqua » (23 h 59, heure de Paris). On ne raccourcit jamais un accès déjà plus long.
   Avec « duree » (20, 30, 45 ou 60) : règle aussi la durée de ses séances (note « duree », une seule fois par valeur),
   et la fonction « duree » recale ses séances à venir.
   Lancé par le workflow « Fitzora (serveur) » à chaque mise en ligne : sans effet s'il n'y a rien de nouveau. */
"use strict";
const {initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
initializeApp();
const db = getFirestore("orvea");
const LISTE = require("./prolongations.json");

// 23 h 59 à Paris le jour donné (heure d'hiver ou d'été)
function finDuJour(jour) {
  const midi = new Date(jour + "T12:00:00Z");
  const paris = new Date(midi.toLocaleString("en-US", {timeZone: "Europe/Paris"}));
  const decalage = paris - new Date(midi.toLocaleString("en-US", {timeZone: "UTC"}));
  return new Date(jour + "T23:59:00Z").getTime() - decalage;
}

(async () => {
  for (const [h, p] of Object.entries(LISTE)) {
    const fin = finDuJour(p.jusqua), u = await db.doc(`invitationsUtilisees/${h}`).get();
    let uids = (u.exists && u.data().uids) || [];
    if (!uids.length) {
      // code jamais utilisé (ex. compte créé sans le lien) : on cherche le compte par son prénom, seulement s'il n'y en a qu'un
      const norm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
      const cible = norm(p.prenom || p.nom), tous = await db.collection("members").select("prenom", "inviteVue", "essaiFin").get();
      const ok = tous.docs.filter(d => norm(d.data().prenom) === cible);
      console.log(`${p.nom} : code pas utilisé, ${ok.length} compte(s) au prénom « ${p.prenom || p.nom} » sur ${tous.size}`);
      // « tousLesComptes » : la même personne a plusieurs comptes (ex. Safari et appli installée, stockages séparés sur iPhone)
      if (!ok.length || (ok.length > 1 && !p.tousLesComptes)) continue;
      uids = ok.map(d => d.id);
    }
    for (const mid of uids) {
      const ref = db.doc(`members/${mid}`);
      const r = await db.runTransaction(async t => {
        const m = (await t.get(ref)).data();
        if (!m) return "compte absent";
        if (Number(m.essaiFin) >= fin && Number(m.illimiteFin) >= fin) return "déjà à jour";
        t.update(ref, {essaiFin: Math.max(Number(m.essaiFin) || 0, fin), illimiteFin: Math.max(Number(m.illimiteFin) || 0, fin),
          offert: {...(m.offert || {}), fin: Math.max(Number((m.offert || {}).fin) || 0, fin)}});
        return "prolongé";
      });
      console.log(`${p.nom} : ${r} jusqu'au ${p.jusqua}`);
      if ([20, 30, 45, 60].includes(Number(p.duree))) {
        const mn = Number(p.duree), notes = ref.collection("notes"), id = `duree-${mn}-reglage`;
        const deja = (await notes.where("type", "==", "duree").get()).docs.map(x => x.data()).sort((a, b) => (a.at || 0) - (b.at || 0)).pop();
        if (deja && Number(deja.minutes) === mn) { console.log(`${p.nom} : séances déjà sur ${mn} min`); continue; }
        await notes.doc(id).create({type: "duree", auteur: "adherent", seance: null, minutes: mn, adapter: true, at: Date.now(), texte: `Durée de mes séances : ${mn} min`})
          .then(() => console.log(`${p.nom} : séances réglées sur ${mn} min`), e => { if (e.code !== 6) throw e; console.log(`${p.nom} : réglage ${mn} min déjà fait`); });
      }
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
