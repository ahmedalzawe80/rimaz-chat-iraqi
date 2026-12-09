'use strict';

const fs = require('node:fs');

const DEFAULT_PUBLIC_SITE_URL = 'https://noble-horizon-5826.de.deplexo.com';
const DEFAULT_SITE_NAME = 'دردشة ريماز العراقية';
const DEFAULT_SITE_DESCRIPTION = 'دردشة ريماز العراقية - دردشة عراقية للتواصل والتعارف والغرف والمحادثات العامة والخاصة.';

function resolvePublicSiteUrl(configured, logger = console) {
  const value = String(configured || DEFAULT_PUBLIC_SITE_URL).trim();
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported protocol');
    return parsed.origin;
  } catch (error) {
    logger.error('Invalid PUBLIC_SITE_URL; using the deployment default:', error.message);
    return DEFAULT_PUBLIC_SITE_URL;
  }
}

function escapeHtmlAttribute(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderSeoIndex({ fsImpl = fs, indexFile, publicSiteUrl, siteSettings = {} }) {
  if (!indexFile) return null;
  let html = fsImpl.readFileSync(indexFile, 'utf8');
  const siteName = String(siteSettings.siteName || DEFAULT_SITE_NAME).trim().slice(0, 60);
  const description = String(siteSettings.metaDescription || siteSettings.tagline || DEFAULT_SITE_DESCRIPTION).trim().slice(0, 300);
  const title = String(siteSettings.metaTitle || (siteName + ' | دردشة عراقية وتعارف')).trim().slice(0, 100);
  const keywords = String(siteSettings.metaKeywords || '').trim().slice(0, 300);
  const setMeta = (key, value, attr = 'name') => {
    const escaped = escapeHtmlAttribute(value);
    let replaced = false;
    html = html.replace(/<meta\b[^>]*>/gi, tag => {
      const match = tag.match(attr === 'property' ? /\bproperty=["']([^"']+)["']/i : /\bname=["']([^"']+)["']/i);
      if (!match || match[1].toLowerCase() !== key.toLowerCase()) return tag;
      replaced = true;
      if (/\bcontent=["'][^"']*["']/i.test(tag)) return tag.replace(/(\bcontent=["'])[^"']*(["'])/i, (_match, prefix, suffix) => prefix + escaped + suffix);
      return tag.replace(/\s*\/?>$/, ' content="' + escaped + '">');
    });
    if (!replaced) {
      const meta = '<meta ' + attr + '="' + escapeHtmlAttribute(key) + '" content="' + escaped + '">';
      if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, meta + '\n</head>');
      else html = meta + html;
    }
  };
  html = html.replace(/<title>[^<]*<\/title>/i, '<title>' + escapeHtmlAttribute(title) + '</title>');
  setMeta('description', description, 'name');
  if (keywords) setMeta('keywords', keywords, 'name');
  setMeta('og:site_name', siteName, 'property');
  setMeta('og:title', title, 'property');
  setMeta('og:description', description, 'property');
  setMeta('twitter:title', title, 'name');
  setMeta('twitter:description', description, 'name');
  setMeta('og:url', publicSiteUrl + '/', 'property');
  setMeta('og:image', publicSiteUrl + '/rimaz-hero.jpg', 'property');
  setMeta('twitter:image', publicSiteUrl + '/rimaz-hero.jpg', 'name');
  html = html.replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/i, '<link rel="canonical" href="' + escapeHtmlAttribute(publicSiteUrl + '/') + '" />');
  html = html.replace(/(<script\s+type=["']application\/ld\+json["'][^>]*>)([\s\S]*?)(<\/script>)/i, (whole, open, body, close) => {
    try {
      const schema = JSON.parse(body);
      schema.name = siteName;
      schema.description = description;
      schema.url = publicSiteUrl + '/';
      return open + JSON.stringify(schema).replace(/</g, '\\u003c') + close;
    } catch {
      return whole;
    }
  });
  return html;
}

function createSeoIndexHandler({ fsImpl = fs, indexFile, publicSiteUrl, getSiteSettings, logger = console }) {
  // The homepage HTML is large. Keep one rendered Buffer for the active SEO
  // settings instead of reading, transforming, and allocating a full copy for
  // every concurrent visitor (important on the 128 MiB production container).
  let cachedKey = null;
  let cachedBody = null;
  return function sendSeoIndex(req, res) {
    if (!indexFile) return res.status(500).send('Rimaz setup error: index.html is missing from the deployment package.');
    try {
      const settings = getSiteSettings?.() || {};
      const key = JSON.stringify([
        publicSiteUrl,
        settings.siteName, settings.tagline, settings.metaTitle,
        settings.metaDescription, settings.metaKeywords
      ]);
      if (!cachedBody || key !== cachedKey) {
        const html = renderSeoIndex({ fsImpl, indexFile, publicSiteUrl, siteSettings: settings });
        cachedBody = Buffer.from(html, 'utf8');
        cachedKey = key;
      }
      res.set({
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': String(cachedBody.length),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Robots-Tag': 'index, follow'
      });
      res.status(200);
      if (typeof res.end === 'function') return res.end(cachedBody);
      return res.send(cachedBody.toString('utf8'));
    } catch (error) {
      logger.error('SEO page rendering failed:', error);
      return res.sendFile(indexFile);
    }
  };
}

function registerCrawlerRoutes(app, publicSiteUrl) {
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain; charset=utf-8').set('Cache-Control', 'public, max-age=3600');
    res.send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /socket.io/\nDisallow: /private-media/\n\nSitemap: ' + publicSiteUrl + '/sitemap.xml\n');
  });
  app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml; charset=utf-8').set('Cache-Control', 'public, max-age=3600');
    res.send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>' + publicSiteUrl + '/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n</urlset>');
  });
}

module.exports = { resolvePublicSiteUrl, renderSeoIndex, createSeoIndexHandler, registerCrawlerRoutes };
