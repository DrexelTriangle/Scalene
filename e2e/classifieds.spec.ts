import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

// Classifieds end to end: browser -> /api/classifieds -> the stub CMS in
// e2e/stub-cms.mjs, which keeps every submission it is sent. The page has two
// forms, and the project's screen size decides which one is showing.

const SUBMISSIONS = `http://127.0.0.1:${process.env.E2E_CMS_PORT ?? 4010}/v1/classifieds/submissions`;

/** Records each address the page visits and each post it makes to the route. */
async function watch(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const addresses: string[] = [];
  const posts: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) addresses.push(frame.url());
  });
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) addresses.push(request.url());
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/classifieds') posts.push(request.url());
  });
  return { addresses, posts };
}

/** The form on screen: exactly one, and the one meant for this screen size. */
async function visibleForm(page: Page) {
  const form = page.locator('#classifieds-form, #classifieds-mobile-form').filter({ visible: true });
  await expect(form).toHaveCount(1);
  const phone = (page.viewportSize()?.width ?? 0) < 640;
  await expect(form).toHaveAttribute('id', phone ? 'classifieds-mobile-form' : 'classifieds-form');
  return form;
}

/** Fills in the form by its labels, submits it, and returns what the CMS should get. */
async function submitClassified(page: Page, email = 'reader@example.com') {
  const form = await visibleForm(page);
  const end = (await form.getByLabel('End Date').getAttribute('max')) ?? '';
  const sent = { name: `ad-${randomUUID()}`, email, label: 'Housing', message: 'Room to let', end_date: end };
  await form.getByLabel('Name').fill(sent.name);
  await form.getByLabel('Email').fill(sent.email);
  await form.getByLabel('Category').selectOption(sent.label);
  await form.getByLabel('End Date').fill(end);
  await form.getByLabel('Message').fill(sent.message);
  await form.getByRole('button', { name: 'Submit' }).click();
  return sent;
}

async function expectSentOnce(
  page: Page,
  seen: Awaited<ReturnType<typeof watch>>,
  sent: Awaited<ReturnType<typeof submitClassified>>,
) {
  expect(seen.posts).toHaveLength(1);
  const all = (await (await page.request.get(SUBMISSIONS)).json()) as { name: string }[];
  expect(all.filter((submission) => submission.name === sent.name)).toEqual([sent]);
  for (const address of [...seen.addresses, page.url()]) expect(new URL(address).search).toBe('');
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`classifieds, scripts ${javaScriptEnabled ? 'on' : 'off'}`, () => {
    test.use({ javaScriptEnabled });

    test('a classified is posted once and the reader sees the confirmation', async ({ page }) => {
      const seen = await watch(page);
      await page.goto('/classifieds');
      const sent = await submitClassified(page);
      await expect(page).toHaveURL(/\/submitted$/);
      await expect(page.getByRole('heading', { name: 'Submitted!' })).toBeVisible();
      await expectSentOnce(page, seen, sent);
    });

    test('a classified the CMS turns down shows the error page', async ({ page }) => {
      const seen = await watch(page);
      await page.goto('/classifieds');
      const sent = await submitClassified(page, 'no at sign');
      await expect(page).toHaveURL(/\/error$/);
      await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
      await expectSentOnce(page, seen, sent);
    });

    test('a form with a required field empty is not sent', async ({ page }) => {
      const seen = await watch(page);
      await page.goto('/classifieds');
      const form = await visibleForm(page);
      await form.getByLabel('Name').fill('Ann');
      await form.getByRole('button', { name: 'Submit' }).click();
      await expect(form.getByLabel('Email')).toBeFocused();
      expect(seen.posts).toHaveLength(0);
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/classifieds');
    });
  });
}

test('a classified is posted once after leaving the page and coming back', async ({ page }) => {
  const seen = await watch(page);
  await page.goto('/classifieds');
  // Lost on a full page load, so this also proves the navigation was client-side.
  await page.evaluate(() => {
    const w = window as typeof window & { arrivals: number };
    w.arrivals = 0;
    document.addEventListener('astro:after-swap', () =>
      document.addEventListener('astro:page-load', () => { w.arrivals++; }, { once: true }));
  });
  const arrived = (n: number) =>
    page.waitForFunction((want) => (window as typeof window & { arrivals?: number }).arrivals === want, n);
  await page.locator('a[href="/contact"]').filter({ visible: true }).first().click();
  await arrived(1);
  await page.goBack();
  await arrived(2);
  // The transition is still drawn over the page until Astro drops this.
  await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');

  const sent = await submitClassified(page);
  await expect(page).toHaveURL(/\/submitted$/);
  await expectSentOnce(page, seen, sent);
});

test('the form posts on its own if its script never runs', async ({ page }) => {
  const seen = await watch(page);
  await page.goto('/classifieds');
  // A copy of the form has none of the page's listeners, but <ClientRouter /> is live.
  await (await visibleForm(page)).evaluate((form) => form.replaceWith(form.cloneNode(true)));
  const sent = await submitClassified(page);
  await expect(page).toHaveURL(/\/submitted$/);
  await expectSentOnce(page, seen, sent);
});
