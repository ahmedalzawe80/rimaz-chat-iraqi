'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePublicSiteUrl,
  renderSeoIndex,
  createSeoIndexHandler,
  registerCrawlerRoutes
} = require('../lib/http/seo-routes');

const fixtureHtml = `<!doctype html>
<html><head>
<title>Old title</title>
<meta name="description" content="Old description">
<meta property="og:site_name" content="Old site">
<meta property="og:title" content="Old title">
<meta property="og:description" content="Old description">
<meta name="twitter:title" content="Old title">
<meta name="twitter:description" content="Old description">
<meta property="og:url" content="https://old.example/">
<meta property="og:image" content="https://old.example/image.jpg">
<meta name="twitter:image" content="https://old.example/image.jpg">
<link rel="canonical" href="https://old.example/">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Old site","description":"Old description","url":"https://old.example/"}</script>
</head><body></body></html>`;

function createResponse() {
  return {
    headers: {},
    body: null,
    statusCode: 200,
    type(value) { this.contentType = value; return this; },
    set(name, value) {
      if (typeof name === 'object') Object.assign(this.headers, name);
      else this.headers[name] = value;
      return this;
    },
    status(value) { this.statusCode = value; return this; },
    send(value) { this.body = value; return this; },
    end(value) { this.body = value; return this; },
    sendFile(value) { this.file = value; return this; }
  };
}

test('public site URL accepts only HTTP(S) origins and falls back safely', () => {
  const errors = [];
  const logger = { error: (...args) => errors.push(args) };
  assert.equal(resolvePublicSiteUrl('https://chat.example/path?x=1', logger), 'https://chat.example');
  assert.equal(resolvePublicSiteUrl('javascript:alert(1)', logger), 'https://noble-horizon-5826.de.deplexo.com');
  assert.equal(errors.length, 1);
});

