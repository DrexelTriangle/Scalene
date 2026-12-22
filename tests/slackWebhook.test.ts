import test from 'node:test';
import assert from 'node:assert/strict';
import { postToSlack, relayFormToSlack } from '../src/utils/slackWebhook.ts';

const answering = (status: number, calls: [string, RequestInit][] = []) =>
  (async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    return new Response('x', { status });
  }) as unknown as typeof fetch;

test('posts the payload with a deadline', async () => {
  const calls: [string, RequestInit][] = [];
  await postToSlack('https://hooks.example/x', { text: 'hi' }, answering(200, calls));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://hooks.example/x');
  assert.equal(calls[0][1].body, '{"text":"hi"}');
  assert.ok(calls[0][1].signal instanceof AbortSignal);
});

test('a post Slack refuses is an error, not a success', async () => {
  for (const status of [400, 404, 429, 500]) {
    await assert.rejects(postToSlack('https://hooks.example/x', {}, answering(status)), new RegExp(String(status)));
  }
});

const text = (data: Record<string, unknown>) => `from ${data.name}`;
const json = () => new Request('https://site.example/api/tipline', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"Ann"}',
});

test('a form reaches Slack whether it was sent as JSON or form-encoded', async () => {
  const form = new Request('https://site.example/api/tipline', { method: 'POST', body: new URLSearchParams({ name: 'Ann' }) });
  for (const request of [json(), form]) {
    const calls: [string, RequestInit][] = [];
    const response = await relayFormToSlack(request, 'https://hooks.example/x', text, answering(200, calls));
    assert.equal(response.status, 200);
    assert.equal(calls[0][1].method, 'POST');
    assert.equal(calls[0][1].body, '{"text":"from Ann"}');
  }
});

test('a form Slack did not take is a 502, never a success', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const unreachable = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
  for (const [webhook, impl] of [
    ['https://hooks.example/x', answering(404)],
    ['https://hooks.example/x', unreachable],
    [undefined, answering(200)],
  ] as const) {
    assert.equal((await relayFormToSlack(json(), webhook, text, impl)).status, 502);
  }
  assert.equal(logged.mock.callCount(), 3);
  assert.match(String(logged.mock.calls[0].arguments[0]), /\/api\/tipline/);
});

test('a missing webhook is an error and sends nothing', async () => {
  const calls: [string, RequestInit][] = [];
  await assert.rejects(postToSlack(undefined, {}, answering(200, calls)), /not configured/);
  assert.equal(calls.length, 0);
});
