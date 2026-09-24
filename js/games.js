"use strict";
/* ============================================================
   Spiele-Register + Stammdaten (Aliase, Sprüche, Avatare).
   Reine Daten/Regeln — Logik und Rendering liegen in app.js.
   ============================================================ */

const GAMES = {
  wizard: {
    name:"Wizard", letter:"W", min:3, max:6, dir:"most", open:false, phased:true,
    rounds:(n)=>Math.floor(60/n),
    cards:(i)=>i+1,
    tag:"Sag deine Stiche voraus – ganz genau!",
    hint:"Ansage korrekt = 20 + 10 je Stich · falsch = −10 je Differenz. Ansagen-Summe ≠ Kartenzahl!"
  },
  fast: {
    name:"Wizard Fast", letter:"⚡", min:3, max:6, dir:"most", open:false, phased:true,
    rounds:(n)=>Math.floor(60/n)-5,
    cards:(i)=> i<5 ? 2+2*i : i+6,
    tag:"Wizard im Schnelldurchlauf – Start mit zwei Karten.",
    hint:"Karten: 2 · 4 · 6 · 8 · 10, danach +1 pro Runde. Ansage korrekt = 20 + 10 je Stich · falsch = −10 je Differenz."
  },
  extreme: {
    name:"Wizard Extreme", letter:"X", min:3, max:5, dir:"least", open:true,
    rounds:(n)=>n,
    tag:"Weniger ist besser – sammle keine Siegel!",
    hint:"Weniger ist besser! Farbig +2 · Schwarz +3 · Weiß +4. Schwarzmagier = max(0, 4 − verteilte schwarze Siegel)."
  },
  junior: {
    name:"Wizard Junior", letter:"J", min:3, max:6, dir:"most", open:false,
    rounds:(n)=> n<=4?8 : n===5?7 : 6,
    cards:(i)=>i+1,
    tag:"Genau die Ansage erfüllen!",
    hint:"Erfüllt = +Ansage (0 erfüllt = +1) · nicht erfüllt = 0. Keine Minuspunkte."
  },
  druids: {
    name:"Druids", letter:"D", min:3, max:5, dir:"most", open:false,
    rounds:()=>5,
    tag:"Sammle die wertvollsten Domänen.",
    hint:"Punkte der obersten Domänenkarten (0–48) · oder 5. Domäne kassiert = −3 (max. 1 Spieler/Runde)."
  },
  witches: {
    name:"Witches", letter:"H", min:3, max:6, dir:"least", open:true, endAt:70,
    rounds:null,
    tag:"Feuerpunkte sind schlecht – halt dich fern!",
    hint:"Wenigste Feuerpunkte gewinnen. Spiel endet, sobald jemand ≥ 70 hat. Feuerkarte +1 · Wasserhexe +5 · Pygmäenkönigin +10 · Feuerhexe verdoppelt (max 15) · Erdhexe −5 · Feuerzauber: Gegner +20/25/30."
  },
  free: {
    name:"Freies Spiel", letter:"F", min:2, max:10, dir:"most", open:true,
    rounds:null,
    tag:"Zähl was du willst.",
    hint:"Beliebige Rundenzahl · direkte Punkteingabe (auch negativ)."
  }
};
const GAME_ORDER = ["wizard","fast","extreme","junior","druids","witches","free"];
/* Fallback für importierte Spiele mit unbekanntem Typ */
const GAME_FALLBACK = {name:"?", letter:"?"};

/* Spielernummern-Farben (Setup-Kreise), zyklisch */
const PLAYER_COLORS = ["#3c5fd0","#c23a6b","#3f9552","#3aa0c2","#8a4fc9","#c98a2f","#c2502f","#2b6e5e","#6e2b44","#235a6e"];

