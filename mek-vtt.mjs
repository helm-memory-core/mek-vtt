/** Mek VTT: BattleTech rules and MechWarrior, 2nd Edition characters for Foundry VTT. */
import * as models from "./module/data/models.mjs";
import { UnitSheet } from "./module/apps/unit-sheet.mjs"; import { UnitPlanner } from "./module/apps/unit-planner.mjs"; import { FlightPlanner, AirAttackApp } from "./module/apps/flight.mjs";
import { ID, tokenArt, tokenRotation, loadActor, mechTokens, UNIT_TYPES } from "./module/documents/field.mjs";
import { BTCombat, currentBattle, startBattle, advance } from "./module/documents/battle.mjs";
import { drawTerrain, drawToken, refreshTokens, stopPicking, clearPlan, createMapsheet } from "./module/documents/overlay.mjs";
import { BattleConsole, TerrainPainter, newMapsheetDialog, decorateTracker } from "./module/apps/console.mjs";
import { MechWarriorSheet, MechSheet, BTItemSheet, applyPersonalDamage } from "./module/apps/sheets.mjs";
import { CharacterWizard } from "./module/apps/wizard.mjs";
import { importDialog, importMTF, importBLK, unitImage } from "./module/apps/import.mjs";
import { boardDialog, importBoards, applyBoard } from "./module/apps/board-import.mjs";
import { MovementPlanner } from "./module/apps/planner.mjs"; import { WeaponAttackApp, PhysicalAttackApp } from "./module/apps/weapons.mjs";
import { onPreMove, onControl, onRotate, centre } from "./module/apps/drag.mjs"; import { ART, useArt, applyArt, dressCompendiums, dressPause, showSplash, splashReady } from "./module/art.mjs"; import { play, SPEEDS, quietPopups } from "./module/documents/fx.mjs"; import * as rules from "./module/rules/index.mjs";

/** Browsers and proxies can hold on to an old stylesheet after an update. Asking for it by version always brings the matching one. */
function freshStyles() { const s = document.createElement("style"), p = `systems/${ID}/styles/mek-vtt.css`; s.textContent = `@import url("${foundry.utils.getRoute?.(p) ?? `/${p}`}?v=${game.system?.version ?? ""}") layer(system);`; document.head.append(s); }
Hooks.once("init", () => {
  freshStyles();
  CONFIG.Actor.dataModels = { mechwarrior: models.MechWarriorData, mech: models.MechData, vehicle: models.VehicleData, infantry: models.InfantryData, protomech: models.ProtoData, aero: models.AeroData };
  CONFIG.Item.dataModels = { skill: models.SkillData, advantage: models.AdvantageData, personalWeapon: models.PersonalWeaponData, gear: models.GearData, mechWeapon: models.MechWeaponData, ammo: models.AmmoData, mechEquipment: models.MechEquipmentData };
  CONFIG.Actor.trackableAttributes = { mechwarrior: { bar: [], value: ["wounds.lethal", "edge.value"] }, mech: { bar: ["armorBar", "structureBar", "heatBar"], value: ["heat.value"] }, ...Object.fromEntries(["vehicle", "infantry", "protomech", "aero"].map(k => [k, { bar: ["armorBar", "structureBar"], value: [] }])) };
  CONFIG.Combat.documentClass = BTCombat; CONFIG.Combat.initiative = { formula: "2d6 + @ref", decimals: 0 };
  const S = foundry.applications.apps.DocumentSheetConfig, A = foundry.documents.Actor, I = foundry.documents.Item;
  S.registerSheet(A, ID, MechWarriorSheet, { types: ["mechwarrior"], makeDefault: true, label: "MechWarrior" }); S.registerSheet(A, ID, MechSheet, { types: ["mech"], makeDefault: true, label: "BattleMech record sheet" }); S.registerSheet(A, ID, UnitSheet, { types: ["vehicle", "infantry", "protomech", "aero"], makeDefault: true, label: "Unit record sheet" }); S.registerSheet(I, ID, BTItemSheet, { makeDefault: true, label: "Item" });
  const reg = (k, o) => game.settings.register(ID, k, { scope: "world", config: true, ...o });
  reg("initiativeDie", { name: "Initiative Die (optional rule)", hint: "The side that lost initiative adds +1 for each turn in a row it has lost, up to +6 (Core Rulebook p. 39).", type: Boolean, default: false });
  reg("artFacesDown", { name: "'Mech token art faces down", hint: "Turn on if your token images point toward the bottom edge. The bundled tokens point up.", type: Boolean, default: false });
  reg("showTerrain", { name: "Tint terrain over map art", hint: "When a scene uses your own map image, still tint hexes that have terrain set.", type: Boolean, default: true, onChange: () => drawTerrain() });
  reg("attackDisplay", { name: "Show results on the map", hint: "Plays each attack, roll and damage result beside the unit it affects. Each player chooses their own speed. The next phase waits for the gamemaster's screen.", scope: "client", type: String, choices: SPEEDS, default: "normal", onChange: () => quietPopups() });
  reg("limitMoves", { name: "Limit token movement in battle", hint: "Dragging a unit opens its movement window, which enforces MP, turning and phases. Turn off to drag tokens freely.", type: Boolean, default: true });
  reg("autoPlanner", { name: "Open movement when selecting a unit", hint: "In the Movement phase, selecting a unit that has yet to move opens its movement window.", scope: "client", type: Boolean, default: true });
  reg("titleScreen", { name: "Show the title screen", hint: "Covers the screen with a picture while the world loads. Each player chooses for themselves.", scope: "client", type: Boolean, default: true });
  foundry.applications.handlebars.loadTemplates([`systems/${ID}/templates/maneuver.hbs`]);
  game.battletech = { rules, art: ART, useArt, BattleConsole, TerrainPainter, CharacterWizard, MovementPlanner, WeaponAttackApp, PhysicalAttackApp, UnitPlanner, FlightPlanner, AirAttackApp, importDialog, importMTF, importBLK, boardDialog, importBoards, applyBoard, createMapsheet, currentBattle, startBattle, advance, load: loadActor };
});
Hooks.once("setup", () => { applyArt(); showSplash(); const n = CONFIG.Actor.documentClass; n.prototype.getRollData ??= function () { return this.system; }; });

