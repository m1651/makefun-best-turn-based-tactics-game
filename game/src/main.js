// Thorntide Tactics — game controller.
//
// Owns the live state and every transition between phases:
//   title -> player phase (select / move / preview / confirm per unit)
//         -> enemy phase (animated, one Ashen at a time) -> next turn
//         -> victory or defeat.
// Rules live in combat.js / ai.js / pathfinding.js; drawing in render.js.
// This file is input, sequencing, and animation timing.

import { FORT } from './data.js';
import {
  createBattle, living, pushLog, stageShot, tileKey, unitAt, unitById,
} from './state.js';
import { movementRange, validTargets } from './pathfinding.js';
import { checkBattleEnd, resolveAction } from './combat.js';
import { enemyActivationOrder, planEnemyMove } from './ai.js';
import { VIEW_W, VIEW_H, drawScene, getButtons, pixelToTile } from './render.js';
import { isMuted, playCue, setMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(window.location.search);
const seed = Number.parseInt(params.get('seed') ?? '1', 10) || 1;
const shot = params.get('shot');

let state = createBattle(seed);
if (shot) {
  stageShot(state, shot);
  // The cover scene shows movement and strike overlays together; hand the
  // renderer the real movement range for the staged selection.
  const selected = unitById(state, state.selectedId);
  if (shot === 'cover' && selected) {
    state.moveTiles = movementRange(state, selected);
    state.targetIds = validTargets(state, selected).map((u) => u.id);
  }
}
window.__thorntide = state; // handy for debugging; harmless in play

let hoverButtonId = null;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---------- selection helpers ----------

function clearSelection() {
  state.selectedId = null;
  state.mode = 'select';
  state.moveTiles = new Map();
  state.targetIds = [];
  state.preview = null;
}

function selectUnit(unit) {
  state.selectedId = unit.id;
  state.mode = 'move';
  state.preview = null;
  state.moveTiles = movementRange(state, unit);
  state.targetIds = [];
  state.cursor = { x: unit.x, y: unit.y };
  playCue('select');
}

function enterActionMode(unit) {
  state.mode = 'action';
  state.moveTiles = new Map();
  state.targetIds = validTargets(state, unit).map((u) => u.id);
  state.cursor = { x: unit.x, y: unit.y };
}

function showBanner(text, sub, ms = 1100) {
  state.banner = { text, sub, until: performance.now() + ms };
}

function finishActivation(unit) {
  unit.acted = true;
  clearSelection();
  const end = checkBattleEnd(state);
  if (end === 'victory') playCue('win');
  if (end === 'defeat') playCue('lose');
  if (!end && state.phase === 'player'
      && living(state, 'player').every((u) => u.acted)) {
    pushLog(state, 'Everyone has acted — End Turn when ready (Space).');
  }
}

// ---------- animation ----------

/** Slide a unit along a tile path, one hop at a time. */
async function animateMove(unit, path) {
  if (!path || path.length < 2) return;
  playCue('move');
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const started = performance.now();
    const hopMs = 130;
    await new Promise((resolve) => {
      const step = (now) => {
        const t = Math.min(1, (now - started) / hopMs);
        unit.px = from.x + (to.x - from.x) * t;
        unit.py = from.y + (to.y - from.y) * t;
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    unit.x = to.x;
    unit.y = to.y;
    unit.px = to.x;
    unit.py = to.y;
  }
}

// ---------- player actions ----------

async function moveSelectedTo(tile) {
  const unit = unitById(state, state.selectedId);
  const entry = state.moveTiles.get(tileKey(tile.x, tile.y));
  if (!unit || !entry) return;
  state.busy = true;
  await animateMove(unit, entry.path);
  unit.moved = entry.path.length > 1;
  state.busy = false;
  enterActionMode(unit);
  if (unit.x === FORT.x && unit.y === FORT.y) {
    pushLog(state, `${unit.name} stands on the Tidefort — seize it!`);
  }
}

async function confirmPreview() {
  if (!state.preview || state.busy) return;
  const attacker = unitById(state, state.preview.attackerId);
  const target = unitById(state, state.preview.targetId);
  if (!attacker || !target) return;
  state.busy = true;
  state.preview = null;
  resolveAction(state, attacker, target, playCue);
  await sleep(520);
  state.busy = false;
  finishActivation(attacker);
}

function waitSelected() {
  const unit = unitById(state, state.selectedId);
  if (!unit || state.busy) return;
  pushLog(state, `${unit.name} holds position.`);
  finishActivation(unit);
}

function seizeFort() {
  const unit = unitById(state, state.selectedId);
  if (!unit || state.busy) return;
  pushLog(state, `${unit.name} seizes the Tidefort!`);
  finishActivation(unit); // checkBattleEnd sees an acted unit on the fort
}

function cancelStep() {
  if (state.busy) return;
  const unit = unitById(state, state.selectedId);
  if (state.mode === 'preview') {
    state.preview = null;
    state.mode = 'action';
  } else if (state.mode === 'action' && unit && !unit.moved) {
    selectUnit(unit); // step back to choosing a destination
  } else if (state.mode === 'move') {
    clearSelection();
  }
  // After a real move there is no undo — the unit must act or wait.
}

// ---------- enemy phase ----------

async function runEnemyPhase() {
  state.phase = 'enemy';
  state.busy = true;
  clearSelection();
  showBanner('ENEMY PHASE', 'The Ashen Company strikes back');
  playCue('enemyTurn');
  await sleep(950);

  for (const enemy of enemyActivationOrder(state)) {
    if (!enemy.alive || state.phase !== 'enemy') continue;
    if (living(state, 'player').length === 0) break;
    state.selectedId = enemy.id;
    const plan = planEnemyMove(state, enemy);
    await animateMove(enemy, plan.path);
    if (plan.target && plan.target.alive) {
      await sleep(220);
      resolveAction(state, enemy, plan.target, playCue);
      await sleep(560);
    } else {
      pushLog(state, `${enemy.name} advances.`);
      await sleep(200);
    }
    enemy.acted = true;
    if (checkBattleEnd(state)) break;
  }

  state.selectedId = null;
  state.busy = false;
  if (state.phase === 'enemy') {
    state.turn += 1;
    for (const unit of state.units) {
      unit.acted = false;
      unit.moved = false;
    }
    state.phase = 'player';
    showBanner('PLAYER PHASE', `Turn ${state.turn} — the squad answers`);
    playCue('turn');
    pushLog(state, `— Turn ${state.turn} —`);
  } else if (state.phase === 'defeat') {
    playCue('lose');
  }
}

function endTurn() {
  if (state.phase !== 'player' || state.busy) return;
  for (const unit of living(state, 'player')) unit.acted = true;
  runEnemyPhase();
}

// ---------- battle lifecycle ----------

function startBattle() {
  const wasMuted = isMuted();
  state = createBattle(seed);
  state.muted = wasMuted;
  state.phase = 'player';
  window.__thorntide = state;
  showBanner('PLAYER PHASE', 'Turn 1 — cross the channel, take the fort');
  playCue('turn');
}

// ---------- input ----------

function handleButton(id) {
  switch (id) {
    case 'mute':
      setMuted(!isMuted());
      state.muted = isMuted();
      break;
    case 'start':
    case 'restart':
      startBattle();
      break;
    case 'endTurn': endTurn(); break;
    case 'confirm': confirmPreview(); break;
    case 'cancel': cancelStep(); break;
    case 'wait': waitSelected(); break;
    case 'seize': seizeFort(); break;
    default: break;
  }
}

function handleTileClick(tile) {
  if (state.phase !== 'player' || state.busy) return;
  state.cursor = { ...tile };
  const clicked = unitAt(state, tile.x, tile.y);
  const selected = unitById(state, state.selectedId);

  if (state.mode === 'preview' && selected) {
    if (clicked && clicked.id === state.preview.targetId) {
      confirmPreview(); // clicking the previewed target again commits
    } else if (clicked && state.targetIds.includes(clicked.id)) {
      state.preview = { attackerId: selected.id, targetId: clicked.id, kind: 'attack' };
      playCue('select');
    } else {
      cancelStep();
    }
    return;
  }

  if (state.mode === 'action' && selected) {
    if (clicked && state.targetIds.includes(clicked.id)) {
      state.mode = 'preview';
      state.preview = { attackerId: selected.id, targetId: clicked.id, kind: 'attack' };
      playCue('select');
    }
    return;
  }

  if (state.mode === 'move' && selected) {
    if (clicked && clicked.side === 'player' && !clicked.acted
        && clicked.id !== selected.id) {
      selectUnit(clicked); // changed your mind before moving: fine
      return;
    }
    if (state.moveTiles.has(tileKey(tile.x, tile.y))) {
      moveSelectedTo(tile);
    }
    return;
  }

  // Plain selection mode.
  if (clicked && clicked.side === 'player' && !clicked.acted) {
    selectUnit(clicked);
  } else if (clicked && clicked.side === 'player' && clicked.acted) {
    pushLog(state, `${clicked.name} has already acted this turn.`);
  }
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (VIEW_W / rect.width),
    y: (event.clientY - rect.top) * (VIEW_H / rect.height),
  };
}

canvas.addEventListener('pointermove', (event) => {
  const p = canvasPoint(event);
  state.hover = pixelToTile(p.x, p.y);
  const hit = getButtons(state).find(
    (b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h,
  );
  hoverButtonId = hit?.id ?? null;
  canvas.style.cursor = hit || state.hover ? 'pointer' : 'default';
});

canvas.addEventListener('pointerdown', (event) => {
  const p = canvasPoint(event);
  const hit = getButtons(state).find(
    (b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h,
  );
  if (hit) {
    handleButton(hit.id);
    return;
  }
  const tile = pixelToTile(p.x, p.y);
  if (tile) handleTileClick(tile);
});

window.addEventListener('keydown', (event) => {
  const key = event.key;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) {
    event.preventDefault();
  }
  if (key === 'm' || key === 'M') {
    handleButton('mute');
    return;
  }
  if (state.phase === 'title' && (key === 'Enter' || key === ' ')) {
    startBattle();
    return;
  }
  if ((state.phase === 'victory' || state.phase === 'defeat') && key === 'Enter') {
    startBattle();
    return;
  }
  if (state.phase !== 'player') return;

  const moveCursor = (dx, dy) => {
    state.cursor.x = Math.max(0, Math.min(11, state.cursor.x + dx));
    state.cursor.y = Math.max(0, Math.min(8, state.cursor.y + dy));
    state.hover = { ...state.cursor };
  };
  switch (key) {
    case 'ArrowUp': moveCursor(0, -1); break;
    case 'ArrowDown': moveCursor(0, 1); break;
    case 'ArrowLeft': moveCursor(-1, 0); break;
    case 'ArrowRight': moveCursor(1, 0); break;
    case 'Enter':
      if (state.mode === 'preview') confirmPreview();
      else handleTileClick({ ...state.cursor });
      break;
    case 'Escape': cancelStep(); break;
    case ' ':
    case 'e':
    case 'E': endTurn(); break;
    default: break;
  }
});

// ---------- frame loop ----------

function frame(now) {
  drawScene(ctx, state, now, hoverButtonId);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
