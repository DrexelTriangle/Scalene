import test from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN_HEALTH_BODY, ORIGIN_HEALTH_PATH, originHealthResponse } from '../src/utils/originHealth.ts';

// triangle-cms and triangle-infrastructure hardcode both of these.
test('the path and body other repos depend on do not change', () => {
  assert.equal(ORIGIN_HEALTH_PATH, '/__origin-health');
  assert.equal(ORIGIN_HEALTH_BODY, 'triangle-origin-ok');
});

test('healthy: 200 with the marker, never cached', async () => {
  const res = await originHealthResponse(async () => ({ status: 'Ok' }));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), ORIGIN_HEALTH_BODY);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('CMS unreachable: 503 without the marker, never cached', async () => {
  const res = await originHealthResponse(async () => {
    throw new Error('timeout');
  });
  assert.equal(res.status, 503);
  assert.doesNotMatch(await res.text(), new RegExp(ORIGIN_HEALTH_BODY));
  assert.equal(res.headers.get('cache-control'), 'no-store');
});
