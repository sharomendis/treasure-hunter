// main.js is the Controller for game.html. Connects the modules:
//   auth (identity)  world (rules)  renderer (drawing)  hud (UI)
//  audio (sound)    fishApi (external API)  db (scores)
// so this all modules talk through the event bus, so each stays simple

import { bus } from "./eventBus.js";
import { getCurrentUser, logout } from "./auth.js";
import { FIREBASE_ENABLED } from "./firebase-config.js";
import { World } from "./world.js";
import { Renderer, loadImages } from "./renderer.js";
import { setupInput } from "./input.js";
import { setupHud, updateHud } from "./hud.js";
import { play, toggleMute, stopMusic } from "./audio.js";
import { getFishPuzzle } from "./fishApi.js";
import { setAvatar, avatarImg } from "./avatarApi.js";
import { flagImg, flagUrl, fillCountrySelect, countryName, isCountryCode } from "./countryApi.js";
import { saveRun, getLeaderboard, rankRuns, getUnlockedLevel, getMyRuns, getCountry, setCountry, hasSeenWelcome, markWelcomeSeen } from "./db.js";
import { LEVELS } from "./levels.js";
import { initVault, openVault, closeVault, countUp } from "./vault.js";
import { openWelcome } from "./welcome.js";

//  by id, show() shows/hides it with the "hidden" class
const $ = id => document.getElementById(id);
const show = (id, on = true) => $(id).classList.toggle("hidden", !on);
// Every image the game needs, loaded once before play starts
const IMAGES = ["coin.png", "zombie.png", "treasure-charm.png", "avataboyingameplay.png", "lavapit.png",
  "level01sreenlavapits.png", "level02screenzombies.png", "level03screenimagewithboth.jpg", "map.png", "avatar_boy.png"];

// Game state shared by this file current player, current level, fish puzzle answer
let user, world, renderer, unlocked = 1, awaitingStart = false, fishSolution = null, fishChests = 0;
let pendingSave = Promise.resolve();
let countdownTimer = null;

//Save a run to Firestore / demo storage; if it fails, say so on the result screen instead of hiding it. */
function save(run, statsId) {
  pendingSave = saveRun(user, run).catch(e => {
    console.warn("save failed", e);
    $(statsId).insertAdjacentHTML("beforeend",
      `<p class="msg err">⚠ Score not saved: ${esc(e.message)}</p>`);
  });
  return pendingSave;
}

// start-up 
(async function init() {
  user = await getCurrentUser();
  if (!user) { location.href = "index.html"; return; }          // not logged in -> back to login page
  $("playerName").textContent = user.username;
  setAvatar($("playerAvatar"), user.username);                  // DiceBear avatar = virtual identity
  user.country = await getCountry(user).catch(() => null);      // country flag for the leaderboard
  showMyFlag();
  $("modeText").textContent = FIREBASE_ENABLED ? "Online (Firebase)" : "Demo mode (this browser)";
  await loadImages(IMAGES);
  renderer = new Renderer($("game"));
  setupInput($("stage"), $("hitBtn"));
  setupHud();
  initVault($("vaultCanvas"));
  world = new World(1);                                         // idle scene behind the menu
  await openMenu();
  requestAnimationFrame(loop);
  // first visit? show the welcome scroll over the map (if the check fails, don't block the game)
  if (!(await hasSeenWelcome(user).catch(() => true))) showWelcome();
})();

// Welcome scroll: open it, and once closed remember (profile + this browser) that this player has seen it
async function showWelcome() {
  await openWelcome(user);
  markWelcomeSeen(user).catch(e => console.warn("welcome flag not saved on profile", e));
}
$("guideBtn").addEventListener("click", () => { play("click"); showWelcome(); });

//game loop (timer event every frame) 
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  world.update(dt);
  renderer.draw(world, dt);
  if (world.state !== "ready") updateHud(world);
  requestAnimationFrame(loop);
}

// menu & leaderboard
// Show the level-select menu: hide every other screen, lock levels not reached yet, load the board. 
async function openMenu() {
  stopMusic(); closeVault(); cancelCountdown();
  ["hud", "hitBtn", "startScreen", "winScreen", "loseScreen", "fishModal", "vaultScreen", "leaderScreen"].forEach(id => show(id, false));
  show("menu");
  unlocked = await getUnlockedLevel(user).catch(() => 1);
  document.querySelectorAll(".lvl").forEach(b => b.classList.toggle("locked", +b.dataset.level > unlocked));
  showBoard(1);
}