/** New actors start with usable tokens and art. */
Hooks.on("preCreateActor", (actor, data) => {
  const src = {}; if (UNIT_TYPES.includes(actor.type)) { const img = unitImage(actor.type, actor.system); if (!data.img) { src.img = img; } foundry.utils.mergeObject(src, { prototypeToken: { texture: { src: tokenArt(data.prototypeToken?.texture?.src ?? data.img ?? img) }, displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, displayBars: CONST.TOKEN_DISPLAY_MODES.HOVER, bar1: { attribute: "armorBar" }, bar2: { attribute: "structureBar" }, disposition: data.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.HOSTILE, sight: { enabled: false } } }); }
  else if (actor.type === "mechwarrior") foundry.utils.mergeObject(src, { prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY, bar1: { attribute: null } } });
  if (Object.keys(src).length) actor.updateSource(src);
});
Hooks.on("preCreateToken", doc => { if (UNIT_TYPES.includes(doc.actor?.type) && doc.actor.type !== "infantry") doc.updateSource({ rotation: tokenRotation(doc.actor.system.facing) }); if (UNIT_TYPES.includes(doc.actor?.type) && tokenArt(doc.texture?.src) !== doc.texture?.src) doc.updateSource({ "texture.src": tokenArt(doc.texture.src) }); });

