// Battle state: construction, the seeded random source, and the staged
// scenes used for screenshots. Rendering and rules read this state; only
// the action helpers in combat.js / ai.js / main.js mutate it.

import {
  BOARD_W, BOARD_H, MAP_ROWS, TERRAIN, CLASSES,
  PLAYER_START, ENEMY_START,
} from './data.js';

let nextUnitId = 1;

/** Small deterministic PRNG (mulberry32) so ?seed= replays identically. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeUnit(side, [classKey, name, x, y]) {
  const cls = CLASSES[classKey];
  return {
    id: nextUnitId++,
    side, // 'player' | 'enemy'
    classKey,
    name,
    x, y,
    // Pixel position for slide animations; equals tile centre at rest.
    px: x, py: y,
    hp: cls.hp,
    maxHp: cls.hp,
    acted: false,
    moved: false,
    alive: true,
    flash: 0, // frames of hit-flash remaining, drawn by render.js
  };
}

/** A fresh battle. `seed` drives every hit roll in the game. */
export function createBattle(seed = 1) {
  nextUnitId = 1;
  const units = [
    ...PLAYER_START.map((s) => makeUnit('player', s)),
    ...ENEMY_START.map((s) => makeUnit('enemy', s)),
  ];
  return {
    seed,
    rng: makeRng(seed),
    turn: 1,
    phase: 'title', // title | player | enemy | victory | defeat
    units,
    selectedId: null,
    mode: 'select', // select | move | action | preview
    moveTiles: new Map(), // "x,y" -> {x, y, cost, path:[{x,y}...]}
    targetIds: [], // units the selected unit may attack/heal right now
    preview: null, // {attackerId, targetId, kind} shown in the side panel
    cursor: { x: 1, y: 4 },
    hover: null,
    log: ['The squad lands west of the channel. Seize the Tidefort, or rout the Ashen Company.'],
    floaters: [], // {x, y, text, colour, born} damage numbers etc.
    banner: null, // {text, sub, until} phase banner
    busy: false, // true while an animation / enemy phase is running
    muted: false,
    shot: null, // screenshot staging flag, see stageShot()
    stats: { dealt: 0, taken: 0, healed: 0, kos: 0 },
  };
}

export const tileKey = (x, y) => `${x},${y}`;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < BOARD_W && y < BOARD_H;
export const terrainAt = (x, y) => TERRAIN[MAP_ROWS[y][x]];
export const terrainCharAt = (x, y) => MAP_ROWS[y][x];
export const unitById = (state, id) => state.units.find((u) => u.id === id) ?? null;
export const unitAt = (state, x, y) =>
  state.units.find((u) => u.alive && u.x === x && u.y === y) ?? null;
export const living = (state, side) =>
  state.units.filter((u) => u.alive && u.side === side);
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function pushLog(state, line) {
  state.log.push(line);
  if (state.log.length > 30) state.log.splice(0, state.log.length - 30);
}

export function addFloater(state, x, y, text, colour) {
  state.floaters.push({ x, y, text, colour, born: performance.now() });
}

/**
 * Stage a deterministic scene for screenshots (?shot=...&seed=1).
 * Each scene is a plausible mid-game moment arranged by hand; the renderer
 * draws it exactly like live play, so what judges see is what players get.
 */
export function stageShot(state, shot) {
  state.shot = shot;
  const byName = (name) => state.units.find((u) => u.name === name);
  const place = (name, x, y, hp) => {
    const u = byName(name);
    u.x = x; u.y = y; u.px = x; u.py = y;
    if (hp !== undefined) u.hp = hp;
    return u;
  };

  if (shot === 'title') {
    state.phase = 'title';
    return state;
  }

  if (shot === 'cover') {
    // Turn 3, squad across the causeway. Wren the archer is selected with
    // her movement range up, Pell the bowman in her sights, and the damage
    // preview open — the whole decision loop in one frame.
    state.phase = 'player';
    state.turn = 3;
    place('Bram', 5, 4, 21);
    place('Wren', 6, 3, 18);
    place('Solace', 4, 6, 13);
    place('Maren', 4, 4, 19);
    place('Tamsin', 6, 6, 17);
    place('Ghor', 8, 3, 15);
    place('Vaska', 9, 5, 24);
    place('Rook', 7, 1, 20);
    place('Sable', 8, 7, 12);
    place('Mother Ash', 10, 4, 15);
    place('Pell', 8, 2, 11);
    place('Ivo', 10, 8, 17);
    byName('Bram').acted = true;
    byName('Solace').acted = true;
    state.log = [
      'Bram holds the causeway against Ghor.',
      'Solace splashes Sable for 4.',
      'Wren lines up a shot on Pell…',
    ];
    const wren = byName('Wren');
    state.selectedId = wren.id;
    state.mode = 'preview';
    state.cursor = { x: 8, y: 2 };
    state.preview = { attackerId: wren.id, targetId: byName('Pell').id, kind: 'attack' };
    return state;
  }

  if (shot === 'enemy') {
    // Enemy phase mid-swing: Rook has charged Tamsin, banner up, damage
    // number in the air, two squad members already spent for the turn.
    state.phase = 'enemy';
    state.turn = 4;
    place('Bram', 6, 4, 14);
    place('Wren', 5, 2, 18);
    place('Solace', 5, 6, 9);
    place('Maren', 4, 5, 19);
    place('Tamsin', 7, 6, 13);
    place('Ghor', 7, 4, 10);
    place('Vaska', 8, 5, 24);
    place('Rook', 7, 5, 20);
    place('Sable', 8, 7, 12);
    place('Mother Ash', 10, 4, 15);
    place('Pell', 9, 1, 11);
    place('Ivo', 10, 8, 17);
    for (const n of ['Bram', 'Wren', 'Solace', 'Maren', 'Tamsin']) {
      byName(n).acted = true;
    }
    byName('Tamsin').flash = 6;
    state.selectedId = byName('Rook').id;
    state.banner = { text: 'ENEMY PHASE', sub: 'The Ashen Company strikes back', until: Infinity };
    state.log = [
      'Your squad digs in east of the channel.',
      'Rook charges Tamsin for 7!',
      'Tamsin counters for 5.',
    ];
    state.floaters = [
      { x: 7, y: 6, text: '-7', colour: '#ff5a4e', born: performance.now() - 250 },
      { x: 7, y: 5, text: '-5', colour: '#ffd34e', born: performance.now() - 700 },
    ];
    return state;
  }

  if (shot === 'victory') {
    state.phase = 'victory';
    state.turn = 7;
    place('Bram', 8, 4, 12);
    place('Wren', 7, 3, 18);
    place('Solace', 7, 6, 10);
    place('Maren', 6, 5, 19);
    place('Tamsin', 9, 4, 15); // standing on the Tidefort
    for (const u of state.units) {
      if (u.side === 'enemy') { u.alive = false; u.hp = 0; }
    }
    state.stats = { dealt: 96, taken: 41, healed: 20, kos: 5 };
    state.log = ['Tamsin raises the thorn banner over the Tidefort!'];
    return state;
  }

  return state;
}
