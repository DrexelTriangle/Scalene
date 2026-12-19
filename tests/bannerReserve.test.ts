import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The script in index.astro that gives back the homepage banner's space. It only
// renders while a campaign runs, so the smoke tests usually never see it; this
// runs the page's own source against a stand-in document.
const source = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
const script = source.match(/<script is:inline>(\s*document\.querySelectorAll\("\[data-banner-reserve\]"\)[\s\S]*?)<\/script>/)?.[1];

function run(now: string, end: string) {
  assert.ok(script, 'the banner-reserve script is gone from index.astro');
  let removed = false;
  let timer: (() => void) | undefined;
  const el = { dataset: { bannerReserve: end }, remove: () => { removed = true; } };
  class FixedDate extends Date {
    constructor() {
      super(now);
    }
  }
  new Function('document', 'Date', 'setTimeout', script)(
    { querySelectorAll: () => [el] },
    FixedDate,
    (fn: () => void) => { timer = fn; },
  );
  return { removedAtOnce: removed, fireTimer: () => { timer?.(); return removed; } };
}

test('the element the script looks for is the one the page renders', () => {
  assert.match(source, /data-banner-reserve=\{bannerReserve\.end\}/);
});

test('a campaign that ended gives its space back at once', () => {
  assert.equal(run('2026-11-01T12:00:00Z', '2026-10-31').removedAtOnce, true);
});

test('a running campaign keeps its space, until the island fails to arrive', () => {
  const r = run('2026-10-30T12:00:00Z', '2026-10-31');
  assert.equal(r.removedAtOnce, false);
  assert.equal(r.fireTimer(), true);
});

test('the last day runs to midnight Eastern, not UTC', () => {
  assert.equal(run('2026-11-01T03:30:00Z', '2026-10-31').removedAtOnce, false); // 23:30 on the 31st
  assert.equal(run('2026-11-01T04:30:00Z', '2026-10-31').removedAtOnce, true);
});
