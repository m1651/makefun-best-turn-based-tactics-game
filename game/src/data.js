// Thorntide Tactics — static game data.
//
// Everything in this module is a plain description: what the terrain does,
// what each class is good at, and where everyone starts. Rules that *use*
// these numbers live in combat.js / pathfinding.js / ai.js, and drawing
// lives in render.js, so balance tweaks only ever touch this file.

export const BOARD_W = 12;
export const BOARD_H = 9;

// Terrain keyed by the single character used in MAP_ROWS below.
//   cost     movement points to enter (Infinity = impassable)
//   defence  flat damage reduction for a unit standing here
//   evasion  hit-chance penalty (percent) for anyone attacking into here
//   rangeUp  extra maximum attack range for ranged classes standing here
export const TERRAIN = {
  '.': {
    name: 'Meadow', cost: 1, defence: 0, evasion: 0, rangeUp: 0,
    fill: '#7fae56', edge: '#6b9a47', speck: '#8fbc66',
    blurb: 'Open ground. No bonuses.',
  },
  F: {
    name: 'Thornwood', cost: 2, defence: 2, evasion: 15, rangeUp: 0,
    fill: '#3e7a3c', edge: '#2f6130', speck: '#2c5a2e',
    blurb: 'Slow going, but +2 defence and attackers lose 15% hit.',
  },
  H: {
    name: 'High rocks', cost: 2, defence: 1, evasion: 5, rangeUp: 1,
    fill: '#b09a6d', edge: '#947e55', speck: '#c2ab7e',
    blurb: '+1 defence; bows and spells reach 1 tile farther.',
  },
  '~': {
    name: 'Tidewater', cost: Infinity, defence: 0, evasion: 0, rangeUp: 0,
    fill: '#2e7fa8', edge: '#256a8d', speck: '#4b9cc4',
    blurb: 'Impassable. The tide decides where battles happen.',
  },
  '=': {
    name: 'Old causeway', cost: 1, defence: 0, evasion: 0, rangeUp: 0,
    fill: '#c9b18a', edge: '#a98f66', speck: '#b7a078',
    blurb: 'A stone bridge over the channel. Fast, exposed.',
  },
  T: {
    name: 'Tidefort', cost: 1, defence: 3, evasion: 10, rangeUp: 0,
    fill: '#9a8f7d', edge: '#776d5c', speck: '#b3a893',
    blurb: '+3 defence. Seize it to win at once.',
  },
};

// The island: player squad lands in the west, the Ashen Company holds the
// east bank and the Tidefort. A channel splits the map; the causeway in the
// middle is the obvious crossing, which is exactly why it is dangerous.
export const MAP_ROWS = [
  '~~..F...H.~~',
  '~...FF..HH..',
  '..F.....F.H.',
  '.F..~~...F..',
  '....==...T..',
  '.H..~~..F...',
  '..F.....FF..',
  '~...HH..F...',
  '~~..F....~~~',
];

// Class table. `range` is [min, max] in Manhattan tiles. `glyph` is the
// letter stamped on the unit token; `shape` picks the token silhouette in
// render.js so classes stay distinct even before you read the letter.
export const CLASSES = {
  knight: {
    title: 'Knight', glyph: 'K', shape: 'shield',
    hp: 27, move: 4, range: [1, 1], damage: 9, hit: 90,
    blurb: 'Armoured anchor. Hits hard up close.',
  },
  archer: {
    title: 'Archer', glyph: 'A', shape: 'triangle',
    hp: 18, move: 4, range: [2, 3], damage: 7, hit: 86,
    blurb: 'Range 2–3. Cannot counter adjacent attacks.',
  },
  mage: {
    title: 'Storm mage', glyph: 'M', shape: 'diamond',
    hp: 16, move: 4, range: [1, 2], damage: 8, hit: 82, splash: 4,
    blurb: 'Blast splashes 4 damage onto enemies beside the target.',
  },
  healer: {
    title: 'Tide healer', glyph: '✚', shape: 'circle',
    hp: 19, move: 5, range: [1, 2], damage: 4, hit: 85, heal: 10,
    blurb: 'Restores 10 HP to an ally at range 1–2.',
  },
  rider: {
    title: 'Thorn rider', glyph: 'R', shape: 'chevron',
    hp: 22, move: 7, range: [1, 1], damage: 8, hit: 88,
    blurb: 'Seven movement. Built to reach the Tidefort first.',
  },
  brute: {
    title: 'Ash brute', glyph: 'B', shape: 'shield',
    hp: 24, move: 4, range: [1, 1], damage: 8, hit: 84,
    blurb: 'Heavy infantry of the Ashen Company.',
  },
  lancer: {
    title: 'Ash lancer', glyph: 'L', shape: 'chevron',
    hp: 20, move: 6, range: [1, 1], damage: 7, hit: 87,
    blurb: 'Fast and eager to punish stragglers.',
  },
  hexer: {
    title: 'Ash hexer', glyph: 'X', shape: 'diamond',
    hp: 15, move: 4, range: [1, 2], damage: 7, hit: 80, splash: 3,
    blurb: 'Ash magic splashes 3 damage to neighbours.',
  },
  bowman: {
    title: 'Ash bowman', glyph: 'A', shape: 'triangle',
    hp: 17, move: 4, range: [2, 3], damage: 6, hit: 84,
    blurb: 'Long bow. Helpless when cornered.',
  },
};

// Starting rosters: [classKey, displayName, x, y].
export const PLAYER_START = [
  ['knight', 'Bram', 1, 4],
  ['archer', 'Wren', 1, 2],
  ['mage', 'Solace', 1, 6],
  ['healer', 'Maren', 0, 4],
  ['rider', 'Tamsin', 2, 7],
];

export const ENEMY_START = [
  ['brute', 'Ghor', 9, 3],
  ['brute', 'Vaska', 10, 5],
  ['lancer', 'Rook', 8, 1],
  ['lancer', 'Sable', 8, 7],
  ['hexer', 'Mother Ash', 10, 4],
  ['bowman', 'Pell', 9, 0],
  ['bowman', 'Ivo', 10, 8],
];

export const FORT = { x: 9, y: 4 };
