const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const CATS = window.CATS || [];
const COLORS = ["#ff6b5a", "#2ee6c5", "#a463ff", "#ffb020", "#4da3ff", "#ff5d9e", "#7cff6b", "#ffd166"];
const LEVELS = { all: [1, 2, 3], easy: [1], medium: [1, 2], hard: [2, 3] };

const DEFAULTS = {
  players: ["Anna", "Ben", "Clara", "David"],
  imposters: 1,
  chaos: false,
  knoweach: true,
  idiot: false,
  joker: false,
  hintMode: "category",
  mystery: false,
  showcat: false,
  cats: CATS.filter(c => !c.adult).map(c => c.id),
  difficulty: "all",
  timer: 120,
  starter: true,
  nostart: false,
  vote: true,
  guess: true,
  score: true,
  sound: true,
};

const maxImposters = n => Math.max(1, Math.floor((n - 1) / 2));
const store = {
  load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

function loadSettings() {
  const raw = store.load("imposter.settings", {});
  const s = Object.assign({}, DEFAULTS, raw && typeof raw === "object" ? raw : {});
  s.players = Array.isArray(s.players) ? s.players.filter(p => typeof p === "string").slice(0, 20) : DEFAULTS.players;
  if (s.players.length < 3) s.players = DEFAULTS.players;
  s.cats = Array.isArray(s.cats) ? s.cats.filter(id => CATS.some(c => c.id === id)) : DEFAULTS.cats;
  if (!LEVELS[s.difficulty]) s.difficulty = "all";
  if (!["none", "category", "tip"].includes(s.hintMode)) s.hintMode = "category";
  s.timer = Number.isFinite(s.timer) ? Math.min(900, Math.max(0, s.timer)) : 120;
  s.imposters = Number.isFinite(s.imposters) ? Math.min(Math.max(1, s.imposters), maxImposters(s.players.length)) : 1;
  if (s.hintMode !== "tip") s.mystery = false;
  return s;
}
let S = loadSettings();
const numMap = o => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => Number.isFinite(+v)).map(([k, v]) => [k, +v]));
let scores = Object.assign(Object.create(null), numMap(store.load("imposter.scores", {})));
let recent = store.load("imposter.recent", []);
if (!Array.isArray(recent)) recent = [];
let roundsPlayed = +store.load("imposter.rounds", 0) || 0;
let impHist = Object.assign(Object.create(null), numMap(store.load("imposter.imphist", {})));
let lastImps = store.load("imposter.lastimps", []);
if (!Array.isArray(lastImps)) lastImps = [];
let G = null;

const saveSettings = () => store.save("imposter.settings", S);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const initial = n => [...n.trim()][0]?.toUpperCase() || "?";
const color = i => COLORS[i % COLORS.length];
const avatar = (i, name, cls = "avatar") => `<span class="${cls}" style="background:${color(i)}">${esc(initial(name))}</span>`;
const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const wordLevel = w => w[2] || 2;
const inLevel = w => LEVELS[S.difficulty].includes(wordLevel(w));
const plural = (n, one, many) => (n > 1 ? many : one);

let switchT;
function lock(ms = 400) {
  document.body.classList.add("switching");
  clearTimeout(switchT);
  switchT = setTimeout(() => document.body.classList.remove("switching"), ms);
}
function go(name) {
  $$(".view").forEach(v => v.classList.toggle("active", v.dataset.view === name));
  window.scrollTo(0, 0);
  const h = $("h1, h2, #result-big", $(".view.active"));
  h.tabIndex = -1;
  h.focus({ preventScroll: true });
  $$(".confetti").forEach(c => c.remove());
  clearTimeout(toastT);
  $("#toast").classList.remove("show");
  lock();
}
function settlePending(noScore) {
  if (!G || !(G.pendingGuess || G.pendingCatch)) return;
  if (noScore) G.noScore = true;
  G.pendingCatch = false;
  applyScore();
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-go]");
  if (b) {
    settlePending(true);
    if ($(".view.active")?.dataset.view === "result") G = null;
    if (b.dataset.go === "rules") return openRules();
    if (b.dataset.go === "setup") renderSetup();
    if (b.dataset.go === "home") renderHome();
    go(b.dataset.go);
  }
  const c = e.target.closest("[data-close]");
  if (c) $("#" + c.dataset.close).close();
});
function openRules() { $("#rules").showModal(); $("#rules .sheet").scrollTop = 0; $("#rules [data-close]").focus(); lock(); }
$("#rules").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

let toastT;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove("show"), 1800);
}

let confirmT = {};
function confirmTap(key, msg, fn) {
  if (confirmT[key] && Date.now() - confirmT[key] < 3000) { confirmT[key] = 0; return fn(); }
  confirmT[key] = Date.now();
  toast(msg);
}

