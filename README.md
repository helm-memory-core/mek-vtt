# Mek VTT

An unofficial, fan-made system for Foundry VTT. It is free and non-commercial. Characters are built and rolled with **MechWarrior, 2nd Edition** (cited as MW). 'Mech battles follow the **BattleTech Core Rulebook** CAT37101 (cited as CR). Vehicles, infantry, battle armor, ProtoMechs and fighters follow **Total Warfare** CAT35001 (cited as TW). Where the two disagree, the Core Rulebook wins.

Made for Foundry v14, and should also run on v13. Every Foundry function it uses was checked against the 14.371 type definitions, and the rules and windows were tested in a browser stand-in. It still needs play-testing in Foundry itself, so try it in a throwaway world first.

## Install

1. In Foundry's setup screen, open *Game Systems > Install System*.
2. Paste this into **Manifest URL** and click Install:

   ```
   https://raw.githubusercontent.com/helm-memory-core/mek-vtt/main/system.json
   ```
3. Create a world with **Mek VTT**.

To install by hand, clone this repository into `Data/systems/mek-vtt` and restart Foundry. Worlds made with the earlier `battletech-mw2e` version use a different system and do not carry over.

## Your first battle

1. **Make a map.** Token controls > *New mapsheet*. It makes a hex scene with clear or random terrain. Change hexes with the *Terrain painter*. You can also use a MegaMek board or your own picture: see *Maps* below.
2. **Get units.** Drag some from the compendiums onto the map (*'Mechs*, *Vehicles*, *Infantry and Battle Armor*, *ProtoMechs*, *Aerospace and Conventional Fighters*). *Import units* in the Actors tab loads MegaMek `.mtf` and `.blk` files.
3. **Set sides.** Token disposition decides the side: Friendly or Hostile.
4. **Open the Battle console** (Token controls) and start the battle. The console walks through the phases and shows who acts next.
   - *Movement:* select a unit, then click a hex or drag the token there. Pale hexes are a walk, amber hexes need a run, and the numbers show the MP cost. A move that goes past walking MP becomes a run by itself, with its heat and to-hit changes. Set the facing with the six-way dial, turn or step one hex at a time, or back up to keep facing the enemy. Turning costs 1 MP a hexside, and backing up is limited to walking MP. Nothing moves until you press *Move*. Click an enemy's hex to charge, or jump onto it for death from above.
   - *Ranged attack:* tick weapons, choose targets, declare. Nothing is rolled until every side has declared, and then all fire resolves together.
   - *Physical attack:* the list shows only legal attacks, with target numbers.
   - *Heat and End:* rolled for you.
5. Results are written to each unit's record sheet and posted to chat. Any value on a sheet can be corrected by hand.

Players need Owner permission on a unit to give it orders. The gamemaster advances phases.

## Running the battle

The Battle console and Foundry's own combat tracker drive the same battle. In the tracker, the button under the header names the next step: *Roll initiative*, *Resolve ranged attacks* and so on. Foundry's roll and next-turn buttons do the same thing. An encounter you created in the tracker becomes a battle the first time you press one. If attacks are already declared, it resolves them at once.

**Dragging tokens.** During a battle, dragging a unit plans a move instead of placing it, so MP and turning always count. Units can still be placed freely before the first initiative roll. To move tokens by hand at any time, turn off *Limit token movement in battle* in the system settings.

**Results on the map.** When a phase resolves, every player sees each attack play out: a line from attacker to target, the number needed, the roll, then damage, criticals and falls in a box that floats beside the unit that takes them. Press *Skip* to jump to the end. Each player can change the speed or turn it off in *Configure Settings > Show results on the map*. The full log is always in chat.

## Vehicles, infantry, ProtoMechs and fighters

**Vehicles.** Click a hex or drag the token. Past cruising MP it goes to flank speed by itself. A VTOL has to climb before it can move, and *Climb* and *Descend* cost MP. WiGE vehicles have *Take off*. Set the turret facing in the fire window. Motive damage, stunned crews, jammed turrets and driving rolls are applied for you. To ram, wait until the target has moved, move next to it and use *Ram*.

**Transport.** The infantry has to start the turn in the carrier's hex. Finish the carrier's move first (use *Stand still*), then open the infantry's Move window and choose *Board* or *Ride on*. They travel together from the next turn. To get off, move the carrier and then press *Dismount* in the console. The carrier's infantry space is on its Design tab. The small Armored Personnel Carriers hold one ton, too little for a full platoon.

**Infantry.** Platoons have no facing. Range, damage and losses are worked out from the number of troopers. *Leg attack* and *Swarm attack* appear in the fire window when the target is in the same hex. A 'Mech removes a swarm with *Brush off* in the Physical phase or by dropping prone. A vehicle uses *Erratic maneuvers*.

**ProtoMechs** move, fire and use frenzy attacks one at a time. Move each point together yourself.

**Fighters.** They fly in the Air Movement phase, after everyone on the ground has moved.

1. Set velocity and altitude. The window shows the thrust used and any control rolls. On a ground map each point of velocity is 16 hexes, so a fighter often leaves the map. In atmosphere its velocity halves at the end of every turn, and thrust buys it back. Click an edge hex on a later turn to bring it back.
2. Click a hex on the path to turn there.
3. To attack the ground, choose strafe, strike, dive bomb or altitude bomb and click the first hex of the run. Weapons and bombs are assigned in the Ranged Attack phase. Load bombs on the fighter's sheet first.

For dogfights, *New mapsheet* can make a low-altitude or space map.

## Maps

**MegaMek boards.** Use *Import MegaMek map* in the Scenes tab or the Token controls and choose `.board` files from the `data/boards` folder of a MegaMek download. You can make one scene per board, or join several side by side or stacked. Boards join in the order the file picker lists them. Side by side needs an even number of columns.

Elevation, woods, jungle, water, rough, rubble, swamp, roads, pavement, buildings and impassable hexes carry over. The report at the end lists what was approximated or left out, with hex counts:

- Low bridges become solid road at deck height. Bridges two or more levels up are left out.
- Low woods and planted fields become foliage. Ultra-heavy woods become heavy woods.
- Snow, mud, sand, ice, fire, smoke and magma have no effect.
- Space maps and boards over 10,000 hexes are refused. Boards over about 1,600 hexes hide their hex numbers and may be slow.

**Your own picture.** Make a scene with the picture as its background and a *Hexagonal Columns - Odd* grid that lines up with the printed hexes. Paint the terrain with the *Terrain painter*. If MegaMek has the same map, import it with *Terrain only, on the current scene* to skip the painting. Unpainted hexes are clear, level 0 ground.

## Characters

*Build MechWarrior* in the Actors tab follows MW character creation: priorities, attributes, advantages, skills with training packages, then gear and a 'Mech. The sheet then handles skill rolls, saving rolls, Edge rerolls, wounds, personal combat rolls and Adventure Points.

Link a character to a unit by dropping them on its sheet. Their target numbers and wounds are then used in battle. 'Mechs use Gunnery/'Mech and Piloting/'Mech, vehicles use Gunnery/Vehicular and Drive (VTOLs use Piloting/VTOL), fighters use Gunnery and Piloting/Aerospace, and battle armor uses Gunnery/Battle Armor. Platoons and ProtoMechs use the numbers on their own sheets.

**You must enter damage thresholds.** They are printed on the character record sheet, which is missing from the scan this was built from. Type them in on the Combat tab. Until you do, lethal hits do not check for incapacitated limbs.

## What is automated

Initiative and unequal numbers; walking, running, jumping, standing, dropping prone, pathfinding and terrain costs; line of sight, woods, partial cover and firing arcs; to-hit numbers; cluster hits; hit locations; armor, structure and transfer; critical hits; ammunition explosions with CASE and CASE II; piloting rolls and falls; pilot damage and consciousness; heat, shutdown and ammunition cook-off; punches, kicks, pushes, clubs, charges, death from above, hatchets, swords and maces.

For other units: vehicle, infantry and ProtoMech movement; stacking; motive damage and vehicle criticals; driving rolls, skids and VTOL crashes; platoon and battle armor damage; transport, leg attacks and swarms; fighter thrust, maneuvers and control rolls; air-to-air, ground-to-air, strafing, striking and bombing; damage thresholds and fighter criticals.

## What is not

- Quad, tripod and superheavy 'Mechs
- DropShips, small craft, support vehicles, superheavy and two-turret vehicles, and quad ProtoMechs
- Fighters landing or taking off, and the high-altitude map
- Vehicles and infantry entering buildings, submarine depth, collisions during a skid, and infernos against vehicles
- Platoons other than the generic ones in TW
- Artillery, fire, smoke, minefields, and entering buildings
- MASC, superchargers, C3, ECM and Narc effects
- Stealth, special armor and special structure, which count as standard
- Most special ammunition
- Combat while partly submerged, being fallen on from above, and choices to dodge a death from above or a domino effect

Unsupported equipment stays on the sheet, and the importer tells you about it. Use *Other modifier* in the attack window or edit the sheet for these.

ProtoMech structure and fighter structural integrity come from TechManual formulas as used by MegaMek, because Total Warfare does not print them.

## Extending it

| Folder | Contents |
|---|---|
| `module/rules/` | The rules, in plain JavaScript with no Foundry calls. Tables are in `tables.mjs`. |
| `module/data/` | What each actor and item stores |
| `module/documents/` | Links the rules to scenes, tokens and combat |
| `module/apps/`, `templates/` | Windows and sheets |
| `tests/` | Rules tests, including the books' worked examples. Run `node --test tests/*.test.mjs`. |

`game.battletech` exposes the rules and windows to macros.

## Artwork

The title screen, banners and default world background were made for this project. Turn the title screen off for yourself in *Configure Settings > Show the title screen*.

To use your own pictures, make a small module and call this during `init`. Anything you leave out keeps its current picture.

```js
Hooks.once("init", () => game.battletech.useArt({
  splash: ["modules/my-art/one.webp", "modules/my-art/two.webp"], // one is picked at random
  sheets: { mech: "modules/my-art/mech.webp" },                   // also mechwarrior, vehicle, infantry, protomech, aero
  packs: { mechs: "modules/my-art/mechs.webp" },                  // by compendium name
  console: "…", wizard: "…", pause: "…"
}));
```

Banners look best at about 4 to 1, such as 1200 x 290. The join page background is set per world, in *Edit World*.

## License

Like MegaMek, the code is under GPLv3 and the data and assets are under CC BY-NC-SA 4.0. Mek VTT is not affiliated with, endorsed by, or licensed by Microsoft, Topps, Catalyst Game Labs or the MegaMek Team. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).
