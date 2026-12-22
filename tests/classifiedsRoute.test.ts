import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

test('a classified reaches the CMS with the reader address, not one the reader sent', async (t) => {
  const calls: { url: string; init: RequestInit }[] = [];
  // Every fetch the route makes ends here, so nothing leaves the machine.
  t.mock.method(globalThis, 'fetch', (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return Response.json({ id: 7 });
  }) as unknown as typeof fetch);

  // The route itself, not a helper, so a route that drops the address fails.
  // envDir: false keeps a developer's .env (live webhooks) out of the test.
  const vite = await createServer({
    root,
    configFile: false,
    envDir: false,
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    define: { 'import.meta.env.SLACK_WEBHOOK_CLASSIFIEDS': '"https://hooks.example/x"' },
  });
  t.after(() => vite.close());
  const { POST } = await vite.ssrLoadModule('/src/pages/api/classifieds.ts');

  const response: Response = await POST({
    request: new Request('https://site.example/api/classifieds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.1' },
      body: JSON.stringify({ name: 'Ann', email: 'a@b.org', category: 'Other', message: 'Hi', end: '2026-12-31' }),
    }),
    clientAddress: '203.0.113.9',
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  const [cms, slack] = calls;
  assert.match(cms.url, /\/v1\/classifieds$/);
  assert.equal(new Headers(cms.init.headers).get('X-Forwarded-For'), '203.0.113.9');
  assert.equal(slack.url, 'https://hooks.example/x');
});
