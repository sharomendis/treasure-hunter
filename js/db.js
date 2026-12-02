// Saving runs, unlocking levels, leaderboard. So then Firestore collections user id and  scores

import { FIREBASE_ENABLED, API_URL } from "./firebase-config.js";
import { loadFirebase } from "./auth.js";


const localScores = () => JSON.parse(localStorage.getItem("th_scores") || "[]");

const USE_SERVER = FIREBASE_ENABLED && API_URL !== null;

//in here Calls the Express server; sends the Firebase ID token so the server knows who the player is
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  if (options.auth) {
    const f = await loadFirebase();
    if (!f.auth.currentUser) throw new Error("Please log in again.");
    headers.Authorization = "Bearer " + await f.auth.currentUser.getIdToken();
  }
  let res;
  try {
    res = await fetch(API_URL + path, { method: options.method || "GET", headers, body: options.body });
  } catch {
    throw new Error("Score server is offline.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

// Ranking rule: treasure finders first (fewest lives lost, then fastest, then most coins) hunters who didn't make it yet are ranked by score.
export function rankRuns(a, b) {
  if (a.won !== b.won) return b.won - a.won;
  if (a.won) return (a.deaths - b.deaths) || (a.timeSec - b.timeSec) || (b.coins - a.coins);
  return (b.score - a.score) || (b.coins - a.coins);
}

// Save one finished run a win also unlocks the next level. 
export async function saveRun(user, run) {
  if (USE_SERVER) {                                   // server checks the run, saves it and unlocks the next level
    await api("/api/scores", { method: "POST", auth: true, body: JSON.stringify(run) });
    return;
  }
  const row = { uid: user.uid, username: user.username, country: user.country || null, ...run, playedAt: Date.now() };
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    await f.addDoc(f.collection(f.db, "scores"), row);
  } else {
    const all = localScores(); all.push(row);
    localStorage.setItem("th_scores", JSON.stringify(all));
  }
  if (run.won) await unlockLevel(user, run.level + 1);
}

// Top `limit` hunters for a level (each player's best run only)
export async function getLeaderboard(level, limit = 3) {
  if (USE_SERVER) return api(`/api/leaderboard/${level}?limit=${limit}`);
  let rows;
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    const q = f.query(f.collection(f.db, "scores"), f.where("level", "==", level), f.limit(300));
    rows = (await f.getDocs(q)).docs.map(d => d.data());
  } else {
    rows = localScores().filter(r => r.level === level);
  }
  const best = new Map();
  rows.sort(rankRuns).forEach(r => { if (!best.has(r.uid)) best.set(r.uid, r); });
  return [...best.values()].slice(0, limit);
}

// Every run this player has save
export async function getMyRuns(user) {
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    const q = f.query(f.collection(f.db, "scores"), f.where("uid", "==", user.uid));
    return (await f.getDocs(q)).docs.map(d => d.data());
  }
  return localScores().filter(r => r.uid === user.uid);
}

// Highest level this player may play 
export async function getUnlockedLevel(user) {
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    const snap = await f.getDoc(f.doc(f.db, "users", user.uid));
    return snap.exists() ? (snap.data().unlockedLevel || 1) : 1;
  }
  return Number(localStorage.getItem("th_unlock_" + user.uid) || 1);
}

// Player's country code ("lk", "gb", ...) saved on their profile, or null
export async function getCountry(user) {
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    const snap = await f.getDoc(f.doc(f.db, "users", user.uid));
    const c = snap.exists() ? snap.data().country : null;
    return /^[a-z]{2}$/.test(c || "") ? c : null;
  }
  return localStorage.getItem("th_country_" + user.uid) || null;
}

// Save the player's country (null = remove). New runs carry it to the leaderboard.
export async function setCountry(user, code) {
  const country = /^[a-z]{2}$/.test(code || "") ? code : null;
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    await f.setDoc(f.doc(f.db, "users", user.uid), { country }, { merge: true });
  } else if (country) localStorage.setItem("th_country_" + user.uid, country);
  else localStorage.removeItem("th_country_" + user.uid);
  user.country = country;
}

// Raise the player's unlocked level (never lowers it, max 3)
async function unlockLevel(user, level) {
  level = Math.min(level, 3);
  if (level <= await getUnlockedLevel(user)) return;
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    await f.setDoc(f.doc(f.db, "users", user.uid), { unlockedLevel: level }, { merge: true });
  } else localStorage.setItem("th_unlock_" + user.uid, level);
}

// ---------------- first-visit welcome scroll ----------------
// Remembered per player: on the profile (users/{uid}.welcomed, so it follows them to any device)
// and in localStorage as a quick cache. If the profile write is refused, the local flag still works.
const welcomeKey = user => "th_welcomed_" + user.uid;

/** true if this player has already seen the welcome scroll */
export async function hasSeenWelcome(user) {
  try { if (localStorage.getItem(welcomeKey(user))) return true; } catch { /* storage blocked */ }
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    const snap = await f.getDoc(f.doc(f.db, "users", user.uid));
    if (snap.exists() && snap.data().welcomed) {
      try { localStorage.setItem(welcomeKey(user), "1"); } catch { /* ignore */ }
      return true;
    }
  }
  return false;
}

/** Remember that the player has seen the welcome scroll */
export async function markWelcomeSeen(user) {
  try { localStorage.setItem(welcomeKey(user), "1"); } catch { /* ignore */ }
  if (FIREBASE_ENABLED) {
    const f = await loadFirebase();
    await f.setDoc(f.doc(f.db, "users", user.uid), { welcomed: true }, { merge: true });
  }
}