// Fill the leaderboard list with the top 3 runs of one level. 
async function showBoard(level) {
  document.querySelectorAll("#boardTabs .tab").forEach(t => t.classList.toggle("active", +t.dataset.level === level));
  $("boardList").innerHTML = "<li>Loading…</li>";
  try {
    await pendingSave;                                            // make sure the run just played is saved first
    const top = await getLeaderboard(level, 3);
    $("boardList").innerHTML = top.length ? top.map(boardRow).join("") : "<li>No hunters yet — be the first!</li>";
  } catch (e) { $("boardList").innerHTML = `<li>Could not load scores (${esc(e.message)})</li>`; }
}

// One leaderboard row: medal (or #rank), avatar, name, flag, result and stats. Your own row is highlighted.
function boardRow(r, i) {
  const name = r.username || "Hunter";
  const rank = i < 3 ? ["🥇", "🥈", "🥉"][i] : `#${i + 1}`;
  return `<li class="${name === user.username ? "me" : ""}"><span class="medal">${rank}</span> ${avatarImg(name)} <b>${esc(name)}</b> ${flagImg(r.country)}
    ${r.won ? "💎 found the treasure" : "⏳ still hunting"}
    <span>${r.timeSec}s · ${r.deaths} lives lost · ${r.coins} coins · ${r.score} pts</span></li>`;
}

// ---------------- full leaderboard screen (top 10 + your best run) ----------------
let leaderLevel = 1;
async function openLeader(level = leaderLevel) {
  play("click"); stopMusic();
  ["menu", "winScreen", "loseScreen", "hud", "hitBtn"].forEach(id => show(id, false));
  show("leaderScreen");
  leaderLevel = level;
  document.querySelectorAll("#lbTabs .tab").forEach(t => t.classList.toggle("active", +t.dataset.level === level));
  $("lbList").innerHTML = "<li>Loading…</li>"; $("lbMine").innerHTML = "";
  try {
    await pendingSave;
    const [top, mine] = await Promise.all([getLeaderboard(level, 10), getMyRuns(user).catch(() => [])]);
    if (leaderLevel !== level) return;                            // player switched tab while loading
    $("lbList").innerHTML = top.length ? top.map(boardRow).join("") : "<li>No hunters yet — be the first!</li>";
    const best = mine.filter(r => r.level === level).sort(rankRuns)[0];
    $("lbMine").innerHTML = best
      ? `<b>Your best:</b> ${best.won ? "💎 treasure found" : "⏳ still hunting"} · ${best.timeSec}s · ${best.deaths} lives lost · ${best.score} pts`
      : "You haven't played this level yet.";
  } catch (e) { $("lbList").innerHTML = `<li>Could not load scores (${esc(e.message)})</li>`; }
}
$("leaderBtn").addEventListener("click", () => openLeader(1));
document.querySelectorAll(".toLeader").forEach(b => b.addEventListener("click", () => openLeader(world.levelNo)));
document.querySelectorAll("#lbTabs .tab").forEach(t => t.addEventListener("click", () => openLeader(+t.dataset.level)));
$("closeLeader").addEventListener("click", () => { play("click"); openMenu(); });

//  menu buttons 
document.querySelectorAll("#boardTabs .tab").forEach(t => t.addEventListener("click", () => showBoard(+t.dataset.level)));
document.querySelectorAll(".lvl").forEach(b => b.addEventListener("click", () => {
  play("click");
  if (+b.dataset.level > unlocked) return alertLocked(b);
  startLevel(+b.dataset.level);
}));
$("logoutBtn").addEventListener("click", async () => { await logout(); location.href = "index.html"; });
$("muteBtn").addEventListener("click", () => { $("muteBtn").textContent = toggleMute() ? "🔇" : "🔊"; });

// Quit button: end the current run whenever the player wants
$("quitBtn").addEventListener("click", e => {
  e.stopPropagation();
  play("click");
  const s = world.state;
  if (s === "won" || s === "lost") return openMenu();              // run already finished
  if (s === "ready") { cancelCountdown(); world.destroy(); world = new World(world.levelNo); return openMenu(); }
  if (!confirm("Quit this run? Your progress so far will be saved as a lost run.")) return;
  fishSolution = null; show("fishModal", false); stopMusic();
  world.lose("You quit the hunt.");                                // shows lose screen + saves the run
});
$("quitBtn").addEventListener("pointerdown", e => e.stopPropagation()); // don't count as a swipe
document.querySelectorAll(".toMenu").forEach(b => b.addEventListener("click", () => { play("click"); openMenu(); }));
$("retryBtn").addEventListener("click", () => { play("click"); startLevel(world.levelNo); });
$("nextBtn").addEventListener("click", () => { play("click"); startLevel(Math.min(3, world.levelNo + 1)); });



