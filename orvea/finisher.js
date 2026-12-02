/* © Nathanael Neuville. Minuteur automatique des finishers (Tabata, EMOM, AMRAP, circuits en temps)
   et minuteur d'intervalles d'un exo (02/12/2026) : exo.minuteur = {effort, repos, rounds, prep?, cycles?, reposCycles?, consigne?, titre?}
   réglé à l'avance dans la séance ; il s'ouvre tout seul quand la séance guidée arrive sur l'exo.
   Un seul GO : préparation 10 s, effort / repos / tours enchaînés tout seuls, bips 3-2-1, voix, coches automatiques.
   Se branche sur la séance guidée sans la modifier (renderGo et act sont enveloppés). */
(function () {
  if (typeof renderGo !== "function" || typeof act !== "function" || typeof S === "undefined") return;

  const low = t => String(t || "").toLowerCase();
  const num = (t, re, def) => { const m = t.match(re); return m ? Number(m[1]) : def; };
  /* « 30 sec d'effort », « 40" on », « 45 s de travail » */
  const effortSec = t => num(t, /(\d+)\s*(?:s|sec|secondes?|")\s*(?:d'effort|d’effort|de travail|on\b|effort)/, 0);
  /* récup entre les exos : « 15 s de récup entre les exos », « repos 20 sec entre chaque exo » */
  const entreSec = t => num(t, /(\d+)\s*(?:s|sec|")\s*(?:de\s+)?(?:repos|récup)\s+entre/, 0) || num(t, /(?:repos|récup)\s*(\d+)\s*(?:s|sec|")?\s+entre/, 0);

  /* répète les exos sur N intervalles ; la coche d'un exo part à son dernier passage */
  function cycle(items, N) { const out = []; for (let i = 0; i < N; i++) out.push({e: items[i % items.length].e, k: null, y: items[i % items.length]});
    items.forEach(y => { for (let i = out.length - 1; i >= 0; i--) if (out[i].y === y) { out[i].k = y.k; break; } }); return out; }

  /* plan d'un bloc : null si ce n'est pas un finisher à minuter */
  function planFin(s, bi) {
    const b = s && s.blocs && s.blocs[bi]; if (!b || !(b.exos || []).length) return null;
    const st = etapes(s).filter(y => y.bi === bi), todo = st.filter(y => !y.ok); if (!todo.length) return null;
    const tx = low(`${b.tours || ""} ${b.nom || ""}`), all = low(tx + " " + b.exos.map(e => `${e.n || ""} ${e.d || ""}`).join(" "));
    const fin = /^fin/i.test(b.code || ""), n = nbTours(b.tours), P = [];
    const go = (sec, y, lbl, extra) => P.push(Object.assign({ph: "go", sec, k: y && y.k, e: y && y.e, lbl}, extra || {}));
    const rest = (sec, lbl, y) => { if (sec > 0) P.push({ph: "rest", sec, lbl, e: y && y.e}); };
    let mode, titre, info;
    if (/tabata/.test(all)) {
      mode = "tabata"; const m = all.match(/(\d+)\s*(?:s|sec|")?\s*(?:on|effort|travail)?\s*\/\s*(\d+)\s*(?:s|sec|")?\s*(?:off|repos|récup)?/);
      const w = m && +m[1] >= 5 ? +m[1] : 20, r = m && +m[2] >= 0 ? +m[2] : 10;
      const seq = n >= 2 ? todo : cycle(todo, num(all, /(\d+)\s*(?:intervalles?|rounds?)/, 8));
      seq.forEach((y, i) => { go(w, y, `Intervalle ${i + 1} / ${seq.length}`); if (i < seq.length - 1) rest(r, "Repos", seq[i + 1]); });
      titre = `HIIT ${w}/${r}`; info = `${w} s d'effort, ${r} s de repos, ${seq.length} intervalles`;
    } else if (/\bemom\b|e\d\s*mom|toutes les\s*\d*\s*min/.test(all)) {
      mode = "emom"; const every = num(all, /e(\d)\s*mom/, 0) || num(all, /toutes les\s*(\d+)\s*min/, 1);
      const mins = num(all, /emom\s*(?:de\s*|sur\s*)?(\d+)/, 0) || num(all, /(\d+)\s*(?:min|')\s*(?:en\s*)?emom/, 0);
      const seq = n >= 2 ? todo : cycle(todo, Math.max(1, Math.round((mins || todo.length * 3) / every)));
      seq.forEach((y, i) => go(60 * every, y, `Minute ${i * every + 1} / ${seq.length * every}`, {emom: true}));
      titre = "EMOM"; info = `un exo au début de chaque ${every > 1 ? every + " minutes" : "minute"}, le reste de la minute c'est ta récup`;
    } else if (/amrap/.test(all)) {
      mode = "amrap"; const mins = num(all, /amrap\s*(?:de\s*)?(\d+)/, 0) || num(all, /(\d+)\s*(?:min|')\s*(?:en\s*)?amrap/, 0) || num(tx, /(\d+)\s*(?:min|')/, 10);
      P.push({ph: "go", sec: mins * 60, ks: todo.map(y => y.k), liste: todo.filter((y, i, a) => a.findIndex(z => z.e === y.e) === i).map(y => y.e), lbl: "Un max de tours"});
      titre = "AMRAP"; info = `${mins} min : enchaîne les exos en boucle, un max de tours`;
    } else {
      const eff = effortSec(all); if (!fin) return null;
      const dur = y => dureeExo(y.e.d, y.e.n) || (eff ? {sec: eff, sides: 1} : null);
      if (!todo.every(dur)) return null;
      const entre = entreSec(all), recup = reposSec(b.tours) || 60;
      todo.forEach((y, i) => { const t = dur(y), nx = todo[i + 1], tour = n >= 2 ? `Tour ${y.t} / ${n}` : "";
        if (t.sides > 1) { go(t.sec, null, [tour, "côté 1"].filter(Boolean).join(" · "), {e: y.e}); rest(5, "Change de côté", y); go(t.sec, y, [tour, "côté 2"].filter(Boolean).join(" · ")); }
        else go(t.sec, y, tour);
        if (nx) { if (nx.t !== y.t) rest(recup, "Récup", nx); else rest(entre || 5, entre ? "Récup" : "Exo suivant", nx); } });
      mode = "circuit"; titre = "Finisher"; info = `${n >= 2 ? n + " tours, " : ""}effort et récup enchaînés tout seuls`;
    }
    if (!P.length) return null;
    P.unshift({ph: "pret", sec: 10, lbl: "Prépare-toi", e: P[0].e, liste: P[0].liste});
    return {mode, titre, info, P, bi, total: P.reduce((a, p) => a + p.sec, 0)};
  }
  window.planFin = planFin;

  /* --- minuteur d'intervalles d'un exo ---
     exo.minuteur = {effort: 30, repos: 15, rounds: 8, prep: 10, cycles: 2, reposCycles: 180, consigne: "4½ navettes en 30\"", titre: "Navettes"}
     Si le bloc a des tours (« 2 séries »), chaque tour = une série de rounds, et le repos du bloc sert de repos entre les séries.
     Sinon : « cycles » séries d'affilée, séparées par « reposCycles » secondes. */
  const sec = v => { v = Number(v); return isFinite(v) && v >= 0 ? Math.round(v) : 0; };
  function cfgInt(e) { const m = e && e.minuteur; if (!m || typeof m !== "object") return null;
    const effort = sec(m.effort); if (effort < 3) return null;
    return {effort, repos: sec(m.repos), rounds: Math.min(60, Math.max(1, sec(m.rounds) || 1)), prep: m.prep == null ? 10 : sec(m.prep),
      cycles: Math.min(20, Math.max(1, sec(m.cycles) || 1)), reposCycles: sec(m.reposCycles), consigne: m.consigne || "", titre: m.titre || ""}; }
  window.cfgInt = cfgInt;
  const tps = v => v < 60 ? `${v}"` : `${Math.floor(v / 60)}'${v % 60 ? pad(v % 60) : ""}`;
  function planInt(s, x) {
    const m = x && !x.ok && cfgInt(x.e); if (!m) return null;
    const enTours = x.n >= 2, C = enTours ? 1 : m.cycles, P = [];
    const serie = c => enTours ? {c: x.t, C: x.n} : {c, C};
    for (let c = 1; c <= C; c++) {
      for (let r = 1; r <= m.rounds; r++) {
        P.push(Object.assign({ph: "go", sec: m.effort, e: x.e, r, R: m.rounds, lbl: `Effort ${r} / ${m.rounds}`}, serie(c)));
        if (r < m.rounds && m.repos > 0) P.push(Object.assign({ph: "rest", sec: m.repos, e: x.e, r: r + 1, R: m.rounds, lbl: "Repos"}, serie(c))); }
      if (c < C && m.reposCycles > 0) P.push(Object.assign({ph: "rest", sec: m.reposCycles, e: x.e, r: 1, R: m.rounds, lbl: "Repos entre les séries", long: true}, serie(c + 1))); }
    P.unshift(Object.assign({ph: "pret", sec: m.prep || 0, e: x.e, r: 1, R: m.rounds, lbl: "Prépare-toi"}, serie(1)));
    const ser = enTours ? ` · série ${x.t} / ${x.n}` : C > 1 ? ` × ${C} séries, ${tps(m.reposCycles)} entre` : "";
    return {mode: "int", titre: m.titre || `Intervalles ${tps(m.effort)} / ${tps(m.repos)}`, m, k: x.k, bi: x.bi, ei: x.ei, P,
      info: `${tps(m.effort)} d'effort, ${tps(m.repos)} de repos, ${m.rounds} fois${ser}`, total: P.reduce((a, p) => a + p.sec, 0)}; }
  window.planInt = planInt;
  /* journal : chaque passage au minuteur est gardé dans la séance (minuteurs["bi-ei"]) pour le coach et pour « Dernières fois » */
  function journal(f, complet) { if (!f || f.mode !== "int" || f.logged) return; f.logged = true;
    const faits = f.P.slice(0, f.pi + (complet ? 1 : 0)).filter(p => p.ph === "go").length, total = f.P.filter(p => p.ph === "go").length;
    if (!faits && !complet) return;
    const p0 = f.P[0], entry = {at: Date.now(), faits, total, complet: !!complet, serie: p0.c, series: p0.C, duree: Math.round((Date.now() - f.t0) / 1000),
      effort: f.m.effort, repos: f.m.repos};
    const s = S.cur.seances[f.sid], key = `${f.bi}-${f.ei}`; if (!s) return;
    s.minuteurs = Object.assign({}, s.minuteurs, {[key]: [...((s.minuteurs || {})[key] || []), entry]});
    try { S.db.doc(`members/${memberId()}/seances/${f.sid}`).update(new firebase.firestore.FieldPath("minuteurs", key), firebase.firestore.FieldValue.arrayUnion(entry)).catch(() => {}); } catch (e) {} }
  /* « Dernières fois » : les passages au minuteur de cet exo (même nom), toutes séances confondues */
  function histo(nom) { const out = [], low0 = low(nom);
    Object.values(S.cur.seances || {}).forEach(s => (s.blocs || []).forEach((b, bi) => (b.exos || []).forEach((e, ei) => {
      if (low(e.n) !== low0) return; ((s.minuteurs || {})[`${bi}-${ei}`] || []).forEach(j => out.push(j)); })));
    return out.sort((a, b) => b.at - a.at); }
  const jour = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
  function journalHtml(e) { const m = cfgInt(e); if (!m) return "";
    const h = histo(e.n).slice(0, 4);
    return `<div class="int-info">⏱ <b>Minuteur réglé</b> : ${esc(tps(m.effort))} d'effort, ${esc(tps(m.repos))} de repos, ${m.rounds} fois${m.cycles > 1 ? `, ${m.cycles} séries` : ""}. Il se lance tout seul.
      ${h.length ? `<div class="int-j"><span>Journal</span>${h.map(j => `<i class="${j.complet ? "ok" : ""}">${jour(j.at)}${j.series > 1 ? ` · série ${j.serie}` : ""} : ${j.faits}/${j.total} ${j.complet ? "✓" : "(arrêté)"}</i>`).join("")}</div>` : ""}</div>`; }
  window.journalMinuteur = journalHtml;

  /* --- son : sur iPhone, jouer même en mode silencieux (Safari 17+) --- */
  /* « ambient » : nos bips se mélangent à la musique (Bluetooth, Spotify…) sans la couper. « playback » coupait la musique. */
  try { if (navigator.audioSession) navigator.audioSession.type = "ambient"; } catch (e) {}
  /* bip de secours en <audio> (fichier WAV fabriqué ici) si le moteur Web Audio est endormi, fréquent sur iPhone au 1er tour */
  function wav(freq, ms) { const sr = 22050, n = Math.round(sr * ms / 1000), buf = new DataView(new ArrayBuffer(44 + n * 2)), w = (o, t) => [...t].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); buf.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true);
    buf.setUint32(24, sr, true); buf.setUint32(28, sr * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); w(36, "data"); buf.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const env = Math.min(1, i / 200, (n - i) / 400); buf.setInt16(44 + i * 2, Math.sin(2 * Math.PI * freq * i / sr) * env * 0.6 * 32767, true); }
    let b = ""; new Uint8Array(buf.buffer).forEach(x => b += String.fromCharCode(x)); return "data:audio/wav;base64," + btoa(b); }
  const SECOURS = {};
  function secours(k, freq, ms) { try { let a = SECOURS[k]; if (!a) { a = SECOURS[k] = new Audio(wav(freq, ms)); a.preload = "auto"; } a.currentTime = 0; const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {} }
  const vivant = () => { try { return S.ac && S.ac.state === "running"; } catch (e) { return false; } };
  function reveil() { try { audioOn(); const ac = S.ac; if (!ac) return; if (ac.state !== "running") ac.resume().catch(() => {});
      const b = ac.createBuffer(1, 1, 22050), src = ac.createBufferSource(); src.buffer = b; src.connect(ac.destination); src.start(0); } catch (e) {}
    ["tic", "go", "repos"].forEach(k => { try { const a = SECOURS[k] || (SECOURS[k] = new Audio(wav(k === "tic" ? 1046 : k === "go" ? 1568 : 659, k === "tic" ? 120 : 450))); a.muted = true; const pr = a.play(); if (pr && pr.then) pr.then(() => { a.pause(); a.muted = false; a.currentTime = 0; }, () => { a.muted = false; }); else a.muted = false; } catch (e) {} }); }
  const reveil0 = () => { try { audioOn(); } catch (e) {} };
  const T = (f, t0, d, v, type, f2) => { try { ton(f, t0, d, v, type, f2); } catch (e) {} };
  const SON = {
    tic: () => { if (!vivant()) { reveil0(); secours("tic", 1046, 120); } T(1046, 0, .12, .5, "square"); try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} },
    go: () => { if (!vivant()) { reveil0(); secours("go", 1568, 450); } T(784, 0, .12, .5, "square"); T(1046, .12, .12, .5, "square"); T(1568, .24, .55, .55, "square"); try { navigator.vibrate && navigator.vibrate([250, 80, 250]); } catch (e) {} },
    repos: () => { if (!vivant()) { reveil0(); secours("repos", 659, 450); } T(988, 0, .2, .45, "triangle"); T(659, .2, .45, .45, "triangle"); try { navigator.vibrate && navigator.vibrate(300); } catch (e) {} },
    cote: () => { T(880, 0, .15, .45, "triangle"); T(880, .22, .15, .45, "triangle"); },
    alerte: () => { T(1318, 0, .08, .35, "square"); T(1318, .14, .08, .35, "square"); }
  };
  /* --- voix (si dispo) --- */
  let voix = null;
  const choisir = () => { try { const vs = speechSynthesis.getVoices(); voix = vs.find(v => /^fr(-|_)FR/i.test(v.lang) && /google|thomas|amélie|audrey|marie/i.test(v.name)) || vs.find(v => /^fr/i.test(v.lang)) || null; } catch (e) {} };
  try { choisir(); speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", choisir); } catch (e) {}
  function parle(txt, vite) { try { const v = window.speechSynthesis; if (!v || !txt) return; v.cancel(); const u = new SpeechSynthesisUtterance(txt); u.lang = "fr-FR"; if (voix) u.voice = voix; u.rate = vite ? 1.25 : 1.08; u.pitch = 1.05; u.volume = 1; v.speak(u); } catch (e) {} }
  const ENC = ["Allez, on lâche rien !", "Tiens bon !", "Plus que dix secondes !", "Encore un peu !"];
  function annonce(p) { if (!p) return;
    if (S.fin && S.fin.mode === "int") {
      if (p.ph === "pret") return parle("Prépare-toi" + (p.e ? ". " + p.e.n : ""));
      if (p.ph === "rest") return parle(p.long ? `Repos entre les séries, ${Math.round(p.sec / 60) || 1} minute${p.sec >= 120 ? "s" : ""}. Marche.` : p.sec >= 8 ? "Repos" : "");
      return parle(p.r === 1 ? "Top départ !" : p.r === p.R ? "Dernier effort !" : "Go !"); }
    if (p.ph === "pret") parle("Prépare-toi" + (p.e ? ". " + p.e.n : ""));
    else if (p.ph === "rest") parle(p.lbl === "Change de côté" ? "Change de côté" : p.lbl === "Exo suivant" ? "Exo suivant" + (p.e ? ", " + p.e.n : "") : "Repos" + (p.e ? ". Ensuite, " + p.e.n : ""));
    else parle(p.liste ? "Top départ ! Un max de tours" : "Top départ !" + (p.e ? " " + p.e.n : "")); }
  /* chaque seconde : 3-2-1 parlé + bip, rappels pendant l'effort */
  function seconde(f, p, left) {
    if (left <= 3) { SON.tic(); parle(["", "Un", "Deux", "Trois"][left], true); pulse(); return; }
    if (f.mode === "int") { if (p.long && left === 10) { SON.alerte(); parle("Dix secondes, mets-toi en place"); } return; }
    if (p.ph !== "go") return;
    if (left === 10 && p.sec >= 25) { SON.alerte(); parle("Plus que dix secondes !"); }
    else if (p.sec >= 40 && left === Math.round(p.sec / 2)) parle(f.mode === "amrap" ? "Moitié du temps, continue !" : "Moitié, on lâche rien !");
    else if (f.mode === "amrap" && left % 60 === 0 && left > 10) parle(`Plus que ${left / 60} minute${left > 60 ? "s" : ""}`); }
  function pulse() { document.querySelectorAll(".fx-t").forEach(el => { el.classList.remove("tic"); void el.offsetWidth; el.classList.add("tic"); }); }

  /* --- moteur --- */
  function finGo(sid, bi, k, attente) { const s = S.cur.seances[sid]; if (!s) return;
    const x = k ? etapes(s).find(y => y.k === k) : null, p = x ? planInt(s, x) : planFin(s, Number(bi)); if (!p) return;
    try { if (S.repos) stopRepos(); } catch (e) {} try { if (S.chrono) stopChrono(); } catch (e) {} if (!attente) reveil();
    S.fin = {sid, bi: Number(p.bi), ei: p.ei, k: p.k, m: p.m, mode: p.mode, titre: p.titre, info: p.info, P: p.P, pi: 0, fin: Date.now() + p.P[0].sec * 1000, bip: 99, pause: null, t0: Date.now()};
    if (attente) { S.fin.attente = true; S.fin.pause = p.P[0].sec * 1000; vue(); return tick(); }
    SON.go(); annonce(p.P[0]); tick(); }
  function demarre() { const f = S.fin; if (!f) return; reveil(); f.attente = false; f.t0 = Date.now(); f.fin = Date.now() + f.pause; f.pause = null; f.bip = 99;
    if (f.P[0].sec <= 0) return suivant(); SON.go(); annonce(f.P[f.pi]); render(); }
  /* à chaque retour sur l'appli, on réveille le son */
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.fin) reveil0(); });
  function stop() { if (S.fin && !S.fin.attente) journal(S.fin, false); S.fin = null; clearInterval(S.finH); S.finH = null; try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) {} }
  function tick() { const f = S.fin; if (!f) { clearInterval(S.finH); S.finH = null; return; }
    if (!S.finH) S.finH = setInterval(tick, 200);
    if (f.pause != null) return;
    const left = Math.ceil((f.fin - Date.now()) / 1000);
    if (left > 0) { if (left < f.bip) { const p = f.P[f.pi]; if (f.bip !== 99 || left <= 3) seconde(f, p, left); f.bip = left; }
      return maj(); }
    suivant(); }
  function marque(p) { if (!p || p.ph !== "go") return; const ks = p.ks || (p.k ? [p.k] : []); if (!ks.length) return;
    const f = S.fin, s = S.cur.seances[f.sid]; if (!s) return; s.coches = Object.assign({}, s.coches);
    const args = []; ks.forEach(k => { s.coches[k] = true; args.push(new firebase.firestore.FieldPath("coches", k), true); });
    const b = s.blocs[f.bi]; if (nbTours(b.tours) >= 2) { const tf = toursComplets(s, f.bi, b); s.toursFaits = Object.assign({}, s.toursFaits, {[f.bi]: tf}); args.push(new firebase.firestore.FieldPath("toursFaits", String(f.bi)), tf); }
    try { S.db.doc(`members/${memberId()}/seances/${f.sid}`).update(...args).catch(() => {}); } catch (e) {} }
  function suivant() { const f = S.fin; if (!f) return; marque(f.P[f.pi]); f.pi++; f.bip = 99;
    if (f.pi >= f.P.length) return fini();
    const p = f.P[f.pi]; f.fin = Date.now() + p.sec * 1000; (p.ph === "go" ? SON.go : p.lbl === "Change de côté" ? SON.cote : SON.repos)(); annonce(p);
    if (f.mode !== "int" && (p.k || (p.ph === "rest" && p.e))) { const st = etapes(S.cur.seances[f.sid]), y = st.find(z => z.k === p.k) || st.find(z => !z.ok && z.bi === f.bi); if (y) try { focusSur(f.sid, y.k); } catch (e) {} }
    render(); }
  function fini() { const f = S.fin, s = S.cur.seances[f.sid], b = s && s.blocs[f.bi];
    if (f.mode === "int") { f.pi = f.P.length - 1; journal(f, true); S.fin = null; clearInterval(S.finH); S.finH = null;
      const n = f.P.filter(p => p.ph === "go").length, p0 = f.P[0];
      parle(p0.C > 1 && p0.c < p0.C ? `Série ${p0.c} terminée, bravo` : "Terminé, bravo !");
      toast(`⏱ ${n} efforts sur ${n} : bravo !${p0.C > 1 ? ` Série ${p0.c} / ${p0.C}.` : ""}`);
      try { return faireEtape(f.sid, f.k); } catch (e) { return render(); } }
    stop();
    if (s) { const st = etapes(s), first = st.findIndex(y => !y.ok);
      if (S.go && S.go.sid === f.sid) { S.go.i = first < 0 ? st.length - 1 : first; if (first < 0) S.go.fin = true; }
      try { if (seanceFinie(s)) finSeance(); else if (b) bravoBloc(b); } catch (e) {}
      parle(first < 0 ? "Séance terminée, bravo" : "Finisher terminé, bravo");
      if (first >= 0) try { focusSur(f.sid, st[first].k); } catch (e) {} }
    render(); }
  const reste = f => Math.max(0, (f.pause != null ? f.pause : f.fin - Date.now())) / 1000 + f.P.slice(f.pi + 1).reduce((a, p) => a + p.sec, 0);
  const txt = l => mmss(l);
  function maj() { const f = S.fin, p = f.P[f.pi], ms = f.pause != null ? f.pause : f.fin - Date.now(), l = Math.max(0, Math.ceil(ms / 1000));
    majRing("fin", ms / (p.sec * 1000), txt(l)); document.querySelectorAll(".fin-tot").forEach(b => b.textContent = mmss(Math.ceil(reste(f)))); }

  function vueInt() { const f = S.fin, el = $("go"), p = f.P[f.pi], m = f.m;
    const ms = f.pause != null ? f.pause : f.fin - Date.now(), l = Math.max(0, Math.ceil(ms / 1000)), pct = Math.round(f.pi / Math.max(1, f.P.length - 1) * 100);
    const resteR = p.ph === "go" ? p.R - p.r + 1 : p.R - p.r + 1, resteS = p.C - p.c + 1;
    const nx = f.P[f.pi + 1];
    const mot = f.attente ? "Prêt ?" : p.ph === "pret" ? "Prépare-toi" : p.ph === "rest" ? (p.long ? "Repos séries" : "Repos") : "Effort";
    const sous = f.attente ? `<div class="ix-cfg"><div><span>Préparer</span><b>${mmss(m.prep)}</b></div><div class="g"><span>Effort</span><b>${mmss(m.effort)}</b></div><div class="r"><span>Repos</span><b>${mmss(m.repos)}</b></div><div><span>Fois</span><b>${m.rounds}</b></div>${p.C > 1 ? `<div><span>Série</span><b>${p.c}/${p.C}</b></div>` : ""}</div>`
      : p.ph === "go" && nx && nx.ph === "rest" ? `<div class="ix-strip r">${nx.long ? "Repos séries" : "Repos"} <b>${mmss(nx.sec)}</b></div>`
      : p.ph !== "go" && nx && nx.ph === "go" ? `<div class="ix-strip g">Effort <b>${mmss(nx.sec)}</b></div>` : "";
    const exo = p.e ? `<div class="fx-exo"><b>${esc(p.e.n)}</b><i>${esc(m.consigne || p.e.d || "")}</i></div>` : "";
    el.innerHTML = `<div class="finx ix ${f.attente ? "pret attente" : p.ph}${p.long ? " long" : ""}${f.pause != null && !f.attente ? " pause" : ""}"><div class="fx-top"><button class="fx-x" data-a="fin-x" aria-label="Fermer le minuteur">✕</button>
        <div class="fx-titre">${esc(f.titre)}<span>${f.attente ? esc(f.info) : `Reste <b class="fin-tot">${mmss(Math.ceil(reste(f)))}</b>`}</span></div>${f.attente ? `<span class="fx-x vide"></span>` : `<button class="fx-x" data-a="fin-skip" aria-label="Passer">⏭</button>`}</div>
      <div class="fx-bar"><i style="width:${f.attente ? 0 : pct}%"></i></div>
      <div class="fx-main"><div class="ix-g"><div class="fx-mot">${esc(mot)}</div>${exo}</div><div class="ix-d"><div class="fx-t fin-t">${mmss(l)}</div>${sous}</div></div>
      <div class="fx-bas"><div class="fx-cpt"><b>${resteR}</b><span>${resteR > 1 ? "efforts restants" : "dernier effort"}</span></div>
        <button class="fx-play${f.attente ? " big" : ""}" data-a="fin-pause" aria-label="${f.pause != null ? "Démarrer" : "Pause"}">${f.pause != null ? "▶" : "❚❚"}</button>
        <div class="fx-cpt"><b>${resteS}</b><span>${p.C > 1 ? (resteS > 1 ? "séries restantes" : "dernière série") : "série"}</span></div></div>
      ${f.attente ? `<button class="fx-stop" data-a="fin-sans" data-v="${esc(f.sid)}" data-k="${esc(f.k)}">Faire sans le minuteur</button>` : `<button class="fx-stop" data-a="fin-stop">Arrêter le minuteur</button>`}</div>`;
    el.hidden = false; document.body.classList.add("going"); }

  function vue() { const f = S.fin; if (f.mode === "int") return vueInt();
    const el = $("go"), p = f.P[f.pi], s = S.cur.seances[f.sid], b = s.blocs[f.bi];
    const ms = f.pause != null ? f.pause : f.fin - Date.now(), l = Math.max(0, Math.ceil(ms / 1000));
    const gos = f.P.filter(q => q.ph === "go"), iGo = f.P.slice(0, f.pi + 1).filter(q => q.ph === "go").length, pct = Math.round((f.pi + 1) / f.P.length * 100);
    const resteGo = gos.length - iGo + (p.ph === "go" ? 1 : 0), nx = f.P.slice(f.pi + 1).find(q => q.ph === "go");
    const tours = (() => { const ts = gos.map(q => (String(q.lbl).match(/Tour (\d+) \/ (\d+)/) || [])).filter(m => m[1]); if (!ts.length) return null;
      const cur = (String((p.ph === "go" ? p : nx || p).lbl).match(/Tour (\d+) \/ (\d+)/) || [])[1]; return cur ? {cur: +cur, n: +ts[0][2]} : null; })();
    const mot = p.ph === "pret" ? "En place" : p.ph === "rest" ? (p.lbl === "Change de côté" ? "Change de côté" : p.lbl === "Exo suivant" ? "Exo suivant" : "Récup") : f.mode === "amrap" ? "Max de tours" : f.mode === "emom" ? "Go" : "Effort";
    const quoi = p.ph === "rest" ? nx : p;
    const corps = p.liste ? `<div class="fx-liste">${p.liste.map(e => `<div><b>${esc(e.n)}</b>${e.d ? ` <i>${esc(e.d)}</i>` : ""}</div>`).join("")}</div>`
      : quoi && quoi.e ? `<div class="fx-exo">${p.ph === "rest" ? "<small>Ensuite</small>" : ""}<b>${esc(quoi.e.n)}</b>${quoi.e.d && /emom|tabata/.test(f.mode) ? `<i>${esc(quoi.e.d)}</i>` : ""}</div>` : "";
    const gauche = tours ? `<div class="fx-cpt"><b>${tours.n - tours.cur + 1}</b><span>${tours.n - tours.cur + 1 > 1 ? "tours restants" : "dernier tour"}</span></div>`
      : `<div class="fx-cpt"><b>${resteGo}</b><span>${f.mode === "emom" ? "minutes restantes" : f.mode === "amrap" ? "bloc" : "efforts restants"}</span></div>`;
    el.innerHTML = `<div class="finx ${p.ph}${f.pause != null ? " pause" : ""}"><div class="fx-top"><button class="fx-x" data-a="go-close" aria-label="Quitter">✕</button>
        <div class="fx-titre">${esc(f.titre)}${b.nom && low(b.nom) !== low(f.titre) ? " · " + esc(b.nom) : ""}<span>Reste <b class="fin-tot">${mmss(Math.ceil(reste(f)))}</b></span></div><button class="fx-x" data-a="fin-skip" aria-label="Passer">⏭</button></div>
      <div class="fx-bar"><i style="width:${pct}%"></i></div>
      <div class="fx-main"><div class="fx-mot">${esc(mot)}</div><div class="fx-t fin-t">${mmss(l)}</div>${corps}${p.ph === "go" && p.lbl && !tours ? `<div class="fx-sous">${esc(p.lbl)}</div>` : ""}</div>
      <div class="fx-bas">${gauche}<button class="fx-play" data-a="fin-pause" aria-label="${f.pause != null ? "Reprendre" : "Pause"}">${f.pause != null ? "▶" : "❚❚"}</button>
        <div class="fx-cpt"><b class="fx-nx">${nx && nx.e && p.ph === "go" ? esc(nx.e.n) : "—"}</b><span>à suivre</span></div></div>
      <button class="fx-stop" data-a="fin-stop">Arrêter le minuteur</button></div>`;
    el.hidden = false; document.body.classList.add("going"); }

  /* --- branchement sur la séance guidée --- */
  const renderGo0 = renderGo;
  renderGo = function () {
    const g = S.go, s = g && S.cur && S.cur.seances && S.cur.seances[g.sid];
    if (S.fin && (!g || !s || g.sid !== S.fin.sid)) stop();
    if (S.fin) return vue();
    renderGo0.apply(this, arguments);
    try {
      if (!g || !s || g.stop || g.check || g.fin) return;
      const st = etapes(s), x = st[g.i]; if (!x || x.ok) return;
      const btn = $("go").querySelector(".go-bas .go-fait"); if (!btn || btn.classList.contains("deja")) return;
      const pi = planInt(s, x);
      if (pi) {   /* exo réglé au minuteur : il s'ouvre tout seul en arrivant dessus (une fois), un seul ▶ pour démarrer */
        const vu = S.intVu || (S.intVu = {}), cle = g.sid + "|" + x.k, occupe = (S.repos && S.repos.sid === g.sid && S.repos.fin > Date.now()) || S.chrono || S.ecran;
        if (!vu[cle] && !occupe) { vu[cle] = true; return finGo(g.sid, x.bi, x.k, true); }
        btn.outerHTML = `<button class="go-fait gofin gint" data-a="fin-int" data-v="${esc(g.sid)}" data-k="${esc(x.k)}"><b>▶</b>Minuteur<small>${mmss(pi.total)}</small></button>`;
        const sans = $("go").querySelector(".go-sans"); if (!sans) $("go").querySelector(".go-bas")?.insertAdjacentHTML("afterend", `<button class="btn link go-sans" data-a="go-fait" data-v="${esc(g.sid)}" data-k="${x.k}">Cocher sans le minuteur</button>`);
        return; }
      const p = planFin(s, x.bi); if (!p) return;
      btn.outerHTML = `<button class="go-fait gofin" data-a="fin-go" data-v="${esc(g.sid)}" data-k="${x.bi}"><b>▶</b>GO ${esc(p.titre)}<small>${mmss(p.total)}</small></button>`;
      const card = $("go").querySelector(".go-card"); if (card) card.insertAdjacentHTML("beforeend", `<div class="fin-auto">⏱ Minuteur automatique : ${esc(p.info)}. Un seul GO, tout s'enchaîne avec des bips.</div>`);
      const sans = $("go").querySelector(".go-sans"); if (!sans) $("go").querySelector(".go-bas")?.insertAdjacentHTML("afterend", `<button class="btn link go-sans" data-a="go-fait" data-v="${esc(g.sid)}" data-k="${x.k}">Cocher sans le minuteur</button>`);
    } catch (e) {}
  };
  if (typeof chargeRow === "function") { const cr0 = chargeRow;
    chargeRow = function (s, sid, bi, ei, e) { let h = cr0.apply(this, arguments); try { h += journalHtml(e); } catch (er) {} return h; }; }
  const act0 = act;
  act = async function (a, ds) {
    if (a === "fin-go") return finGo(ds.v, ds.k);
    if (a === "fin-int") return finGo(ds.v, null, ds.k, true);
    if (a === "fin-sans") { if (S.fin) { S.fin = null; clearInterval(S.finH); S.finH = null; } return act0.call(this, "go-fait", {v: ds.v, k: ds.k}); }
    if (a === "fin-stop") { stop(); return; }
    if (a === "fin-x") { stop(); return; }   /* minuteur fermé : retour à la carte de l'exo (bouton ▶ Minuteur pour le rouvrir) */
    if (a === "fin-skip") { if (S.fin) { if (S.fin.pause != null) S.fin.pause = null; suivant(); } return; }
    if (a === "fin-pause") { const f = S.fin; if (!f) return; if (f.attente) return demarre(); if (f.pause != null) { f.fin = Date.now() + f.pause; f.pause = null; } else { f.pause = Math.max(0, f.fin - Date.now()); try { speechSynthesis.cancel(); } catch (e) {} } return; }
    if (a === "go-close" && S.fin) stop();
    return act0.apply(this, arguments);
  };

  const css = document.createElement("style");
  css.textContent = `.go-fait.gofin{background:radial-gradient(circle at 35% 30%,#ffb3c7,#ff4d7a 45%,#c2185b);color:#fff;box-shadow:0 0 0 6px rgba(255,77,122,.14),0 0 40px rgba(255,77,122,.5)}
.go-fait.gofin small{font-size:13px;opacity:.85;font-weight:700}
.fin-auto{margin-top:12px;font-size:13px;line-height:1.4;color:var(--muted);border-top:1px solid rgba(var(--ov),.08);padding-top:10px}
.finx{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;color:#0b0f14;transition:background .3s;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
.finx.pret{background:#ffc94a}.finx.go{background:#2fd47e}.finx.rest{background:#ff6b6b}.finx.pause{filter:saturate(.35) brightness(.9)}
.fx-top{display:flex;align-items:center;gap:10px;padding:12px 14px 6px}
.fx-x{width:44px;height:44px;border-radius:50%;border:0;background:rgba(0,0,0,.14);color:inherit;font-size:20px;font-weight:800;flex:none}
.fx-titre{flex:1;text-align:center;font-family:var(--display);font-weight:800;text-transform:uppercase;letter-spacing:.06em;font-size:15px;display:flex;flex-direction:column;gap:2px}
.fx-titre span{font-family:inherit;font-size:13px;letter-spacing:.04em;opacity:.75}.fx-titre b{font-variant-numeric:tabular-nums}
.fx-bar{height:6px;margin:4px 14px 0;border-radius:6px;background:rgba(0,0,0,.14);overflow:hidden}.fx-bar i{display:block;height:100%;background:#0b0f14;transition:width .3s}
.fx-main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 16px;gap:6px;min-height:0}
.fx-mot{font-family:var(--display);font-weight:900;text-transform:uppercase;letter-spacing:.04em;font-size:clamp(34px,12vw,64px);line-height:1}
.fx-t{font-family:var(--display);font-weight:900;font-variant-numeric:tabular-nums;font-size:clamp(96px,34vw,220px);line-height:.95;letter-spacing:-.02em}
.fx-exo{display:flex;flex-direction:column;gap:2px;margin-top:6px}.fx-exo small{font-size:13px;letter-spacing:.2em;text-transform:uppercase;font-weight:800;opacity:.7}
.fx-exo b{font-family:var(--display);font-size:clamp(22px,7vw,34px);text-transform:uppercase;letter-spacing:.03em}.fx-exo i{font-style:normal;font-weight:800;opacity:.8}
.fx-sous{font-weight:800;opacity:.75}
.fx-liste{display:flex;flex-direction:column;gap:6px;font-size:18px}.fx-liste b{text-transform:uppercase;letter-spacing:.03em}.fx-liste i{font-style:normal;font-weight:800;opacity:.75}
.fx-bas{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;padding:14px 16px 6px;background:rgba(0,0,0,.1)}
.fx-cpt{display:flex;flex-direction:column;align-items:center;text-align:center;gap:2px;min-width:0}.fx-cpt b{font-family:var(--display);font-size:clamp(30px,10vw,48px);line-height:1;font-weight:900}
.fx-cpt b.fx-nx{font-size:15px;line-height:1.2;text-transform:uppercase;overflow-wrap:anywhere}.fx-cpt span{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:800;opacity:.7}
.fx-play{width:88px;height:88px;border-radius:50%;border:0;background:#0b0f14;color:#fff;font-size:30px;font-weight:900;box-shadow:0 8px 24px rgba(0,0,0,.25)}
.fx-t.tic{animation:fxtic .5s ease-out}@keyframes fxtic{0%{transform:scale(1.18)}100%{transform:scale(1)}}
.finx{animation:fxflash .45s ease-out}@keyframes fxflash{0%{filter:brightness(1.6)}100%{filter:none}}
.finx.go .fx-mot{animation:fxmot .6s ease-out}@keyframes fxmot{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.12);opacity:1}100%{transform:scale(1)}}
@media (prefers-reduced-motion: reduce){.fx-t.tic,.finx,.finx.go .fx-mot{animation:none}}
.fx-stop{border:0;background:none;color:inherit;opacity:.7;font-weight:700;padding:12px;font-size:14px}
.go-fait.gint{background:radial-gradient(circle at 35% 30%,#c9ffd9,#2fd47e 45%,#13804a);color:#0b0f14;box-shadow:0 0 0 6px rgba(47,212,126,.16),0 0 40px rgba(47,212,126,.5)}
.int-info{margin-top:10px;font-size:13px;line-height:1.45;color:var(--muted);border-top:1px solid rgba(var(--ov),.08);padding-top:8px}.int-info b{color:var(--ink,inherit)}
.int-j{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center}.int-j span{font-size:11px;letter-spacing:.12em;text-transform:uppercase;font-weight:800}
.int-j i{font-style:normal;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(var(--ov),.08)}.int-j i.ok{background:rgba(47,212,126,.18)}
.finx.ix.rest.long{background:#e2483f}.fx-x.vide{background:none}
.ix .fx-main{gap:4px}.ix-g,.ix-d{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.ix .fx-exo i{font-size:15px;max-width:34ch}
.ix-strip{margin-top:6px;padding:8px 18px;border-radius:14px;font-family:var(--display);font-weight:900;text-transform:uppercase;letter-spacing:.05em;font-size:clamp(18px,5.5vw,26px);color:#fff}
.ix-strip b{font-variant-numeric:tabular-nums;margin-left:6px}.ix-strip.r{background:#d93838}.ix-strip.g{background:#14995a}
.ix-cfg{display:grid;grid-template-columns:repeat(auto-fit,minmax(70px,1fr));gap:8px;width:min(420px,100%);margin-top:8px}
.ix-cfg div{display:flex;flex-direction:column;align-items:center;padding:8px 4px;border-radius:12px;background:rgba(0,0,0,.12)}
.ix-cfg div.g{background:#2fd47e}.ix-cfg div.r{background:#ff6b6b}.ix-cfg span{font-size:11px;letter-spacing:.12em;text-transform:uppercase;font-weight:800;opacity:.75}
.ix-cfg b{font-family:var(--display);font-size:22px;font-weight:900;font-variant-numeric:tabular-nums}
.fx-play.big{width:104px;height:104px;font-size:38px;animation:fxpulse 1.4s ease-in-out infinite}@keyframes fxpulse{50%{transform:scale(1.08)}}
.ix.attente .fx-t{font-size:clamp(64px,22vw,140px);opacity:.85}
@media (orientation: landscape) and (max-height: 600px){
  .ix .fx-top{padding:4px 14px 0}.ix .fx-x{width:36px;height:36px;font-size:16px}.ix .fx-main{flex-direction:row;gap:4vw;justify-content:center;overflow:hidden}
  .ix .fx-t{font-size:min(26vw,40vh)}.ix .fx-mot{font-size:min(8vw,12vh)}.ix .fx-exo b{font-size:min(4vw,6vh)}.ix .fx-exo i{font-size:13px}
  .ix-strip{font-size:min(4vw,7vh);padding:4px 14px;margin-top:0}.ix .ix-g{max-width:42vw}
  .ix .fx-bas{padding:6px 16px 2px}.ix .fx-cpt b{font-size:min(7vw,11vh)}.ix .fx-play{width:64px;height:64px;font-size:24px}.ix .fx-stop{padding:4px;font-size:12px}
  .ix.attente .fx-t{font-size:min(16vw,30vh)}.ix-cfg b{font-size:18px}}
@media (prefers-reduced-motion: reduce){.fx-play.big{animation:none}}`;
  document.head.appendChild(css);
})();
