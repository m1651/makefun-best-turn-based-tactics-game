// Thorntide Tactics — make.fun entry point.
//
// The competition harness runs this file with Node. Our whole job here is
// packaging: copy the static game and its screenshots into the output
// directory, then ask the vendored helper to describe that output as a
// dossier.json the judges can read. No game logic lives in this file; the
// playable tactics battle is plain static files under game/.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// Everything we ship sits beside this file, wherever the harness unpacks us.
const entryDir = dirname(fileURLToPath(import.meta.url));

// The harness tells us where finished output belongs. When a human runs this
// by hand without that variable, fall back to the conventional /output.
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// Size caps for this competition, handed to the dossier builder so it can
// report (and enforce) exactly what the entry is allowed to contain.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copy one shipped folder into the output tree, replacing any stale copy. */
function shipFolder(name: string): void {
  const from = join(entryDir, name);
  if (!existsSync(from)) {
    throw new Error(`expected shipped folder is missing: ${name}`);
  }
  cpSync(from, join(outputDir, name), { recursive: true, force: true });
}

function main(): void {
  mkdirSync(outputDir, { recursive: true });

  // Order matters only for tidiness: the game first, then its screenshots,
  // then the dossier that describes both.
  shipFolder('game');
  shipFolder('screenshots');

  // buildDossier returns the dossier as canonical JSON bytes; writing it
  // beside the copied folders is our job.
  const dossierBytes = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);
  console.log(
    `Thorntide Tactics packaged to ${outputDir} (dossier ${dossierBytes.length} bytes)`,
  );
}

main();
