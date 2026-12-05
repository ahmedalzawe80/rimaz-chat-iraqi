'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('bot management is a first-class admin tab directly after announcements', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const announcements = tabs.indexOf('announcements');
  const bots = tabs.indexOf('bots');
  const ads = tabs.indexOf('ads');
  assert.ok(announcements >= 0 && bots > announcements && ads > bots);
});

test('bot tab is permission-filtered in both navigation and route authorization', () => {
  assert.match(html, /bots:can\('bots_manage'\)/);
  assert.match(html, /bots:hasClientPermission\('bots_manage'\)/);
  assert.match(html, /t==='bots'\)\{if\(!me\?\.owner&&!hasClientPermission\('bots_manage'\)\)/);
});

test('bot editor is rendered inside the admin panel and saves back to that tab', () => {
  assert.match(html, /function adminBotsPanel\(settings\)/);
  assert.match(html, /b\.innerHTML=adminBotsPanel\(result\.bots\|\|\{\}\)/);
  assert.match(html, /await adminTab\('bots'\)/);
  assert.doesNotMatch(html, /openBotsPanel/);
});


test('bot permission follows the existing rank-permission editor flow', () => {
  assert.match(html, /\['البوتات',\['bots_manage'\]\]/);
  assert.match(html, /bots_manage:'إدارة وتشغيل بوتات الدردشة'/);
  assert.match(html, /bots:can\('bots_manage'\)/);
  assert.match(html, /bots:hasClientPermission\('bots_manage'\)/);
});

test('bot API independently enforces the rank permission for reads and writes', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'bot-routes.js'), 'utf8');
  assert.match(routes, /hasPermission\(user, 'bots_manage'\)/);
  assert.match(routes, /app\.get\('\/api\/admin\/bots', requireAdmin/);
  assert.match(routes, /app\.put\('\/api\/admin\/bots', requireAdmin/);
});


test('site identity controls are reached through one Manage Site navigation item', () => {
  assert.match(html, /hasClientPermission\('site_admin'\)\|\|hasClientPermission\('site_identity_manage'\).*adminTab\('site'\)/);
  assert.doesNotMatch(html, /adminTab\('siteidentity'\)/);
  assert.match(html, /siteidentity:hasClientPermission\('site_identity_manage'\)/);
  assert.match(html, /if\(t==='site'&&!me\?\.owner&&!hasClientPermission\('site_admin'\)\)t='siteidentity'/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /site_identity_manage:'رفع واستبدال شعار الموقع وبنر الدخول والصورة الافتراضية'/);
  assert.match(server, /p\.startsWith\('\/api\/admin\/site-assets\/'\)\)return 'site_identity_manage'/);
});

test('site asset routes enforce their dedicated rank permission', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.match(routes, /hasPermission\(req\.user, 'site_identity_manage'\)/);
  assert.match(routes, /app\.post\('\/api\/admin\/site-assets\/:asset'/);
  assert.match(routes, /app\.delete\('\/api\/admin\/site-assets\/:asset'/);
});


test('managed backup snapshots use a dedicated rank permission and visible tab', () => {
  assert.match(html, /adminTab\('backups'\)/);
  assert.match(html, /backups:can\('backup_manage'\)/);
  assert.match(html, /backups:hasClientPermission\('backup_manage'\)/);
  assert.match(html, /\['النسخ الاحتياطية',\['backup_manage'\]\]/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'backup-snapshot-routes.js'), 'utf8');
  assert.match(server, /backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة'/);
  for (const method of ['get','post','delete']) {
    assert.ok(routes.includes("app." + method + "('/api/admin/backup/snapshots"));
  }
});

test('backup permission is included in the versioned rank permission catalogue', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'rank-permission-routes.js'), 'utf8');
  assert.match(server, /permissionSchemaVersion:14/);
  assert.match(routes, /permissionSchemaVersion:14/);
  assert.match(server, /backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة'/);
});

test('admin navigation is a left vertical sidebar with the selected section on the right', () => {
  assert.match(html, /\.overlay\.admin\{display:grid!important;grid-template-columns:minmax\(92px,27%\) minmax\(0,1fr\)/);
  assert.match(html, /\.admin>\.tabs\{grid-column:1!important;grid-row:2!important;display:flex!important;flex-direction:column!important/);
  assert.match(html, /\.admin>\.adminPanel\{grid-column:2!important;grid-row:2!important/);
  assert.match(html, /btn\.classList\.toggle\('active',match\?\.\[1\]===t\)/);
});

test('the in-chat R brand strip is removed while login logo and banner remain managed', () => {
  assert.doesNotMatch(html, /<div class="chatSiteBrand"/);
  assert.doesNotMatch(html, /chatSiteLogoFallback/);
  assert.match(html, /document\.getElementById\('rlSiteLogo'\)/);
  assert.match(html, /document\.getElementById\('rimazSiteBanner'\)/);
  assert.match(html, /uploadSiteAsset\('loginBanner'\)/);
  assert.match(html, /deleteSiteAsset\('loginBanner'\)/);
});
