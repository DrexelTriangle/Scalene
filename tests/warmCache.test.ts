import test from 'node:test';
import assert from 'node:assert/strict';
import { crawl, imageUrls, listingLinks, sitemapLocs } from '../scripts/warm-cache.mjs';

const ok = (body = '') => ({ status: 200, cache: 'MISS', body });

test('sitemap URLs are read and unescaped', () => {
  assert.deepEqual(sitemapLocs('<url><loc> https://x.org/a?b=1&amp;c=2 </loc></url>'), ['https://x.org/a?b=1&c=2']);
});

test('author and known section links are followed; articles, files and other sites are not', () => {
  const html = `<a class="x" href="/author/jane-doe">J</a><a href="/news/">N</a><a href="/random">R</a>
    <a href="/article/fork">F</a><a href="/proxy/kit.pdf">K</a><a href="https://example.com/news">E</a>`;
  assert.deepEqual([...listingLinks(html, new Set(['/news']))], [
    'https://www.thetriangle.org/author/jane-doe',
    'https://www.thetriangle.org/news',
  ]);
});

test('every size of our own images is found, and nobody else\'s', () => {
  const m = 'https://delta.thetriangle.org/wp-content/uploads';
  const html = `<meta property="og:image" content="${m}/share.jpg">
    <img alt="" src="${m}/a.jpg" srcset="${m}/a-480.webp 480w, ${m}/a-960.webp 960w">
    <img src="/proxy/wp-content/logo.png"><img src="https://ads.example.com/ad.png"><img src="/images/credit.webp">`;
  assert.deepEqual([...imageUrls(html)].sort(), [
    `${m}/a-480.webp`, `${m}/a-960.webp`, `${m}/a.jpg`, `${m}/share.jpg`,
    'https://www.thetriangle.org/proxy/wp-content/logo.png',
  ]);
});

test('each URL is requested once, including ones found along the way, within the limit', async () => {
  const asked: string[] = [];
  let active = 0;
  let peak = 0;
  const result = await crawl(['a', 'b', 'a'], {
    concurrency: 2,
    fetchUrl: async (url: string) => {
      asked.push(url);
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return ok();
    },
    onPage: () => ['b', 'c', 'd'],
  });
  assert.deepEqual(asked.sort(), ['a', 'b', 'c', 'd']);
  assert.equal(peak, 2);
  assert.equal(result.requested, 4);
  assert.equal(result.aborted, false);
});

test('a failing origin stops the crawl; dead links do not', async () => {
  const urls = Array.from({ length: 500 }, (_, i) => `u${i}`);
  const down = await crawl(urls, { fetchUrl: async () => ({ status: 530, cache: 'NONE', body: '' }) });
  assert.equal(down.aborted, true);
  assert.ok(down.requested < 50, `kept going for ${down.requested} requests`);

  const dead = await crawl(urls, { fetchUrl: async () => ({ status: 404, cache: 'DYNAMIC', body: '' }) });
  assert.equal(dead.aborted, false);
  assert.equal(dead.requested, 500);
});

test('an empty list finishes', async () => {
  assert.equal((await crawl([])).requested, 0);
});
