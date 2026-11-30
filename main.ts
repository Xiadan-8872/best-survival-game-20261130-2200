// Cinderwild — make.fun entry program (Node 22, standard library only).
//
// Copies the static game (game/) and the screenshots (screenshots/) into
// the output directory and writes /output/dossier.json with the vendored
// make.fun library, so the judge can read the game, its cover shots and an
// outline of its source. Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The grader runs this as `node /bot/main.ts` with /output a mount point:
// /output starts empty and must never be removed, renamed or chmodded —
// only the entries inside it are cleared.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Clear only the contents of the output directory, never the directory
// itself (in the grader it is a mount point; removing it fails EBUSY).
mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) {
  rmSync(join(out, name), { recursive: true, force: true });
}

cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: source text shown to the judge, at most 4 shots
// of at most 256 KiB each, at most 993 game files / 48 MiB in all.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  for (const line of findRefusals(out, caps)) console.error('  ' + line);
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}

/** Every refusal buildDossier would make of `dir` under `caps`, one line each. */
function findRefusals(dir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const gameDir = join(dir, 'game');
  const index = join(gameDir, 'index.html');
  if (!existsSync(index)) {
    found.push('dossier: game/index.html is missing (the page a browser opens)');
  } else if (lstatSync(index).size > 1024 * 1024) {
    found.push(`dossier cap: game/index.html is ${lstatSync(index).size} bytes (max 1048576)`);
  }
  let files = 0, bytes = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { files++; bytes += lstatSync(p).size; }
      else found.push(`dossier: game/${p.slice(gameDir.length + 1)} is not a plain file`);
    }
  };
  if (existsSync(gameDir)) walk(gameDir);
  if (files > 993) found.push(`dossier cap: game/ has ${files} files (max 993)`);
  if (bytes > 50331648) found.push(`dossier cap: game/ files come to ${bytes} bytes (max 50331648)`);
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) {
    found.push('dossier: screenshots/ is missing (it holds 3 or 4 renders of the game)');
  } else {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image');
    if (shots.length > 4) found.push(`dossier cap: screenshots/ has ${shots.length} files (max 4)`);
    for (const name of shots) {
      const p = join(shotsDir, name);
      const size = lstatSync(p).size;
      if (size > 262144) found.push(`dossier cap: screenshots/${name} is ${size} bytes (max 262144)`);
      const head = readFileSync(p).subarray(0, 8);
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
    }
  }
  return found;
}
