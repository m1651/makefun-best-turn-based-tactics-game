// Rendering: one 1280x800 canvas, redrawn every animation frame from
// state. Board on the left, command panel on the right, roster strip along
// the bottom. Everything is drawn with paths and text — no image assets,
// so the game is a handful of static files with zero network requests.

import { BOARD_W, BOARD_H, CLASSES, FORT, MAP_ROWS, TERRAIN } from './data.js';
import { living, terrainAt, unitById } from './state.js';
import { movementRange, strikeTiles, validTargets } from './pathfinding.js';
import { isHeal, previewAttack } from './combat.js';

export const VIEW_W = 1280;
export const VIEW_H = 800;
export const BOARD_X = 24;
export const BOARD_Y = 96;
export const TILE = 72;
export const PANEL_X = 912;
export const PANEL_W = 344;

export const tileCentre = (x, y) => ({
  px: BOARD_X + x * TILE + TILE / 2,
  py: BOARD_Y + y * TILE + TILE / 2,
});

export function pixelToTile(px, py) {
  const x = Math.floor((px - BOARD_X) / TILE);
  const y = Math.floor((py - BOARD_Y) / TILE);
  if (x < 0 || y < 0 || x >= BOARD_W || y >= BOARD_H) return null;
  return { x, y };
}

/**
 * Clickable rectangles for the current state. render.js draws exactly
 * these and main.js hit-tests exactly these, so they can never drift apart.
 */
export function getButtons(state) {
  const buttons = [
    { id: 'mute', x: 1148, y: 18, w: 108, h: 44, label: state.muted ? 'Sound: off' : 'Sound: on' },
  ];
  if (state.phase === 'player') {
    buttons.push({ id: 'endTurn', x: 956, y: 18, w: 180, h: 44, label: 'End Turn (Space)', primary: true });
  }
  if (state.phase === 'title') {
    buttons.push({ id: 'start', x: 440, y: 618, w: 400, h: 58, label: 'Begin the landing', primary: true });
  }
  if (state.phase === 'victory' || state.phase === 'defeat') {
    buttons.push({ id: 'restart', x: 440, y: 560, w: 400, h: 58, label: 'Play again', primary: true });
  }
  if (state.phase === 'player' && state.preview) {
    const attacker = unitById(state, state.preview.attackerId);
    const target = unitById(state, state.preview.targetId);
    const healing = attacker && target && isHeal(attacker, target);
    buttons.push({
      id: 'confirm', x: 932, y: 452, w: 152, h: 48,
      label: healing ? 'Confirm heal' : 'Confirm attack', primary: true,
    });
    buttons.push({ id: 'cancel', x: 1096, y: 452, w: 140, h: 48, label: 'Back  (Esc)' });
  } else if (state.phase === 'player' && state.selectedId) {
    const unit = unitById(state, state.selectedId);
    if (unit && unit.x === FORT.x && unit.y === FORT.y && state.mode === 'action') {
      buttons.push({ id: 'seize', x: 932, y: 398, w: 304, h: 48, label: '⚑  Seize the Tidefort — win now', primary: true });
    }
    buttons.push({ id: 'wait', x: 932, y: 452, w: 152, h: 48, label: 'Wait here' });
    buttons.push({ id: 'cancel', x: 1096, y: 452, w: 140, h: 48, label: 'Back  (Esc)' });
  }
  return buttons;
}