function renderHome() {
  $("#stat-cats").textContent = CATS.length;
  $("#stat-words").textContent = CATS.reduce((n, c) => n + c.words.length, 0);
  $("#stat-rounds").textContent = roundsPlayed;
  $("#stat-rounds").parentElement.classList.toggle("hidden", !roundsPlayed);
  const names = S.players;
  $("#home-continue").classList.toggle("hidden", !roundsPlayed);
  $("#home-continue").textContent = `Weiter mit ${names[0]} +${names.length - 1}`;
  $("#home-new").textContent = roundsPlayed ? "Einstellungen" : "Neues Spiel";
  $("#home-new").classList.toggle("btn-primary", !roundsPlayed);
  $("#home-new").classList.toggle("btn-ghost", !!roundsPlayed);
  $('[data-view="home"]').classList.toggle("played", !!roundsPlayed);
  $('[data-go="rules"]').classList.toggle("btn-sm", !roundsPlayed);
}

function uniqueName() {
  let n = S.players.length + 1;
  while (S.players.some(p => p.toLowerCase() === `spieler ${n}`)) n++;
  return `Spieler ${n}`;
}

function renderPlayers() {
  const wrap = $("#players");
  wrap.innerHTML = "";
  S.players.forEach((name, i) => {
    const chip = document.createElement("label");
    chip.className = "chip";
    chip.style.setProperty("--c", color(i));
    const dot = document.createElement("span");
    dot.className = "dot";
    const grip = document.createElement("span");
    grip.className = "grip";
    grip.title = "Ziehen zum Verschieben";
    grip.append(dot);
    grip.addEventListener("pointerdown", e => {
      e.preventDefault();
      chip.classList.add("drag");
      const move = ev => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#players .chip:not(.chip-add)");
        if (!el || el === chip) return;
        const r = el.getBoundingClientRect();
        el.parentNode.insertBefore(chip, ev.clientX < r.left + r.width / 2 ? el : el.nextSibling);
      };
      const up = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        chip.classList.remove("drag");
        S.players = Array.from(wrap.querySelectorAll(".chip:not(.chip-add) input"), el => el.value);
        saveSettings();
        renderPlayers();
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
    const inp = document.createElement("input");
    inp.value = name;
    inp.maxLength = 14;
    inp.setAttribute("aria-label", "Spielername");
    inp.size = Math.max(3, name.length);
    inp.addEventListener("input", () => { $$("#players .dup").forEach(c => c.classList.remove("dup")); $("#player-count-hint").classList.remove("err"); $("#player-count-hint").textContent = `${S.players.length} Spieler`; S.players[i] = inp.value; inp.size = Math.max(3, inp.value.length); x.setAttribute("aria-label", `${inp.value} entfernen`); saveSettings(); });
    inp.addEventListener("blur", () => { if (!inp.value.trim()) { S.players[i] = uniqueName(); renderPlayers(); } saveSettings(); });
    inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "✕";
    x.type = "button";
    x.setAttribute("aria-label", `${name} entfernen`);
    x.disabled = S.players.length <= 3;
    x.addEventListener("click", () => {
      if (S.players.length <= 3) return;
      S.players.splice(i, 1);
      S.imposters = Math.min(S.imposters, maxImposters(S.players.length));
      saveSettings();
      renderPlayers();
      renderImposters();
    });
    chip.append(grip, inp, x);
    wrap.append(chip);
  });
  const add = document.createElement("button");
  add.className = "chip chip-add";
  add.type = "button";
  add.textContent = "+ Spieler";
  add.addEventListener("click", addPlayer);
  wrap.append(add);
  $("#player-count-hint").textContent = `${S.players.length} Spieler`;
  $("#player-count-hint").classList.remove("err");
}

function addPlayer() {
  if (S.players.length >= 20) return toast("Maximal 20 Spieler");
  S.players.push(uniqueName());
  saveSettings();
  renderPlayers();
  renderImposters();
  const inputs = $$("#players input");
  const last = inputs[inputs.length - 1];
  last.focus();
  last.select();
}

function renderImposters() {
  const max = maxImposters(S.players.length);
  S.imposters = Math.min(Math.max(1, S.imposters), max);
  $("#imposters-out").textContent = S.imposters;
  const [impDec, impInc] = $$('[data-step="imposters"]');
  impDec.disabled = S.imposters <= 1;
  impInc.disabled = S.imposters >= max;
  $("#imposter-hint").textContent = S.chaos ? `0 bis ${max}, jede 4. Runde keiner` : `max. ${max} bei ${S.players.length} Spielern`;
  $("#row-know-each").classList.toggle("hidden", S.imposters < 2 && !S.chaos);
  $(".stepper", $("#imposters-out").parentElement.parentElement).classList.toggle("disabled", S.chaos);
  const roles = S.idiot + S.joker;
  const need = (S.chaos ? 1 : S.imposters) + 2 + roles;
  $("#roles-hint").textContent = !roles ? "" : S.players.length >= need ? "aktiv" : `ab ${need} Spielern`;
  $("#roles-hint").classList.toggle("err", !!roles && S.players.length < need);
}

function renderHintMode() {
  $$("#hint-mode button").forEach(b => { const on = b.dataset.v === S.hintMode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const desc = {
    none: "Nur „Du bist der Imposter“. Hart, aber fair für große Gruppen.",
    category: "Der Imposter sieht die Kategorie, zum Beispiel „Tiere“. Der Klassiker.",
    tip: "Kategorie plus ein Hinweis, zum Beispiel „Tiere“ und „Grau“ statt „Elefant“. Grenzt auf wenige Kandidaten ein.",
  };
  $("#hint-desc").textContent = desc[S.hintMode];
  $("#row-mystery").classList.toggle("hidden", S.hintMode !== "tip");
  if (S.hintMode !== "tip" && S.mystery) { S.mystery = false; $("#opt-mystery").checked = false; saveSettings(); }
}

function examples(cat, n = 3) {
  const ws = cat.words.filter(inLevel);
  return (ws.length ? ws : cat.words).slice(0, n).map(w => w[0]);
}

function renderDifficulty() {
  $$("#difficulty button").forEach(b => { const on = b.dataset.v === S.difficulty; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const pool = CATS.filter(c => S.cats.includes(c.id));
  const sample = (lv, n = 3) => shuffle(pool.flatMap(c => c.words.filter(w => wordLevel(w) === lv))).slice(0, n).map(w => w[0]).join(", ");
  const desc = {
    all: `Alles gemischt, von „${sample(1, 1) || "Hund"}“ bis „${sample(3, 1) || "Situationship"}“.`,
    easy: `Kennt jeder, zum Beispiel ${sample(1) || "Hund, Pizza, Berlin"}. Gut zum Reinkommen.`,
    medium: `Leicht und mittel, zum Beispiel ${sample(2) || "Kreisverkehr, Steuerberater"}. Der Normalfall.`,
    hard: `Vor allem die schweren, zum Beispiel ${sample(3) || "Fremdscham, Bausparvertrag"}. Für Profis und Nerds.`,
  };
  $("#difficulty-desc").textContent = desc[S.difficulty];
}

function renderCats() {
  const wrap = $("#cats");
  wrap.innerHTML = "";
  CATS.forEach(c => {
    const on = S.cats.includes(c.id);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cat" + (c.adult ? " adult" : "") + (on ? " on" : "");
    const n = c.words.filter(inLevel).length;
    b.innerHTML = `<span class="top"><span class="e">${c.emoji}</span><span class="lvl">${n}<span class="w"> Wörter</span></span>${c.adult ? '<span class="age">18+</span>' : ""}<span class="check">✓</span></span><span class="n">${esc(c.name)}</span><span class="d">${esc(examples(c, 2).join(", "))}</span>`;
    b.setAttribute("aria-pressed", on);
    b.addEventListener("click", () => {
      S.cats = on ? S.cats.filter(x => x !== c.id) : [...S.cats, c.id];
      saveSettings();
      renderCats();
      renderDifficulty();
    });
    wrap.append(b);
  });
  const words = CATS.filter(c => S.cats.includes(c.id)).reduce((n, c) => n + c.words.filter(inLevel).length, 0);
  $("#cat-hint").textContent = `${S.cats.length} von ${CATS.length}, ${words} Wörter`;
  $("#cat-hint").classList.toggle("err", !S.cats.length);
  $("#btn-start").textContent = S.cats.length ? "Los geht’s" : "Erst Kategorie wählen";
  $("#btn-start").classList.toggle("btn-primary", !!S.cats.length);
  $("#btn-start").classList.toggle("btn-ghost", !S.cats.length);
}
const setCats = f => { S.cats = CATS.filter(f).map(c => c.id); saveSettings(); renderCats(); renderDifficulty(); };
$("#cat-all").addEventListener("click", () => setCats(() => true));
$("#cat-none").addEventListener("click", () => setCats(() => false));
$("#cat-adult").addEventListener("click", () => setCats(c => c.adult));
$("#cat-family").addEventListener("click", () => setCats(c => !c.adult));

function renderTimer() {
  $$("#timer-mode button").forEach(b => { const on = +b.dataset.v === S.timer; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  $("#timer-out").textContent = S.timer ? fmt(S.timer) : "Aus";
  const [timeDec, timeInc] = $$('[data-step="timer"]');
  timeDec.disabled = S.timer <= 0;
  timeInc.disabled = S.timer >= 900;
}

const TOGGLES = ["chaos", "knoweach", "idiot", "joker", "mystery", "showcat", "starter", "nostart", "vote", "guess", "score", "sound"];
function renderToggles() {
  TOGGLES.forEach(k => { $("#opt-" + k).checked = !!S[k]; });
  $("#row-nostart").classList.toggle("hidden", !S.starter);
}
TOGGLES.forEach(k => $("#opt-" + k).addEventListener("change", e => {
  S[k] = e.target.checked;
  saveSettings();
  renderImposters();
  renderToggles();
}));

function renderSetup() {
  renderPlayers();
  renderImposters();
  renderHintMode();
  renderCats();
  renderDifficulty();
  renderTimer();
  renderToggles();
}

$$("[data-step]").forEach(b => b.addEventListener("click", () => {
  const d = +b.dataset.d;
  if (b.dataset.step === "imposters") { S.imposters += d; renderImposters(); }
  if (b.dataset.step === "timer") { S.timer = Math.min(900, Math.max(0, S.timer + d)); renderTimer(); }
  saveSettings();
}));
$("#hint-mode").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  S.hintMode = b.dataset.v;
  saveSettings();
  renderHintMode();
});
$("#difficulty").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  S.difficulty = b.dataset.v;
  saveSettings();
  renderDifficulty();
  renderCats();
});
$("#timer-mode").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  S.timer = +b.dataset.v;
  saveSettings();
  renderTimer();
});
$("#btn-reset-scores").addEventListener("click", () => {
  if (!Object.keys(scores).length && !Object.keys(impHist).length) return toast("Noch keine Punkte");
  confirmTap("reset", "Nochmal tippen: Punkte löschen", () => {
    scores = Object.create(null);
    impHist = Object.create(null);
    lastImps = [];
    store.save("imposter.scores", scores);
    store.save("imposter.imphist", impHist);
    store.save("imposter.lastimps", lastImps);
    toast("Punkte und Rotation zurückgesetzt");
  });
});

function pickWord() {
  const pool = CATS.filter(c => S.cats.includes(c.id));
  const seen = new Set();
  const build = f => pool.flatMap(c => c.words.filter(f).map(w => ({ cat: c, word: w[0], hint: w[1], level: wordLevel(w) }))).filter(x => { const k = x.word.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  let all = build(inLevel);
  if (!all.length) { seen.clear(); all = build(() => true); }
  let fresh = all.filter(x => !recent.includes(x.word));
  if (!fresh.length) { recent = []; fresh = all; }
  if (S.difficulty === "hard" && Math.random() < 0.65) {
    const hard = fresh.filter(x => x.level === 3);
    if (hard.length) fresh = hard;
  }
  const w = pick(fresh);
  recent = [w.word, ...recent].slice(0, Math.min(200, Math.floor(all.length * 0.8)));
  store.save("imposter.recent", recent);
  return w;
}

// ponytail: "related" = another word from the same category, same level if possible
function relatedWord(w) {
  const sib = w.cat.words.filter(x => x[0] !== w.word);
  const same = sib.filter(x => wordLevel(x) === w.level);
  return pick(same.length ? same : sib)?.[0] ?? null;
}

let audio;
function primeAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch {}
}

function pickImposters(count) {
  const known = S.players.filter(p => p in impHist).map(p => impHist[p]);
  const floor = known.length ? Math.min(...known) : 0;
  S.players.forEach(p => { if (!(p in impHist)) impHist[p] = floor; });
  const max = Math.max(...S.players.map(p => impHist[p]));
  S.players.forEach(p => { if (impHist[p] < max - 1) impHist[p] = max - 1; });
  const weight = i => Math.pow(max - impHist[S.players[i]] + 1, 2) * (lastImps.includes(S.players[i]) ? 0.15 : 1);
  let pool = S.players.map((_, i) => i);
  const chosen = [];
  while (chosen.length < count && pool.length) {
    const total = pool.reduce((t, i) => t + weight(i), 0);
    let r = Math.random() * total;
    const pick = pool.find(i => (r -= weight(i)) < 0) ?? pool[pool.length - 1];
    chosen.push(pick);
    pool = pool.filter(i => i !== pick);
  }
  return chosen;
}
function recordImposters() {
  G.imps.forEach(i => { impHist[S.players[i]] = (impHist[S.players[i]] || 0) + 1; });
  lastImps = [...G.imps].map(i => S.players[i]);
  store.save("imposter.imphist", impHist);
  store.save("imposter.lastimps", lastImps);
}

function startRound() {
  if (G && (G.pendingGuess || G.pendingCatch) && $(".view.active")?.dataset.view === "result") return toast("Erst das Ergebnis eintragen");
  S.players = S.players.map(p => p.trim()).filter(Boolean);
  if (S.players.length < 3) return toast("Mindestens 3 Spieler");
  if (!S.cats.length) {
    if ($(".view.active")?.dataset.view !== "setup") { renderSetup(); go("setup"); }
    $("#cats").closest("details").open = true;
    $("#cat-hint").scrollIntoView({ block: "center", behavior: scrollMode() });
    return;
  }
  const names = S.players.map(p => p.toLowerCase());
  if (new Set(names).size !== names.length) {
    if ($(".view.active")?.dataset.view !== "setup") { renderSetup(); go("setup"); } else renderPlayers();
    const dups = $$("#players .chip:not(.chip-add)").filter((_, i) => names.indexOf(names[i]) !== names.lastIndexOf(names[i]));
    dups.forEach(c => c.classList.add("dup"));
    dups[0].scrollIntoView({ block: "center", behavior: scrollMode() });
    $("#player-count-hint").textContent = "Zwei Spieler heißen gleich";
    $("#player-count-hint").classList.add("err");
    return;
  }
  S.imposters = Math.min(S.imposters, maxImposters(S.players.length));
  saveSettings();
  primeAudio();
  const n = S.players.length;
  const max = maxImposters(n);
  const count = S.chaos ? (Math.random() < 0.25 ? 0 : 1 + Math.floor(Math.random() * max)) : S.imposters;
  const imps = new Set(pickImposters(count));
  const w = pickWord();
  const crew = S.players.map((_, i) => i).filter(i => !imps.has(i));
  const starterPool = S.nostart && crew.length ? crew : S.players.map((_, i) => i);
  // ponytail: special roles only when at least two normal crew members remain
  const normals = shuffle([...crew]);
  const joker = S.joker && normals.length >= 3 ? normals.pop() : null;
  const idiotWord = S.idiot && normals.length >= 3 ? relatedWord(w) : null;
  const idiot = idiotWord ? normals.pop() : null;
  G = { word: w.word, hint: w.hint, cat: w.cat, imps, joker, idiot, idiotWord, jokerWon: false, order: S.players.map((_, i) => i), idx: 0, starter: pick(starterPool), accused: null, caught: false, guessed: null, pendingGuess: false, pendingCatch: false, noScore: false };
  showPass();
}
$("#btn-start").addEventListener("click", startRound);

function abortRound() {
  confirmTap("abort", "Nochmal tippen: Runde abbrechen", () => {
    stopTimer();
    G = null;
    renderSetup();
    go("setup");
    toast("Runde abgebrochen");
  });
}
$$(".btn-abort").forEach(b => b.addEventListener("click", abortRound));

function showPass() {
  const i = G.order[G.idx];
  const name = S.players[i];
  $("#pass-name").textContent = name;
  $("#pass-avatar").textContent = initial(name);
  $("#pass-avatar").style.background = color(i);
  $("#pass-progress").textContent = `${G.idx + 1} von ${S.players.length}`;
  $("#btn-iam").textContent = `Ich bin ${name}`;
  go("pass");
}

$("#btn-iam").addEventListener("click", () => {
  const i = G.order[G.idx];
  const name = S.players[i];
  const isImp = G.imps.has(i);
  $("#reveal-name").textContent = name;
  $("#reveal-progress").textContent = `${G.idx + 1}/${S.players.length}`;
  const pre = $("#dossier-pre"), word = $("#dossier-word"), sub = $("#dossier-sub");
  word.className = "word";
  if (isImp && !S.mystery) {
    word.classList.add("imp");
    pre.textContent = "Psst.";
    word.textContent = S.chaos ? "Du bist Imposter" : G.imps.size > 1 ? "Du bist ein Imposter" : "Du bist der Imposter";
    const others = [...G.imps].filter(j => j !== i).map(j => S.players[j]);
    let s = "";
    if (S.hintMode === "category") s = `Kategorie: <b>${esc(G.cat.emoji + " " + G.cat.name)}</b>`;
    if (S.hintMode === "tip") s = `Kategorie: <b>${esc(G.cat.emoji + " " + G.cat.name)}</b><br>Tipp: <b>${esc(G.hint)}</b>`;
    if (S.hintMode === "none") s = "Kein Hinweis. Viel Glück.";
    if (S.knoweach && others.length) s += `<br>Mit dir: <b>${esc(others.join(", "))}</b>`;
    sub.innerHTML = s;
  } else if (i === G.joker) {
    pre.textContent = "🃏 Du bist der Joker";
    word.textContent = G.word;
    sub.textContent = "Lass dich rauswählen, dann gewinnst du allein. Aber nicht zu auffällig.";
  } else {
    pre.textContent = S.showcat ? `${G.cat.emoji} ${G.cat.name}` : "Das geheime Wort";
    word.textContent = isImp ? G.hint : i === G.idiot ? G.idiotWord : G.word;
    sub.textContent = "Merk es dir gut.";
  }
  closeDossier();
  $("#btn-seen").disabled = true;
  $("#btn-seen").textContent = G.idx + 1 === S.players.length ? "Alle bereit" : "Verstanden, weitergeben";
  go("reveal");
});

const dossier = $("#dossier");
let holdT = null, holdStart = 0;
function openDossier() {
  clearInterval(holdT);
  holdT = null;
  dossier.classList.add("open");
  dossier.classList.remove("holding");
  $(".fill", dossier).style.height = "0";
  $("#dossier-open").classList.remove("hidden");
  $("#dossier-closed").classList.add("hidden");
  $("#btn-seen").disabled = false;
  if (navigator.vibrate && S.sound) navigator.vibrate(20);
}
function closeDossier() {
  clearInterval(holdT);
  holdT = null;
  dossier.classList.remove("holding");
  $(".fill", dossier).style.height = "0";
  dossier.classList.remove("open");
  $("#dossier-open").classList.add("hidden");
  $("#dossier-closed").classList.remove("hidden");
}
function startHold() {
  clearInterval(holdT);
  dossier.classList.add("holding");
  holdStart = Date.now();
  holdT = setInterval(() => {
    const p = Math.min(1, (Date.now() - holdStart) / 450);
    $(".fill", dossier).style.height = p * 100 + "%";
    if (p >= 1) openDossier();
  }, 30);
}
dossier.addEventListener("pointerdown", e => {
  e.preventDefault();
  if (holdT) return;
  try { dossier.setPointerCapture(e.pointerId); } catch {}
  startHold();
});
["pointerup", "pointercancel", "pointerleave"].forEach(ev => dossier.addEventListener(ev, closeDossier));
dossier.addEventListener("contextmenu", e => e.preventDefault());
dossier.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); startHold(); } });
dossier.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") closeDossier(); });
dossier.addEventListener("blur", closeDossier);

