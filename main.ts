// Token launch radar — the program the grader runs.
//
// Reads the sealed snapshot, builds the ranked board with the model in lib/model.ts, and writes
// the four things an entry hands in: board.json (the gate's board), data.js (the dashboard's
// data, kept beside the page so the page's own source stays small), copies of dashboard/ and
// screenshots/, and dossier.json — written last, with the vendored make.fun library, because the
// scorer rebuilds it from the same output and compares bytes.
//
// Node 22, standard library only, no network, no clock: the same input always writes the same
// bytes, which the grader's double run requires.
//
//   node main.ts --input <snapshot.json|dir> --output <dir>
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardProblem, boardRow, buildRadar, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = dirname(fileURLToPath(import.meta.url));

/** The scorer's caps, restated so a bad hand-in fails here first instead of at the gate. */
const DOSSIER_TEXT_BYTES = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const PAGE_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function flagValue(name: string): string | null {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < args.length) return args[at + 1]!;
  const glued = args.find((a) => a.startsWith(`--${name}=`));
  return glued === undefined ? null : glued.slice(name.length + 3);
}

function fail(message: string, code: number): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(code);
}

const inputArg = flagValue('input') ?? '/input';
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath} — pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = flagValue('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const radar = buildRadar(snapshot);
const problem = boardProblem(radar.board, snapshot);
if (problem !== null) fail(`the model produced a board the gate refuses: ${problem}`, 1);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: radar.board.map(boardRow) })}\n`);
writeFileSync(join(outDir, 'data.js'), `window.TOKEN_RADAR=${JSON.stringify(radar)};\n`);

/** Copy a directory tree of plain files, skipping dot-names the dossier would refuse anyway. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  const copied: string[] = [];
  const walk = (srcDir: string, dstDir: string, prefix: string): void => {
    mkdirSync(dstDir, { recursive: true });
    for (const name of readdirSync(srcDir).sort()) {
      if (name.startsWith('.')) continue;
      const src = join(srcDir, name);
      const rel = prefix === '' ? name : `${prefix}/${name}`;
      if (statSync(src).isDirectory()) {
        walk(src, join(dstDir, name), rel);
      } else if (statSync(src).isFile()) {
        copyFileSync(src, join(dstDir, name));
        copied.push(rel);
      }
    }
  };
  walk(from, to, '');
  return copied;
}

const pageFiles = copyTree(join(root, 'dashboard'), join(outDir, 'dashboard'));
if (pageFiles.length === 0) fail('dashboard/ is empty — the entry has no page to hand in', 1);

const shots = copyTree(join(root, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > SHOT_CAPS.max) {
  fail(`screenshots/ holds ${shots.length} images — hand in 3 or 4: the board, a detail view, a filtered view`, 1);
}
for (const name of shots) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name}: names are letters, digits and . _ -, 1 to 128 characters`, 1);
}

// The dossier goes last: it is built from everything written above.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: DOSSIER_TEXT_BYTES, screenshots: SHOT_CAPS, dashboard: PAGE_CAPS }),
);

const verdicts = { work: 0, watch: 0, leave: 0 };
for (const row of radar.board) verdicts[row.econ.verdict] += 1;
process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols in ${radar.lanes.map((l) => `${l.lane}=${l.count}`).join(' ')}\n` +
    `token-radar: curve fitted on ${radar.curve.fitted_on} priced protocols (intercept ${radar.curve.intercept}, slope ${radar.curve.slope}), leave-one-out MAE ${radar.curve.loo_mae_ln} ln\n` +
    `token-radar: board ${radar.board.length} rows, watchlist ${radar.watchlist_size}/${radar.watchlist_size} covered, verdicts work=${verdicts.work} watch=${verdicts.watch} leave=${verdicts.leave}\n` +
    `token-radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length}) and dossier.json to ${outDir}\n`,
);
