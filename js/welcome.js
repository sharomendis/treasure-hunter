// welcome.js  —  One job: the WELCOME SCROLL a player sees on their first visit.
// Sol (the sun, who is also the level timer) greets the player, the wax seal is broken
// (magical sound from the Freesound API, or a Web Audio chime), and the player taps four "hunter's tools"
// to learn how the game works.
//
// Low coupling: this file only knows about the DOM, sounds and the event bus. It does NOT save
// anything — main.js decides *when* to show it and db.js remembers that it was seen.
// Events in:  click (seal, tools, close, begin), keydown (Escape)
// Events out: bus "welcome:opened", "welcome:tool", "welcome:done"

import { bus } from "./eventBus.js";
import { play } from "./audio.js";
import { prepareMagicSound, chime } from "./magicSound.js";

// The four tools: each one explains a part of the game (pure data)
const TOOLS = {
  map:   { name: "Treasure Map",
           tip: "Your map shows three islands. Win a level and the path to the next one opens: lava pits, then the zombie wasteland, then the grand treasure." },
  coins: { name: "Gold Coins",
           tip: "Grab every glowing coin on the road. Coins raise your score and pile up in your Treasure Vault." },
  fish:  { name: "Fish Charm",
           tip: "Fell into lava or got caught by a zombie? Count the fish in the pond picture (it comes live from the Fish API) to get a second life. A wrong count costs a heart." },
  sun:   { name: "Sun Clock",
           tip: "That's me! Reach the chest before I set. Swipe left or right to change lane, up to jump, and press HIT to strike zombies." }
};

const $ = id => document.getElementById(id);
let ready = false, sound = null, learned = new Set(), finish = null, lastFocus = null;

/** Show the scroll. Resolves when the player closes it (with how many tools they looked at). */
export function openWelcome(user) {
  if (!ready) setup();
  reset(user?.username || "Hunter");
  lastFocus = document.activeElement;
  $("welcome").classList.remove("hidden");
  sound = prepareMagicSound();                 // start loading the API sound while the player reads
  bus.emit("welcome:opened");
  setTimeout(() => $("wlSeal").focus(), 50);
  return new Promise(resolve => (finish = resolve));
}

// put the scroll back to "sealed" with no tools learned
function reset(name) {
  learned = new Set();
  $("welcome").classList.remove("open");
  $("wlName").textContent = name;
  $("wlTip").textContent = "Tap a tool to learn its secret.";
  $("wlBegin").textContent = "Begin the hunt";
  $("wlBegin").classList.remove("glow");
  $("wlCredit").textContent = "";
  document.querySelectorAll(".wl-tool").forEach(b => { b.classList.remove("active", "learned"); b.setAttribute("aria-pressed", "false"); });
}

// break the seal: magical sound, unroll the scroll, sparkles, Sol starts talking
function breakSeal() {
  if ($("welcome").classList.contains("open")) return;
  const used = sound.play();                   // called inside the click, so browsers allow the audio
  $("welcome").classList.add("open");
  burst();
  showCredit(used);
  setTimeout(() => document.querySelector(".wl-tool")?.focus(), 900);
}

// credit line under the scroll: says honestly where the sound came from
// (Freesound authors are credited even for CC0 sounds)
function showCredit(used) {
  const box = $("wlCredit");
  if (used === "muted") { box.textContent = "Sound is muted (🔊 button in the game)"; return; }
  if (used === "synth") { box.textContent = "✦ Sound: magic chime made live with the Web Audio API"; return; }
  const c = sound.credit();
  box.textContent = "✦ " + c.text;
  if (c.link) {
    const a = document.createElement("a");
    a.href = c.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = "listen";
    box.append(" · ", a);
  }
}

// a tool was tapped: show its tip, play its note, tick it off
function pickTool(btn, index) {
  const tool = TOOLS[btn.dataset.tool];
  document.querySelectorAll(".wl-tool").forEach(b => { b.classList.toggle("active", b === btn); b.setAttribute("aria-pressed", String(b === btn)); });
  btn.classList.add("learned");
  learned.add(btn.dataset.tool);
  chime(index);
  const tip = $("wlTip");
  tip.innerHTML = "";
  const b = document.createElement("b"); b.textContent = tool.name + ": ";
  tip.append(b, tool.tip);
  tip.classList.remove("fade"); void tip.offsetWidth; tip.classList.add("fade");   // restart the fade-in
  bus.emit("welcome:tool", btn.dataset.tool);
  if (learned.size === Object.keys(TOOLS).length) {
    $("wlBegin").textContent = "All packed! Begin the hunt";
    $("wlBegin").classList.add("glow");
  }
}

// close the scroll (X, Begin button or Escape)
function close() {
  if ($("welcome").classList.contains("hidden")) return;
  play("click");
  $("welcome").classList.add("hidden");
  bus.emit("welcome:done", { toolsLearned: learned.size });
  finish?.({ toolsLearned: learned.size }); finish = null;
  lastFocus?.focus?.();
}

// golden sparkles flying out of the seal
function burst() {
  const host = $("wlSparks");
  host.innerHTML = "";
  for (let i = 0; i < 26; i++) {
    const s = document.createElement("span");
    const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 170;
    s.textContent = Math.random() < 0.7 ? "✦" : "✧";
    s.style.setProperty("--dx", Math.cos(a) * d + "px");
    s.style.setProperty("--dy", Math.sin(a) * d * 0.8 + "px");
    s.style.setProperty("--s", (0.6 + Math.random() * 1.1).toFixed(2));
    s.style.animationDelay = (Math.random() * 0.25).toFixed(2) + "s";
    host.append(s);
  }
}

// floating dust motes in the background (made once)
function motes() {
  const host = $("wlMotes");
  for (let i = 0; i < 22; i++) {
    const m = document.createElement("span");
    m.style.left = Math.random() * 100 + "%";
    m.style.animationDuration = (9 + Math.random() * 10).toFixed(1) + "s";
    m.style.animationDelay = (-Math.random() * 18).toFixed(1) + "s";
    m.style.setProperty("--size", (2 + Math.random() * 4).toFixed(1) + "px");
    host.append(m);
  }
}

// wire up the event listeners once
function setup() {
  ready = true;
  motes();
  $("wlSeal").addEventListener("click", breakSeal);
  $("wlClose").addEventListener("click", close);
  $("wlBegin").addEventListener("click", close);
  document.querySelectorAll(".wl-tool").forEach((b, i) => b.addEventListener("click", () => pickTool(b, i)));
  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("welcome").classList.contains("hidden")) close();
  });
}
