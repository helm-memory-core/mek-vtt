/** Title screen, banners and backdrops. An art pack can replace any picture by calling game.battletech.useArt() during init. */
import { ID } from "./documents/field.mjs";
const own = n => `systems/${ID}/assets/scenes/${n}.webp`;
const PACKS = ["mechs", "vehicles", "infantry", "protomechs", "aerospace", "mech-weapons", "personal-weapons", "skills"];
export const ART = {
  /** One is picked at random each time the world loads. */
  splash: ["background", "splash-ice", "splash-night", "splash-moon", "splash-ember"].map(own),
  /** Wide pictures, about 4 to 1. Packs are keyed by compendium name, sheets by actor type. */
  packs: Object.fromEntries(PACKS.map(p => [p, own(p)])),
  sheets: { mechwarrior: own("personal-weapons"), mech: own("mechs"), vehicle: own("vehicles"), infantry: own("infantry"), protomech: own("protomechs"), aero: own("aerospace") },
  console: own("console"), wizard: own("wizard"), pause: own("splash-ember")
};
/** Swap in other pictures. Anything left out keeps its current one. */
export function useArt({ splash, packs, sheets, ...rest } = {}) { document.documentElement.style.setProperty("--bt-pack-y", "32%"); if (splash?.length) ART.splash = [...splash]; Object.assign(ART.packs, packs); Object.assign(ART.sheets, sheets); for (const k of ["console", "wizard", "pause"]) if (rest[k]) ART[k] = rest[k]; applyArt(); }
const route = p => /^(https?:|data:|\/)/.test(p) ? p : `${foundry.utils.getRoute?.(p) ?? `/${p}`}${p.startsWith(`systems/${ID}/`) && game.system?.version ? `?v=${game.system.version}` : ""}`;
/** Publish the pictures to the stylesheet as variables. */
export function applyArt() { const s = document.documentElement.style, set = (k, p) => s.setProperty(`--bt-art-${k}`, `url("${route(p).replace(/["\\\n]/g, encodeURIComponent)}")`); for (const [k, p] of Object.entries(ART.sheets)) set(k, p); for (const k of ["console", "wizard", "pause"]) set(k, ART[k]); }

/** Compendium banners in the sidebar. */
export function dressCompendiums(_app, el) { el = el instanceof HTMLElement ? el : el?.[0]; for (const li of el?.querySelectorAll(`[data-pack^="${ID}."]`) ?? []) { const src = ART.packs[li.dataset.pack.slice(ID.length + 1)], img = li.querySelector("img.compendium-banner, img.banner"); if (src && img) img.src = route(src); } }
export function dressPause(_app, el) { el = el instanceof HTMLElement ? el : el?.[0]; el?.classList.add("bt-pause"); }

let splash = null;
/** Cover the screen while the world loads. */
export function showSplash() {
  if (splash || !game.settings.get(ID, "titleScreen")) return; const src = route(ART.splash[Math.floor(Math.random() * ART.splash.length)]), el = document.createElement("div"); el.id = "bt-splash"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Title screen");
  const img = document.createElement("img"), box = document.createElement("div"), h = document.createElement("h1"), p = document.createElement("p"), hint = document.createElement("small"); img.src = src; img.alt = ""; h.textContent = "Mek VTT"; p.textContent = game.world?.title ?? ""; hint.textContent = "Loading"; box.append(h, p, hint); el.append(img, box); document.body.append(el);
  const key = ev => { ev.preventDefault(); ev.stopImmediatePropagation(); splash?.close(); };
  splash = { el, timer: 0, ready() { hint.textContent = "Click or press any key to continue"; el.addEventListener("click", () => this.close()); window.addEventListener("keydown", key, true); this.timer = setTimeout(() => this.close(), 6000); }, close() { clearTimeout(this.timer); window.removeEventListener("keydown", key, true); el.classList.add("gone"); setTimeout(() => el.remove(), 500); splash = null; } };
  // Never leave the cover up if the world fails to finish loading.
  splash.timer = setTimeout(() => splash?.close(), 30000);
}
export function splashReady() { if (splash) { clearTimeout(splash.timer); splash.ready(); } }
