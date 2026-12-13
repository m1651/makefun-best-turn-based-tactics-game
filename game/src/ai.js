// Enemy AI for the Ashen Company. Deliberately readable rather than
// brilliant: each enemy looks at every tile it can reach, scores the best
// attack available from each tile, and takes the most damaging option —
// with a strong preference for finishing a wounded squad member. If no
// attack is reachable it advances toward the nearest player, favouring
// cover. A player who watches one enemy phase can predict the next.

import { CLASSES } from './data.js';
import { living, manhattan, terrainAt } from './state.js';
import { movementRange } from './pathfinding.js';
import { previewAttack } from './combat.js';

/**
 * Plan one enemy's activation.
 * Returns { path, destination, target|null } — main.js animates the walk
 * along `path`, then resolves the attack on `target` if there is one.
 */
export function planEnemyMove(state, enemy) {
  const players = living(state, 'player');
  if (!players.length) return { path: [], destination: enemy, target: null };

  const reachable = movementRange(state, enemy);
  const cls = CLASSES[enemy.classKey];
  const home = { x: enemy.x, y: enemy.y };

  let bestAttack = null; // {score, entry, target}
  let bestAdvance = null; // {score, entry}

  for (const entry of reachable.values()) {
    // Pretend to stand on this tile while scoring what could be hit.
    const ghost = { ...enemy, x: entry.x, y: entry.y };
    for (const player of players) {
      const d = manhattan(ghost, player);
      const [min, max] = cls.range;
      const bonus = max > 1 ? terrainAt(entry.x, entry.y).rangeUp : 0;
      if (d < min || d > max + bonus) continue;
      const forecast = previewAttack(state, ghost, player);
      let score = forecast.damage * (forecast.hit / 100);
      if (forecast.lethal) score += 40; // finishing blows first
      score += (1 - player.hp / player.maxHp) * 6; // gang up on the hurt
      score += forecast.splash.length * 2.5; // blasts love a crowd
      if (forecast.counter) score -= forecast.counter.damage * 0.35;
      score += terrainAt(entry.x, entry.y).defence * 0.4; // stand somewhere safe
      if (!bestAttack || score > bestAttack.score) {
        bestAttack = { score, entry, target: player };
      }
    }

    // Advance scoring: close on the nearest player, prefer cover, and do
    // not wander farther than the squad actually is.
    const nearest = Math.min(...players.map((p) => manhattan(entry, p)));
    const cover = terrainAt(entry.x, entry.y).defence
      + terrainAt(entry.x, entry.y).evasion / 20;
    const score = -nearest * 3 + cover - entry.cost * 0.05;
    if (!bestAdvance || score > bestAdvance.score) {
      bestAdvance = { score, entry };
    }
  }

  if (bestAttack) {
    return {
      path: bestAttack.entry.path,
      destination: bestAttack.entry,
      target: bestAttack.target,
    };
  }
  const entry = bestAdvance?.entry ?? { ...home, path: [home] };
  return { path: entry.path, destination: entry, target: null };
}

/** Order enemies act in: front-line first so ranged units see the result. */
export function enemyActivationOrder(state) {
  const players = living(state, 'player');
  return living(state, 'enemy').sort((a, b) => {
    const da = Math.min(...players.map((p) => manhattan(a, p)));
    const db = Math.min(...players.map((p) => manhattan(b, p)));
    return da - db;
  });
}