// ---------------- country flag (country API) ----------------
/** Show the player's flag (or a globe if none chosen) on the menu button. */
async function showMyFlag() {
  const has = isCountryCode(user.country);
  show("myFlag", has); show("noFlag", !has);
  if (has) $("myFlag").src = flagUrl(user.country);
  $("countryBtn").title = has ? `Country: ${await countryName(user.country)} (tap to change)` : "Choose your country";
}
$("countryBtn").addEventListener("click", async () => {
  play("click");
  show("countryModal"); $("countryMsg").textContent = ""; $("countryMsg").className = "msg";
  previewFlag(user.country);
  try { await fillCountrySelect($("countrySelect"), user.country || ""); }
  catch (e) { $("countryMsg").className = "msg err"; $("countryMsg").textContent = `Could not load countries (${e.message}).`; }
});
$("countrySelect").addEventListener("change", () => previewFlag($("countrySelect").value));
function previewFlag(code) {
  show("countryPreview", isCountryCode(code));
  if (isCountryCode(code)) $("countryPreview").src = flagUrl(code);
}
$("countryForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    $("countryMsg").className = "msg ok"; $("countryMsg").textContent = "Saving…";
    await setCountry(user, $("countrySelect").value);
    showMyFlag(); show("countryModal", false);
  } catch (err) { $("countryMsg").className = "msg err"; $("countryMsg").textContent = `Not saved: ${err.message}`; }
});
$("closeCountry").addEventListener("click", () => { play("click"); show("countryModal", false); });

function alertLocked(b) { b.classList.add("shake"); setTimeout(() => b.classList.remove("shake"), 500); }

//  level start: "Swipe to run" 
// Build a fresh World for level n and show its "Swipe to run" start screen. 
function startLevel(n) {
  cancelCountdown();
  world.destroy();
  world = new World(n);
  const c = LEVELS[n];
  show("menu", false); show("winScreen", false); show("loseScreen", false);
  show("hud"); show("hitBtn", c.zombies); show("startScreen");
  $("startTitle").textContent = `Level ${n}: ${c.name}`;
  $("startGoal").textContent = `Reach the ${c.treasure} before the sun sets (${c.sunsetSec}s).`;
  $("controlsText").innerHTML = "Swipe ← → to change lane" + (c.lava ? " · ↑ to jump lava" : "") +
    (c.zombies ? " · HIT button / Space to strike zombies" : "") + "<br>Desktop: arrow keys";
  updateHud(world);
  awaitingStart = true;
}
// Stop a running 3 2 1 countdown and hide it
function cancelCountdown() {
  awaitingStart = false;
  clearInterval(countdownTimer); countdownTimer = null; show("countdown", false);
}
// Start the 3-2-1-GO countdown, then set the world running
function begin() {
  
  // never a key pressed after death, on the lose/win screen, in the menu or in the fish popup
  if (!awaitingStart || world.state !== "ready" || $("startScreen").classList.contains("hidden")) return;
  awaitingStart = false; show("startScreen", false);
  const w = world;                                              // the run this countdown belongs to
  let n = 3; show("countdown"); $("countdown").textContent = n; play("beep");
  countdownTimer = setInterval(() => {                          // timeout events drive the countdown
    if (world !== w || w.state !== "ready") return cancelCountdown();
    n--;
    if (n > 0) { $("countdown").textContent = n; play("beep"); }
    else { clearInterval(countdownTimer); countdownTimer = null;
           $("countdown").textContent = "GO!"; play("go"); play("music");
           w.state = "run"; setTimeout(() => show("countdown", false), 500); }
  }, 700);
}
// any first swipe / key / tap on the start screen starts the countdown
["input:left", "input:right", "input:jump", "input:hit"].forEach(e => bus.on(e, begin));
$("startScreen").addEventListener("click", begin);

// death -> Fish API revive
bus.on("died", () => stopMusic());
bus.on("needRevive", () => { show("fishModal"); $("fishMsg").textContent = ""; $("fishMsg").className = "msg"; loadPuzzle(); });

/** Fetch a new fish picture from the Fish API and show it; on failure show Retry / Give up / Map. */
async function loadPuzzle() {
  $("fishHearts").textContent = "❤".repeat(world.hearts);
  $("fishImg").style.visibility = "hidden"; show("fishLoading"); $("fishAnswer").value = "";
  try {
    const { imageSrc, solution, chests } = await getFishPuzzle();
    fishSolution = solution; fishChests = chests;
    $("fishImg").onload = () => { show("fishLoading", false); $("fishImg").style.visibility = "visible"; $("fishAnswer").focus(); };
    $("fishImg").src = imageSrc;
  } catch (e) {
    show("fishLoading", false);
    $("fishMsg").className = "msg err";
    $("fishMsg").innerHTML = `Could not reach the Fish API (${esc(e.message)}).<br>
      <button type="button" class="btn small" id="retryFish">Retry</button>
      <button type="button" class="btn small ghost" id="giveUpFish">Give up</button>
      <button type="button" class="btn small ghost" id="mapFish">Map</button>`;
    $("retryFish").onclick = () => { play("click"); $("fishMsg").textContent = ""; loadPuzzle(); };
    $("giveUpFish").onclick = () => {                              // ends the run normally: lose screen + score saved
      play("click"); fishSolution = null;
      if (world.state === "puzzle") world.lose("You gave up — the Fish API was unreachable.");
    };
    $("mapFish").onclick = () => { play("click"); fishSolution = null; openMenu(); };
  }
}

