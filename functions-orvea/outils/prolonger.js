/* © 2026 Nathanael Neuville, Fitzora.
   Prolonge l'accès offert par une invitation, sans nouveau lien à ouvrir.
   prolongations.json : { "<empreinte SHA-256 du code d'invitation>": { nom, jusqua: "AAAA-MM-JJ" } }
   Les comptes qui ont utilisé ce code (invitationsUtilisees/<empreinte>.uids) gardent l'accès complet
   jusqu'au soir du jour « jusqua » (23 h 59, heure de Paris). On ne raccourcit jamais un accès déjà plus long.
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
    const uids = (u.exists && u.data().uids) || [];
    if (!uids.length) { console.log(`${p.nom} : code pas encore utilisé, rien à prolonger`); continue; }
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
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
