'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('built-in bot settings remain a distinct entry directly after announcements', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const announcements = tabs.indexOf('announcements');
  const bots = tabs.indexOf('bots');
  assert.ok(announcements >= 0 && bots === announcements + 1);
  assert.match(html, /adminTab\('bots'\)">إدارة البوتات<\/button>/);
  assert.doesNotMatch(html, /adminTab\('bots'\)">الوهمي الناطق/);
});
test('bot tab is permission-filtered in both navigation and route authorization', () => {
  assert.match(html, /bots:can\('bots_manage'\)/);
  assert.match(html, /bots:can\('bots_manage'\)/);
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
  assert.match(html, /bots:can\('bots_manage'\)/);
});

test('bot API independently enforces the rank permission for reads and writes', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'bot-routes.js'), 'utf8');
  assert.match(routes, /hasPermission\(user, 'bots_manage'\)/);
  assert.match(routes, /app\.get\('\/api\/admin\/bots', requireAdmin/);
  assert.match(routes, /app\.put\('\/api\/admin\/bots', requireAdmin/);
});


test('site identity controls are reached through one Manage Site navigation item', () => {
  assert.match(html, /hasClientPermission\('site_admin'\)\|\|hasClientPermission\('site_identity_manage'\).*adminTab\('site'\)/);
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  assert.match(nav, /adminTab\('smileys'\)">إضافات/);
  assert.match(html, /if\(\['siteidentity','roles','siteSmileys'\]\.includes\(match\[1\]\)\)\{btn\.style\.display='none';return;\}/);
  assert.match(html, /siteidentity:can\('site_identity_manage'\)/);
  assert.match(html, /if\(t==='site'&&!me\?\.owner&&!hasClientPermission\('site_admin'\)\)\{if\(hasClientPermission\('site_identity_manage'\)\)t='siteidentity'/);
  assert.match(html, /function adminSiteWorkspaceNav\(\)/);
  assert.ok(html.includes("adminTab(\\'siteidentity\\')"));
  assert.ok(html.includes("adminTab(\\'roles\\')"));
  assert.ok(html.includes("adminTab(\\'siteSmileys\\')"));
  assert.ok(html.includes("adminTab(\\'gifts\\')"));
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /site_identity_manage:'رفع واستبدال شعار الموقع وبنر الدخول والصورة الافتراضية للمستخدم والغرفة'/);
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
  assert.match(html, /backups:can\('backup_manage'\)/);
  assert.match(html, /\['النسخ الاحتياطية',\['backup_manage'\]\]/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'backup-snapshot-routes.js'), 'utf8');
  assert.match(server, /backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة'/);
  for (const method of ['get','post','delete']) {
    assert.ok(routes.includes("app." + method + "('/api/admin/backup/snapshots"));
  }
});

test('rank permission catalogue version advances with new virtual-account capability', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'rank-permission-routes.js'), 'utf8');
  assert.match(server, /permissionSchemaVersion:16/);
  assert.match(routes, /permissionSchemaVersion:16/);
  assert.match(server, /backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة'/);
});

test('admin sidebar visibility and section entry share one permission policy', () => {
  assert.ok(html.includes('function canAccessAdminTab(tab)'));
  assert.ok(html.includes("btn.style.display=canAccessAdminTab(match[1])"));
  assert.ok(html.includes("if(!canAccessAdminTab(t))"));
  assert.ok(html.indexOf("if(!canAccessAdminTab(t))") < html.indexOf("async function adminTab(t)") + 250);
  assert.ok(html.includes("const owner=!!(me?.owner||me?.role==='owner')"));
  assert.ok(!html.includes('const allowedTabs={'));
  assert.ok(html.includes("siteidentity:can('site_identity_manage')"));
  assert.ok(html.includes("backups:can('backup_manage')"));
  assert.ok(html.includes("bots:can('bots_manage')"));
});