$("#btn-seen").addEventListener("click", () => {
  if ($("#btn-seen").disabled) return;
  closeDossier();
  G.idx++;
  if (G.idx < S.players.length) return showPass();
  startDiscussion();
});

let timer = { left: 0, total: 0, id: null, paused: false, end: 0 };
let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
}
function stopTimer() {
  clearInterval(timer.id);
  timer.id = null;
  wakeLock?.release?.();
  wakeLock = null;
}
function runTimer() {
  clearInterval(timer.id);
  timer.end = Date.now() + timer.left * 1000;
  timer.id = setInterval(() => {
    if (timer.paused) return;
    timer.left = Math.ceil((timer.end - Date.now()) / 1000);
    tick();
  }, 250);
}
function startDiscussion() {
  const starterName = S.players[G.starter];
  $("#starter-box").innerHTML = S.starter ? `${avatar(G.starter, starterName, "mini")} <b>${esc(starterName)}</b> gibt den ersten Hinweis` : "Wer will, fängt an";
  timer.total = timer.left = S.timer;
  timer.paused = false;
  const ring = $("#ring");
  ring.classList.remove("warn", "done", "paused");
  $("#timer-controls").classList.toggle("hidden", !S.timer);
  $("#btn-pause").textContent = "Pause";
  $("#btn-pause").classList.remove("hidden");
  $("#btn-to-vote").textContent = S.vote ? "Abstimmen" : "Aufdecken";
  if (!S.timer) {
    $("#time").textContent = "∞";
    $("#ring-bar").style.strokeDashoffset = 0;
    $("#discuss-hint").textContent = "Kein Limit. Redet, bis jemand abstimmen will.";
  } else {
    $("#discuss-hint").textContent = "Reihum ein Hinweis, dann diskutieren.";
    tick();
    runTimer();
  }
  keepAwake();
  go("discuss");
}
function tick() {
  const C = 2 * Math.PI * 45;
  $("#ring-bar").style.strokeDasharray = C;
  $("#ring-bar").style.strokeDashoffset = C * (1 - Math.max(0, timer.left) / timer.total);
  $("#time").textContent = fmt(Math.max(0, timer.left));
  const ring = $("#ring");
  ring.classList.toggle("warn", timer.left <= 10 && timer.left > 0);
  if (timer.left <= 0 && timer.id) {
    clearInterval(timer.id);
    timer.id = null;
    ring.classList.add("done");
    if (document.activeElement === $("#btn-pause")) $("#btn-plus").focus();
    $("#btn-pause").classList.add("hidden");
    $("#discuss-hint").textContent = "Zeit ist um. Abstimmen!";
    alarm();
  }
}
$("#btn-pause").addEventListener("click", () => {
  timer.paused = !timer.paused;
  if (!timer.paused) timer.end = Date.now() + timer.left * 1000;
  $("#btn-pause").textContent = timer.paused ? "Weiter" : "Pause";
  $("#ring").classList.toggle("paused", timer.paused);
  const hint = $("#discuss-hint");
  if (timer.paused) hint.dataset.text = hint.textContent;
  hint.textContent = timer.paused ? "Pausiert" : hint.dataset.text;
});
$("#btn-plus").addEventListener("click", () => {
  if (timer.left <= 0) {
    timer.total = 30;
    timer.left = 30;
    $("#ring").classList.remove("done");
    $("#btn-pause").classList.remove("hidden");
    $("#discuss-hint").textContent = "Nachspielzeit.";
    runTimer();
  } else {
    timer.left += 30;
    timer.end += 30000;
    timer.total = Math.max(timer.total, timer.left);
  }
  tick();
});