// ---------- small drawing helpers ----------

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, fill = 'rgba(16,34,40,0.92)') {
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(214,178,106,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function text(ctx, str, x, y, {
  size = 16, colour = '#f2ead8', weight = '400', align = 'left',
  font = '"Segoe UI", Arial, sans-serif', alpha = 1,
} = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
  ctx.restore();
}

function wrapText(ctx, str, x, y, maxWidth, lineHeight, opts = {}) {
  const words = str.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    ctx.font = `${opts.weight ?? '400'} ${opts.size ?? 15}px "Segoe UI", Arial, sans-serif`;
    if (ctx.measureText(trial).width > maxWidth && line) {
      text(ctx, line, x, cy, opts);
      line = word;
      cy += lineHeight;
    } else {
      line = trial;
    }
  }
  if (line) text(ctx, line, x, cy, opts);
  return cy + lineHeight;
}

/** Deterministic 0..1 hash so terrain speckles never shimmer between frames. */
function hash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function hpBar(ctx, x, y, w, unit, h = 8) {
  const frac = Math.max(0, unit.hp / unit.maxHp);
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(10,18,20,0.85)';
  ctx.fill();
  if (frac > 0) {
    roundRect(ctx, x + 1, y + 1, Math.max(h - 2, (w - 2) * frac), h - 2, (h - 2) / 2);
    ctx.fillStyle = frac > 0.5 ? '#5ee06e' : frac > 0.25 ? '#ffc94e' : '#ff5a4e';
    ctx.fill();
  }
}

// ---------- board ----------

function drawTerrainTile(ctx, x, y) {
  const ch = MAP_ROWS[y][x];
  const t = TERRAIN[ch];
  const px = BOARD_X + x * TILE;
  const py = BOARD_Y + y * TILE;
  ctx.fillStyle = (x + y) % 2 === 0 ? t.fill : t.edge;
  ctx.fillRect(px, py, TILE, TILE);

  // Speckle texture, seeded per tile.
  ctx.fillStyle = t.speck;
  for (let i = 0; i < 5; i++) {
    const sx = px + 8 + hash(x, y, i) * (TILE - 16);
    const sy = py + 8 + hash(y, x, i + 9) * (TILE - 16);
    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (ch === 'F') {
    // Three thorn pines per forest tile.
    for (const [ox, oy, s] of [[20, 44, 1], [38, 30, 1.25], [54, 48, 0.9]]) {
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(px + ox - 2, py + oy, 4, 8);
      ctx.fillStyle = '#1e4d2a';
      ctx.beginPath();
      ctx.moveTo(px + ox, py + oy - 26 * s);
      ctx.lineTo(px + ox - 13 * s, py + oy + 2);
      ctx.lineTo(px + ox + 13 * s, py + oy + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2c6b3a';
      ctx.beginPath();
      ctx.moveTo(px + ox, py + oy - 26 * s);
      ctx.lineTo(px + ox - 8 * s, py + oy - 8 * s);
      ctx.lineTo(px + ox + 8 * s, py + oy - 8 * s);
      ctx.closePath();
      ctx.fill();
    }
  } else if (ch === 'H') {
    ctx.fillStyle = '#8d7752';
    ctx.beginPath();
    ctx.moveTo(px + 10, py + 56);
    ctx.lineTo(px + 34, py + 18);
    ctx.lineTo(px + 58, py + 56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e8e2d2';
    ctx.beginPath();
    ctx.moveTo(px + 27, py + 29);
    ctx.lineTo(px + 34, py + 18);
    ctx.lineTo(px + 41, py + 29);
    ctx.lineTo(px + 34, py + 34);
    ctx.closePath();
    ctx.fill();
  } else if (ch === '~') {
    ctx.strokeStyle = 'rgba(190,230,245,0.75)';
    ctx.lineWidth = 2.5;
    for (let r = 0; r < 3; r++) {
      const wy = py + 18 + r * 18 + hash(x, y, r) * 5;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const wx = px + 8 + i * 14;
        const yy = wy + (i % 2 === 0 ? -3 : 3);
        if (i === 0) ctx.moveTo(wx, yy); else ctx.lineTo(wx, yy);
      }
      ctx.stroke();
    }
  } else if (ch === '=') {
    ctx.fillStyle = '#b7a078';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 4, py + 8 + i * 16, TILE - 8, 9);
    ctx.strokeStyle = '#8a7350';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8);
  } else if (ch === 'T') {
    // The Tidefort: stone keep, battlements, thorn banner.
    ctx.fillStyle = '#7d7260';
    ctx.fillRect(px + 12, py + 26, 48, 38);
    ctx.fillStyle = '#968a72';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 12 + i * 13, py + 18, 9, 12);
    ctx.fillStyle = '#4c4436';
    ctx.fillRect(px + 30, py + 42, 12, 22);
    ctx.strokeStyle = '#3a3428';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px + 36, py + 18);
    ctx.lineTo(px + 36, py + 2);
    ctx.stroke();
    ctx.fillStyle = '#c33b2e';
    ctx.beginPath();
    ctx.moveTo(px + 36, py + 2);
    ctx.lineTo(px + 54, py + 7);
    ctx.lineTo(px + 36, py + 13);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(20,40,36,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

function drawOverlays(ctx, state, now) {
  const selected = unitById(state, state.selectedId);
  if (!selected || !selected.alive) return;

  const showMove = state.mode === 'move' || state.shot === 'cover';
  const showStrike = state.mode === 'action' || state.mode === 'preview';
  const pulse = 0.16 + 0.07 * Math.sin(now / 260);

  if (showMove) {
    const range = state.moveTiles.size ? state.moveTiles : movementRange(state, selected);
    for (const tile of range.values()) {
      if (tile.x === selected.x && tile.y === selected.y) continue;
      const px = BOARD_X + tile.x * TILE;
      const py = BOARD_Y + tile.y * TILE;
      ctx.fillStyle = `rgba(64,156,255,${pulse + 0.14})`;
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(140,200,255,0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6);
    }
  }

  if (showStrike) {
    const healer = Boolean(CLASSES[selected.classKey].heal);
    for (const tile of strikeTiles(selected)) {
      const px = BOARD_X + tile.x * TILE;
      const py = BOARD_Y + tile.y * TILE;
      ctx.fillStyle = healer
        ? `rgba(94,224,110,${pulse})`
        : `rgba(255,72,56,${pulse + 0.05})`;
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      // Corner ticks read as "in range" even under a unit token.
      ctx.strokeStyle = healer ? 'rgba(140,255,160,0.95)' : 'rgba(255,120,100,0.95)';
      ctx.lineWidth = 3;
      const c = 13;
      for (const [cx, cy, dx, dy] of [
        [px + 4, py + 4, 1, 1], [px + TILE - 4, py + 4, -1, 1],
        [px + 4, py + TILE - 4, 1, -1], [px + TILE - 4, py + TILE - 4, -1, -1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * c, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + dy * c);
        ctx.stroke();
      }
    }
    // Rings on units that can actually be chosen.
    for (const target of validTargets(state, selected)) {
      const { px, py } = tileCentre(target.x, target.y);
      ctx.strokeStyle = isHeal(selected, target) ? '#5ee06e' : '#ff4638';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px, py - 2, 30 + 2.5 * Math.sin(now / 200), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ---------- units ----------

const SIDE_COLOURS = {
  player: { body: '#17617d', trim: '#ffd34e', dark: '#0d3d50' },
  enemy: { body: '#8e2f26', trim: '#2b2b33', dark: '#5c1d17' },
};

function tokenPath(ctx, shape, cx, cy, r) {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (shape === 'shield') {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.85, cy - r * 0.55);
    ctx.lineTo(cx + r * 0.85, cy + r * 0.25);
    ctx.quadraticCurveTo(cx + r * 0.8, cy + r * 0.8, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * 0.8, cy + r * 0.8, cx - r * 0.85, cy + r * 0.25);
    ctx.lineTo(cx - r * 0.85, cy - r * 0.55);
    ctx.closePath();
  } else if (shape === 'triangle') {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy + r * 0.8);
    ctx.lineTo(cx - r, cy + r * 0.8);
    ctx.closePath();
  } else if (shape === 'diamond') {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.8, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.8, cy);
    ctx.closePath();
  } else { // chevron — the fast classes lean forward
    ctx.moveTo(cx - r * 0.7, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx - r * 0.7, cy + r);
    ctx.lineTo(cx - r * 0.15, cy);
    ctx.closePath();
  }
}

function drawUnit(ctx, state, unit, now) {
  const cls = CLASSES[unit.classKey];
  const colours = SIDE_COLOURS[unit.side];
  const cx = BOARD_X + unit.px * TILE + TILE / 2;
  const cy = BOARD_Y + unit.py * TILE + TILE / 2 - 3;
  const spent = unit.acted && state.phase !== 'title';
  const isSelected = unit.id === state.selectedId;

  // Ground shadow.
  ctx.fillStyle = 'rgba(8,20,18,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 27, 24, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSelected) {
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 33 + 2 * Math.sin(now / 180), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.save();
  if (spent) ctx.globalAlpha = 0.45;
  tokenPath(ctx, cls.shape, cx, cy, 26);
  ctx.fillStyle = unit.flash > 0 ? '#ffffff' : colours.body;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = colours.trim;
  ctx.stroke();
  tokenPath(ctx, cls.shape, cx, cy, 19);
  ctx.fillStyle = unit.flash > 0 ? '#ffd9d4' : colours.dark;
  ctx.fill();

  text(ctx, cls.glyph, cx, cy + 1, {
    size: cls.glyph === '✚' ? 22 : 24, weight: '800',
    colour: '#ffffff', align: 'center',
  });
  ctx.restore();

  if (spent) {
    text(ctx, '✓', cx + 22, cy - 24, {
      size: 18, weight: '800', colour: '#d8e6da', align: 'center',
    });
  }

  // Name plate under the token, HP bar above it. Offsets are tuned so a
  // unit directly below never paints its HP bar over this name plate.
  const plateW = Math.max(52, unit.name.length * 7.4 + 12);
  roundRect(ctx, cx - plateW / 2, cy + 23, plateW, 14, 7);
  ctx.fillStyle = 'rgba(10,24,28,0.82)';
  ctx.fill();
  text(ctx, unit.name, cx, cy + 30, {
    size: 11.5, weight: '700', colour: '#f2ead8', align: 'center',
  });
  hpBar(ctx, cx - 27, cy - 34, 54, unit, 8);
  text(ctx, `${unit.hp}`, cx + 33, cy - 30, {
    size: 13, weight: '800', colour: '#ffffff', align: 'left',
  });
}

// ---------- header, panel, footer ----------

function drawButton(ctx, button, hoverId) {
  const hovered = button.id === hoverId;
  roundRect(ctx, button.x, button.y, button.w, button.h, 11);
  ctx.fillStyle = button.primary
    ? (hovered ? '#e0a83e' : '#c98f2b')
    : (hovered ? '#2a4a52' : '#1d383f');
  ctx.fill();
  ctx.strokeStyle = button.primary ? '#ffe2a0' : 'rgba(214,178,106,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, button.label, button.x + button.w / 2, button.y + button.h / 2 + 1, {
    size: button.h >= 54 ? 22 : 17,
    weight: '800',
    colour: button.primary ? '#2a1c05' : '#f2ead8',
    align: 'center',
  });
}

function phaseLabel(state) {
  switch (state.phase) {
    case 'player': return ['PLAYER PHASE', '#7fd4ff'];
    case 'enemy': return ['ENEMY PHASE', '#ff8a7a'];
    case 'victory': return ['VICTORY', '#ffd34e'];
    case 'defeat': return ['DEFEAT', '#ff8a7a'];
    default: return ['THORNTIDE TACTICS', '#ffd34e'];
  }
}

function drawHeader(ctx, state) {
  text(ctx, '⚔ THORNTIDE TACTICS', 26, 40, {
    size: 30, weight: '800', colour: '#f6ecd2',
    font: 'Georgia, "Times New Roman", serif',
  });
  const [label, colour] = phaseLabel(state);
  roundRect(ctx, 448, 16, 300, 48, 24);
  ctx.fillStyle = 'rgba(10,26,32,0.9)';
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  text(ctx, label, 598, 41, { size: 22, weight: '800', colour, align: 'center' });
  text(ctx, `Turn ${state.turn}`, 850, 41, {
    size: 22, weight: '800', colour: '#f2ead8', align: 'center',
  });
  const left = living(state, 'player').length;
  const foes = living(state, 'enemy').length;
  text(ctx, `Squad ${left}  ·  Ashen ${foes}`, 598, 78, {
    size: 14, weight: '700', colour: '#b9cdc9', align: 'center',
  });
}

function drawSelectedCard(ctx, state) {
  const x = PANEL_X + 20;
  const unit = unitById(state, state.selectedId)
    ?? (state.hover ? state.units.find(
      (u) => u.alive && u.x === state.hover.x && u.y === state.hover.y,
    ) : null);
  text(ctx, unit ? (unit.side === 'player' ? 'YOUR UNIT' : 'ASHEN COMPANY') : 'COMMAND', x, 122, {
    size: 13, weight: '800', colour: '#d6b26a',
  });
  if (!unit) {
    wrapText(ctx,
      'Click a blue squad member to move and strike. Seize the Tidefort (⚑, east) or rout all seven Ashen to win.',
      x, 148, PANEL_W - 40, 21, { size: 16, colour: '#e8dfc8' });
    return;
  }
  const cls = CLASSES[unit.classKey];
  const colours = SIDE_COLOURS[unit.side];
  tokenPath(ctx, cls.shape, x + 24, 162, 22);
  ctx.fillStyle = colours.body;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = colours.trim;
  ctx.stroke();
  text(ctx, cls.glyph, x + 24, 163, {
    size: 20, weight: '800', colour: '#fff', align: 'center',
  });
  text(ctx, unit.name, x + 58, 152, { size: 24, weight: '800', colour: '#ffffff' });
  text(ctx, cls.title + (unit.acted ? '  ·  acted ✓' : ''), x + 58, 178, {
    size: 15, weight: '700', colour: '#b9cdc9',
  });
  hpBar(ctx, x, 198, 210, unit, 13);
  text(ctx, `${unit.hp} / ${unit.maxHp} HP`, x + 222, 205, {
    size: 16, weight: '800', colour: '#ffffff',
  });
  const ground = terrainAt(unit.x, unit.y);
  const range = cls.range[0] === cls.range[1]
    ? `${cls.range[0]}` : `${cls.range[0]}–${cls.range[1]}`;
  const stats = cls.heal
    ? `Move ${cls.move}   Heal ${cls.heal} (range ${range})   Hit ${cls.hit}%`
    : `Move ${cls.move}   Dmg ${cls.damage}   Range ${range}   Hit ${cls.hit}%`;
  text(ctx, stats, x, 232, { size: 15.5, weight: '700', colour: '#e8dfc8' });
  wrapText(ctx, `${cls.blurb} Standing on ${ground.name.toLowerCase()}.`,
    x, 256, PANEL_W - 40, 19, { size: 14.5, colour: '#b9cdc9' });
}

function drawPreviewCard(ctx, state) {
  const x = PANEL_X + 20;
  const attacker = unitById(state, state.preview.attackerId);
  const target = unitById(state, state.preview.targetId);
  if (!attacker || !target) return;
  const f = previewAttack(state, attacker, target);
  roundRect(ctx, x - 6, 292, PANEL_W - 28, 148, 12);
  ctx.fillStyle = f.kind === 'heal' ? 'rgba(24,64,36,0.9)' : 'rgba(74,30,26,0.92)';
  ctx.fill();
  ctx.strokeStyle = f.kind === 'heal' ? '#5ee06e' : '#ff8a7a';
  ctx.lineWidth = 2;
  ctx.stroke();

  text(ctx, f.kind === 'heal' ? 'HEAL PREVIEW' : 'DAMAGE PREVIEW', x + 6, 314, {
    size: 13, weight: '800', colour: '#ffd34e',
  });
  text(ctx, `${attacker.name}  →  ${target.name}`, x + 6, 340, {
    size: 20, weight: '800', colour: '#ffffff',
  });

  if (f.kind === 'heal') {
    text(ctx, `Restores ${f.amount} HP`, x + 6, 372, {
      size: 24, weight: '800', colour: '#5ee06e',
    });
    text(ctx, `${target.name}: ${target.hp} → ${target.hp + f.amount} HP · always lands`,
      x + 6, 402, { size: 15, colour: '#e8dfc8' });
    return;
  }

  text(ctx, `${f.damage} dmg`, x + 6, 374, {
    size: 30, weight: '800', colour: '#ffd34e',
  });
  text(ctx, `${f.hit}% hit`, x + 140, 374, {
    size: 24, weight: '800', colour: '#ffffff',
  });
  if (f.lethal) {
    text(ctx, 'LETHAL!', x + 252, 374, {
      size: 20, weight: '800', colour: '#ff5a4e',
    });
  }
  const lines = [];
  lines.push(`${target.name}: ${target.hp} → ${Math.max(0, target.hp - f.damage)} HP on ${f.targetTerrain.toLowerCase()}`);
  if (f.splash.length) {
    lines.push(`Splash: ${f.splash.map((s) => `${s.unit.name} −${s.damage}`).join(', ')}`);
  }
  lines.push(f.counter
    ? `Counter: ${f.counter.damage} dmg at ${f.counter.hit}%`
    : 'No counterattack possible');
  // Two compact lines max so the card never collides with the buttons.
  text(ctx, lines[0], x + 6, 402, { size: 14.5, colour: '#e8dfc8' });
  text(ctx, lines.slice(1).join('  ·  '), x + 6, 424, { size: 14.5, weight: '700', colour: '#ffb3a7' });
}

function drawActionHint(ctx, state) {
  const x = PANEL_X + 20;
  if (state.phase === 'enemy') {
    wrapText(ctx, 'The Ashen Company is moving. Watch who they gang up on — cover and counters are your friends.',
      x, 316, PANEL_W - 40, 21, { size: 16, colour: '#e8dfc8' });
    return;
  }
  if (state.phase !== 'player') return;
  const unit = unitById(state, state.selectedId);
  let hint;
  if (!unit) {
    const ready = living(state, 'player').filter((u) => !u.acted).length;
    hint = ready
      ? `${ready} squad member${ready === 1 ? '' : 's'} still to act. Click one, or press End Turn.`
      : 'Everyone has acted. Press End Turn (Space).';
  } else if (state.mode === 'move') {
    hint = `Blue tiles are ${unit.name}'s reach. Click one to move — thornwood and rocks cost 2.`;
  } else if (state.mode === 'action') {
    const targets = validTargets(state, unit);
    hint = targets.length
      ? `Red rings are targets. Click one to preview damage before you commit.`
      : `No target in reach. Wait here, or seize the fort if you stand on it.`;
  } else {
    hint = 'Confirm, or go back and pick a different target.';
  }
  wrapText(ctx, hint, x, 316, PANEL_W - 40, 21, { size: 16, colour: '#e8dfc8' });
}

function drawLegend(ctx) {
  const x = PANEL_X + 20;
  text(ctx, 'TERRAIN', x, 528, { size: 13, weight: '800', colour: '#d6b26a' });
  const rows = [
    ['F', 'Thornwood — cost 2, +2 def, −15% to be hit'],
    ['H', 'High rocks — cost 2, +1 def, +1 range'],
    ['~', 'Tidewater — impassable'],
    ['=', 'Causeway — fast, exposed'],
    ['T', 'Tidefort — +3 def, seize to win'],
  ];
  rows.forEach(([ch, label], i) => {
    const y = 552 + i * 24;
    ctx.fillStyle = TERRAIN[ch].fill;
    roundRect(ctx, x, y - 9, 26, 18, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    text(ctx, label, x + 36, y, { size: 14, colour: '#e8dfc8' });
  });
}

function drawLog(ctx, state) {
  const x = PANEL_X + 20;
  text(ctx, 'BATTLE LOG', x, 684, { size: 13, weight: '800', colour: '#d6b26a' });
  const lines = state.log.slice(-2);
  let y = 706;
  for (const line of lines) {
    y = wrapText(ctx, `• ${line}`, x, y, PANEL_W - 40, 17, {
      size: 13.5, colour: '#b9cdc9',
    });
    if (y > 742) break;
  }
}

function drawRoster(ctx, state) {
  // Initiative strip: every living unit, acted ones dimmed with a tick.
  let x = 26;
  const y = 772;
  text(ctx, 'ROSTER', x, y, { size: 12, weight: '800', colour: '#d6b26a' });
  x += 62;
  for (const unit of state.units) {
    const cls = CLASSES[unit.classKey];
    const colours = SIDE_COLOURS[unit.side];
    const w = 84;
    ctx.save();
    if (!unit.alive || unit.acted) ctx.globalAlpha = 0.38;
    roundRect(ctx, x, y - 17, w, 34, 9);
    ctx.fillStyle = colours.dark;
    ctx.fill();
    ctx.strokeStyle = unit.id === state.selectedId ? '#ffe27a' : colours.trim;
    ctx.lineWidth = unit.id === state.selectedId ? 3 : 1.5;
    ctx.stroke();
    text(ctx, cls.glyph, x + 15, y + 1, {
      size: 16, weight: '800', colour: '#fff', align: 'center',
    });
    // Chips are narrow: abbreviate long names rather than spill over.
    const shortName = unit.name.length > 7
      ? `${unit.name[0]}. ${unit.name.split(' ').at(-1)}`
      : unit.name;
    text(ctx, unit.alive ? shortName : `${shortName} ✕`, x + 28, y - 6, {
      size: 11.5, weight: '700', colour: '#f2ead8',
    });
    if (unit.alive) hpBar(ctx, x + 28, y + 4, 48, unit, 6);
    ctx.restore();
    x += w + 7;
    if (x > 1180) break;
  }
}

function drawFloaters(ctx, state, now) {
  // Screenshot scenes freeze floaters mid-rise so they render identically
  // no matter when the capture happens.
  if (!state.shot) {
    state.floaters = state.floaters.filter((f) => now - f.born < 1500);
  }
  for (const f of state.floaters) {
    const age = state.shot ? 0.25 : (now - f.born) / 1500;
    const { px, py } = tileCentre(f.x, f.y);
    text(ctx, f.text, px, py - 44 - age * 34, {
      size: f.text === 'KO!' ? 30 : 26,
      weight: '800', colour: f.colour, align: 'center',
      alpha: 1 - age * age,
    });
  }
}

function drawBanner(ctx, state, now) {
  if (!state.banner || now > state.banner.until) return;
  const remain = state.banner.until - now;
  const alpha = state.banner.until === Infinity ? 1 : Math.min(1, remain / 350);
  ctx.save();
  ctx.globalAlpha = alpha;
  // Centred on the board (not the whole window) so the banner never
  // covers the command panel.
  roundRect(ctx, 176, 330, 560, 108, 20);
  ctx.fillStyle = 'rgba(10,26,32,0.88)';
  ctx.fill();
  ctx.strokeStyle = '#d6b26a';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, state.banner.text, 456, 372, {
    size: 46, weight: '800', colour: '#f6ecd2', align: 'center',
    font: 'Georgia, "Times New Roman", serif',
  });
  text(ctx, state.banner.sub, 456, 410, {
    size: 18, weight: '700', colour: '#b9cdc9', align: 'center',
  });
  ctx.restore();
}

// ---------- overlays ----------

function drawTitle(ctx) {
  ctx.fillStyle = 'rgba(6,18,24,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, 240, 86, 800, 628, 'rgba(13,32,40,0.97)');
  text(ctx, 'THORNTIDE TACTICS', 640, 152, {
    size: 54, weight: '800', colour: '#f6ecd2', align: 'center',
    font: 'Georgia, "Times New Roman", serif',
  });
  text(ctx, 'Five souls, one causeway, and a fort the tide wants back.', 640, 196, {
    size: 19, colour: '#b9cdc9', align: 'center',
  });
  const colL = 292;
  const colR = 672;
  text(ctx, 'HOW TO PLAY', colL, 244, { size: 15, weight: '800', colour: '#d6b26a' });
  const how = [
    '1. Click a squad member — blue tiles show where they can walk.',
    '2. Click a tile to move, then click a red-ringed enemy.',
    '3. Read the damage preview: damage, hit %, counterattack.',
    '4. Confirm, or back out. Everyone acts once per turn.',
    'Win by seizing the Tidefort ⚑ or routing all 7 Ashen.',
    'Lose if the whole squad falls. Thornwood is cover: use it.',
  ];
  how.forEach((line, i) => {
    wrapText(ctx, line, colL, 272 + i * 40, 340, 20, { size: 16, colour: '#e8dfc8' });
  });
  text(ctx, 'YOUR SQUAD', colR, 244, { size: 15, weight: '800', colour: '#d6b26a' });
  const squad = [
    ['K', 'Bram, knight — armoured anchor'],
    ['A', 'Wren, archer — range 2–3, no close counter'],
    ['M', 'Solace, storm mage — splashing blasts'],
    ['✚', 'Maren, tide healer — mends 10 HP'],
    ['R', 'Tamsin, thorn rider — move 7, fort rusher'],
  ];
  squad.forEach(([glyph, line], i) => {
    text(ctx, glyph, colR + 12, 274 + i * 40, {
      size: 19, weight: '800', colour: '#7fd4ff', align: 'center',
    });
    wrapText(ctx, line, colR + 34, 274 + i * 40, 320, 20, { size: 16, colour: '#e8dfc8' });
  });
  text(ctx, 'Mouse or keyboard: arrows move cursor · Enter select/confirm · Esc back · Space end turn · M mute',
    640, 566, { size: 15.5, weight: '700', colour: '#b9cdc9', align: 'center' });
}

function drawEndScreen(ctx, state) {
  const won = state.phase === 'victory';
  ctx.fillStyle = 'rgba(6,18,24,0.66)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, 340, 150, 600, 470, 'rgba(13,32,40,0.97)');
  text(ctx, won ? '⚑ VICTORY' : 'THE TIDE PREVAILS', 640, 222, {
    size: 52, weight: '800', colour: won ? '#ffd34e' : '#ff8a7a', align: 'center',
    font: 'Georgia, "Times New Roman", serif',
  });
  text(ctx, won
    ? 'The thorn banner flies over the Tidefort once more.'
    : 'The squad falls, but the causeway remembers them.', 640, 268, {
    size: 18, colour: '#b9cdc9', align: 'center',
  });
  const survivors = living(state, 'player').length;
  const rows = [
    ['Turns taken', `${state.turn}`],
    ['Squad standing', `${survivors} of 5`],
    ['Enemies felled', `${state.stats.kos}`],
    ['Damage dealt', `${state.stats.dealt}`],
    ['Damage taken', `${state.stats.taken}`],
    ['Healing done', `${state.stats.healed}`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 322 + i * 34;
    text(ctx, label, 470, y, { size: 18, colour: '#e8dfc8' });
    text(ctx, value, 810, y, {
      size: 18, weight: '800', colour: '#ffffff', align: 'right',
    });
  });
}

// ---------- scene ----------

export function drawScene(ctx, state, now, hoverButtonId = null) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, '#12303c');
  grad.addColorStop(1, '#0a1f28');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  drawHeader(ctx, state);

  // Board frame + tiles.
  roundRect(ctx, BOARD_X - 6, BOARD_Y - 6, BOARD_W * TILE + 12, BOARD_H * TILE + 12, 12);
  ctx.fillStyle = '#0d2a33';
  ctx.fill();
  ctx.strokeStyle = 'rgba(214,178,106,0.7)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  for (let y = 0; y < BOARD_H; y++) {
    for (let x = 0; x < BOARD_W; x++) drawTerrainTile(ctx, x, y);
  }

  drawOverlays(ctx, state, now);

  // Keyboard cursor + mouse hover.
  if (state.phase === 'player') {
    const c = state.cursor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(BOARD_X + c.x * TILE + 4, BOARD_Y + c.y * TILE + 4, TILE - 8, TILE - 8);
    ctx.setLineDash([]);
  }
  if (state.hover && state.phase === 'player') {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      BOARD_X + state.hover.x * TILE + 2, BOARD_Y + state.hover.y * TILE + 2,
      TILE - 4, TILE - 4,
    );
  }

  // Units, back row first so name plates overlap sensibly.
  const ordered = [...state.units].filter((u) => u.alive).sort((a, b) => a.py - b.py);
  for (const unit of ordered) {
    if (unit.flash > 0) unit.flash -= 1;
    drawUnit(ctx, state, unit, now);
  }

  // Side panel.
  panel(ctx, PANEL_X, BOARD_Y, PANEL_W, BOARD_H * TILE);
  drawSelectedCard(ctx, state);
  if (state.preview && state.phase === 'player') drawPreviewCard(ctx, state);
  else drawActionHint(ctx, state);
  drawLegend(ctx);
  drawLog(ctx, state);

  drawRoster(ctx, state);
  drawBanner(ctx, state, now);
  // Floaters last: damage numbers must read even over the phase banner.
  drawFloaters(ctx, state, now);

  if (state.phase === 'title') drawTitle(ctx);
  if (state.phase === 'victory' || state.phase === 'defeat') drawEndScreen(ctx, state);

  for (const button of getButtons(state)) drawButton(ctx, button, hoverButtonId);
}
