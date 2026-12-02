
//  INTEROPERABILITY
// Every username always gives the SAME cartoon face
// so a player's virtual identity looks the same on every device and on the leaderboard.


const API_URL = "https://api.dicebear.com/9.x";
const STYLE = "adventurer";                         // cartoon explorer faces, fits a treasure hunt
const FALLBACK = "assets/img/avatar_boy.png";       // used if the API can't be reached

/** Build the avatar picture URL for one username. */
export function avatarUrl(username, size = 64) {
  const seed = encodeURIComponent(String(username || "Hunter").trim().toLowerCase());
  return `${API_URL}/${STYLE}/svg?seed=${seed}&size=${size}&backgroundColor=ffd5a5,f2c04a,c0aede,b6e3f4&radius=50`;
}

/** <img> HTML for a leaderboard row (onerror swaps in the local picture if DiceBear is down). */
export function avatarImg(username, cls = "board-avatar", size = 64) {
  return `<img class="${cls}" src="${avatarUrl(username, size)}" alt="" width="${size}" height="${size}"
    loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK}'">`;
}

/** Put the player's avatar into an existing <img> element. */
export function setAvatar(img, username, size = 88) {
  img.onerror = () => { img.onerror = null; img.src = FALLBACK; };
  img.src = avatarUrl(username, size);
  img.alt = `${username}'s avatar`;
}
