'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('bot management is a first-class admin tab directly after announcements', () => {
  const announcements = html.indexOf("adminTab('announcements')");
  const bots = html.indexOf("adminTab('bots')");
  const ads = html.indexOf("adminTab('ads')");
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


test('admin-assigned member banner has a dedicated rank permission and active profile controls', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /member_banner_manage:'رفع وإزالة بنر خارجي لعضو محدد'/);
  assert.match(html, /\['بنرات الأعضاء',\['member_banner_manage'\]\]/);
  assert.match(html, /can\('member_banner_manage'\).*adminUploadMemberBanner/);
  assert.match(html, /adminDeleteMemberBanner/);
  assert.match(html, /function personalBannerIdentity\(profile,name,badge='',keepName=false,extraClass=''\)\{const p=profile\|\|\{\},label=String\(name\|\|''\),banner=p\.adminBanner\|\|p\.banner\|\|p\.rankBanner/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'member-decoration-routes.js'), 'utf8');
  assert.match(routes, /app\.post\('\/api\/admin\/member-banner\/:name'/);
  assert.match(routes, /app\.delete\('\/api\/admin\/member-banner\/:name'/);
  assert.match(routes, /hasPermission\(user, 'member_banner_manage'\)/);
});
