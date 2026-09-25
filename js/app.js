"use strict";
/* ============================================================
   Gabi's Spieleabend — Punkte-Tracker & Spiele-Hub
   Vanilla JS, localStorage-Persistenz. Spieldaten: js/games.js
   ============================================================ */

const KEY = "wizard-tracker:v1";

/* ---------- Hilfsfunktionen ---------- */
function pick(a){return a[Math.floor(Math.random()*a.length)];}
function uuid(){
  if(crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function num(v,d){const n=parseInt(v,10);return isNaN(n)?(d||0):n;}
function clamp(v,mn,mx){if(mn!=null&&v<mn)v=mn;if(mx!=null&&v>mx)v=mx;return v;}
function fmtSigned(n){return (n>0?"+":"")+n;}
function avatar(name){let h=0;const s=String(name||"?");for(const ch of s)h+=ch.codePointAt(0);return AVATARS[h%AVATARS.length];}
function fmtDate(iso){try{return new Date(iso).toLocaleDateString("de-DE",{day:"2-digit",month:"short",year:"numeric"});}catch(e){return "";}}
function dirOf(g){return g.type==="free"?g.direction:GAMES[g.type].dir;}
/* Ansage-/Ergebnis-Spiele (Wizard-Regelwerk) – Kartenzahl kommt aus cards() */
function phased(type){return !!gameMeta(type).phased;}
function cardsOf(type,idx){const c=gameMeta(type).cards;return c?c(idx):null;}
function gameMeta(type){return GAMES[type]||Object.assign({},GAME_FALLBACK,{name:type});}
function makeAlias(taken){
  taken = taken||[];
  const free = DUMB_NAMES.filter(n=>!taken.includes(n));
  return pick(free.length?free:DUMB_NAMES);
}

/* ---------- Persistenz ---------- */
function load(){
  try{
    const raw=localStorage.getItem(KEY);
    if(!raw) return {activeGame:null,games:[],knownPlayers:[],draftSeconds:60};
    const p=JSON.parse(raw);
    if(!p||typeof p!=="object") throw new Error("bad");
    return {
      activeGame:(p.activeGame&&typeof p.activeGame==="object")?p.activeGame:null,
      games:Array.isArray(p.games)?p.games:[],
      knownPlayers:Array.isArray(p.knownPlayers)?p.knownPlayers:[],
      draftSeconds:(typeof p.draftSeconds==="number"&&p.draftSeconds>0)?p.draftSeconds:60
    };
  }catch(e){
    console.warn("localStorage konnte nicht gelesen werden:",e);
    return {activeGame:null,games:[],knownPlayers:[],draftSeconds:60};
  }
}
function save(){
  try{localStorage.setItem(KEY,JSON.stringify(state));}
  catch(e){console.warn("Speichern fehlgeschlagen:",e);}
}

let state = load();
let ui = { screen:"start" };

/* ---------- Scoring ---------- */
function newEntry(type){
  switch(type){
    case "wizard": case "fast": return {bid:0,tricks:0};
    case "junior": return {bid:0,fulfilled:false};
    case "extreme": return {colored:0,black:0,white:0,isBlackMage:false};
    case "druids": return {points:0,fifthDomain:false};
    case "witches": return {fire:0};
    default: return {points:0};
  }
}
function newRound(g){return {entries:g.players.map(()=>newEntry(g.type))};}

function roundScore(type, round){
  const es=round.entries;
  switch(type){
    case "wizard": case "fast": return es.map(e=>{
      const b=e.bid|0,t=e.tricks|0;
      return b===t ? 20+10*t : -10*Math.abs(b-t);
    });
    case "junior": return es.map(e=> e.fulfilled ? (e.bid===0?1:e.bid) : 0);
    case "extreme": {
      const totalBlack = es.reduce((s,e)=> s + (e.isBlackMage?0:(e.black|0)), 0);
      return es.map(e=> e.isBlackMage ? Math.max(0, 4-totalBlack)
                                      : (e.colored|0)*2+(e.black|0)*3+(e.white|0)*4);
    }
    case "druids": return es.map(e=> e.fifthDomain ? -3 : (e.points|0));
    case "witches": return es.map(e=> e.fire|0);
    default: return es.map(e=> e.points|0);
  }
}
function computeTotals(g,upto){
  const rounds = upto==null ? g.rounds : g.rounds.slice(0,upto);
  const totals = g.players.map(()=>0);
  rounds.forEach(r=>{ roundScore(g.type,r).forEach((v,p)=> totals[p]+=v); });
  return totals;
}
function computeRanking(g,upto){
  const totals=computeTotals(g,upto);
  const dir=dirOf(g);
  const idx=totals.map((_,i)=>i);
  idx.sort((a,b)=> dir==="most" ? totals[b]-totals[a] : totals[a]-totals[b]);
  const ranking=[]; let rank=0,prev=null,count=0;
  idx.forEach(pi=>{
    count++;
    if(prev===null || totals[pi]!==prev){ rank=count; prev=totals[pi]; }
    ranking.push({player:pi,name:g.players[pi].name,alias:g.players[pi].alias,score:totals[pi],rank});
  });
  return {totals,ranking};
}
function standingsMap(g){
  const {totals,ranking}=computeRanking(g,g.committed);
  const rankBy={}; ranking.forEach(r=>rankBy[r.player]=r.rank);
  return {totals,rankBy,ranking};
}
function curRound(){const g=state.activeGame;return g.rounds[g.roundIndex];}
function rowPreview(g,p){return roundScore(g.type,curRound())[p];}
function roundHasData(type,round){
  return round.entries.some(e=>{
    if(phased(type)) return (e.bid|0)!==0||(e.tricks|0)!==0;
    if(type==="junior") return (e.bid|0)!==0||e.fulfilled;
    if(type==="extreme") return (e.colored|0)||(e.black|0)||(e.white|0)||e.isBlackMage;
    if(type==="druids") return (e.points|0)!==0||e.fifthDomain;
    if(type==="witches") return (e.fire|0)!==0;
    return (e.points|0)!==0;
  });
}
function validateRound(g,idx){
  if(idx==null) idx=g.roundIndex;
  const r=g.rounds[idx];
  if(!r) return {ok:true};
  if(phased(g.type)){
    const cards=cardsOf(g.type,idx);
    const bidSum=r.entries.reduce((s,e)=>s+(e.bid|0),0);
    if(bidSum===cards) return {ok:false,msg:`Ansagen-Summe ist ${bidSum} – sie darf nicht genau ${cards} sein. Einer muss umsagen!`};
    const checkSum = (idx<g.committed) || g.phase==="result";
    if(checkSum){
      const sum=r.entries.reduce((s,e)=>s+(e.tricks|0),0);
      if(sum!==cards) return {ok:false,msg:`Summe der Stiche ist ${sum}, muss aber ${cards} sein.`};
    }
    return {ok:true};
  }
  if(g.type==="druids"){
    if(r.entries.filter(e=>e.fifthDomain).length>1)
      return {ok:false,msg:"Nur ein Spieler pro Runde kann die 5. Domäne kassieren."};
  }
  return {ok:true};
}

/* ---------- Spielfluss ---------- */
function startGame(){
  const players = ui.setupPlayers.filter(p=>p.name.trim())
    .map(p=>({name:p.name.trim(),alias:(p.alias||"").trim()}));
  const gd=GAMES[ui.setupType];
  if(players.length<gd.min||players.length>gd.max){
    toast(`Für ${gd.name} sind ${gd.min}–${gd.max} Spieler nötig (aktuell ${players.length}).`);
    return;
  }
  // Gleiche Namen verschmelzen in der Statistik -> nicht zulassen
  const lower=players.map(p=>p.name.toLowerCase());
  const dup=lower.find((n,i)=>lower.indexOf(n)!==i);
  if(dup){
    toast(`„${players.find(p=>p.name.toLowerCase()===dup).name}" ist doppelt – bitte Namen unterscheiden (z. B. Nachname dazu).`);
    return;
  }
  const g={
    id:uuid(), type:ui.setupType, startedAt:new Date().toISOString(), finishedAt:null,
    players, rounds:[], committed:0, roundIndex:0, phase:"bid",
    direction: ui.setupType==="free" ? ui.setupDirection : gd.dir
  };
  g.rounds.push(newRound(g));
  players.forEach(p=>{ if(!state.knownPlayers.includes(p.name)) state.knownPlayers.push(p.name); });
  state.activeGame=g; save();
  ui={screen:"round"}; render();
}
function commitRound(){
  const g=state.activeGame;
  const v=validateRound(g); if(!v.ok){toast(v.msg);return;}
  const wasNew = g.roundIndex===g.committed;
  if(!wasNew){
    // Bearbeitung einer bestehenden Runde -> zurück zur aktuellen
    save();
    g.roundIndex=g.committed;
    if(!g.rounds[g.roundIndex]) g.rounds[g.roundIndex]=newRound(g);
    g.phase="bid"; render(); return;
  }
  g.committed++;
  const gd=GAMES[g.type];
  if(!gd.open && g.committed>=gd.rounds(g.players.length)){ finishGame(); return; }
  g.roundIndex=g.committed;
  if(!g.rounds[g.roundIndex]) g.rounds[g.roundIndex]=newRound(g);
  g.phase="bid"; save(); render();
}
function endGameEarly(){
  const g=state.activeGame; const gd=GAMES[g.type];
  const fresh=g.rounds[g.committed];
  // Offene Spiele: jede gültige Runde mit Daten zählt. Wizard: nur wenn die
  // Ergebnisphase komplett ist (Stichsumme stimmt) – sonst wäre die Runde halb.
  const complete = gd.open || (phased(g.type) && g.phase==="result");
  if(complete && fresh && roundHasData(g.type,fresh) && validateRound(g,g.committed).ok){ g.committed++; }
  finishGame();
}
function finishGame(){
  const g=state.activeGame;
  g.rounds=g.rounds.slice(0,g.committed);
  const {totals,ranking}=computeRanking(g,g.committed);
  g.totals=totals; g.ranking=ranking;
  g.winners=ranking.filter(r=>r.rank===1).map(r=>r.name);
  g.finishedAt=new Date().toISOString();
  delete g.roundIndex; delete g.phase;
  state.games.push(g);
  state.activeGame=null;
  save();
  ui={screen:"reveal", game:g, order:ranking.slice().reverse(), index:0,
      consolation:pick(CONSOLATIONS), phase:"reveal"};
  render();
}

/* ============================================================
   RENDERING
   ============================================================ */
const $app=document.getElementById("app");
const SCREEN_DEPTH={start:0,setup:1,history:1,draft:1,round:2,reveal:3};
let lastScreen=null;
let activeVT=null;
function skipTransition(){ if(activeVT){ try{activeVT.skipTransition();}catch(e){} activeVT=null; } }
function render(options={}){
  const target=ui.screen||"start";
  const changed=lastScreen!==null && target!==lastScreen;
  const resetScroll=options.resetScroll===true || lastScreen===null || changed;
  const scrollY=resetScroll ? (target==="start" && SCREEN_DEPTH[lastScreen]===1 ? (renderStart.y||0) : 0) : window.scrollY;
  if(target==="start") renderStart.y=0;
  const update=()=>doRender(scrollY);
  if(changed && document.startViewTransition && !document.hidden && !activeVT
     && !window.matchMedia("(prefers-reduced-motion: reduce)").matches){
    const dNew=SCREEN_DEPTH[target]!=null?SCREEN_DEPTH[target]:1;
    const dOld=SCREEN_DEPTH[lastScreen]!=null?SCREEN_DEPTH[lastScreen]:1;
    document.documentElement.dataset.nav = dNew>=dOld ? "fwd" : "back";
    lastScreen=target;
    try{
      const vt=document.startViewTransition(update);
      if(vt){
        activeVT=vt;
        ["updateCallbackDone","ready","finished"].forEach(k=>{
          if(vt[k]&&vt[k].catch) vt[k].catch(()=>{});
        });
        if(vt.finished&&vt.finished.finally) vt.finished.finally(()=>{ if(activeVT===vt) activeVT=null; });
      }
    }catch(e){ update(); }
    return;
  }
  lastScreen=target;
  update();
}
function doRender(scrollY=0){
  if(ui.screen!=="draft") stopDraft();
  switch(ui.screen){
    case "start": renderStart(); break;
    case "setup": renderSetup(); break;
    case "round": renderRound(); break;
    case "reveal": renderReveal(); break;
    case "history": renderHistory(); break;
    case "draft": renderDraft(); break;
    default: renderStart();
  }
  window.scrollTo(0,scrollY);
}

/* ---------- Markup-Bausteine ---------- */
function miniCard(letter){return `<span class="minicard">${esc(letter)}</span>`;}
function gameBadge(name){return `<span class="gamebadge">${esc(name)}</span>`;}

/* ----- Startbildschirm ----- */
function renderStart(){
  const ag=state.activeGame, n=state.games.length;
  const thumb=(src,letter)=>`<span class="st-thumb">${src?`<img src="${src}" alt="" width="500" height="700" decoding="async">`:esc(letter)}</span>`;
  let resume="";
  if(ag){
    const gd=gameMeta(ag.type);
    resume=`<button class="st-row st-resume g-${esc(ag.type)}" data-action="nav-continue">
      ${thumb(GAMES[ag.type]&&`assets/cards/${gd.art||ag.type}.webp`,gd.letter)}
      <span class="st-rowtxt"><small>Laufendes Spiel</small><b>${esc(gd.name)}</b><i>Runde ${(ag.committed||0)+1} · ${ag.players.length} Spieler</i></span>
      <span class="st-pill">Weiter</span>
    </button>`;
  }
  const shelf=GAME_ORDER.map((t,i)=>{
    const g=GAMES[t], r=`${g.min}–${g.max}`;
    return `<button class="st-card g-${t}" style="--i:${i}" data-action="nav-setup" data-type="${t}" aria-label="${esc(g.name)} starten, ${r} Spieler">
      <span class="st-art"><img src="assets/cards/${g.art||t}.webp" alt="" width="500" height="700" loading="lazy" decoding="async"></span>
      <b>${esc(g.name)}</b><i>${r} Spieler</i>
    </button>`;
  }).join("");
  const deal=renderStart.dealt?"":" deal"; renderStart.dealt=true;
  $app.innerHTML=`
    <header class="st-head"><h1 class="sr-only">Gabi’s Spieleabend</h1><img class="st-banner" src="assets/icons/banner.webp" alt="" width="1200" height="672" decoding="async" fetchpriority="high"></header>
    ${resume}
    <section class="st-sec">
      <h2 class="st-h">Spiele &amp; Timer</h2>
      <a class="st-feature g-imposter" href="imposter/">
        <span class="st-hero"><img src="imposter/assets/hero.jpg" alt="" width="1200" height="675" decoding="async"><span class="st-new">Neu</span></span>
        <span class="st-feat-body">
          <b>Imposter</b>
          <span class="st-sub">Alle kennen das Wort. Einer nicht.</span>
          <span class="st-feat-foot"><i>3–20 Spieler</i><span class="st-pill">Spielen</span></span>
        </span>
      </a>
      <button class="st-row g-draft" data-action="nav-draft" aria-label="Yu-Gi-Oh! Draft-Timer öffnen">
        ${thumb("assets/cards/draft.webp")}
        <span class="st-rowtxt"><b>Yu-Gi-Oh! Draft</b><i>Pick-Timer mit Gong</i></span>
        <span class="st-pill">Öffnen</span>
      </button>
    </section>
    <section class="st-sec">
      <div class="st-hrow"><h2 class="st-h" id="st-score-h">Punkte zählen</h2><span>${GAME_ORDER.length} Spiele</span></div>
      <div class="st-shelf${deal}" role="group" aria-labelledby="st-score-h">${shelf}</div>
    </section>
    <button class="st-row st-lib" data-action="nav-history">${thumb("assets/icons/scorekeeper-crest.webp")}<span class="st-rowtxt"><b>Verlauf &amp; Statistik</b><i>${n?`${n} ${n===1?"Partie":"Partien"} gespielt`:"Noch keine Partie"}</i></span><span class="st-pill">Ansehen</span></button>
  `;
  const sh=$app.querySelector(".st-shelf");
  sh.scrollLeft=renderStart.x||0;
  if(deal){
    if(!("IntersectionObserver" in window)) sh.classList.replace("deal","dealt");
    else new IntersectionObserver(([e],o)=>{if(e.isIntersecting){sh.classList.replace("deal","dealt");o.disconnect();}},{threshold:.15}).observe(sh);
  }
}

/* ----- Spieler-Setup ----- */
function renderSetup(){
  const gd=GAMES[ui.setupType];
  if(!ui.setupPlayers){
    ui.setupPlayers=[];
    for(let i=0;i<gd.min;i++) ui.setupPlayers.push({name:"",alias:""});
    ui.setupDirection = ui.setupType==="free" ? "most" : gd.dir;
  }
  const players=ui.setupPlayers.map((p,i)=>`
    <div class="pcard">
      <span class="pnum" style="background:${PLAYER_COLORS[i%PLAYER_COLORS.length]}">${i+1}</span>
      <div class="fields">
        <input class="name" data-action="setup-name" data-i="${i}" value="${esc(p.name)}"
          placeholder="Name Spieler ${i+1}" maxlength="24" autocomplete="off">
        <div class="dashline"></div>
        ${p.alias?`<div class="alias">${esc(p.alias)}</div>`:""}
      </div>
      <button class="aliasbtn" data-action="setup-alias" data-i="${i}" title="Neuen Alias würfeln">Alias</button>
      <button class="xbtn" data-action="setup-remove" data-i="${i}" title="Entfernen">✕</button>
    </div>`).join("");

  const canAdd=ui.setupPlayers.length<gd.max;
  const addBtn=canAdd
    ? `<button class="addbtn" data-action="setup-add">+ Noch wer dazu</button>`
    : `<div class="hint" style="text-align:center">Maximale Spielerzahl erreicht.</div>`;

  const recent=state.knownPlayers.slice(-12).reverse();
  const chips = recent.length ? `
    <div class="chiprow">
      <span class="chiplabel">Zuletzt dabei:</span>
      ${recent.map(n=>`<button class="chip" data-action="setup-chip" data-name="${esc(n)}">${esc(n)}</button>`).join("")}
    </div>` : "";

  const dirSel = ui.setupType==="free" ? `
    <h2 class="sec">Wer gewinnt?</h2>
    <div class="seg">
      <button data-action="setup-dir" data-dir="most" class="${ui.setupDirection==="most"?"on":""}">Meiste Punkte</button>
      <button data-action="setup-dir" data-dir="least" class="${ui.setupDirection==="least"?"on":""}">Wenigste Punkte</button>
    </div>` : "";

  $app.innerHTML=`
    <div class="setup-top g-${esc(ui.setupType)}">
      <button class="backlink" data-action="nav-start">← Zurück</button>
      ${gameBadge(gd.name)}
    </div>
    <h1 class="screen-title">Wer sitzt<br>am Tisch?</h1>
    <p class="screen-sub">${esc(gd.tag)} · ${gd.min}–${gd.max} Spieler</p>
    ${chips}
    <div class="plist">${players}</div>
    <div style="margin-top:12px">${addBtn}</div>
    <div class="alias-all-row">
      <button class="alias-allbtn" data-action="setup-alias-all">Alle Aliase würfeln</button>
      <div>
        <small>Echter Name bleibt für die Statistik – gespielt wird unterm Alias. Nochmal würfeln geht immer.</small>
      </div>
    </div>
    ${dirSel}
    <div class="actionbar"><div class="inner">
      <button class="btn-cta" data-action="setup-start">Karten auf den Tisch – los geht's!</button>
    </div></div>
  `;
}

/* ----- Rundenerfassung ----- */
function renderRound(){
  const g=state.activeGame;
  if(!g){ui={screen:"start"};return render();}
  const gd=GAMES[g.type];
  const editing = g.roundIndex<g.committed;
  const {rankBy,totals}=standingsMap(g);
  const totalRounds = gd.open ? null : gd.rounds(g.players.length);
  const cardsR = gd.cards ? gd.cards(g.roundIndex) : null;

  const prevDis = g.roundIndex<=0 ? "disabled" : "";
  const nextDis = g.roundIndex>=g.committed ? "disabled" : "";
  const roundLabel = `Runde ${g.roundIndex+1}${totalRounds?` / ${totalRounds}`:""}`;
  const cardsLabel = cardsR!=null ? `${cardsR} Karte${cardsR===1?"":"n"}` : "";

  let phaseBar="";
  if(phased(g.type) && !editing){
    phaseBar=`<div class="phasebar">
      <span class="ph ${g.phase==="bid"?"on":""}">1 · Ansagen</span>
      <span class="ph ${g.phase==="result"?"on":""}">2 · Ergebnisse</span>
    </div>`;
  }

  let banner="";
  if(g.type==="witches"){
    const mx=Math.max(...totals,0);
    if(mx>=gd.endAt) banner=`<div class="warnhint">Ein Spieler hat ${mx} Feuerpunkte (≥ ${gd.endAt})! Zeit, das Spiel zu beenden.</div>`;
  }
  if(g.type==="extreme" && g.committed>=gd.rounds(g.players.length)){
    banner=`<div class="warnhint">Standardrunden gespielt. Weiterspielen oder mit „Fertig" beenden.</div>`;
  }

  const rows=g.players.map((pl,p)=>playerRow(g,pl,p,rankBy,totals,editing,cardsR)).join("");

  let primary, sumbar="";
  if(phased(g.type) && (editing||g.phase==="bid")){
    const bidSum=curRound().entries.reduce((s,e)=>s+(e.bid|0),0);
    sumbar+=`<div class="sumbar ${bidSum===cardsR?"bad":"good"}" id="bidSum">Ansagen gesamt: <b>${bidSum}</b> · darf nicht ${cardsR} sein</div>`;
  }
  if(phased(g.type) && (editing||g.phase==="result")){
    const sum=curRound().entries.reduce((s,e)=>s+(e.tricks|0),0);
    const okS=sum===cardsR;
    sumbar+=`<div class="sumbar ${okS?"good":"bad"}" id="trickSum">Stiche gesamt: <b>${sum}</b> / ${cardsR}</div>`;
  }
  if(phased(g.type) && !editing && g.phase==="bid"){
    primary=`<button class="btn-cta" data-action="round-phase-next">Weiter zu den Ergebnissen ▸</button>`;
  }else if(editing){
    primary=`<button class="btn-cta" id="commitBtn" data-action="round-commit">Speichern</button>`;
  }else{
    primary=`<button class="btn-cta" id="commitBtn" data-action="round-commit">Runde abschließen</button>`;
  }

  const backPhase = (phased(g.type) && !editing && g.phase==="result")
    ? `<div class="center" style="margin-bottom:10px"><button class="pill small" data-action="round-phase-back">◂ Zurück zu den Ansagen</button></div>` : "";

  $app.innerHTML=`
    <div class="topbar g-${esc(g.type)}">
      ${gameBadge(gd.name)}<div class="grow"></div>
      <button class="finbtn" data-action="round-finish">Fertig</button>
    </div>
    <div class="roundhead">
      <button class="navb" data-action="round-prev" ${prevDis}>◂</button>
      <div class="rmid">
        <div class="rn">${roundLabel}</div>
        <div class="rc">${cardsLabel}</div>
        ${editing?`<div class="editbadge">Runde bearbeiten</div>`:""}
      </div>
      <button class="navb" data-action="round-next" ${nextDis}>▸</button>
    </div>
    <p class="hint" style="text-align:center;margin-top:0">${esc(gd.hint)}</p>
    ${banner}
    ${phaseBar}
    ${backPhase}
    <div class="prows">${rows}</div>
    ${sumbar}
    <div class="actionbar"><div class="inner">
      <button class="pill" data-action="round-standings" style="flex:0 0 auto">Stand</button>
      ${primary}
    </div></div>
  `;
  liveRefresh();
}

function stepper(p,field,value,mn,mx){
  // inputmode="numeric" nur bei min>=0: das iOS-Ziffernfeld hat kein Minus,
  // beim freien Spiel (negative Punkte) daher Standard-Nummerntastatur.
  return `<div class="stepper">
    <button class="stp" data-action="step" data-p="${p}" data-field="${field}" data-delta="-1">−</button>
    <input class="stpval" data-action="setval" data-p="${p}" data-field="${field}"
      ${mn!=null?`data-min="${mn}"`:""} ${mx!=null?`data-max="${mx}"`:""}
      type="number" ${mn!=null&&mn>=0?'inputmode="numeric"':""} value="${value}">
    <button class="stp" data-action="step" data-p="${p}" data-field="${field}" data-delta="1">+</button>
  </div>`;
}
function rankBadge(rank){
  const cls = rank===1?"r1":rank===2?"r2":rank===3?"r3":"";
  return `<span class="rank ${cls}">${rank}</span>`;
}
function isBadScore(g,v){return dirOf(g)==="least" ? v>0 : v<0;}
function previewChip(g,p){
  const v=rowPreview(g,p);
  return `<span class="js-preview pv ${isBadScore(g,v)?"neg":""}" data-p="${p}">${fmtSigned(v)}</span>`;
}

function playerRow(g,pl,p,rankBy,totals,editing,cardsR){
  const e=curRound().entries[p];
  const nm=pl.alias?esc(pl.alias):esc(pl.name);
  const sub=pl.alias?`<div class="al">${esc(pl.name)}</div>`:"";
  let ctrls="";
  const showPreview = !(phased(g.type) && !editing && g.phase==="bid");

  switch(g.type){
    case "wizard": case "fast": {
      const mode = editing ? "edit" : g.phase;
      if(mode==="bid"){
        ctrls=`<div class="field"><span class="lab">Ansage (0–${cardsR})</span>${stepper(p,"bid",e.bid,0,cardsR)}</div>`;
      }else if(mode==="result"){
        ctrls=`<span class="bidchip">Ansage: <b>${e.bid}</b></span>
          <div class="field"><span class="lab">Stiche (0–${cardsR})</span>${stepper(p,"tricks",e.tricks,0,cardsR)}</div>`;
      }else{ // edit
        ctrls=`<div class="field"><span class="lab">Ansage</span>${stepper(p,"bid",e.bid,0,cardsR)}</div>
          <div class="field"><span class="lab">Stiche</span>${stepper(p,"tricks",e.tricks,0,cardsR)}</div>`;
      }
      break;
    }
    case "junior": {
        ctrls=`<div class="field"><span class="lab">Ansage (0–${cardsR})</span>${stepper(p,"bid",e.bid,0,cardsR)}</div>
        <button class="toggle ${e.fulfilled?"on":""}" data-action="toggle" data-p="${p}" data-field="fulfilled">${e.fulfilled?"Erfüllt":"Nicht erfüllt"}</button>`;
      break;
    }
    case "extreme": {
      if(e.isBlackMage){
        const totalBlack=curRound().entries.reduce((s,x)=>s+(x.isBlackMage?0:(x.black|0)),0);
        ctrls=`<div class="mageline">Schwarzmagier · ${totalBlack} schwarze Siegel verteilt → ${Math.max(0,4-totalBlack)} Punkte</div>
          <button class="toggle on ember" data-action="toggle" data-p="${p}" data-field="isBlackMage">Schwarzmagier</button>`;
      }else{
        ctrls=`<div class="field"><span class="lab">Farbig (×2)</span>${stepper(p,"colored",e.colored,0,20)}</div>
          <div class="field"><span class="lab">Schwarz (×3)</span>${stepper(p,"black",e.black,0,20)}</div>
          <div class="field"><span class="lab">Weiß (×4)</span>${stepper(p,"white",e.white,0,20)}</div>
          <button class="toggle" data-action="toggle" data-p="${p}" data-field="isBlackMage">Schwarzmagier</button>`;
      }
      break;
    }
    case "druids": {
      if(e.fifthDomain){
        ctrls=`<div class="mageline">5. Domäne kassiert → −3 Punkte</div>
          <button class="toggle on ember" data-action="toggle" data-p="${p}" data-field="fifthDomain">5. Domäne (−3)</button>`;
      }else{
        ctrls=`<div class="field"><span class="lab">Punkte (0–48)</span>${stepper(p,"points",e.points,0,48)}</div>
          <button class="toggle" data-action="toggle" data-p="${p}" data-field="fifthDomain">5. Domäne (−3)</button>`;
      }
      break;
    }
    case "witches": {
      ctrls=`<div class="field"><span class="lab">Feuerpunkte (0–30)</span>${stepper(p,"fire",e.fire,0,30)}</div>`;
      break;
    }
    default: { // free
      ctrls=`<div class="field"><span class="lab">Punkte</span>${stepper(p,"points",e.points,null,null)}</div>`;
    }
  }

  return `<div class="prow">
    <div class="ptop">
      ${rankBadge(rankBy[p]||0)}
      <span class="who"><span class="nm">${nm}</span>${sub}</span>
      <span class="tot"><b>${totals[p]}</b>${showPreview?previewChip(g,p):""}</span>
    </div>
    <div class="ctrls">${ctrls}</div>
  </div>`;
}

function liveRefresh(){
  const g=state.activeGame;
  if(!g||ui.screen!=="round") return;
  document.querySelectorAll(".js-preview").forEach(el=>{
    const v=rowPreview(g,+el.dataset.p);
    const txt=fmtSigned(v);
    if(el.textContent!==txt){
      el.textContent=txt;
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
    }
    el.classList.toggle("neg",isBadScore(g,v));
  });
  const sumEl=document.getElementById("trickSum");
  if(sumEl && phased(g.type)){
    const cards=cardsOf(g.type,g.roundIndex);
    const sum=curRound().entries.reduce((s,e)=>s+(e.tricks|0),0);
    sumEl.innerHTML=`Stiche gesamt: <b>${sum}</b> / ${cards}`;
    sumEl.classList.toggle("bad",sum!==cards);
    sumEl.classList.toggle("good",sum===cards);
  }
  const bidEl=document.getElementById("bidSum");
  if(bidEl && phased(g.type)){
    const cards=cardsOf(g.type,g.roundIndex);
    const bidSum=curRound().entries.reduce((s,e)=>s+(e.bid|0),0);
    bidEl.innerHTML=`Ansagen gesamt: <b>${bidSum}</b> · darf nicht ${cards} sein`;
    bidEl.classList.toggle("bad",bidSum===cards);
    bidEl.classList.toggle("good",bidSum!==cards);
  }
  const btn=document.getElementById("commitBtn");
  if(btn){const v=validateRound(g);btn.disabled=!v.ok;btn.classList.toggle("disabled",!v.ok);}
}

/* ----- Zwischenstand-Modal ----- */
function openStandings(){
  const g=state.activeGame;
  const {ranking}=computeRanking(g,g.committed);
  const rows=ranking.map(r=>{
    const pl=g.players[r.player];
    return `<div class="standrow">
      <span class="r">${r.rank}</span>
      <span class="n">${pl.alias?esc(pl.alias):esc(pl.name)}</span>
      <span class="s">${r.score}</span>
    </div>`;
  }).join("");
  const dir=dirOf(g)==="most"?"Meiste Punkte gewinnen":"Wenigste Punkte gewinnen";
  showModal(`<h3>Zwischenstand</h3><div class="hint" style="margin-top:-6px">${dir} · nach ${g.committed} Runde${g.committed===1?"":"n"}</div>${rows||'<div class="empty" style="color:rgba(40,64,47,.55)">Noch keine Runde abgeschlossen.</div>'}
    <button class="btn-dark" data-action="modal-close" style="width:100%;margin-top:14px">Schließen</button>`);
}
function showModal(html){
  const m=document.getElementById("modal");
  m.innerHTML=`<div class="modal">${html}</div>`;
  m.hidden=false;
}
function closeModal(){const m=document.getElementById("modal");m.hidden=true;m.innerHTML="";}

/* ----- Sieger-Reveal ----- */
function renderReveal(){
  if(ui.phase==="podium"){ renderPodium(); return; }
  const order=ui.order, i=ui.index, total=order.length;
  if(i===0){
    $app.innerHTML=`
      <div class="reveal-wrap">
        <h1 class="screen-title" style="margin-top:40px">Die Enthüllung</h1>
        <div class="teaser">
          <p>Wer hat sich am wenigsten mit Ruhm bekleckert?<br>Wir decken von <b>hinten</b> auf …</p>
        </div>
      </div>
      <div class="actionbar"><div class="inner">
        <button class="btn-cta" data-action="reveal-next">Letzten Platz enthüllen</button>
      </div></div>`;
    return;
  }
  const cur=order[i-1];
  const isWin=cur.rank===1;
  const g=ui.game; const pl=g.players[cur.player];
  const already=order.slice(0,i-1).map(o=>{
    const q=g.players[o.player];
    return `<div class="mini"><span class="mr">${o.rank}.</span><span class="mn">${q.alias?esc(q.alias):esc(q.name)}</span><span>${o.score}</span></div>`;
  }).reverse().join("");
  const flavor=(i===1 && total>1)?`<div class="reveal-flavor">${esc(ui.consolation)}</div>`:"";
  const nextBtn=(i<total)
    ? `<button class="btn-cta" data-action="reveal-next">Weiter enthüllen ▸</button>`
    : `<button class="btn-cta" data-action="reveal-podium">Zur Siegerehrung</button>`;
  $app.innerHTML=`
    <div class="reveal-wrap">
      <div class="reveal-stage ${isWin?"win":""}">
        <div class="reveal-face">
          <div class="reveal-place">${isWin?"Sieger":"Platz "+cur.rank}</div>
          <div class="reveal-av">${avatar(pl.name)}</div>
          <div class="reveal-name">${pl.alias?esc(pl.alias):esc(pl.name)}</div>
          ${pl.alias?`<div class="reveal-real">alias ${esc(pl.name)}</div>`:""}
          <div class="reveal-score"><span class="countup" data-to="${cur.score}">0</span> <small>Punkte</small></div>
          ${flavor}
        </div>
      </div>
      ${already?`<div class="revealed-list">${already}</div>`:""}
    </div>
    <div class="actionbar"><div class="inner">${nextBtn}</div></div>`;
  const cu=$app.querySelector(".countup");
  if(cu) countUp(cu, cur.score);
}
function renderPodium(){
  const g=ui.game;
  const rank=g.ranking;
  const byRank=(r)=>rank.filter(x=>x.rank===r);
  const first=byRank(1), second=byRank(2), third=byRank(3);
  const podBlock=(entries,place)=>{
    if(!entries.length) return `<div class="pod p${place}" style="visibility:hidden"><div class="block"></div></div>`;
    const inner=entries.map(entry=>{
      const pl=g.players[entry.player];
      return `<div class="av">${avatar(pl.name)}</div>
        <div class="nm">${pl.alias?esc(pl.alias):esc(pl.name)}</div>
        <div class="sc">${entry.score}</div>`;
    }).join("");
    return `<div class="pod p${place}">${inner}<div class="block">${place}</div></div>`;
  };
  const winnerNames=first.map(e=>{const pl=g.players[e.player];return pl.alias?esc(pl.alias):esc(pl.name);}).join(" &amp; ");
  const list=rank.map(r=>{
    const pl=g.players[r.player];
    return `<div class="finrow ${r.rank===1?"win":""}">
      <span class="r">${r.rank}.</span>
      <span class="who"><span class="nm">${pl.alias?esc(pl.alias):esc(pl.name)}</span>${pl.alias?`<span class="al">${esc(pl.name)}</span>`:""}</span>
      <span class="s">${r.score}</span>
    </div>`;
  }).join("");
  $app.innerHTML=`
    <div style="text-align:center;margin-top:34px">
      <div class="eyebrow">Siegerehrung</div>
      <h1 class="home-title" style="font-size:32px">${first.length>1?"Geteilter Thron":"Sieger"}!</h1>
      <p class="screen-sub" style="margin-top:6px">${winnerNames} ${first.length>1?"teilen sich den Thron":"regiert den Tisch"}</p>
    </div>
    <div class="podium">
      ${podBlock(second,2)}
      ${podBlock(first,1)}
      ${podBlock(third,3)}
    </div>
    <h2 class="sec">Endstand</h2>
    <div class="finlist">${list}</div>
    <div class="row" style="margin-top:18px">
      <button class="btn-cta grow" data-action="result-again" style="width:auto">Nochmal</button>
      <button class="pill grow" data-action="nav-history">Verlauf</button>
    </div>
    <div class="center" style="margin-top:10px">
      <button class="pill" data-action="nav-start" style="width:100%">Startseite</button>
    </div>
  `;
  launchConfetti();
}

/* ----- Verlauf & Statistik ----- */
function renderHistory(){
  if(ui.gameFilter===undefined) ui.gameFilter="all";
  if(ui.monthFilter===undefined) ui.monthFilter="all";

  const games=state.games.slice().sort((a,b)=> (b.finishedAt||b.startedAt||"").localeCompare(a.finishedAt||a.startedAt||""));

  const typesPresent=[...new Set(state.games.map(g=>g.type))];
  const gameChips=`<button class="chip ${ui.gameFilter==="all"?"on":""}" data-action="hist-fg" data-val="all">Alle Spiele</button>`+
    GAME_ORDER.filter(t=>typesPresent.includes(t)).map(t=>`<button class="chip ${ui.gameFilter===t?"on":""}" data-action="hist-fg" data-val="${t}">${esc(GAMES[t].name)}</button>`).join("");
  const months=[...new Set(state.games.map(g=>(g.finishedAt||g.startedAt||"").slice(0,7)).filter(Boolean))].sort().reverse();
  const monthLabel=(m)=>{try{const[y,mo]=m.split("-");return new Date(+y,+mo-1,1).toLocaleDateString("de-DE",{month:"long",year:"numeric"});}catch(e){return m;}};
  const monthChips=`<button class="chip ${ui.monthFilter==="all"?"on":""}" data-action="hist-fm" data-val="all">Alle Monate</button>`+
    months.map(m=>`<button class="chip ${ui.monthFilter===m?"on":""}" data-action="hist-fm" data-val="${esc(m)}">${esc(monthLabel(m))}</button>`).join("");

  const {rows,games:filtered}=computeStats(ui.gameFilter,ui.monthFilter);
  const lb = rows.length ? rows.map((r,i)=>`
    <div class="lbrow">
      <span class="r">${i+1}</span>
      <span class="n">${esc(r.name)}</span>
      <span class="w">${r.wins} Siege</span>
      <span class="rt">${r.rate}% · ${r.played}×</span>
    </div>`).join("") : `<div class="empty" style="color:rgba(40,64,47,.55)">Noch keine Spiele mit diesem Filter.</div>`;

  const totalGames=filtered.length;
  const totalWins=rows.reduce((s,r)=>s+r.wins,0);
  const topPlayer=rows[0]?rows[0].name:"–";

  const historyList = games.length ? games.map(g=>{
    const gd=gameMeta(g.type);
    const wins=(g.winners||[]).join(", ")||"–";
    const detail=(g.ranking||[]).map(r=>{
      const pl=(g.players||[])[r.player]||{};
      return `<div class="dr"><span class="r">${r.rank}.</span><span class="n">${pl.alias?esc(pl.alias)+" ("+esc(pl.name)+")":esc(r.name)}</span><span>${r.score}</span></div>`;
    }).join("");
    return `<div class="gcard g-${esc(g.type)} ${ui.expanded===g.id?"open":""}" data-action="hist-expand" data-id="${esc(g.id)}">
      <div class="g-top">
        ${miniCard(gd.letter)}
        <span class="g-mid"><span class="gn">${esc(gd.name)}</span><span class="gd">${fmtDate(g.finishedAt||g.startedAt)} · ${(g.players||[]).length} Spieler</span></span>
        <span class="g-win">Sieger: ${esc(wins)}</span>
      </div>
      <div class="g-detail">${detail||'<span class="hint" style="color:rgba(40,64,47,.55)">Keine Daten.</span>'}</div>
    </div>`;
  }).join("") : `<div class="empty">Noch keine Spiele gespielt.<br>Zeit, die Karten zu mischen!</div>`;

  $app.innerHTML=`
    <div class="setup-top">
      <button class="backlink" data-action="nav-start">← Startseite</button>
    </div>
    <div class="eyebrow" style="margin-top:18px">Am Tisch bei Gabi</div>
    <h1 class="screen-title" style="margin-top:2px">Chronik &amp; Ruhm</h1>

    <div class="statgrid">
      <div class="stat"><b>${totalGames}</b><small>Spiele</small></div>
      <div class="stat"><b>${totalWins}</b><small>Siege vergeben</small></div>
      <div class="stat"><b style="font-size:1.05rem">${esc(topPlayer)}</b><small>an der Spitze</small></div>
    </div>

    <h2 class="sec">Meiste Siege</h2>
    <div class="chiprow" style="margin-top:0"><span class="chiplabel">Spiel:</span>${gameChips}</div>
    <div class="chiprow"><span class="chiplabel">Monat:</span>${monthChips}</div>
    <div class="panel" style="margin-top:14px">${lb}</div>

    <h2 class="sec">Vergangene Spiele</h2>
    <div class="glist">${historyList}</div>

    <h2 class="sec">Daten</h2>
    <div class="row rwrap printbtns">
      <button class="pill small grow" data-action="data-export">Exportieren</button>
      <button class="pill small grow" data-action="data-import">Importieren</button>
      <button class="pill small grow" data-action="data-print">Als PDF</button>
    </div>
    <div style="height:20px"></div>
  `;
}
function computeStats(gameFilter,monthFilter){
  const games=state.games.filter(g=>{
    if(gameFilter!=="all" && g.type!==gameFilter) return false;
    if(monthFilter!=="all"){ if((g.finishedAt||g.startedAt||"").slice(0,7)!==monthFilter) return false; }
    return true;
  });
  const wins={},played={};
  games.forEach(g=>{
    const seen=new Set();
    (g.players||[]).forEach(p=>{ if(!seen.has(p.name)){seen.add(p.name);played[p.name]=(played[p.name]||0)+1;} });
    (g.winners||[]).forEach(n=> wins[n]=(wins[n]||0)+1);
  });
  const rows=Object.keys(played).map(n=>({name:n,wins:wins[n]||0,played:played[n],
    rate: played[n]?Math.round(100*(wins[n]||0)/played[n]):0}));
  rows.sort((a,b)=> b.wins-a.wins || b.rate-a.rate || a.name.localeCompare(b.name));
  return {games,rows};
}

/* ----- Yu-Gi-Oh! Draft-Timer ----- */
const draft={running:false,waiting:false,endAt:0,timerId:null,picks:0,lastTickSec:null};
let audioCtx=null;
function beep(freq,dur,when,type,gain){
  try{
    audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended") audioCtx.resume();
    const t=audioCtx.currentTime+(when||0);
    const o=audioCtx.createOscillator(),g=audioCtx.createGain();
    o.type=type||"sine"; o.frequency.value=freq;
    g.gain.setValueAtTime(gain||.25,t);
    g.gain.exponentialRampToValueAtTime(.001,t+dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t+dur+.05);
  }catch(e){/* Sound optional */}
}
function soundStart(){beep(523,.15); beep(784,.3,.16);}
function soundTick(){beep(880,.09,0,"square",.16);}
function soundEnd(){beep(660,.2); beep(660,.2,.24); beep(440,.65,.48,"sawtooth",.3);}

/* Sprachansagen (Web Speech API, deutsche Stimme, Beeps als Fallback) */
let deVoice=null;
function initVoice(){
  if(!("speechSynthesis" in window)) return;
  const pickV=()=>{
    const vs=speechSynthesis.getVoices();
    deVoice = vs.find(v=>v.lang==="de-DE") || vs.find(v=>v.lang&&v.lang.toLowerCase().startsWith("de")) || null;
  };
  pickV();
  speechSynthesis.addEventListener("voiceschanged",pickV);
}
initVoice();
function say(text,opts){
  try{
    if(!("speechSynthesis" in window)) return false;
    const u=new SpeechSynthesisUtterance(text);
    if(deVoice) u.voice=deVoice;
    u.lang="de-DE";
    u.rate=(opts&&opts.rate)||1.05;
    u.pitch=(opts&&opts.pitch)||1.1;
    u.volume=1;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    return true;
  }catch(e){return false;}
}
function fmtSecs(s){return s>=60 ? Math.floor(s/60)+":"+String(s%60).padStart(2,"0") : String(s);}

/* Bildschirm anlassen, solange der Draft-Timer läuft */
let wakeLock=null;
function lockScreen(){
  if(!("wakeLock" in navigator) || (wakeLock&&!wakeLock.released)) return;
  navigator.wakeLock.request("screen").then(l=>{wakeLock=l;}).catch(()=>{});
}
function unlockScreen(){
  if(wakeLock){wakeLock.release().catch(()=>{});wakeLock=null;}
}
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&(draft.running||draft.waiting)) lockScreen();
});