const renderTracker = foundry.utils.debounce(() => ui.combat?.render(), 150);
const mechDoc = a => UNIT_TYPES.includes(a?.type);
Hooks.on("preMoveToken", onPreMove); Hooks.on("preUpdateToken", onRotate); Hooks.on("controlToken", onControl);
Hooks.on("canvasReady", () => { if (game.user === game.users.activeGM) for (const t of mechTokens()) centre(t); });
Hooks.on("createToken", doc => { if (game.user === game.users.activeGM && doc.parent?.id === canvas.scene?.id) centre(doc); });
Hooks.on("canvasReady", () => { drawTerrain(); refreshTokens(); BattleConsole.refresh(); });
Hooks.on("canvasTearDown", () => { stopPicking(); clearPlan(); });
Hooks.on("updateScene", (s, ch) => { if (s.id === canvas.scene?.id && ch.flags?.[ID]) drawTerrain(); });
Hooks.on("refreshToken", t => drawToken(t));
Hooks.on("updateActor", (a, ch) => {
  if (!mechDoc(a)) return; for (const t of a.getActiveTokens()) drawToken(t); BattleConsole.refresh(); if (ch.system?.turn?.declared && game.combats?.viewed) renderTracker();
  // Keep the picture pointing the way the 'Mech faces when the sheet changes it.
  if (ch.system?.facing !== undefined && a.type !== "infantry" && game.user === game.users.activeGM) for (const t of a.getActiveTokens(false, true)) { const r = tokenRotation(a.system.facing); if (t.rotation !== r) t.update({ rotation: r }); }
});
for (const h of ["updateCombat", "createCombat", "deleteCombat", "createCombatant", "deleteCombatant", "createToken", "deleteToken", "updateToken"]) Hooks.on(h, () => BattleConsole.refresh());

Hooks.on("getSceneControlButtons", controls => {
  const t = controls.tokens?.tools; if (!t) return; let order = 100;
  const add = (name, title, icon, fn, gm = false) => { t[name] = { name, title, icon, order: order++, button: true, visible: !gm || game.user.isGM, onChange: fn }; };
  add("btConsole", "Battle console", "fa-solid fa-robot", () => BattleConsole.open()); add("btTerrain", "Terrain painter", "fa-solid fa-mountain", () => TerrainPainter.open(), true); add("btMapsheet", "New mapsheet", "fa-solid fa-map", () => newMapsheetDialog(), true); add("btBoard", "Import MegaMek map", "fa-solid fa-file-import", () => boardDialog(), true);
});
Hooks.on("createChatMessage", m => { const fx = m.getFlag(ID, "fx"); if (fx) play(fx); });
Hooks.on("renderCompendiumDirectory", dressCompendiums); Hooks.on("renderGamePause", dressPause);
Hooks.on("renderCombatTracker", decorateTracker);
Hooks.on("renderActorDirectory", (_app, html) => {
  const el = html instanceof HTMLElement ? html : html[0], head = el.querySelector(".directory-header .header-actions, .header-actions"); if (!head || el.querySelector(".bt-dir")) return;
  const row = document.createElement("div"); row.className = "bt-dir header-actions action-buttons flexrow"; const btn = (label, icon, fn) => { const b = document.createElement("button"); b.type = "button"; b.innerHTML = `<i class="${icon}"></i> ${label}`; b.addEventListener("click", fn); row.append(b); };
  if (game.user.can("ACTOR_CREATE")) { btn("Build MechWarrior", "fa-solid fa-user-astronaut", () => new CharacterWizard().render(true)); btn("Import units", "fa-solid fa-file-import", () => importDialog()); head.after(row); }
});
Hooks.on("renderSceneDirectory", (_app, html) => {
  const el = html instanceof HTMLElement ? html : html[0], head = el.querySelector(".directory-header .header-actions, .header-actions"); if (!head || !game.user.isGM || el.querySelector(".bt-dir")) return;
  const row = document.createElement("div"), b = document.createElement("button"); row.className = "bt-dir header-actions action-buttons flexrow"; b.type = "button"; b.innerHTML = '<i class="fa-solid fa-file-import"></i> Import MegaMek map'; b.addEventListener("click", () => boardDialog()); row.append(b); head.after(row);
});
Hooks.on("renderChatMessageHTML", (_m, html) => {
  html.querySelectorAll(".bt-edge").forEach(b => b.addEventListener("click", () => MechWarriorSheet.rerollEdge(b)));
  html.querySelectorAll(".bt-apply").forEach(b => b.addEventListener("click", async () => { const list = [...game.user.targets].map(t => t.actor).filter(a => a?.type === "mechwarrior" && a.isOwner); if (!list.length) return ui.notifications.warn("Target a MechWarrior token you can edit first."); b.disabled = true; for (const a of list) await applyPersonalDamage(a, Number(b.dataset.d), b.dataset.l, !!b.dataset.b); }));
});
Hooks.once("ready", () => { quietPopups(); splashReady(); if (game.user.isGM && mechTokens().length && currentBattle()) BattleConsole.open(); });
