// Requests every public page, and optionally every image those pages show, so
// that Cloudflare holds a copy to serve when the origin is down.
//
//   node scripts/warm-cache.mjs            pages
//   node scripts/warm-cache.mjs --images   pages, then images
//
// It needs Smart Tiered Cache to be on. With it, one request from anywhere fills
// the upper tier that every location falls back to. Without it, this warms only
// the one location it happens to reach.
//
// Read-only: plain GETs with no credentials. It stops early if the origin looks
// unwell, since a crawl is the last thing a struggling server needs.
import { pathToFileURL } from 'node:url';

const SITE = 'https://www.thetriangle.org';
const MEDIA = 'https://delta.thetriangle.org';
const USER_AGENT = 'TriangleCacheWarmer/1 (+https://www.thetriangle.org)';
const CONCURRENCY = 6;
const TIMEOUT_MS = 20_000;
/** Give up once this many requests, and this share of them, have failed. */
const MIN_FAILURES = 25;
const MAX_FAILURE_RATE = 0.05;

const STATIC_PAGES = [
  '/', '/about', '/classifieds', '/contact', '/find', '/guest', '/photo', '/staff', '/subscribe', '/tipline', '/wordangle',
];

const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&#38;', '&');

export const sitemapLocs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decode(m[1]));

/** Author and section pages a page links to. Articles come from the sitemap. */
export function listingLinks(html, known = new Set()) {
  const out = new Set();
  for (const [, href] of html.matchAll(/<a\b[^>]*?\shref="(\/[^"?#]*)"/g)) {
    const path = href.replace(/\/+$/, '');
    if (/^\/author\/[^/]+$/.test(path) || known.has(path)) out.add(SITE + path);
  }
  return out;
}

/** Every image URL a page can ask for: src, each srcset size, the share image. */
export function imageUrls(html) {
  const out = new Set();
  const add = (raw) => {
    let url;
    try {
      url = new URL(decode(raw.trim()), SITE);
    } catch {
      return;
    }
    const ours = url.origin === MEDIA || (url.origin === SITE && url.pathname.startsWith('/proxy/'));
    if (ours && /\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(url.pathname)) out.add(url.href);
  };
  for (const [, src] of html.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/g)) add(src);
  for (const [, set] of html.matchAll(/\s(?:image)?srcset="([^"]+)"/gi)) {
    for (const candidate of set.split(/,\s+/)) add(candidate.trim().split(/\s+/)[0]);
  }
  for (const [tag] of html.matchAll(/<meta\b[^>]*og:image"[^>]*>/g)) {
    const content = tag.match(/\scontent="([^"]+)"/);
    if (content) add(content[1]);
  }
  return out;
}

async function get(url, asText) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Read to the end either way: the edge stores a response as it streams.
  const body = asText ? await res.text() : (await res.arrayBuffer(), '');
  return { status: res.status, cache: res.headers.get('cf-cache-status') ?? 'NONE', body };
}

/**
 * Requests every URL a few at a time. `onPage` may return more URLs to visit.
 * @param {Iterable<string>} urls
 * @param {{ fetchUrl?: typeof get, onPage?: (html: string) => Iterable<string>, concurrency?: number }} [options]
 */
export async function crawl(urls, { fetchUrl = get, onPage, concurrency = CONCURRENCY } = {}) {
  const queue = [...new Set(urls)];
  const seen = new Set(queue);
  const tally = { requested: 0, failed: 0, cache: {}, failures: [] };
  const aborted = () => tally.failed >= MIN_FAILURES && tally.failed / tally.requested > MAX_FAILURE_RATE;
  let next = 0;
  let active = 0;

  await new Promise((resolve) => {
    const pump = () => {
      if (active === 0 && (next >= queue.length || aborted())) return resolve();
      while (active < concurrency && next < queue.length && !aborted()) {
        const url = queue[next++];
        active++;
        visit(url).finally(() => {
          active--;
          pump();
        });
      }
    };
    const visit = async (url) => {
      let status = 'error';
      try {
        const res = await fetchUrl(url, Boolean(onPage));
        status = res.status;
        tally.cache[res.cache] = (tally.cache[res.cache] ?? 0) + 1;
        if (status === 200) {
          for (const found of onPage?.(res.body) ?? []) {
            if (seen.has(found)) continue;
            seen.add(found);
            queue.push(found);
          }
        }
      } catch {
        /* counted below */
      }
      tally.requested++;
      // A 404 is a dead link, not a sign of trouble.
      if (status === 'error' || status >= 500 || status === 403 || status === 429) {
        tally.failed++;
        if (tally.failures.length < 20) tally.failures.push(`${status} ${url}`);
      }
    };
    pump();
  });
  return { ...tally, aborted: aborted() };
}

async function loadText(url) {
  const { status, body } = await get(url, true);
  if (status !== 200) throw new Error(`${url} answered ${status}`);
  return body;
}

async function main() {
  const withImages = process.argv.includes('--images');
  const index = sitemapLocs(await loadText(`${SITE}/sitemap-index.xml`));
  const articles = (await Promise.all(index.map(loadText))).flatMap(sitemapLocs);
  const taxonomy = JSON.parse(await loadText(`${MEDIA}/v1/taxonomy`));
  const sections = new Set(
    taxonomy.filter((t) => t.type === 'section' || t.type === 'subsection').map((t) => `/${t.slug}`),
  );
  if (articles.length === 0 || sections.size === 0) throw new Error('the sitemap or the section list is empty');

  const images = new Set();
  const report = (label, r) => {
    console.log(`${label}: ${r.requested} requested, ${r.failed} failed, cache ${JSON.stringify(r.cache)}`);
    for (const failure of r.failures) console.log(`  ${failure}`);
    if (r.aborted) throw new Error(`${label}: too many failures, stopped early`);
  };

  // Listings first: they are few, and matter more than any one old article.
  const first = [...STATIC_PAGES, ...sections].map((path) => SITE + path);
  report('pages', await crawl([...first, ...articles], {
    onPage: (html) => {
      if (withImages) for (const url of imageUrls(html)) images.add(url);
      return listingLinks(html, sections);
    },
  }));
  if (withImages) report('images', await crawl(images));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