/* ---------- Alias-Generator: eine Riesenliste richtig dummer Namen ---------- */
const DUMB_NAMES = [
  "Gizkopf","Coach","Der Lauch","Ehrenmann","Flitzpiepe","Pfosten","Lappen","Brudi","Bratan",
  "Halber Hahn","Schnitzelfreund","Kartoffelsalat","Gurkenwasser","Wurstwasser","Kaltgetränk",
  "Döner-Dieter","Currywurst-Kalle","Bockwurst-Bernd","Leberkäs-Larry","Pommes-Paule","Majo-Magier",
  "Ketchup-König","Senfgesicht","Zwiebel-Zlatan","Knoblauch-Kevin","Toast-Torben","Semmel-Sepp",
  "Mettwoch-Micha","Frikadellen-Fee","Nutella-Ninja","Zimtschnecken-Zar","Waffel-Wolf","Pudding-Pate",
  "Milchreis-Milan","Grießbrei-Greis","Käsekuchen-Karl","Muckefuck-Manni","Spezi-Spezialist",
  "Pfandflaschen-Pirat","Bierdeckel-Boss","Feierabend-Zauberer","Möchtegern-Merlin","Hobby-Hexer",
  "Amateur-Alchemist","Diplom-Lappen","Praktikant","Azubi des Grauens","Chefkoch","Putzplan-Paladin",
  "Spülmaschinen-Sami","Staubsauger-Sultan","Teppich-Titan","Kühlschrank-Kaiser","Heizdecken-Held",
  "Gartenzwerg-General","Rasenmäher-Rüdiger","Mülltonnen-Magnat","Laubbläser-Legende","Kellerkind",
  "Dachboden-Dämon","WLAN-Wikinger","Bluetooth-Barbar","Akkustand 1%","Ladekabel-Leiher",
  "Bildschirmbräune","Tastatur-Tiger","Maus-Magier","Lag-Lord","AFK-Alfred","Tutorial-Verlierer",
  "Respawn-Rainer","Turbo-Theo","Disco-Dieter","Gucci-Günther","Aldi-Astronaut","Lidl-Legende",
  "Netto-Ninja","Penny-Prinz","Sparfuchs","Rewe-Ritter","Edeka-Elf","Tankstellen-Troll",
  "Bus-Verpasser","Bahnsteig-Bandit","Stau-Stefan","Blinker-Vergesser","Parkplatz-Poet",
  "Jogginghosen-Joker","Socken-in-Sandalen","Bauchtaschen-Boss","Cargohosen-Casanova",
  "Schnarchnase","Schlummertaste","Montagsgesicht","Kalendermuffel","Halbwissen-Harry",
  "Klugscheißer Deluxe","Besserwisser-Bernd","Nickerchen-Norbert","Gähn-Gustav","Quark-Quirin",
  "Salatschleuder","Grillmeister 3000","Marinade-Marvin","Glühwein-Günni","Raclette-Rowdy"
];

/* ---------- Trost-Sprüche ---------- */
const CONSOLATIONS = [
  "Dabei sein ist alles… angeblich.",
  "Der Zaubertrank ist wohl übergekocht.",
  "Nächstes Mal klappt's mit der Magie!",
  "Ein würdevoller letzter Platz – fast schon königlich.",
  "Die Sterne standen einfach ungünstig.",
  "Jemand muss ja den Trostpreis abholen!",
  "Kartenpech ist auch ein Talent.",
  "Verloren wie ein wahrer Profi."
];
const AVATARS = ["🦉","🐉","🐈","🦇","🐍","🦊","🐺","🦄","🐸","🦑","🐙","🦝","🐲","🔮","🎩","🪄","🍄","🌙","⭐","🧪","🕯️","🗝️","🦔","🐾"];

/* ---------- Draft-Sprachansagen ---------- */
const DRAFT_START_PHRASES=["Los geht's!","Und los!","Karten gucken, los!","Auf die Karten, fertig, los!"];
const DRAFT_END_PHRASES=["Weitergeben!","Zack zack, weitergeben!","Karten abgeben, los!","Zeit ist um. Weitergeben!","Finger weg. Weitergeben!"];
