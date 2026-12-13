// Combat resolution: previews the player reads before committing, and the
// rolls that happen after. Preview and resolution share one formula, so the
// numbers on screen are always the numbers the dice use.

import { CLASSES, FORT } from './data.js';
import {
  addFloater, living, pushLog, terrainAt, unitAt,
} from './state.js';
import { canReach, neighbours } from './pathfinding.js';

/** Is this action a heal rather than an attack? */
export function isHeal(attacker, target) {
  return attacker.side === target.side && Boolean(CLASSES[attacker.classKey].heal);
}

/**
 * The full forecast for attacker -> target, including the counterattack the
 * defender would get if it survives and the attacker is inside its range
 * (an archer jumped at point blank simply cannot answer).
 */
export function previewAttack(state, attacker, target) {
  const cls = CLASSES[attacker.classKey];
  if (isHeal(attacker, target)) {
    return {
      kind: 'heal',
      amount: Math.min(cls.heal, target.maxHp - target.hp),
      hit: 100,
      counter: null,
      splash: [],
      lethal: false,
    };
  }

  const ground = terrainAt(target.x, target.y);
  const damage = Math.max(1, cls.damage - ground.defence);
  const hit = clamp(cls.hit - ground.evasion, 5, 99);

  // Mage/hexer blasts splash flat damage onto the target's neighbours on
  // the defending side. Splash never misses and ignores terrain.
  const splash = [];
  if (cls.splash) {
    for (const t of neighbours(target.x, target.y)) {
      const bystander = unitAt(state, t.x, t.y);
      if (bystander && bystander.side === target.side) {
        splash.push({ unit: bystander, damage: cls.splash });
      }
    }
  }

  let counter = null;
  if (target.hp > damage && canReach(target, attacker)) {
    const tCls = CLASSES[target.classKey];
    const aGround = terrainAt(attacker.x, attacker.y);
    counter = {
      damage: Math.max(1, tCls.damage - aGround.defence),
      hit: clamp(tCls.hit - aGround.evasion, 5, 99),
    };
  }

  return {
    kind: 'attack',
    damage,
    hit,
    counter,
    splash,
    lethal: damage >= target.hp,
    targetTerrain: ground.name,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function hurt(state, unit, amount, colour) {
  unit.hp -= amount;
  unit.flash = 8;
  addFloater(state, unit.x, unit.y, `-${amount}`, colour);
  if (unit.hp <= 0) {
    unit.hp = 0;
    unit.alive = false;
    addFloater(state, unit.x, unit.y, 'KO!', '#ffffff');
    pushLog(state, `${unit.name} is down!`);
  }
}

/**
 * Resolve one committed action. `fx` receives sound cues ('hit', 'miss',
 * 'heal', 'ko') so this module stays free of audio/DOM concerns.
 * Returns a short summary the caller can log or animate around.
 */
export function resolveAction(state, attacker, target, fx = () => {}) {
  const forecast = previewAttack(state, attacker, target);

  if (forecast.kind === 'heal') {
    target.hp += forecast.amount;
    addFloater(state, target.x, target.y, `+${forecast.amount}`, '#5ee06e');
    pushLog(state, `${attacker.name} mends ${target.name} for ${forecast.amount} HP.`);
    if (attacker.side === 'player') state.stats.healed += forecast.amount;
    fx('heal');
    return { ...forecast, landed: true };
  }

  const roll = state.rng() * 100;
  const landed = roll < forecast.hit;
  if (!landed) {
    const why = forecast.targetTerrain === 'Thornwood'
      ? 'Missed — thornwood cover!'
      : forecast.targetTerrain === 'Tidefort'
        ? 'Missed — fort walls!'
        : 'Missed!';
    addFloater(state, target.x, target.y, 'MISS', '#cfd8dc');
    pushLog(state, `${attacker.name} attacks ${target.name}: ${why}`);
    fx('miss');
  } else {
    hurt(state, target, forecast.damage, target.side === 'player' ? '#ff5a4e' : '#ffd34e');
    pushLog(state, `${attacker.name} hits ${target.name} for ${forecast.damage}.`);
    if (attacker.side === 'player') state.stats.dealt += forecast.damage;
    if (target.side === 'player') state.stats.taken += forecast.damage;
    if (!target.alive && attacker.side === 'player') state.stats.kos += 1;
    fx(target.alive ? 'hit' : 'ko');
    for (const s of forecast.splash) {
      hurt(state, s.unit, s.damage, '#c792ff');
      pushLog(state, `  …blast splashes ${s.unit.name} for ${s.damage}.`);
      if (!s.unit.alive && attacker.side === 'player') state.stats.kos += 1;
    }
  }

  // Counterattack: only a living defender in range gets to answer, and a
  // counter never triggers a counter-counter.
  let counterResult = null;
  if (target.alive && forecast.counter) {
    const cRoll = state.rng() * 100;
    if (cRoll < forecast.counter.hit) {
      hurt(state, attacker, forecast.counter.damage,
        attacker.side === 'player' ? '#ff5a4e' : '#ffd34e');
      pushLog(state, `${target.name} counters for ${forecast.counter.damage}.`);
      if (attacker.side === 'player') state.stats.taken += forecast.counter.damage;
      if (target.side === 'player') state.stats.dealt += forecast.counter.damage;
      fx('hit');
      counterResult = { landed: true, damage: forecast.counter.damage };
    } else {
      addFloater(state, attacker.x, attacker.y, 'MISS', '#cfd8dc');
      pushLog(state, `${target.name}'s counter misses.`);
      fx('miss');
      counterResult = { landed: false, damage: 0 };
    }
  }

  return { ...forecast, landed, counterResult };
}

/**
 * After any action, decide whether the battle is over. Seizing the Tidefort
 * (a player unit ending its action on the fort) wins immediately, as does
 * routing the whole Ashen Company; losing the whole squad loses.
 */
export function checkBattleEnd(state) {
  if (state.phase === 'victory' || state.phase === 'defeat') return state.phase;
  const seized = living(state, 'player').some(
    (u) => u.x === FORT.x && u.y === FORT.y && u.acted,
  );
  if (seized || living(state, 'enemy').length === 0) {
    state.phase = 'victory';
    pushLog(state, seized
      ? 'The thorn banner flies over the Tidefort!'
      : 'The Ashen Company is routed!');
    return 'victory';
  }
  if (living(state, 'player').length === 0) {
    state.phase = 'defeat';
    pushLog(state, 'The squad has fallen. The tide keeps the fort… this time.');
    return 'defeat';
  }
  return null;
}