// Player submits a fish count: right revive, wrong = lose a heart and get a new picture
$("fishForm").addEventListener("submit", e => {
  e.preventDefault();
  if (fishSolution === null) return;
  world.fishTries++;
  if (Number($("fishAnswer").value) === fishSolution) {
    show("fishModal", false); fishSolution = null; world.revive();
  } else {
    world.wrongAnswer();
    if (world.state === "lost") { show("fishModal", false); return; }
    $("fishMsg").textContent = `Not quite — there were ${fishSolution} fish` +
      (fishChests ? ` (and ${fishChests} chests, which don't count)` : "") + `. You lost a heart. Try a new one!`;
    $("fishMsg").className = "msg err"; fishSolution = null; loadPuzzle();
  }
});

// ---------------- win / lose ----------------
// Level finished: show the win screen and save the run
bus.on("gameWon", async r => {
  show("hitBtn", false);
  $("winTitle").textContent = r.level === 3 ? "GRAND diamond treasure!" : "Treasure found!";
  $("winTreasure").classList.toggle("grand", r.level === 3);
  $("winStats").innerHTML = statsHtml(r);
  show("nextBtn", r.level < 3);
  setTimeout(() => show("winScreen"), 700);
  await save(r, "winStats");
});
// Run over (sunset or out of hearts): show the lose screen and save the run
bus.on("gameLost", async r => {
  show("hitBtn", false); show("fishModal", false);
  $("loseTitle").textContent = r.reason;
  $("loseStats").innerHTML = statsHtml(r);
  setTimeout(() => show("loseScreen"), 500);
  const { reason, ...run } = r;                                  // Firestore does not accept undefined fields
  await save(run, "loseStats");
});

/** Build the HTML rows (score, coins, time, ...) shown on the win/lose screens. */
function statsHtml(r) {
  const row = (icon, label, v) => `<div><span>${icon} ${label}</span><b>${v}</b></div>`;
  return row("⭐", "Score", r.score) + row("🪙", "Coins", r.coins) + row("⏱", "Time", r.timeSec + "s") +
    row("🚧", "Obstacles passed", r.obstacles) + row("🔥", "Lava pits jumped", r.lavaJumped) +
    row("🧟", "Zombies dodged / hit", `${r.zombiesDodged} / ${r.zombiesKilled}`) +
    row("💀", "Lives lost", r.deaths) + row("🐟", "Fish API wins", `${r.fishWins} of ${r.fishTries}`);
}

// ---------------- treasure vault: everything this player has hoarded ----------------
let vaultCoins = 0;
/** Open the vault screen: add up all of this player's runs and play the chest animation. */
async function showVault() {
  play("click"); stopMusic();
  ["menu", "winScreen", "loseScreen", "hud", "hitBtn"].forEach(id => show(id, false));
  show("vaultScreen");
  await pendingSave;
  const runs = await getMyRuns(user).catch(() => []);
  const sum = key => runs.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const wins = lvl => runs.filter(r => r.won && r.level === lvl);
  vaultCoins = sum("coins");
  countUp($("vCoins"), vaultCoins);
  $("vRuns").textContent = runs.length;
  $("vChests").textContent = wins(1).length + wins(2).length;   // levels 1 & 2 end in a chest
  $("vGrand").textContent = wins(3).length;                     // level 3 = grand diamond treasure
  $("vFish").textContent = sum("fishWins");
  $("vBest").innerHTML = [1, 2, 3].map(l => {
    const best = Math.max(0, ...wins(l).map(r => r.score || 0));
    return `<div><b>${best || "–"}</b>${esc(LEVELS[l].name)}</div>`;
  }).join("");
  openVault(vaultCoins);
}
$("vaultBtn").addEventListener("click", showVault);
document.querySelectorAll(".toVault").forEach(b => b.addEventListener("click", showVault));
$("vaultAgain").addEventListener("click", () => { play("click"); openVault(vaultCoins); });

// Escape text before putting it into HTML (stops names like "<script>" from running)
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