function stopDraft(){
  if(draft.timerId){clearInterval(draft.timerId);draft.timerId=null;}
  draft.running=false; draft.waiting=false;
  unlockScreen();
}
function startDraft(silent){
  draft.waiting=false; draft.running=true; draft.lastTickSec=null;
  draft.endAt=Date.now()+state.draftSeconds*1000;
  lockScreen();
  soundStart();
  if(!silent) say(pick(DRAFT_START_PHRASES));
  draft.timerId=setInterval(draftTick,100);
  renderDraft();
}
function draftTick(){
  const remain=draft.endAt-Date.now();
  if(remain<=0){ finishPick(); return; }
  const sec=Math.ceil(remain/1000);
  if(sec<=3 && sec!==draft.lastTickSec){
    draft.lastTickSec=sec;
    if(!say(String(sec),{rate:1.15})) soundTick();
  }
  updateDraftDisplay(remain);
}
function finishPick(){
  if(draft.timerId){clearInterval(draft.timerId);draft.timerId=null;}
  draft.running=false; draft.waiting=true; draft.picks++;
  soundEnd();
  setTimeout(()=>say(pick(DRAFT_END_PHRASES),{rate:1,pitch:1.15}),350);
  if(navigator.vibrate) navigator.vibrate([220,90,220]);
  renderDraft();
  setTimeout(()=>{ if(ui.screen==="draft"&&draft.waiting) startDraft(true); },2000);
}
function updateDraftDisplay(remainMs){
  const ring=document.getElementById("draftRing");
  const time=document.getElementById("draftTime");
  if(!ring||!time) return;
  const total=state.draftSeconds*1000;
  const pct=Math.max(0,Math.min(1,remainMs/total))*100;
  const col=remainMs<=total*.25?"var(--danger-bright)":"var(--cream)";
  ring.style.background=`conic-gradient(${col} ${pct}%, rgba(243,234,215,.12) ${pct}%)`;
  time.textContent=fmtSecs(Math.ceil(remainMs/1000));
}
function renderDraft(){
  const secs=state.draftSeconds;
  const active=draft.running||draft.waiting;
  const presets=[10,20,30,45,60,90].map(v=>
    `<button class="chip ${secs===v?"on":""}" data-action="draft-preset" data-val="${v}">${fmtSecs(v)}${v<60?" s":" min"}</button>`).join("");
  const settings = active ? "" : `
    <h2 class="sec">Zeit pro Pick</h2>
    <div class="chiprow" style="margin-top:0">${presets}</div>
    <div class="draft-steprow">
      <button class="stp onfelt" data-action="draft-step" data-delta="-5">−</button>
      <span class="val">${secs} Sek.</span>
      <button class="stp onfelt" data-action="draft-step" data-delta="5">+</button>
    </div>
    <p class="hint" style="text-align:center;margin-top:14px">Läuft automatisch weiter: Gong → 2 Sekunden weitergeben → nächster Pick. Bis du stoppst.</p>`;
  $app.innerHTML=`
    <div class="setup-top g-draft">
      <button class="backlink" data-action="nav-start">← Zurück</button>
      ${gameBadge("Yu-Gi-Oh! Draft")}
    </div>
    <h1 class="screen-title">Draft-Timer</h1>
    <p class="screen-sub">Karten aussuchen, bis der Gong kommt – dann weitergeben!</p>
    <div class="draft-ring ${draft.waiting?"done":""}" id="draftRing">
      <div class="draft-time" id="draftTime">${draft.waiting?"WEITER":fmtSecs(secs)}</div>
      <div class="draft-sub">${draft.running?"läuft…":draft.waiting?"weitergeben!":"bereit"}</div>
    </div>
    ${draft.waiting?`<div class="draft-msg">WEITERGEBEN!</div>`:""}
    ${draft.picks?`<div class="draft-picks">Picks bisher: <b>${draft.picks}</b></div>`:""}
    ${settings}
    <div class="actionbar"><div class="inner">
      <button class="btn-cta ${active?"danger":""}" data-action="draft-startstop">${active?"Stopp":"Start"}</button>
    </div></div>`;
  if(draft.running) updateDraftDisplay(draft.endAt-Date.now());
}