test('admin navigation is a left vertical sidebar with the selected section on the right', () => {
  assert.match(html, /\.overlay\.admin\{display:grid!important;grid-template-columns:minmax\(120px,min\(38%,240px\)\) minmax\(0,1fr\)/);
  assert.match(html, /#layer>\.overlay:not\(\.admin\),#layer>\.privateOverlay/);
  assert.match(html, /width:100%!important;max-width:none!important;left:0!important;right:0!important/);
  assert.match(html, /\.admin>\.tabs\{grid-column:1!important;grid-row:2!important;display:flex!important;flex-direction:column!important/);
  assert.match(html, /\.admin>\.adminPanel\{grid-column:2!important;grid-row:2!important/);
  assert.ok(html.includes("const activeTab=(['siteidentity','roles','siteSmileys','gifts'].includes(t))?'site':t"));
  assert.ok(html.includes("btn.classList.toggle('active',match?.[1]===activeTab)"));
  assert.match(html, /hasClientPermission\('audit_view'\)\)\?\`<button class="active" onclick="adminTab\('statuses'\)">الحالات<\/button>/);
  assert.equal((html.match(/onclick="adminTab\('statuses'\)"/g)||[]).length,1);
  assert.match(html, /if\(me\?\.owner\|\|hasClientPermission\('audit_view'\)\)adminTab\('statuses'\);else if\(hasClientPermission\('member_status_manage'\)\|\|hasClientPermission\('users_view'\)\)adminTab\('users'\)/);
  assert.match(html, /<button onclick="adminTab\('audit'\)">السجل<\/button>/);
  assert.match(html, /statuses:can\('audit_view'\)/);
  assert.match(html, /function adminSiteWorkspaceNav\(\)/);
  assert.match(html, /site:can\('site_admin'\)\|\|can\('site_identity_manage'\)\|\|\['rank_assign','rank_art_manage','member_decoration_manage','smileys_manage','gift_catalog_manage','gifts','vip'\]\.some\(can\)/);
  assert.match(html, /if\(\['site','siteidentity','roles','siteSmileys','gifts'\]\.includes\(t\)\)b\.innerHTML=adminSiteWorkspaceNav\(\)\+b\.innerHTML/);
  assert.match(html, /users:can\('users_view'\)\|\|can\('member_status_manage'\)/);
});

test('the in-chat R brand strip is removed while login logo and banner remain managed', () => {
  assert.doesNotMatch(html, /<div class="chatSiteBrand"/);
  assert.doesNotMatch(html, /chatSiteLogoFallback/);
  assert.match(html, /document\.getElementById\('rlSiteLogo'\)/);
  assert.match(html, /document\.getElementById\('rimazSiteBanner'\)/);
  assert.match(html, /uploadSiteAsset\('loginBanner'\)/);
  assert.match(html, /deleteSiteAsset\('loginBanner'\)/);
});

test('room management renders a searchable table and retains permission-gated room actions', () => {
  assert.match(html, /function adminRoomRows\(rows\)/);
  assert.match(html, /function filterAdminRooms\(\)/);
  assert.match(html, /id="roomSearch"/);
  assert.match(html, /adminRoomTable/);
  assert.match(html, /setRoomLock\(/);
  assert.match(html, /setRoomPinned\(/);
  assert.match(html, /deleteRoom\(/);
});

test('admin messages render as a searchable table with deletion controls', () => {
  assert.match(html, /function adminMessageRows\(rows\)/);
  assert.match(html, /function filterAdminMessages\(\)/);
  assert.match(html, /id="messageSearch"/);
  assert.match(html, /adminMessageTable/);
  assert.match(html, /deleteAdminMessage\(/);
});

test('legacy Phone Host core sections keep their recorded vertical order', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const expected = ['audit','statuses','users','moderation','rankpermissions','filter','rooms','shortcuts','subscriptions','messages','site','smileys'];
  const positions = expected.map(tab => tabs.indexOf(tab));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a,b) => a-b));
  assert.match(html, /onclick="closeLayer\(\)">خروج<\/button>/);
});


test('add-on navigation groups rank artwork, gift icons, and smileys under one sidebar entry', () => {
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  assert.ok(!nav.includes("adminTab('roles')"));
  assert.ok(!nav.includes("adminTab('gifts')"));
  assert.ok(html.includes('الرتب وأشكالها'));
  assert.ok(html.includes('شبكة السميلات'));
  assert.ok(html.includes("adminTab('smileys')"));
  assert.ok(html.includes('أيقونات الهدايا'));
  assert.ok(html.includes("const activeTab=(['siteidentity','roles','siteSmileys','gifts'].includes(t))?'site':t"));
  assert.match(html, /if\(\['siteidentity','roles','siteSmileys'\]\.includes\(match\[1\]\)\)\{btn\.style\.display='none';return;\}/);
  assert.match(html, /const smileysPermissions=\['audit_view','audit_clear','chat_filter_manage'/);
  assert.match(html, /const maintenanceNavigation/);
  assert.match(html, /b\.innerHTML=maintenanceNavigation\+backupPanel/);
  assert.match(html, /function adminSiteWorkspaceNav\(\)/);
});


test('virtual-account manager is separate from command bots and uses its own capability', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const users = tabs.indexOf('users');
  const virtualAccounts = tabs.indexOf('virtualaccounts');
  const moderation = tabs.indexOf('moderation');
  const announcements = tabs.indexOf('announcements');
  const bots = tabs.indexOf('bots');
  assert.ok(users >= 0 && virtualAccounts === users + 1 && moderation === virtualAccounts + 1);
  assert.ok(announcements >= 0 && bots === announcements + 1);
  assert.ok(html.includes("virtualaccounts:can('virtual_accounts_manage')"));
  assert.ok(html.includes("virtualaccounts:can('virtual_accounts_manage')"));
  assert.ok(html.includes("t==='virtualaccounts'"));
  assert.ok(html.includes("['الوهمي الناطق',['virtual_accounts_manage']]"));
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'virtual-account-routes.js'), 'utf8');
  assert.ok(server.includes("virtual_accounts_manage:'إدارة الحسابات الوهمية الناطقة'"));
  assert.ok(server.includes("p.startsWith('/api/admin/virtual-accounts'))return 'virtual_accounts_manage'"));
  assert.ok(routes.includes("hasPermission(user, 'virtual_accounts_manage')"));
  assert.ok(routes.includes("app.post('/api/admin/virtual-accounts'"));
  assert.ok(routes.includes("app.patch('/api/admin/virtual-accounts/:id'"));
  assert.ok(routes.includes("app.delete('/api/admin/virtual-accounts/:id'"));
});

test('managed snapshot routes pass the central admin gate with backup_manage instead of site_admin', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const snapshotRule = server.indexOf("if(p==='/api/admin/backup/snapshots'||p.startsWith('/api/admin/backup/snapshots/'))return 'backup_manage';");
  const legacyBackupRule = server.indexOf("if(p.startsWith('/api/admin/backup/'))return 'site_admin';");
  assert.ok(snapshotRule >= 0 && legacyBackupRule > snapshotRule);
});

test('full archive restore endpoints pass the central admin gate with site_admin', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const fullRestoreRule = server.indexOf("if(p.startsWith('/api/admin/restore/full/'))return 'site_admin';");
  const databaseRestoreRule = server.indexOf("if(p.startsWith('/api/admin/restore/database/'))return 'site_admin';");
  assert.ok(fullRestoreRule >= 0 && databaseRestoreRule > fullRestoreRule);
});

test('chat-tools catalog projection receives the site-level gifts module policy', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'chat-tools-routes.js'), 'utf8');
  assert.match(server, /registerChatToolsRoutes\(app,\s*\{[\s\S]*?hasPermission, siteModuleEnabled, uploadSmallImage/);
  assert.match(routes, /siteModuleEnabled\('gifts'\)&&hasPermission\(req\.user,'gifts'\)/);
});


test('add-ons provide a permission-filtered hub to existing maintenance sections without duplicating APIs', () => {
  assert.match(html, /إدارة وصيانة الموقع/);
  assert.match(html, /أدوات الصيانة الموثقة في مكان واحد/);
  assert.match(html, /الأزرار تستخدم الوظائف الأصلية وصلاحيات الخادم/);
  for (const permission of ['audit_view','chat_filter_manage','wall_clear','users_view','backup_manage','site_admin','chat_banners_manage','control_center_manage']) assert.ok(html.includes("hasClientPermission('" + permission + "')"), permission);
  for (const tab of ['audit','filter','wall','users','backups','site','chatbanners','controlcenter']) assert.ok(html.includes("adminTab('" + tab + "')"), tab);
  assert.ok(html.includes("smileys:smileysPermissions.some(can)||wallPermissions.some(can)"));
  assert.ok(html.includes("'smileys_manage'") && html.includes("'audit_view'"));
  assert.ok(html.includes("'audit_view','audit_clear','chat_filter_manage'"));
  assert.ok(html.includes('إدارة الموقع ورابط الإذاعة وبنر الدخول'));
  assert.ok(html.includes('هوية الموقع وبنر الدخول'));
  assert.ok(html.includes('>إدارة الأعضاء</button>'));
  assert.ok(html.includes("clearAdminAuditLogs()"));
  assert.ok(html.includes("adminTab(\\'statuses\\')"));
  assert.ok(html.includes("حذف سجل الحالات"));
  assert.ok(html.includes("هذا هو سجل قسم «الحالات» نفسه"));
  assert.ok(html.indexOf("const loginHistoryActions=[];") < html.indexOf("const auditActions=[];"));
  assert.ok(html.includes("clearChatFilterMonitorLog()"));
  assert.ok(html.includes("deleteChatFilter()"));
  assert.ok(html.includes(">حذف الفلتر</button>"));
  assert.ok(html.includes('adminWallControl(') && html.includes("'clear'"));
  assert.ok(html.includes("await backupSnapshotsEditor()"));
  assert.ok(html.includes("مسح سجل كلمات المراقبة"));
  assert.ok(html.includes("حذف الحائط"));
  assert.ok(html.includes("me?.owner?") && html.includes("تم حذف الحائط بالكامل") && html.includes("تم حذف منشورات الأعضاء"));
  assert.ok(html.includes("تستخدم الوظائف الأصلية وصلاحيات الخادم"));
  assert.ok(html.includes("adminTab('backups')"));
  const addOnsStart = html.indexOf("else if(t==='smileys'){");
  const addOnsEnd = html.indexOf("else if(t==='rooms')", addOnsStart);
  const addOnsSection = html.slice(addOnsStart, addOnsEnd);
  assert.ok(addOnsStart >= 0 && addOnsEnd > addOnsStart);
  assert.equal(addOnsSection.replace('/api/admin/site-settings', '').replace('/api/admin/bots', '').includes('/api/admin/'), false);
});


test('audit-log clearing has its own permission and preserves a durable audit marker', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const permissions = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'rank-permission-routes.js'), 'utf8');
  assert.match(server, /audit_clear:'مسح سجل العمليات مع الاحتفاظ بأثر المسح'/);
  assert.match(server, /if\(p==='\/api\/admin\/audit-logs'\)return req\.method==='DELETE'\?'audit_clear':'audit_view';/);
  assert.match(server, /app\.delete\('\/api\/admin\/audit-logs',requireAdmin/);
  assert.match(server, /db\.adminAuditLogs=\[entry\]/);
  assert.match(server, /action:'مسح سجل العمليات'/);
  assert.match(server, /Admin audit clear save failed/);
  assert.match(permissions, /permissionSchemaVersion:16/);
  assert.match(html, /hasClientPermission\('audit_clear'\)/);
  assert.match(html, /clearAdminAuditLogs\(\)/);
  assert.match(html, /سيبقى أثر واحد يثبت تنفيذ عملية المسح/);
});

 
test('chat-filter monitor log can be cleared through its isolated admin route module with rollback', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'chat-filter-routes.js'), 'utf8');
  assert.ok(server.includes("const { registerChatFilterRoutes } = require('./lib/admin/chat-filter-routes')"));
  assert.ok(server.includes('registerChatFilterRoutes(app,'));
  assert.ok(routes.includes("app.delete('/api/admin/chat-filter/monitor-log', requireAdmin"));
  assert.ok(routes.includes('monitorLog: []'));
  assert.ok(routes.includes('db.chatFilter = previous'));
  assert.ok(routes.includes('Chat filter monitor log clear failed'));
  assert.ok(routes.includes("app.put('/api/admin/chat-filter', requireAdmin"));
  assert.ok(html.includes('clearChatFilterMonitorLog()'));
  assert.ok(html.includes('لن تتغير قوائم الكلمات أو إعدادات الفلتر'));
});


test('reference add-ons expose login-history deletion separately from admin-status clearing', () => {
  assert.match(html, /سجل الدخول/);
  assert.match(html, /onclick="clearLoginHistory\(\)">حذف سجل الدخول/);
  assert.match(html, /onclick="clearAdminAuditLogs\(\)">حذف سجل الحالات/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'login-history-routes.js'), 'utf8');
  assert.match(routes, /app\.delete\('\/api\/admin\/login-history', requireAdmin/);
  assert.match(routes, /const canClear = user => !!\(user && \(isOwner\(user\) \|\| hasPermission\(user, 'audit_clear'\)/);
  assert.match(html, /لا يحذف حسابات الأعضاء أو جلساتهم/);
});


test('reference add-ons radio link uses its own safe site-settings endpoint', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.match(html, /id="addonsRadioStationUrl"/);
  assert.match(html, /onclick="saveRadioStationLink\(\)">ربط/);
  assert.match(html, /api\/admin\/site-settings\/radio/);
  assert.match(routes, /app\.put\('\/api\/admin\/site-settings\/radio', requireAdmin/);
  assert.match(routes, /normalizeRadioStationUrl\(req\.body\.radioStationUrl\)/);
  assert.match(routes, /const nextSettings = \{ \.\.\.\(previousSettings \|\| \{\}\), radioStationUrl \}/);
});


test('ban-list removal controls are visible only with their matching unban permissions', () => {
  assert.ok(html.includes("hasClientPermission('global_ban'))?'style=\"display:none\"':''"));
  assert.ok(html.includes("hasClientPermission('ban_room'))?'style=\"display:none\"':''"));
  assert.match(html, /قد يبقى حظر الاسم فعالاً/);
  assert.match(html, /قد يبقى حظر IP فعالاً/);
});


test('room-ban list unban action passes the stored room instead of prompting for another room', () => {
  assert.match(html, /modUser\('unban',\$\{jsq\(x\.name\)\},\$\{jsq\(x\.room\)\}\)/);
  assert.match(html, /async function modUser\(action,n,roomHint\)/);
  assert.match(html, /const room=roomHint\?String\(roomHint\):prompt/);
});

test('shortcut manager uses a searchable data table while retaining edit and delete actions', () => {
  assert.match(html, /function adminShortcutRows\(rows\)/);
  assert.match(html, /id="shortcutSearch"[^>]*oninput="filterAdminShortcuts\(\)"/);
  assert.match(html, /function filterAdminShortcuts\(\)/);
  assert.match(html, /class="adminDataTable adminShortcutTable"/);
  assert.match(html, /editChatShortcut\(/);
  assert.match(html, /deleteChatTool\('shortcut'/);
});


test('admin content groups flow left-to-right while Arabic controls and text remain right-to-left', () => {
  assert.match(html, /\.admin>\.adminPanel\{[^}]*direction:ltr!important/);
  assert.match(html, /\.adminPanel :is\(input,textarea,select,button,th,td,p,span,label,strong,small,h1,h2,h3,h4\)\{direction:rtl!important\}/);
  assert.match(html, /\.adminPanel \.adminDataTable\{direction:ltr!important\}/);
  assert.match(html, /\.adminPanel \.adminDataTable th,\.adminPanel \.adminDataTable td\{text-align:right!important;direction:rtl!important\}/);
  assert.match(html, /\.admin>\.tabs\{grid-column:1!important;grid-row:2!important;display:flex!important;flex-direction:column!important/);
  assert.match(html, /\.admin \.tabs button\{[^}]*text-align:right!important/);
  assert.match(html, /\.overlay:not\(\.admin\)/);
});


test('reference default room image has its own upload/delete route and is used only as a room fallback', () => {
  assert.match(html, /siteAsset-defaultRoomImage/);
  assert.match(html, /uploadSiteAsset\('defaultRoomImage'\)/);
  assert.match(html, /deleteSiteAsset\('defaultRoomImage'\)/);
  assert.match(html, /defaultRoomImageUrl/);
  assert.match(html, /r\.image\|\|DEFAULT_ROOM_IMAGE_URL/);
  assert.match(html, /profileRoom\?\.image\|\|DEFAULT_ROOM_IMAGE_URL/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.match(routes, /defaultRoomImage: 'defaultRoomImageUrl'/);
});


test('reference repeat-count control is present in Add-ons and protected by bots_manage', () => {
  assert.match(html, /عدد مرات التكرار/);
  assert.match(html, /saveAddonRepeatLimit/);
  assert.match(html, /api\/admin\/bots\/repeat-limit/);
  assert.match(html, /'bots_manage'\];/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'bot-routes.js'), 'utf8');
  assert.match(routes, /app\.put\('\/api\/admin\/bots\/repeat-limit'/);
});
