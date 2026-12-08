import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Max total ink (C+M+Y+K, %) over the page rendered at 50 dpi by Ghostscript; null if gs is missing or fails. */
export async function maxTac(pdf: Uint8Array): Promise<number | null> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tac-'));
  try {
    const src = path.join(dir, 'in.pdf'), out = path.join(dir, 'out.pam');
    await writeFile(src, pdf);
    await run('gs', ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dFirstPage=1', '-dLastPage=1', '-r50', '-sDEVICE=pamcmyk32', `-sOutputFile=${out}`, src], { timeout: 60_000 });
    const pam = await readFile(out);
    const end = pam.indexOf('ENDHDR\n');
    if (end < 0) return null;
    const px = pam.subarray(end + 7);
    let max = 0;
    for (let i = 0; i + 3 < px.length; i += 4) {
      const s = px[i]! + px[i + 1]! + px[i + 2]! + px[i + 3]!;
      if (s > max) max = s;
    }
    return Math.round((max / 255) * 100);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
