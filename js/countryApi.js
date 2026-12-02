
//  INTEROPERABILITY — country list + flag images (free, no key)

const LIST_URL = "https://flagcdn.com/en/codes.json";
const FLAG_URL = "https://flags.restcountries.com/v5/w160/";     // + "lk.png"
const BACKUP_FLAG_URL = "https://flagcdn.com/w80/";               // + "lk.png"
const CACHE_KEY = "th_countries";
const NOT_COUNTRIES = ["eu", "un"];                               // European Union, United Nations

/** True for a real 2-letter country code like "lk" (also keeps bad data out of URLs and HTML). */
export const isCountryCode = c => typeof c === "string" && /^[a-z]{2}$/.test(c);

let listPromise = null;
/** All countries as [{ code: "lk", name: "Sri Lanka" }, ...] sorted A–Z. Downloaded once per session. */
export function getCountries() {
  if (!listPromise) listPromise = loadCountries().catch(e => { listPromise = null; throw e; });
  return listPromise;
}
async function loadCountries() {
  try {                                                           // already downloaded in this tab?
    const saved = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* storage blocked: just download again */ }

  const res = await fetch(LIST_URL);
  if (!res.ok) throw new Error("Country API error " + res.status);
  const data = await res.json();
  const list = Object.entries(data)
    .filter(([code]) => isCountryCode(code) && !NOT_COUNTRIES.includes(code))   // drops "us-ca" states etc.
    .map(([code, name]) => ({ code, name: String(name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) throw new Error("unexpected API answer");
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  return list;
}

/** Country name for a code, or "" if unknown / list not loaded yet. */
export async function countryName(code) {
  if (!isCountryCode(code)) return "";
  const list = await getCountries().catch(() => []);
  return list.find(c => c.code === code)?.name || code.toUpperCase();
}

/** Flag image URL for a 2-letter code. */
export const flagUrl = code => FLAG_URL + code + ".png";

/** <img> HTML for a flag (empty string when the player has no country). Falls back to flagcdn if needed. */
export function flagImg(code, title = "", cls = "flag") {
  if (!isCountryCode(code)) return "";
  const t = String(title).replace(/[&<>"]/g, "");
  return `<img class="${cls}" src="${flagUrl(code)}" alt="${code.toUpperCase()}" title="${t || code.toUpperCase()}"
    loading="lazy" onerror="this.onerror=null;this.src='${BACKUP_FLAG_URL}${code}.png'">`;
}

/** Fill a <select> with every country (first option = "no country"). */
export async function fillCountrySelect(select, selected = "") {
  select.disabled = true;
  select.innerHTML = `<option value="">Loading countries…</option>`;
  try {
    const list = await getCountries();
    select.innerHTML = `<option value="">🌍 Choose your country</option>` +
      list.map(c => `<option value="${c.code}">${c.name.replace(/[&<>"]/g, "")}</option>`).join("");
    select.value = isCountryCode(selected) ? selected : "";
  } catch (e) {
    select.innerHTML = `<option value="">Countries unavailable (offline)</option>`;
    throw e;
  } finally {
    select.disabled = select.options.length <= 1;
  }
}