function alarm() {
  if (!S.sound) return;
  if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
  if (!audio) return;
  try {
    if (audio.state === "suspended") audio.resume();
    const ctx = audio;
    [0, 0.25, 0.5].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square";
      o.frequency.value = i === 2 ? 880 : 660;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.22);
    });
  } catch {}
}

$("#btn-to-vote").addEventListener("click", () => {
  stopTimer();
  if (!S.vote) return finishRound(null);
  G.accused = null;
  $('[data-view="vote"] h2').textContent = S.chaos ? "Wer ist verdächtig?" : G.imps.size > 1 ? "Wer ist ein Imposter?" : "Wer ist der Imposter?";
  const list = $("#vote-list");
  list.innerHTML = "";
  const options = S.players.map((name, i) => ({ i, html: `${avatar(i, name)}<span>${esc(name)}</span>` }));
  if (S.chaos) options.push({ i: "none", html: `<span class="avatar">∅</span><span>Es gibt keinen Imposter</span>` });
  options.forEach(o => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "vote-btn";
    b.innerHTML = o.html;
    b.setAttribute("aria-pressed", false);
    b.addEventListener("click", () => {
      G.accused = o.i;
      $$(".vote-btn", list).forEach((x, j) => { const on = j === options.indexOf(o); x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
      $("#btn-confirm-vote").disabled = false;
      $("#btn-confirm-vote").textContent = o.i === "none" ? "Aufdecken" : `${S.players[o.i]} anklagen`;
    });
    list.append(b);
  });
  $("#btn-confirm-vote").disabled = true;
  $("#btn-confirm-vote").textContent = "Anklagen";
  go("vote");
});
$("#btn-skip-vote").addEventListener("click", () => finishRound(null));
$("#btn-confirm-vote").addEventListener("click", () => { if (!$("#btn-confirm-vote").disabled) finishRound(G.accused); });

function finishRound(accused) {
  G.accused = accused;
  const impCount = G.imps.size;
  G.caught = typeof accused === "number" && G.imps.has(accused);
  G.noneRight = accused === "none" && impCount === 0;
  G.jokerWon = typeof accused === "number" && accused === G.joker;
  roundsPlayed++;
  store.save("imposter.rounds", roundsPlayed);
  const imps = [...G.imps];
  $("#result-catlabel").textContent = `${G.cat.emoji} ${G.cat.name}`;
  $("#result-imps").innerHTML = imps.length ? imps.map(i => `<span class="imp-tag">${avatar(i, S.players[i], "mini")}${esc(S.players[i])}</span>`).join("") : `<span class="imp-tag">Niemand. Chaos-Modus!</span>`;
  $("#result-implabel").textContent = plural(impCount, "Imposter", "Die Imposter");
  const roles = [];
  if (G.joker !== null) roles.push(`🃏 Joker: <b>${esc(S.players[G.joker])}</b>`);
  if (G.idiot !== null) roles.push(`🤪 Idiot: <b>${esc(S.players[G.idiot])}</b> hatte „${esc(G.idiotWord)}“`);
  $("#result-roles").innerHTML = roles.join("<br>");
  $("#result-roles").classList.toggle("hidden", !roles.length);
  $("#btn-catch-joker").classList.toggle("hidden", G.joker === null);
  const pre = $("#result-pre"), big = $("#result-big");
  big.className = "big";
  let mood = "";
  if (G.jokerWon) {
    showJokerWin();
  } else if (!imps.length) {
    if (accused === "none") { pre.textContent = "Richtig gerochen"; big.textContent = "Es gab keinen Imposter"; mood = "win"; }
    else if (accused === null) { pre.textContent = "Ihr habt euch umsonst verdächtigt"; big.textContent = "Es gab keinen Imposter"; }
    else { pre.textContent = `${S.players[accused]} war unschuldig`; big.textContent = "Es gab keinen Imposter"; mood = "lose"; }
  } else if (accused === null) {
    pre.textContent = "Aufgedeckt";
    big.textContent = plural(impCount, "Das war der Imposter", "Das waren die Imposter");
  } else if (G.caught) {
    pre.textContent = `${S.players[accused]} war’s` + escapedText(accused);
    big.textContent = "Erwischt!";
    mood = "win";
  } else {
    pre.textContent = accused === "none" ? "Falsch, es gab welche" : `${S.players[accused]} war unschuldig`;
    big.textContent = plural(impCount, "Imposter gewinnt!", "Imposter gewinnen!");
    mood = "lose";
  }
  if (mood) big.classList.add(mood);
  if (G.idiot !== null && accused === G.idiot) pre.textContent += ". Und der hatte nicht mal das richtige Wort";
  recordImposters();
  G.guessed = null;
  G.pendingCatch = accused === null && imps.length > 0;
  $("#catch-box").classList.toggle("hidden", !G.pendingCatch);
  $("#catch-q").textContent = plural(impCount, "Habt ihr den Imposter erwischt?", "Habt ihr mindestens einen Imposter erwischt?");
  $("#score-card").classList.add("hidden");
  mask(false);
  $("#mask-label").classList.add("hidden");
  $("#btn-again").disabled = false;
  go("result");
  if (G.pendingCatch) {
    G.pendingGuess = false;
    $("#guess-box").classList.add("hidden");
    if (S.guess) { mask(true); $("#mask-label").classList.remove("hidden"); }
    $("#btn-again").disabled = true;
    setTimeout(() => $("#catch-box").scrollIntoView({ block: "nearest", behavior: scrollMode() }), 350);
  } else offerGuess();
}
function showJokerWin() {
  $("#result-big").className = "big lose";
  $("#result-big").textContent = "Joker gewinnt!";
  $("#result-pre").textContent = `${S.players[G.joker]} wollte genau das`;
}
function escapedText(caughtIdx) {
  const escaped = [...G.imps].filter(i => i !== caughtIdx).map(i => S.players[i]);
  return escaped.length ? `. ${escaped.join(" und ")} ${plural(escaped.length, "ist", "sind")} entkommen.` : "";
}
function offerGuess() {
  const canGuess = S.guess && G.imps.size && G.caught;
  G.pendingGuess = !!canGuess;
  $("#guess-box").classList.toggle("hidden", !canGuess);
  if (!canGuess) return applyScore();
  mask(true);
  $("#mask-label").classList.remove("hidden");
  $("#btn-again").disabled = true;
  setTimeout(() => $("#guess-box").scrollIntoView({ block: "nearest", behavior: scrollMode() }), 350);
}
const mask = on => { const w = $("#result-word"); w.classList.toggle("masked", on); w.textContent = on ? "? ? ?" : G.word; if (on) w.setAttribute("aria-label", "Wort verdeckt"); else w.removeAttribute("aria-label"); };
const scrollMode = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
function resolveCatch(caught) {
  lock();
  G.pendingCatch = false;
  G.caught = caught;
  $("#catch-box").classList.add("hidden");
  const big = $("#result-big"), pre = $("#result-pre");
  big.className = "big " + (caught ? "win" : "lose");
  const names = [...G.imps].map(i => S.players[i]).join(" und ");
  big.textContent = caught ? "Erwischt!" : plural(G.imps.size, "Imposter gewinnt!", "Imposter gewinnen!");
  pre.textContent = caught ? `${names} ${plural(G.imps.size, "war’s", "waren’s")}` : `${names} ${plural(G.imps.size, "hat", "haben")} euch reingelegt`;
  offerGuess();
  $("#result-big").focus({ preventScroll: true });
}
$("#btn-catch-yes").addEventListener("click", () => resolveCatch(true));
$("#btn-catch-no").addEventListener("click", () => resolveCatch(false));
$("#btn-catch-joker").addEventListener("click", () => {
  lock();
  G.pendingCatch = false;
  G.caught = false;
  G.jokerWon = true;
  $("#catch-box").classList.add("hidden");
  showJokerWin();
  applyScore();
});
$("#btn-guess-right").addEventListener("click", () => { lock(); G.guessed = true; applyScore(); });
$("#btn-guess-wrong").addEventListener("click", () => { lock(); G.guessed = false; applyScore(); });

function applyScore() {
  window.scrollTo({ top: 0, behavior: scrollMode() });
  G.pendingGuess = false;
  G.pendingCatch = false;
  $("#guess-box").classList.add("hidden");
  $("#catch-box").classList.add("hidden");
  mask(false);
  $("#mask-label").classList.add("hidden");
  $("#btn-again").disabled = false;
  if (G.guessed !== null) {
    const big = $("#result-big"), pre = $("#result-pre");
    const caughtIdx = typeof G.accused === "number" ? G.accused : [...G.imps][0];
    const who = typeof G.accused === "number" ? S.players[G.accused] : [...G.imps].map(i => S.players[i]).join(" und ");
    const extra = typeof G.accused === "number" ? escapedText(caughtIdx) : "";
    big.className = "big " + (G.guessed ? "lose" : "win");
    const n = typeof G.accused === "number" ? 1 : G.imps.size;
    big.textContent = G.guessed ? plural(n, "Imposter gewinnt!", "Imposter gewinnen!") : "Crew gewinnt!";
    pre.textContent = (G.guessed ? `${who} ${plural(n, "hat", "haben")} das Wort erraten` : `${who} ${plural(n, "lag", "lagen")} daneben`) + extra;
  }
  if (G.caught && !G.guessed && !G.noScore) confetti();
  $("#result-big").focus({ preventScroll: true });
  if (!S.score || G.noScore) return;
  const delta = {};
  S.players.forEach((_, i) => delta[i] = 0);
  const voted = G.accused !== null;
  const caughtOne = typeof G.accused === "number" ? G.accused : -1;
  if (G.jokerWon) delta[G.joker] = 3;
  else {
    G.imps.forEach(i => {
      if (!G.caught) delta[i] += 2;
      else if (i !== caughtOne && voted) delta[i] += 1;
      if (G.guessed) delta[i] += 1;
    });
    if (G.caught && !G.guessed) S.players.forEach((_, i) => { if (!G.imps.has(i) && i !== G.joker) delta[i] += 1; });
    if (!G.imps.size && G.noneRight) S.players.forEach((_, i) => { if (i !== G.joker) delta[i] += 1; });
  }
  S.players.forEach((n, i) => { scores[n] = (scores[n] || 0) + delta[i]; });
  store.save("imposter.scores", scores);
  const rows = S.players.map((n, i) => ({ i, n, pts: scores[n] || 0, d: delta[i] })).sort((a, b) => b.pts - a.pts);
  const top = rows[0]?.pts || 0;
  $("#score-list").innerHTML = rows.map(r => `<div class="score-row${r.pts === top && top > 0 ? " lead" : ""}">${avatar(r.i, r.n, "mini")}<span class="n">${esc(r.n)}</span>${r.d ? `<span class="delta">+${r.d}</span>` : ""}<span class="pts">${r.pts}</span></div>`).join("");
  $("#score-card").classList.remove("hidden");
}

function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.className = "confetti";
  for (let i = 0; i < 60; i++) {
    const p = document.createElement("i");
    p.style.cssText = `left:${Math.random() * 100}%;background:${pick(COLORS)};animation-delay:${Math.random() * 0.8}s;animation-duration:${1.8 + Math.random()}s;transform:rotate(${Math.random() * 360}deg)`;
    box.append(p);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3200);
}

$("#btn-again").addEventListener("click", startRound);
$("#home-continue").addEventListener("click", startRound);

document.addEventListener("visibilitychange", () => {
  const v = $(".view.active")?.dataset.view;
  if (document.hidden && v === "reveal") closeDossier();
  if (!document.hidden && v === "discuss") keepAwake();
});
history.replaceState({ app: 1 }, "");
window.addEventListener("popstate", () => {
  history.pushState({ app: 1 }, "");
  if ($("#rules").open) return $("#rules").close();
  const v = $(".view.active")?.dataset.view;
  if (v === "result") { settlePending(true); G = null; renderHome(); go("home"); }
  else if (G && v !== "home") toast("Zum Abbrechen oben ✕ tippen");
  else if (v !== "home") { renderHome(); go("home"); }
});
history.pushState({ app: 1 }, "");

renderHome();
