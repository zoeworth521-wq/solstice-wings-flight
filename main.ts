// Solstice Wings — make.fun entry packaging entrypoint (Node 22, standard library only).
// Copies the offline static game/ directory and screenshots/ into MAKEFUN_OUTPUT_DIR (or /output),
// then generates a deterministic canonical dossier.json via the unmodified vendor/makefun-game.ts.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const GATE_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function packageFlightEntry(srcRoot: string, destRoot: string): void {
  mkdirSync(destRoot, { recursive: true });
  cpSync(join(srcRoot, 'game'), join(destRoot, 'game'), { recursive: true });

  const destShots = join(destRoot, 'screenshots');
  mkdirSync(destShots, { recursive: true });
  const srcShots = join(srcRoot, 'screenshots');
  if (existsSync(srcShots)) {
    cpSync(srcShots, destShots, { recursive: true });
  }

  const dossierBytes = buildDossier(destRoot, GATE_CAPS);
  writeFileSync(join(destRoot, 'dossier.json'), dossierBytes);
}

try {
  packageFlightEntry(repoRoot, outputDir);
} catch (error) {
  if (error instanceof DossierError) {
    console.error(`Solstice Wings dossier rejected (${error.limit ?? 'rule'}): ${error.message}`);
    process.exitCode = 1;
  } else {
    throw error;
  }
}