/* ---------- Animationen ---------- */
function countUp(el,to){
  const dur=750, start=performance.now(), from=0;
  function step(t){
    const k=Math.min(1,(t-start)/dur);
    const e=1-Math.pow(1-k,3);
    el.textContent=Math.round(from+(to-from)*e);
    if(k<1) requestAnimationFrame(step);
    else el.textContent=to;
  }
  requestAnimationFrame(step);
}
function sizeConfetti(c,ctx){
  const dpr=Math.min(2,window.devicePixelRatio||1);
  c.width=window.innerWidth*dpr; c.height=window.innerHeight*dpr;
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
function launchConfetti(){
  const c=document.getElementById("confetti");
  if(!c || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx=c.getContext("2d");
  sizeConfetti(c,ctx);
  const colors=["#f3ead7","#e9c063","#c98a2f","#3c5fd0","#c23a6b","#3f9552","#8a4fc9"];
  const parts=[];
  const N=170;
  for(let i=0;i<N;i++){
    parts.push({x:Math.random()*window.innerWidth, y:-20-Math.random()*window.innerHeight*0.4,
      r:4+Math.random()*7, col:colors[i%colors.length],
      vy:2.5+Math.random()*4.5, vx:-2.5+Math.random()*5,
      rot:Math.random()*Math.PI*2, vr:-0.25+Math.random()*0.5});
  }
  let frames=0;
  function frame(){
    frames++;
    ctx.clearRect(0,0,c.width,c.height);
    parts.forEach(p=>{
      p.x+=p.vx; p.y+=p.vy; p.vy+=0.06; p.rot+=p.vr;
      ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot);
      ctx.fillStyle=p.col; ctx.fillRect(-p.r/2,-p.r/2,p.r,p.r*0.55); ctx.restore();
    });
    if(frames<230) requestAnimationFrame(frame);
    else ctx.clearRect(0,0,c.width,c.height);
  }
  frame();
}

/* ---------- Toast ---------- */
let toastTimer=null;
function toast(msg){
  const t=document.getElementById("toast");
  t.textContent=msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>t.classList.remove("show"),2600);
}

