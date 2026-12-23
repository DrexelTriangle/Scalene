import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

// The tip line end to end: browser -> /api/tipline -> the stub Slack webhook in
// e2e/stub-cms.mjs, which keeps every message it is sent.

const SLACK = `http://127.0.0.1:${process.env.E2E_CMS_PORT ?? 4010}/slack/tips`;

/** Records each address the page visits and each post it makes to the tip line. */
async function watch(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const addresses: string[] = [];
  const posts: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) addresses.push(frame.url());
  });
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) addresses.push(request.url());
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/tipline') posts.push(request.url());
  });
  return { addresses, posts };
}

async function submitTip(page: Page, message: string) {
  const subject = `tip-${randomUUID()}`;
  const form = page.locator('#tipline-form');
  await form.locator('[name=name]').fill(subject);
  await form.locator('[name=email]').fill('reader@example.com');
  await form.locator('[name=message]').fill(message);
  await form.getByRole('button', { name: 'Submit' }).click();
  return subject;
}

async function expectSentOnce(page: Page, seen: Awaited<ReturnType<typeof watch>>, subject: string, message: string) {
  expect(seen.posts).toHaveLength(1);
  const messages = (await (await page.request.get(SLACK)).json()) as string[];
  const mine = messages.filter((text) => text.includes(subject));
  expect(mine).toHaveLength(1);
  expect(mine[0]).toContain('reader@example.com');
  expect(mine[0]).toContain(message);
  for (const address of [...seen.addresses, page.url()]) expect(new URL(address).search).toBe('');
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`tip line, scripts ${javaScriptEnabled ? 'on' : 'off'}`, () => {
    test.use({ javaScriptEnabled });

    test('a tip is posted once and the reader sees the confirmation', async ({ page }) => {
      const seen = await watch(page);
      await page.goto('/tipline');
      const subject = await submitTip(page, 'hello there');
      await expect(page).toHaveURL(/\/submitted$/);
      await expect(page.getByRole('heading', { name: 'Submitted!' })).toBeVisible();
      await expectSentOnce(page, seen, subject, 'hello there');
    });

    test('a tip that could not be delivered shows the error page', async ({ page }) => {
      const seen = await watch(page);
      await page.goto('/tipline');
      const subject = await submitTip(page, 'refuse this');
      await expect(page).toHaveURL(/\/error$/);
      await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
      await expectSentOnce(page, seen, subject, 'refuse this');
    });
  });
}

test('a tip is posted once after leaving the tip line and coming back', async ({ page }) => {
  const seen = await watch(page);
  await page.goto('/tipline');
  // Lost on a full page load, so this also proves the navigation was client-side.
  await page.evaluate(() => {
    const w = window as typeof window & { arrivals: number };
    w.arrivals = 0;
    document.addEventListener('astro:after-swap', () =>
      document.addEventListener('astro:page-load', () => { w.arrivals++; }, { once: true }));
  });
  const arrived = (n: number) =>
    page.waitForFunction((want) => (window as typeof window & { arrivals?: number }).arrivals === want, n);
  await page.locator('main a[href="/guest"], a[href="/guest"]').filter({ visible: true }).first().click();
  await arrived(1);
  await page.locator('a[href="/tipline"]').filter({ visible: true }).first().click();
  await arrived(2);
  // The transition is still drawn over the page until Astro drops this.
  await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');

  const subject = await submitTip(page, 'back again');
  await expect(page).toHaveURL(/\/submitted$/);
  await expectSentOnce(page, seen, subject, 'back again');
});

test('the form posts on its own if its script never runs', async ({ page }) => {
  const seen = await watch(page);
  await page.goto('/tipline');
  // A copy of the form has none of the page's listeners, but <ClientRouter /> is live.
  await page.locator('#tipline-form').evaluate((form) => form.replaceWith(form.cloneNode(true)));
  const subject = await submitTip(page, 'no script');
  await expect(page).toHaveURL(/\/submitted$/);
  await expectSentOnce(page, seen, subject, 'no script');
});
