// Movement and reach: which tiles a unit can walk to, and which tiles it
// can strike from where it stands. Pure functions over state — the AI, the
// overlays, and the keyboard cursor all share these answers.

import { CLASSES } from './data.js';
import { inBoard, terrainAt, tileKey, unitAt } from './state.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Dijkstra flood from the unit's tile, spending movement points on terrain.
 * Enemies block passage entirely; allies may be passed through but not
 * stopped on. Returns a Map of "x,y" -> {x, y, cost, path} including the
 * starting tile at cost 0 (staying put is always legal).
 */
export function movementRange(state, unit) {
  const budget = CLASSES[unit.classKey].move;
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] };
  best.set(tileKey(unit.x, unit.y), start);
  const frontier = [start];

  while (frontier.length) {
    // Small board (108 tiles): a linear min-scan beats heap bookkeeping.
    let mi = 0;
    for (let i = 1; i < frontier.length; i++) {
      if (frontier[i].cost < frontier[mi].cost) mi = i;
    }
    const node = frontier.splice(mi, 1)[0];
    if (best.get(tileKey(node.x, node.y)).cost < node.cost) continue;

    for (const [dx, dy] of DIRS) {
      const x = node.x + dx;
      const y = node.y + dy;
      if (!inBoard(x, y)) continue;
      const step = terrainAt(x, y).cost;
      if (!Number.isFinite(step)) continue; // tidewater
      const occupant = unitAt(state, x, y);
      if (occupant && occupant.side !== unit.side) continue; // enemy blocks
      const cost = node.cost + step;
      if (cost > budget) continue;
      const key = tileKey(x, y);
      if (best.has(key) && best.get(key).cost <= cost) continue;
      const entry = { x, y, cost, path: [...node.path, { x, y }] };
      best.set(key, entry);
      frontier.push(entry);
    }
  }

  // You may pass through a friend, but two units cannot share a tile.
  for (const [key, entry] of best) {
    const occupant = unitAt(state, entry.x, entry.y);
    if (occupant && occupant.id !== unit.id) best.delete(key);
  }
  return best;
}

/** Effective [min, max] attack range, including the high-rocks bonus. */
export function attackRange(unit) {
  const cls = CLASSES[unit.classKey];
  const [min, max] = cls.range;
  const bonus = max > 1 ? terrainAt(unit.x, unit.y).rangeUp : 0;
  return [min, max + bonus];
}

export function canReach(attacker, target) {
  const [min, max] = attackRange(attacker);
  const d = Math.abs(attacker.x - target.x) + Math.abs(attacker.y - target.y);
  return d >= min && d <= max;
}

/**
 * Every tile the unit could attack from its current position (for the red
 * overlay). A healer's "attack" tiles are where healing can land, drawn in
 * green instead — the caller picks the colour.
 */
export function strikeTiles(unit) {
  const [min, max] = attackRange(unit);
  const tiles = [];
  for (let y = unit.y - max; y <= unit.y + max; y++) {
    for (let x = unit.x - max; x <= unit.x + max; x++) {
      if (!inBoard(x, y)) continue;
      const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
      if (d >= min && d <= max) tiles.push({ x, y });
    }
  }
  return tiles;
}

/**
 * Living units the given unit may act on right now: enemies in range for
 * fighters, wounded allies in range for the healer (plus enemies, weakly —
 * a healer cornered alone should still get to swing).
 */
export function validTargets(state, unit) {
  const cls = CLASSES[unit.classKey];
  return state.units.filter((other) => {
    if (!other.alive || other.id === unit.id) return false;
    if (!canReach(unit, other)) return false;
    if (other.side !== unit.side) return true;
    return Boolean(cls.heal) && other.hp < other.maxHp;
  });
}

/** Tiles adjacent (4-way) to a tile, clipped to the board. */
export function neighbours(x, y) {
  return DIRS
    .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
    .filter((t) => inBoard(t.x, t.y));
}
