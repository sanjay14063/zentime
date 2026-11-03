import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');

const hosting = JSON.parse(read('firebase.json')).hosting;
const headersFor = (path) => hosting.headers
  .filter((rule) => (rule.regex ? new RegExp(rule.regex).test(path) : rule.source === path))
  .flatMap((rule) => rule.headers);
const isNoindexed = (path) => headersFor(path)
  .some((header) => header.key === 'X-Robots-Tag' && /noindex/.test(header.value));

function appRoutePaths() {
  const app = read('src/App.jsx');
  const paths = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((match) => match[1]);
  return paths.map((path) => (path.startsWith('/') ? path : `/settings/${path}`));
}

describe('indexing policy', () => {
  it('keeps every signed-in app route out of search results', () => {
    const routes = appRoutePaths().filter((path) => path !== '/');
    expect(routes).toEqual(expect.arrayContaining(['/tasks', '/stats', '/settings/help', '/auth/microsoft/callback']));
    for (const path of routes) {
      expect(isNoindexed(path), path).toBe(true);
      expect(isNoindexed(`${path}/`), `${path}/`).toBe(true);
    }
  });

  it('keeps unknown paths, which also serve the app shell, out of search results', () => {
    expect(isNoindexed('/does-not-exist')).toBe(true);
    expect(isNoindexed('/a/b/c')).toBe(true);
  });

  it('leaves the entry point, legal pages and static files indexable or fetchable', () => {
    for (const path of [
      '/',
      '/index.html',
      '/privacy.html',
      '/terms.html',
      '/robots.txt',
      '/google8f730bac01ebc741.html',
      '/manifest.webmanifest',
      '/sw.js',
      '/icons/icon-512.png',
      '/assets/index-abc123.js',
    ]) {
      expect(isNoindexed(path), path).toBe(false);
    }
  });

  it('declares one canonical URL for the entry point on either hosting domain', () => {
    const canonical = '<https://zentime-87998.firebaseapp.com/>; rel="canonical"';
    expect(headersFor('/')).toContainEqual({ key: 'Link', value: canonical });
    expect(headersFor('/index.html')).toContainEqual({ key: 'Link', value: canonical });
  });

  it('allows crawling so that noindex headers can be seen', () => {
    const robots = read('public/robots.txt');
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).not.toMatch(/^Disallow:\s*\S/m);
  });
});

describe('entry metadata', () => {
  const html = read('index.html');

  it('names ZenTime and describes the app', () => {
    expect(html).toMatch(/<title>ZenTime[^<]*<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]{50,160}"/);
    expect(html).toMatch(/<meta property="og:title" content="ZenTime/);
    expect(html).toMatch(/<meta property="og:image" content="https:\/\/zentime-87998\.firebaseapp\.com\/icons\/icon-512\.png"/);
  });

  it('does not noindex the entry point in markup', () => {
    expect(html).not.toMatch(/name="robots"/);
  });

  it('uses the same theme colour as the manifest', () => {
    const config = read('vite.config.js');
    const manifestTheme = config.match(/theme_color:\s*'([^']+)'/)[1];
    expect(html).toContain(`<meta name="theme-color" content="${manifestTheme}" />`);
  });
});