/* ---------- Export / Import ---------- */
function exportData(){
  try{
    const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url; a.download=`spieleabend-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
    toast("Daten exportiert");
  }catch(e){toast("Export fehlgeschlagen.");}
}
function importData(file){
  const reader=new FileReader();
  reader.onload=()=>{
    try{
      const data=JSON.parse(reader.result);
      if(!data||typeof data!=="object"||!Array.isArray(data.games)) throw new Error("Ungültige Struktur");
      const ids=new Set(state.games.map(g=>g.id));
      let added=0;
      data.games.forEach(g=>{
        if(g && g.id && !ids.has(g.id) && Array.isArray(g.players)){ state.games.push(g); ids.add(g.id); added++; }
      });
      if(Array.isArray(data.knownPlayers)) data.knownPlayers.forEach(n=>{ if(typeof n==="string"&&!state.knownPlayers.includes(n)) state.knownPlayers.push(n); });
      save();
      toast(`Import: ${added} neue${added===1?"s":""} Spiel${added===1?"":"e"} hinzugefügt.`);
      render();
    }catch(e){
      console.warn("Import fehlgeschlagen:",e);
      toast("Import fehlgeschlagen – ungültige Datei.");
    }
  };
  reader.onerror=()=>toast("Datei konnte nicht gelesen werden.");
  reader.readAsText(file);
}

/* ============================================================
   EVENT-DELEGATION
   ============================================================ */
function handleAction(a,el){
  const g=state.activeGame;
  switch(a){
    /* Navigation */
    case "nav-start": ui={screen:"start"}; render(); break;
    case "nav-setup":
      renderStart.x=el.closest(".st-shelf")?.scrollLeft||0;
      renderStart.y=window.scrollY;
      ui={screen:"setup", setupType:el.dataset.type, setupPlayers:null};
      render(); break;
    case "nav-history": renderStart.y=ui.screen==="start"?window.scrollY:0; ui={screen:"history"}; render(); break;
    case "nav-draft": renderStart.y=window.scrollY; draft.picks=0; ui={screen:"draft"}; render(); break;
    case "draft-preset": state.draftSeconds=+el.dataset.val; save(); renderDraft(); break;
    case "draft-step":
      state.draftSeconds=clamp(state.draftSeconds+(+el.dataset.delta),5,600);
      save(); renderDraft(); break;
    case "draft-startstop":
      if(draft.running||draft.waiting){ stopDraft(); renderDraft(); }
      else startDraft(false);
      break;
    case "nav-continue":
      if(state.activeGame){ ui={screen:"round"}; render(); }
      break;

    /* Setup */
    case "setup-add":
      if(ui.setupPlayers.length<GAMES[ui.setupType].max){ ui.setupPlayers.push({name:"",alias:""}); render(); }
      break;
    case "setup-remove":
      ui.setupPlayers.splice(+el.dataset.i,1); render(); break;
    case "setup-alias":
      ui.setupPlayers[+el.dataset.i].alias=makeAlias(ui.setupPlayers.map(p=>p.alias)); render(); break;
    case "setup-alias-all":
      ui.setupPlayers.forEach(p=>{ p.alias=makeAlias(ui.setupPlayers.map(x=>x.alias)); });
      render(); break;
    case "setup-chip": {
      const gd=GAMES[ui.setupType];
      const name=el.dataset.name;
      const empty=ui.setupPlayers.find(p=>!p.name.trim());
      if(empty){ empty.name=name; }
      else if(ui.setupPlayers.length<gd.max){ ui.setupPlayers.push({name:name,alias:""}); }
      else { toast("Maximale Spielerzahl erreicht."); }
      render(); break;
    }
    case "setup-dir": ui.setupDirection=el.dataset.dir; render(); break;
    case "setup-start": startGame(); break;

    /* Runde */
    case "step": {
      const st=el.closest(".stepper"); const inp=st.querySelector(".stpval");
      const p=+el.dataset.p, field=el.dataset.field, delta=+el.dataset.delta;
      const mn=inp.dataset.min!==undefined?+inp.dataset.min:null;
      const mx=inp.dataset.max!==undefined?+inp.dataset.max:null;
      const e=curRound().entries[p];
      e[field]=clamp((e[field]|0)+delta,mn,mx);
      inp.value=e[field];
      save();
      // Extreme: Schwarzmagier-Zeile hängt von fremden Siegeln ab -> voll rendern
      if(g.type==="extreme") render(); else liveRefresh();
      break;
    }
    case "toggle": {
      const p=+el.dataset.p, field=el.dataset.field;
      const e=curRound().entries[p];
      const nv=!e[field];
      if(nv && (field==="isBlackMage"||field==="fifthDomain")){
        curRound().entries.forEach(x=>x[field]=false);
      }
      e[field]=nv; save(); render(); break;
    }
    case "round-prev":
      if(g.roundIndex>0){ g.roundIndex--; g.phase="bid"; save(); render(); }
      break;
    case "round-next":
      if(g.roundIndex<g.committed){ g.roundIndex++; g.phase="bid"; save(); render(); }
      break;
    case "round-phase-next": {
      const v=validateRound(g);
      if(!v.ok){ toast(v.msg); break; }
      g.phase="result"; save(); render(); break;
    }
    case "round-phase-back":
      g.phase="bid"; save(); render(); break;
    case "round-commit": commitRound(); break;
    case "round-standings": openStandings(); break;
    case "round-finish":
      showModal(`<h3>Spiel beenden?</h3>
        <p class="hint" style="margin:0 0 4px">Das Spiel wird beendet und die Sieger werden feierlich enthüllt.</p>
        <div class="row" style="margin-top:14px">
          <button class="btn-line grow" data-action="modal-close">Abbrechen</button>
          <button class="btn-danger grow" data-action="round-finish-confirm">Beenden</button>
        </div>`);
      break;
    case "round-finish-confirm": closeModal(); endGameEarly(); break;

    /* Reveal */
    case "reveal-next":
      ui.index++;
      if(ui.index===ui.order.length) setTimeout(launchConfetti,350);
      render(); break;
    case "reveal-podium":
      ui.phase="podium"; render(); break;

    /* Ergebnis */
    case "result-again": {
      const src=ui.game;
      ui={screen:"setup", setupType:src.type,
          setupPlayers:src.players.map(p=>({name:p.name,alias:p.alias})),
          setupDirection:src.direction||GAMES[src.type].dir};
      render(); break;
    }

    /* Historie */
    case "hist-fg": ui.gameFilter=el.dataset.val; render(); break;
    case "hist-fm": ui.monthFilter=el.dataset.val; render(); break;
    case "hist-expand": {
      const id=el.dataset.id;
      ui.expanded = ui.expanded===id ? null : id;
      render(); break;
    }
    case "data-export": exportData(); break;
    case "data-import": document.getElementById("importFile").click(); break;
    case "data-print": window.print(); break;

    /* Modal */
    case "modal-close": closeModal(); break;
  }
}

$app.addEventListener("click",(ev)=>{
  const el=ev.target.closest("[data-action]");
  if(!el) return;
  const a=el.dataset.action;
  // Inputs nicht als Klick-Aktion behandeln
  if(a==="setval"||a==="setup-name") return;
  ev.preventDefault();
  handleAction(a,el);
});
// Modal-Backdrop schließt
document.getElementById("modal").addEventListener("click",(ev)=>{
  const el=ev.target.closest("[data-action]");
  if(el){ handleAction(el.dataset.action,el); return; }
  if(ev.target.id==="modal") closeModal();
});

// Live-Eingabe (kein Re-Render -> Fokus bleibt)
$app.addEventListener("input",(ev)=>{
  const el=ev.target.closest("[data-action]");
  if(!el) return;
  const a=el.dataset.action;
  if(a==="setup-name"){
    ui.setupPlayers[+el.dataset.i].name=el.value;
    // Alias-Zeile nicht live neu rendern (Fokus) – aktualisiert beim nächsten Render
    return;
  }
  if(a==="setval"){
    const p=+el.dataset.p, field=el.dataset.field;
    const mn=el.dataset.min!==undefined?+el.dataset.min:null;
    const mx=el.dataset.max!==undefined?+el.dataset.max:null;
    // Wert clampen, Feld selbst aber nicht anfassen (würde beim Tippen stören)
    curRound().entries[p][field]=clamp(num(el.value,0),mn,mx);
    save(); liveRefresh();
  }
});

// Eine alleinstehende Null ist ein Ausgangswert, kein Eingabebestandteil.
// Beim Antippen wird das Feld leer; ohne Eingabe erscheint beim Verlassen wieder 0.
$app.addEventListener("focusin",(ev)=>{
  const el=ev.target.closest('[data-action="setval"]');
  if(el && el.value==="0") el.value="";
});
$app.addEventListener("focusin",e=>{const c=e.target.closest(".st-card");if(c)c.scrollIntoView({block:"nearest",inline:"nearest"});});
$app.addEventListener("focusout",(ev)=>{
  const el=ev.target.closest('[data-action="setval"]');
  if(el && el.value.trim()==="") el.value="0";
});
// Blur/Enter -> clamp + Re-Render
$app.addEventListener("change",(ev)=>{
  const el=ev.target.closest('[data-action="setval"]');
  if(!el) return;
  const p=+el.dataset.p, field=el.dataset.field;
  const mn=el.dataset.min!==undefined?+el.dataset.min:null;
  const mx=el.dataset.max!==undefined?+el.dataset.max:null;
  curRound().entries[p][field]=clamp(num(el.value,0),mn,mx);
  save(); render();
});

// Swipe-Gesten: Runde wischen, Reveal weiterwischen, nach rechts = zurück
let swipeStart=null;
$app.addEventListener("touchstart",(ev)=>{
  const t=ev.touches[0];
  swipeStart={x:t.clientX,y:t.clientY,time:Date.now()};
},{passive:true});
$app.addEventListener("touchend",(ev)=>{
  if(!swipeStart) return;
  const t=ev.changedTouches[0];
  const dx=t.clientX-swipeStart.x, dy=t.clientY-swipeStart.y;
  const dt=Date.now()-swipeStart.time;
  swipeStart=null;
  if(dt>600 || Math.abs(dx)<64 || Math.abs(dx)<Math.abs(dy)*2) return;
  const dummy={dataset:{}};
  if(ui.screen==="round" && state.activeGame){
    handleAction(dx<0?"round-next":"round-prev",dummy);
  }else if(ui.screen==="reveal" && ui.phase!=="podium" && dx<0){
    handleAction(ui.index<ui.order.length?"reveal-next":"reveal-podium",dummy);
  }else if((ui.screen==="setup"||ui.screen==="history"||ui.screen==="draft") && dx>0){
    handleAction("nav-start",dummy);
  }
},{passive:true});

document.getElementById("importFile").addEventListener("change",(ev)=>{
  const f=ev.target.files&&ev.target.files[0];
  if(f) importData(f);
  ev.target.value="";
});

window.addEventListener("pagehide",skipTransition);
document.addEventListener("visibilitychange",()=>{ if(document.hidden) skipTransition(); });
window.addEventListener("resize",()=>{
  skipTransition();
  const c=document.getElementById("confetti");
  if(c) sizeConfetti(c,c.getContext("2d"));
});

/* ---------- Start ---------- */
render();
if("serviceWorker" in navigator && location.protocol!=="file:")
  navigator.serviceWorker.register("sw.js").catch(()=>{});