test('SEO renderer uses saved settings, escapes metadata, and updates canonical and schema URLs', () => {
  const html = renderSeoIndex({
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://seo-test.example',
    siteSettings: { siteName: 'ريماز <اختبار>', tagline: 'وصف اختبار مميز & آمن' },
    fsImpl: { readFileSync: () => fixtureHtml }
  });
  assert.match(html, /name="description" content="وصف اختبار مميز &amp; آمن"/);
  assert.match(html, /property="og:description" content="وصف اختبار مميز &amp; آمن"/);
  assert.match(html, /name="twitter:description" content="وصف اختبار مميز &amp; آمن"/);
  assert.match(html, /"description":"وصف اختبار مميز & آمن"/);
  assert.ok(html.includes('<title>ريماز &lt;اختبار&gt; | دردشة عراقية وتعارف</title>'));
  assert.ok(html.includes('<link rel="canonical" href="https://seo-test.example/" />'));
  assert.match(html, /property="og:url" content="https:\/\/seo-test\.example\//);
  assert.match(html, /"url":"https:\/\/seo-test\.example\//);
});

test('SEO renderer prefers admin-managed title, description, and keywords', () => {
  const html = renderSeoIndex({
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://seo-test.example',
    siteSettings: {
      siteName: 'اسم الموقع',
      tagline: 'الوصف المختصر',
      metaTitle: 'عنوان مخصص للمحركات',
      metaDescription: 'وصف مخصص للمحركات',
      metaKeywords: 'دردشة عراقية، ريماز، تعارف'
    },
    fsImpl: { readFileSync: () => fixtureHtml }
  });
  assert.ok(html.includes('<title>عنوان مخصص للمحركات</title>'));
  assert.ok(html.includes('name="description" content="وصف مخصص للمحركات"'));
  assert.ok(html.includes('name="keywords" content="دردشة عراقية، ريماز، تعارف"'));
  assert.ok(html.includes('property="og:title" content="عنوان مخصص للمحركات"'));
  assert.ok(html.includes('name="twitter:title" content="عنوان مخصص للمحركات"'));
});

test('SEO renderer preserves literal dollar replacement tokens in saved metadata', () => {
  const tagline = "literal $& token";
  const html = renderSeoIndex({
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://seo-test.example',
    siteSettings: { tagline },
    fsImpl: { readFileSync: () => fixtureHtml }
  });
  assert.ok(html.includes('name="description" content="literal $&amp; token"'));
  assert.ok(html.includes('property="og:description" content="literal $&amp; token"'));
});

test('SEO renderer caps the saved description at 300 characters', () => {
  const html = renderSeoIndex({
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://seo-test.example',
    siteSettings: { tagline: 'x'.repeat(400) },
    fsImpl: { readFileSync: () => fixtureHtml }
  });
  const description = html.match(/name="description" content="([^"]*)"/)[1];
  assert.equal(description.length, 300);
});

test('crawler routes publish the sitemap and exclude private application endpoints', () => {
  const routes = new Map();
  const app = { get(path, handler) { routes.set(path, handler); } };
  registerCrawlerRoutes(app, 'https://chat.example');
  const robots = createResponse();
  routes.get('/robots.txt')({}, robots);
  assert.match(robots.body, /Sitemap: https:\/\/chat\.example\/sitemap\.xml/);
  assert.match(robots.body, /Disallow: \/api\//);
  assert.match(robots.body, /Disallow: \/socket\.io\//);
  assert.match(robots.body, /Disallow: \/private-media\//);
  const sitemap = createResponse();
  routes.get('/sitemap.xml')({}, sitemap);
  assert.equal(sitemap.contentType, 'application/xml; charset=utf-8');
  assert.match(sitemap.body, /https:\/\/chat\.example\//);
});

test('homepage handler returns dynamic SEO HTML and preserves its fallback on rendering failure', () => {
  const options = {
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://chat.example',
    getSiteSettings: () => ({ siteName: 'ريماز', tagline: 'وصف الموقع' }),
    fsImpl: { readFileSync: () => fixtureHtml },
    logger: { error() {} }
  };
  const handler = createSeoIndexHandler(options);
  const response = createResponse();
  handler({}, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['Content-Type'], /text\/html/);
  assert.match(response.body.toString('utf8'), /وصف الموقع/);
  const failed = createSeoIndexHandler({ ...options, fsImpl: { readFileSync() { throw new Error('disk failure'); } } });
  const fallback = createResponse();
  failed({}, fallback);
  assert.equal(fallback.file, '/virtual/index.html');
});

test('homepage handler reports a missing entry page clearly', () => {
  const handler = createSeoIndexHandler({
    indexFile: null,
    publicSiteUrl: 'https://chat.example',
    getSiteSettings: () => ({}),
    logger: { error() {} }
  });
  const response = createResponse();
  handler({}, response);
  assert.equal(response.statusCode, 500);
  assert.match(response.body, /index\.html is missing/);
});


test('homepage handler reuses one rendered buffer for concurrent requests and refreshes when SEO settings change', () => {
  let reads = 0;
  let settings = { siteName: 'ريماز', tagline: 'الوصف الأول' };
  const handler = createSeoIndexHandler({
    indexFile: '/virtual/index.html',
    publicSiteUrl: 'https://chat.example',
    getSiteSettings: () => settings,
    fsImpl: { readFileSync: () => { reads++; return fixtureHtml; } },
    logger: { error() {} }
  });
  const first = createResponse();
  const second = createResponse();
  handler({}, first);
  handler({}, second);
  assert.equal(reads, 1, 'repeated requests must not reread and rerender the large homepage');
  assert.ok(Buffer.isBuffer(first.body));
  assert.equal(second.body, first.body, 'concurrent responses should reuse the same immutable rendered buffer');
  assert.match(first.body.toString('utf8'), /الوصف الأول/);
  settings = { siteName: 'ريماز', tagline: 'الوصف الثاني' };
  const refreshed = createResponse();
  handler({}, refreshed);
  assert.equal(reads, 2, 'SEO settings changes must invalidate the rendered buffer');
  assert.match(refreshed.body.toString('utf8'), /الوصف الثاني/);
});
