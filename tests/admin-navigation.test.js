'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('built-in bot settings are nested under additions, not a first-level sidebar item', () => {
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  assert.doesNotMatch(nav, /adminTab\('bots'\)/);
  assert.ok(html.includes("onclick=\"adminTab('bots')\">إدارة البوتات</button>"));
  assert.doesNotMatch(html, /adminTab\('bots'\)">الوهمي الناطق/);
});
test('bot tab is permission-filtered and the rendered maintenance navigation is included under additions', () => {
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.match(html, /t==='bots'\)\{if\(!me\?\.owner&&!hasClientPermission\('bots_manage'\)\)/);
});

test('maintenance exposes one login-history delete action beside its view shortcut', () => {
  const start = html.indexOf('const maintenanceCards=[];');
  const end = html.indexOf("const auditActions=[];", start);
  const loginHistory = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.equal((loginHistory.match(/clearLoginHistory\(\)/g)||[]).length, 0);
  const actionsStart = html.indexOf('const loginActions=[];', end);
  const actionsEnd = html.indexOf('const filterActions=[];', actionsStart);
  const actions = html.slice(actionsStart, actionsEnd);
  assert.equal((actions.match(/clearLoginHistory\(\)/g)||[]).length, 1);
  assert.match(actions, /عرض سجل الدخول/);
});

test('maintenance repeat limit cannot be saved until the persisted value loads', () => {
  const start = html.indexOf('let antiSpamRepeatLimitLoaded=false;');
  const end = html.indexOf('const PROFILE_EXTRA_COLORS=', start);
  const loader = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(html, /id="maintenanceRepeatLimit"[^>]*disabled/);
  assert.match(loader, /antiSpamRepeatLimitLoaded=false/);
  assert.match(loader, /input\.disabled=true/);
  assert.match(loader, /antiSpamRepeatLimitLoaded=true/);
  assert.match(loader, /if\(!antiSpamRepeatLimitLoaded\)return toast/);
  assert.match(loader, /تعذر تحميل القيمة؛ أعد فتح الصيانة/);
});

test('saving bot toggles preserves the repeat limit configured in Maintenance', () => {
  const start = html.indexOf('async function saveBotsPanel()');
  const end = html.indexOf('\nasync function loadAntiSpamRepeatLimit()', start);
  const save = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(save, /const current=await api\('\/api\/admin\/bots'\)/);
  assert.match(save, /const configuredRepeatLimit=Number\(current\.bots\?\.antiSpam\?\.repeatLimit\)/);
  assert.match(save, /antiSpam:\{enabled:!!document\.getElementById\('botAntiSpamEnabled'\)\?\.checked,repeatLimit\}/);
  assert.doesNotMatch(save, /repeatLimit:Number\(document\.getElementById\('botRepeatLimit'/);
});

test('bot editor is rendered inside the admin panel and saves back to that tab', () => {
  assert.match(html, /function adminBotsPanel\(settings\)/);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.match(html, /await adminTab\('bots'\)/);
  assert.doesNotMatch(html, /openBotsPanel/);
});


test('bot permission follows the existing rank-permission editor flow', () => {
  assert.match(html, /\['البوتات',\['bots_manage'\]\]/);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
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
  assert.match(html, /siteidentity:can\('site_identity_manage'\)/);
  assert.match(html, /if\(t==='site'&&!me\?\.owner&&!hasClientPermission\('site_admin'\)\)t='siteidentity'/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /site_identity_manage:'رفع واستبدال شعار الموقع وبنر الدخول والصورة الافتراضية'/);
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.match(permissionMap, /p\.startsWith\('\/api\/admin\/site-assets\/'\)\)return 'site_identity_manage'/);
});

test('site asset routes enforce their dedicated rank permission', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.match(routes, /hasPermission\(req\.user, 'site_identity_manage'\)/);
  assert.match(routes, /app\.post\('\/api\/admin\/site-assets\/:asset'/);
  assert.match(routes, /app\.delete\('\/api\/admin\/site-assets\/:asset'/);
});


test('managed backup snapshots use a dedicated rank permission and visible tab', () => {
  assert.match(html, /adminTab\('backups'\)/);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.match(html, /\['النسخ الاحتياطية',\['backup_manage'\]\]/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'backup-snapshot-routes.js'), 'utf8');
  assert.match(server, /backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة'/);
  for (const method of ['get','post','delete']) {
    assert.ok(routes.includes("app." + method + "('/api/admin/backup/snapshots"));
  }
});

test('rank permission catalogue version advances with nickname reveal and member points', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'rank-permission-routes.js'), 'utf8');
  assert.match(server, /permissionSchemaVersion:22/);
  assert.match(routes, /permissionSchemaVersion:22/);
  assert.match(server, /member_nicknames_view:'كشف النكات'/);
  assert.match(server, /member_points_manage:'تعديل نقاط الأعضاء'/);
  assert.match(server, /member_nicknames_log_clear:'مسح سجل كشف الأسماء'/);
  assert.match(server, /memberPointsPermissionMigrationVersion=1/);
  assert.match(server, /memberNicknameLogClearPermissionMigrationVersion=1/);
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.match(permissionMap, /req\.body\?\.field==='points'\?'member_points_manage'/);
  assert.match(permissionMap, /member-nickname-reveal-log'&&req\.method==='DELETE'\)return 'member_nicknames_log_clear'/);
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
  assert.ok(html.includes('users:memberPermissions.some(can)'));
  assert.ok(html.includes("'member_nicknames_log_clear']"));
});

test('admin room action declarations remain valid after editor refactors', () => {
  assert.match(html, /async function setRoomPinned\(id,name,pinned\)/);
  assert.match(html, /async function deleteRoomFromEditor\(id\)/);
  assert.doesNotMatch(html, /async function setRoomPinned\(async function/);
  assert.doesNotMatch(html, /async function deleteRoomFromEditor\(async function/);
});

test('admin navigation is a left vertical sidebar with the selected section on the right', () => {
  assert.ok(html.includes('.overlay.admin{position:fixed!important;display:grid!important;grid-template-columns:minmax(82px,min(23%,130px)) minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important'));

  assert.match(html, /\.admin>\.tabs\{grid-column:1!important;grid-row:1!important;display:flex!important;flex-direction:column!important/);
  assert.match(html, /\.admin>\.tabs\{[^}]*background:#fff!important;border-right:1px solid #8c969e!important/);
  assert.match(html, /\.admin \.tabs button\{[^}]*min-height:46px!important[^}]*padding:9px 7px!important[^}]*font-size:12px!important/);
  assert.match(html, /\.admin \.tabs button:last-child\{[^}]*background:#080808!important;color:#fff!important/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard h3,.admin>\.adminPanel \.adminCard h4\{[^}]*background:#356f96;color:#fff/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard button:not\(\.plain\)\{[^}]*background:linear-gradient\(#61b8d3,#238eaf\)/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard button\.red\{[^}]*background:linear-gradient\(#e36a6a,#b52c2c\)/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard table th\{background:#5d91e8;color:#fff;border-color:#263b5a;text-align:center/);

  assert.match(html, /\.admin>\.adminPanel\{grid-column:2!important;grid-row:1!important/);
  assert.match(html, /\.admin \.tabs button\{[^}]*text-align:left!important;direction:ltr!important/);
  assert.match(html, /\.admin>\.adminPanel\{[^}]*direction:ltr!important/);
  assert.match(html, /\.admin>\.adminPanel \.adminGrid\{direction:ltr\}/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard :is\(h3,h4,p,label,th,td\)\{direction:rtl;text-align:right\}/);
  assert.ok(html.includes("const activeTab=(t==='roles'||t==='gifts')?'smileys':t"));
  assert.ok(html.includes("btn.classList.toggle('active',match?.[1]===activeTab)"));
  assert.match(html, /<button class="active" onclick="adminTab\('audit'\)">الحالات<\/button>/);
  assert.equal((html.match(/onclick="adminTab\('statuses'\)"/g)||[]).length,0);
  assert.match(html, /if\(me\?\.owner\|\|hasClientPermission\('site_admin'\)\)adminTab\('loginhistory'\);else if\(hasClientPermission\('audit_view'\)\)adminTab\('audit'\)/);
  assert.match(html, /<button onclick="adminTab\('loginhistory'\)">السجل<\/button>/);
});

test('the in-chat R brand strip is removed while login logo and banner remain managed', () => {
  assert.doesNotMatch(html, /<div class="chatSiteBrand"/);
  assert.doesNotMatch(html, /chatSiteLogoFallback/);
  assert.ok(html.includes("document.getElementById('rlSiteLogo')"));
  assert.ok(html.includes("document.getElementById('rimazSiteBanner')"));
  assert.ok(html.includes("siteAssetField('loginBanner'"));
  assert.ok(html.includes('function uploadSiteAsset(asset)'));
  assert.ok(html.includes('function deleteSiteAsset(asset)'));
});

test('legacy Phone Host core sections keep their recorded vertical order', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const expected = ['loginhistory','audit','users','virtualaccounts','moderation','rankpermissions','filter','rooms','shortcuts','subscriptions','messages','site','smileys'];
  const positions = expected.map(tab => tabs.indexOf(tab));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a,b) => a-b));
  assert.match(html, /onclick="closeLayer\(\)">خروج<\/button>/);
});


test('reference Extensions screen keeps static gift icons, smileys, then Maintenance in one scroll', () => {
  const start = html.indexOf("else if(t==='smileys'){");
  const end = html.indexOf("else if(t==='rooms')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const render = section.slice(section.indexOf('b.innerHTML='));
  assert.ok(render.startsWith('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.ok(section.includes('const rankArtPanel=await adminRankArtManager()'));
  assert.ok(section.includes('adminReferenceGiftIconGrid(d)'));
  assert.ok(section.includes('adminSmileys(d)'));
  assert.ok(section.includes("adminTab('bots')"));

});


test('virtual-account manager is separate from command bots and uses its own capability', () => {
  const tabs = [...html.matchAll(/<button[^>]*onclick="adminTab\('([^']+)'\)"[^>]*>/g)].map(match => match[1]);
  const users = tabs.indexOf('users');
  const virtualAccounts = tabs.indexOf('virtualaccounts');
  const moderation = tabs.indexOf('moderation');
  assert.ok(users >= 0 && virtualAccounts === users + 1 && moderation === virtualAccounts + 1);
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  assert.doesNotMatch(html.slice(navStart, navEnd), /adminTab\('bots'\)/);
  assert.match(html, /adminTab\('bots'\)">إدارة البوتات/);
  assert.ok(html.includes("virtualaccounts:can('virtual_accounts_manage')"));
  assert.ok(html.includes("virtualaccounts:can('virtual_accounts_manage')"));
  assert.ok(html.includes("t==='virtualaccounts'"));
  assert.ok(html.includes("['الوهمي الناطق',['virtual_accounts_manage']]"));
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'virtual-account-routes.js'), 'utf8');
  assert.ok(server.includes("virtual_accounts_manage:'إدارة الحسابات الوهمية الناطقة'"));
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.ok(permissionMap.includes("p.startsWith('/api/admin/virtual-accounts'))return 'virtual_accounts_manage'"));
  assert.ok(routes.includes("hasPermission(user, 'virtual_accounts_manage')"));
  assert.ok(routes.includes("app.post('/api/admin/virtual-accounts'"));
  assert.ok(routes.includes("app.patch('/api/admin/virtual-accounts/:id'"));
  assert.ok(routes.includes("app.delete('/api/admin/virtual-accounts/:id'"));
});

test('managed snapshot routes pass the central admin gate with backup_manage instead of site_admin', () => {
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  const snapshotRule = permissionMap.indexOf("if(p==='/api/admin/backup/snapshots'||p.startsWith('/api/admin/backup/snapshots/'))return 'backup_manage';");
  const legacyBackupRule = permissionMap.indexOf("if(p.startsWith('/api/admin/backup/'))return 'site_admin';");
  assert.ok(snapshotRule >= 0 && legacyBackupRule > snapshotRule);
});

test('full archive restore endpoints pass the central admin gate with site_admin', () => {
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  const fullRestoreRule = permissionMap.indexOf("if(p.startsWith('/api/admin/restore/full/'))return 'site_admin';");
  const databaseRestoreRule = permissionMap.indexOf("if(p.startsWith('/api/admin/restore/database/'))return 'site_admin';");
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
  assert.match(html, /class="adminMaintenanceSequence"/);
  assert.match(html, /const maintenanceSequence=\[loginCard,auditCard,filterCard,nicknameCard,wallCard,bannerCard,backupPanel,repeatCard,radioCard,siteCard,databaseCard\]/);
  for (const permission of ['audit_view','chat_filter_manage','wall_clear','users_view','backup_manage','site_admin','chat_banners_manage','control_center_manage']) assert.ok(html.includes("hasClientPermission('" + permission + "')"), permission);
  for (const tab of ['audit','filter','wall','users','backups','site','chatbanners','controlcenter']) assert.ok(html.includes("adminTab('" + tab + "')"), tab);
  assert.ok(html.includes("smileys:smileysPermissions.some(can)||wallPermissions.some(can)"));
  assert.ok(html.includes("'smileys_manage'") && html.includes("'audit_view'"));
  assert.ok(html.includes("'audit_view','audit_clear','chat_filter_manage'"));
  assert.ok(html.includes('إدارة الموقع وبنر الدخول'));
  assert.ok(html.includes('هوية الموقع وبنر الدخول'));
  assert.ok(html.includes('>إدارة الأعضاء</button>'));
  assert.ok(html.includes("clearAdminAuditLogs()"));
  assert.ok(html.includes("حذف سجل الدخول"));
  assert.ok(html.includes("loginActions.push"));
  assert.ok(html.includes("onclick=\"clearLoginHistory()\""));
  assert.ok(html.includes("const loginActions=[]"));
  assert.ok(html.includes("hasClientPermission('site_admin')"));
  assert.ok(html.includes("clearLoginHistory()"));
  assert.ok(html.includes('حذف سجل الدخول'));
  assert.ok(html.includes("clearChatFilterMonitorLog()"));
  assert.ok(html.includes('adminWallControl(') && html.includes("'clear'"));
  assert.ok(html.includes("await backupSnapshotsEditor()"));
  assert.ok(html.includes("مسح سجل كلمات المراقبة"));
  assert.ok(html.includes("حذف منشورات الحائط"));
  assert.ok(html.includes("أدوات إدارية إضافية"));
  assert.ok(html.includes("adminTab('backups')"));
  const addOnsStart = html.indexOf("else if(t==='smileys'){");
  const addOnsEnd = html.indexOf("else if(t==='rooms')", addOnsStart);
  const addOnsSection = html.slice(addOnsStart, addOnsEnd);
  assert.ok(addOnsStart >= 0 && addOnsEnd > addOnsStart);
  assert.equal(addOnsSection.split("api('/api/admin/").length - 1, 1, 'only the existing read-only health request belongs in the maintenance hub');
  assert.ok(addOnsSection.includes("api('/api/admin/health')"));
});


test('audit-log clearing has its own permission and preserves a durable audit marker', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const permissions = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'rank-permission-routes.js'), 'utf8');
  assert.match(server, /audit_clear:'مسح سجل العمليات مع الاحتفاظ بأثر المسح'/);
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.match(permissionMap, /if\(p==='\/api\/admin\/audit-logs'\)return req\.method==='DELETE'\?'audit_clear':'audit_view';/);
  assert.match(server, /app\.delete\('\/api\/admin\/audit-logs',requireAdmin/);
  assert.match(server, /db\.adminAuditLogs=\[entry\]/);
  assert.match(server, /action:'مسح سجل العمليات'/);
  assert.match(server, /Admin audit clear save failed/);
  assert.match(permissions, /permissionSchemaVersion:22/);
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

 
test('admin panel is fixed to the full viewport and section content enters from left to right', () => {
  assert.ok(html.includes('.overlay.admin{position:fixed!important;display:grid!important;'));
  assert.ok(html.includes('width:100%!important;max-width:100vw!important'));
  assert.ok(html.includes('@keyframes rimazAdminPanelEnterFromLeft'));
  assert.ok(html.includes('animation:rimazAdminPanelEnterFromLeft'));
  assert.ok(html.includes('prefers-reduced-motion:reduce'));
});

test('admin content grids adapt to available width while preserving the single-column phone reference', () => {
  assert.ok(html.includes('.adminPanel .adminGrid:not(.shortcutEditorGrid){grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}'));
  assert.ok(html.includes('.admin>.adminPanel #permissionChecks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:0 8px;align-items:start}'));
  assert.ok(html.includes('.admin>.adminPanel .rankQuotaRows{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:5px;margin:8px 0}'));
  assert.ok(html.includes('.admin>.adminPanel .adminCard .virtualAccountForm{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:7px;width:100%;max-width:100%;margin:8px 0}'));
  assert.ok(html.includes('.admin>.adminPanel .siteSettingsFields>.adminGrid{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:6px}'));
  assert.ok(html.includes('.admin>.adminPanel .siteSettingsFields .adminCard>.adminGrid{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:5px}'));
  assert.ok(!html.includes('.adminPanel .adminGrid:not(.shortcutEditorGrid){grid-template-columns:repeat(3,minmax(0,1fr))}'));
});


test('legacy Messages section uses the reference composer/table and preserves message deletion', () => {
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  assert.ok(nav.includes("adminTab('messages')" + String.fromCharCode(34) + ">الرسائل</button>"));
  assert.ok(!nav.includes("adminTab('welcome')"));
  assert.ok(html.includes("messages:can('messages_delete')||can('welcome_manage')"));
  assert.ok(html.includes("async function adminMessagesPanel(d)"));
  assert.ok(html.includes("sections.push(await adminMessagesEditor())"));
  assert.ok(html.includes("function adminMessagesEditor()"));
  assert.ok(html.includes("function adminMessageAdd(kind)"));
  assert.ok(html.includes("function saveAdminMessages()"));
  assert.ok(html.includes("إضافة إلى رسائل الترحيب"));
  assert.ok(html.includes("إضافة إلى الرسائل اليومية"));
  assert.ok(html.includes("await adminTab('messages')"));
});

test('legacy سجل and الحالات map to login history and admin operation history', () => {
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  assert.ok(nav.includes("adminTab('loginhistory')" + String.fromCharCode(34) + ">السجل</button>"));
  assert.ok(nav.includes("adminTab('audit')" + String.fromCharCode(34) + ">الحالات</button>"));
  assert.ok(!nav.includes("adminTab('statuses')"));
  assert.ok(html.includes("loginhistory:can('site_admin')"));
  assert.ok(html.includes("audit:can('audit_view')"));
  assert.ok(html.includes("if(t==='loginhistory'){b.innerHTML=await loginHistoryEditor();return;}"));
  assert.ok(html.includes("async function loginHistoryEditor()"));
  assert.ok(html.includes("function adminMemberStatusCard()"));
  assert.ok(html.includes("membertools:can('avatar_delete')||can('member_ip')||can('member_status_manage')"));
  assert.ok(html.includes("b.innerHTML+=adminMemberStatusCard()"));
  assert.ok(html.includes("clearLoginHistory()"));
  assert.ok(!html.includes("loginHistoryRows(logs)"));
});


test('first-level admin navigation matches the reference list and keeps secondary tools nested', () => {
  const navStart = html.indexOf('<div class="tabs">', html.indexOf('async function openAdmin()'));
  const navEnd = html.indexOf('</div><div id="adminBody"', navStart);
  const nav = html.slice(navStart, navEnd);
  const labels = [...nav.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(match => match[1].trim());
  const expected = ['السجل','الحالات','الأعضاء','الوهمي الناطق','الحظر','الصلاحيات','فلتر','الغرف','الاختصارات','الاشتراكات','الرسائل','إدارة الموقع','إضافات','خروج'];
  assert.deepEqual(labels, expected);
  for (const extra of ['الرئيسية','اللايكات','نقل زائر أو عضو','الإعلانات','إدارة البوتات','الحملات الإعلانية','مركز التحكم','بنرات الدردشة','أدوات الأعضاء','الحائط','الإحصائيات','صحة الخادم','النسخ المحفوظة']) {
    assert.ok(!labels.includes(extra), 'secondary section must not appear as a first-level item: ' + extra);
  }
});


test('reference status log displays operation, member, second member, room and paginates', () => {
  assert.ok(html.includes('<th>الحالة</th><th>العضو</th><th>العضو الثاني</th><th>الغرفة</th>'));
  assert.ok(html.includes('function changeAdminAuditPage(delta)'));
  assert.ok(html.includes('onclick="changeAdminAuditPage(1)"'));
  assert.ok(html.includes('x.secondMember'));
  assert.ok(html.includes('x.room'));
});


test('room administration follows the reference three-column room, owner, settings table', () => {
  const start = html.indexOf("else if(t==='rooms')");
  const end = html.indexOf("else if(t==='welcome')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(section.includes('<th>الغرفة</th><th>صاحب الغرفة</th><th>إعدادات</th>'));
  assert.match(section, /esc\(r\.owner\|\|'—'\)/);
  assert.ok(section.includes('adminRoomSettingsTitle">الصورة</b>'));
  assert.match(section, /uploadRoomImage\(/);
  assert.match(section, /deleteRoomImage\(/);
  for (const action of ['setRoomLock','removeRoomLock','editRoom','setRoomPinned','deleteRoom']) assert.ok(section.includes(action), action);
  assert.match(section, /room_image_manage/);
});

test('reference message editor provides one composer, two category actions and a three-column message table', () => {
  assert.match(html, /function adminMessagesEditor\(\)/);
  assert.match(html, /إضافة إلى رسائل الترحيب/);
  assert.match(html, /إضافة إلى الرسائل اليومية/);
  assert.ok(html.includes('<th>التصنيف</th><th>العنوان</th><th>الرسالة</th>'));
  assert.match(html, /function adminMessageAdd\(kind\)/);
  assert.match(html, /function saveAdminMessages\(\)/);
  assert.match(html, /dailyMessageIntervalMinutes/);
});

test('latest managed snapshot restore is a previewed site-admin action, not a one-click destructive restore', () => {
  assert.match(html, /previewLatestManagedSnapshotRestore\(\)/);
  assert.match(html, /confirmLatestManagedSnapshotRestore\(\)/);
  assert.match(html, /معاينة استعادة أحدث نسخة محفوظة/);
  assert.match(html, /api\('\/api\/admin\/backup\/snapshots'\)/);
  assert.match(html, /api\/admin\/backup\/snapshots\/.*\/download/);
  assert.match(html, /api\/admin\/restore\/database\/preview/);
  assert.match(html, /api\/admin\/restore\/database\/confirm/);
  assert.match(html, /ستُستبدل قاعدة البيانات فقط/);
  assert.match(html, /hasClientPermission\('site_admin'\)/);
  const snapshotEditor=html.slice(html.indexOf('async function backupSnapshotsEditor'),html.indexOf('async function backupAdministrationEditor'));
  assert.match(snapshotEditor, /id="latestSnapshotRestorePreview"/);
  assert.equal((html.match(/id="latestSnapshotRestorePreview"/g)||[]).length,1);
});

test('maintenance backup controls and database rows follow the reference while preserving safe restore flow', () => {
  assert.ok(html.includes("await backupSnapshotsEditor({compact:true})"));
  const start=html.indexOf('async function backupSnapshotsEditor');
  const end=html.indexOf('async function backupAdministrationEditor',start);
  const editor=html.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(editor,/options=\{\}/);
  assert.match(editor,/compact\?'إنشاء نسخة احتياطي':'＋ إنشاء نسخة جديدة الآن'/);
  assert.match(editor,/compact\?'استعادة آخر نسخة احتياطي':'معاينة استعادة أحدث نسخة محفوظة'/);
  assert.match(editor,/compact\?'＋':'＋ استعادة'/);
  assert.match(editor,/compact\?'🗑':'حذف'/);
  assert.ok(editor.includes("compact?'':'<br><small>'+((Number(item.sizeBytes)||0)/1048576).toFixed(2)+' MB</small>')"), 'full backup rows show size while compact maintenance rows stay minimal');
  assert.match(editor, /title=\"'\+esc\(item\.id\)\+'\"/);
  assert.match(editor, /<td style=\"direction:ltr;overflow-wrap:anywhere\"><small title=/);
  assert.ok(!editor.includes("'<td>#'+index"));
  assert.match(editor,/previewLatestManagedSnapshotRestore/);
  assert.match(editor,/deleteManagedDatabaseSnapshot/);
  assert.match(editor,/downloadManagedDatabaseSnapshot/);
  assert.match(editor,/compact\?'':'<button class="plain"/);
  assert.match(editor,/لا يتم استبدال قاعدة البيانات إلا بعد فحص النسخة وتأكيد الاستعادة/);
});

test('changing a selected backup invalidates its previous preview and ignores stale preview responses', () => {
  assert.match(html, /onchange="resetDatabaseRestorePreview\(\)"/);
  assert.match(html, /onchange="resetFullBackupRestorePreview\(\)"/);
  assert.match(html, /function resetDatabaseRestorePreview\(\)/);
  assert.match(html, /function resetFullBackupRestorePreview\(\)/);
  assert.match(html, /generation!==databaseRestorePreviewGeneration/);
  assert.match(html, /generation!==fullBackupRestorePreviewGeneration/);
  assert.match(html, /document\.getElementById\('databaseRestoreFile'\)\?\.files\?\.\[0\]!==file/);
  assert.match(html, /document\.getElementById\('fullBackupRestoreFile'\)\?\.files\?\.\[0\]!==file/);
});

test('member administration searches latest login activity by member, masked IP and device', () => {
  assert.ok(html.includes('function adminMemberActivityRows(rows)'));
  assert.ok(html.includes('function filterMemberActivity()'));
  assert.ok(html.includes('function changeMemberActivityPage(delta)'));
  assert.ok(html.includes('ابحث باسم العضو أو IP أو الجهاز'));
  assert.ok(html.includes("hasClientPermission('member_ip')"));
  assert.ok(html.includes('window.adminMemberActivity=Array.isArray(d.memberActivity)?d.memberActivity:[]'));
});

test('admin operation history displays and exports the privacy-reduced IP field', () => {
  assert.ok(html.includes('<th>IP مخفي</th>'));
  assert.ok(html.includes('<td>${cell(x.ip)}</td>'));
  assert.ok(html.includes('x.room,x.ip'));
  assert.ok(html.includes("'IP مخفي'"));
});

test('login history matches the reference status/member/decoration/IP table with search and pagination', () => {
  assert.ok(html.includes("x.status==='failed'?'محاولة تخمين رقم سري'"));
  assert.ok(html.includes('<th>الحالة</th><th>العضو</th><th>الزخرفة</th><th>الآي بي</th>'));
  assert.ok(html.includes('function changeLoginHistoryPage(delta)'));
  assert.ok(html.includes('onclick="changeLoginHistoryPage(1)"'));
  assert.ok(html.includes('[x.name,x.decoration,x.type,x.mode,x.status,x.clientIp,x.ip,x.agent]'));
  assert.ok(html.includes('x.clientIp||x.ip'));
  assert.ok(html.includes("'النتيجة'"));
  assert.ok(html.includes("x.status==='failed'?'فشل':'نجاح'"));
  assert.ok(html.includes('عنوان IP الكامل'));
});

test('rank editor exposes owner-only rank order, name and icon fields', () => {
  assert.ok(html.includes("async function saveRankDefinition(id,returnTab='roles')"));
  assert.ok(html.includes("api('/api/admin/ranks/'+encodeURIComponent(id)"));
  assert.ok(html.includes('id="rankLevel-${esc(r.id)}"'));
  assert.ok(html.includes('id="rankName-${esc(r.id)}"'));
  assert.ok(html.includes('id="rankIcon-${esc(r.id)}"'));
  assert.ok(html.includes('id="rankArtChoice-${esc(r.id)}"'));
  assert.ok(html.includes('async function saveRankArtworkForRank(rank)'));
  assert.ok(html.includes('id="rankArtPicker-${esc(r.id)}"'));
  assert.ok(html.includes('function selectRankArtworkForRank(rank,artId)'));
  assert.ok(html.includes("(me?.owner||me?.role==='owner')?`<div class=\"adminGrid\""));
  assert.ok(html.includes('تغيير الترتيب يؤثر على ترتيب ظهور الرتب وعلى حماية الرتب الأعلى'));
});

test('backup administration exposes existing download and two-stage restore flows with separate permissions', () => {
  assert.match(html, /async function backupAdministrationEditor\(\)/);
  assert.match(html, /onclick="downloadDatabaseBackup\(\)"/);
  assert.match(html, /onclick="downloadFullBackup\(\)"/);
  assert.match(html, /id="databaseRestoreFile" type="file"/);
  assert.match(html, /onclick="previewDatabaseRestore\(\)"/);
  assert.match(html, /id="fullBackupRestoreFile" type="file"/);
  assert.match(html, /onclick="previewFullBackupRestore\(\)"/);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.match(html, /if\(t==='backups'\)\{b\.innerHTML=await backupAdministrationEditor\(\);return;\}/);
  const editor = html.slice(html.indexOf('async function backupAdministrationEditor'), html.indexOf('async function createManagedDatabaseSnapshot'));
  assert.match(editor, /hasClientPermission\('site_admin'\)/);
  assert.match(editor, /hasClientPermission\('backup_manage'\)/);
  assert.match(editor, /await backupSnapshotsEditor\(\)/);
});

test('maintenance panel exposes a validated anti-spam repeat setting backed by bot settings API', () => {
  assert.match(html, /id="maintenanceRepeatLimit" type="number" min="1" max="20"/);
  assert.match(html, /onclick="saveAntiSpamRepeatLimit\(\)"/);
  assert.match(html, /label for="maintenanceRepeatLimit"[^>]*>عدد مرات التكرار<\/label>/);
  assert.match(html, /onclick="saveAntiSpamRepeatLimit\(\)">تعديل<\/button>/);
  assert.ok(html.includes("const repeatCard=takeMaintenanceCard('maintenanceRepeatLimit')"));
  assert.match(html, /function saveAntiSpamRepeatLimit\(\)/);
  assert.match(html, /api\('\/api\/admin\/bots'\)/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /repeatLimit:Number\.isSafeInteger\(repeatLimit\).*repeatLimit:3/);
});


test('subscription history matches the reference member, decoration, duration and remaining-days columns', () => {
  assert.ok(html.includes('<th>الاشتراك</th><th>العضو</th><th>الزخرفة</th><th>المدة</th><th>الأيام المتبقية</th><th>الإجراء</th>'));
  assert.ok(html.includes('Number(x.durationDays)||0'));
  assert.ok(html.includes('Number(x.remainingDays)||0'));
  assert.ok(html.includes('x.decoration||x.name'));
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'subscription-routes.js'), 'utf8');
  assert.ok(routes.includes('remainingDays: item.status'));
  assert.ok(routes.includes('durationDays,'));
  assert.ok(routes.includes('decoration: String(db.profiles?.[item.name]?.displayName'));
});


test('virtual-account editor matches reference status, room, color, country and IP fields', () => {
  assert.ok(html.includes('id="virtualStatusText" maxlength="100" placeholder="الحالة"'));
  assert.ok(html.includes('id="virtualIp" maxlength="45" placeholder="IP (اختياري)"'));
  assert.ok(html.includes('<th>الصورة</th><th>الاسم</th><th>الرتبة</th><th>الدولة</th><th>الغرفة</th><th>الآي بي</th>'));
  assert.ok(html.includes('<select id="virtualRank" aria-label="الرتبة">'));
  assert.ok(html.includes("rankId:document.getElementById('virtualRank')?.value||'none'"));
  assert.ok(html.includes('statusText:document.getElementById(\'virtualStatusText\')?.value'));
  assert.ok(html.includes('ip:document.getElementById(\'virtualIp\')?.value'));
  const policy = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'virtual-account-policy.js'), 'utf8');
  assert.ok(policy.includes('net.isIP(ip)'));
  assert.ok(policy.includes('statusText'));
});


test('shortcut editor and saved list match the reference shortcut/decoration/delete table', () => {
  assert.ok(html.includes('placeholder="الاختصار \\\\ س1"'));
  assert.ok(html.includes('placeholder="الزخرفة \\\\ السلام عليكم"'));
  assert.ok(html.includes('<th>الاختصار</th><th>الزخرفة</th><th>حذف</th>'));
  assert.ok(html.includes("deleteChatTool('shortcut'"));
});


test('filter page matches the reference three add actions and classification/word/delete table', () => {
  assert.ok(html.includes('placeholder="اضافة كلمة لموقع"'));
  assert.ok(html.includes("adminFilterAdd(\\'allowed\\')"));
  assert.ok(html.includes("adminFilterAdd(\\'blocked\\')"));
  assert.ok(html.includes("adminFilterAdd(\\'monitored\\')"));
  assert.ok(html.includes('<th>التصنيف</th><th>الكلمة</th><th>حذف</th>'));
  assert.ok(html.includes('adminFilterDelete('));
  assert.ok(html.includes("api('/api/admin/chat-filter'"));
  assert.ok(html.includes('window.adminCachedData.chatFilter=window.adminFilterState'));
});


test('site add-ons include the default room image asset and room cards use it as fallback', () => {
  assert.ok(html.includes("siteAssetField('defaultRoomImage'"));
  assert.ok(html.includes("'siteDefaultRoomImagePreview'"));
  assert.ok(html.includes("siteAsset-'+asset"));
  assert.ok(html.includes("DEFAULT_ROOM_IMAGE_URL=String(s.defaultRoomImageUrl||'')"));
  assert.ok(html.includes('r.image||DEFAULT_ROOM_IMAGE_URL||avatarFor({})'));
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.ok(routes.includes("defaultRoomImage: 'defaultRoomImageUrl'"));
});

test('site settings like-threshold labels and fallback values match reference frames 00:60-00:61', () => {
  assert.ok(html.includes('عدد اللايكات لتعديل الاسم والحالة'));
  assert.ok(html.includes('عدد اللايكات لتغيير الصورة الشخصية'));
  assert.ok(html.includes('عدد اللايكات للمحادثات الخاصة'));
  assert.ok(html.includes('عدد اللايكات للمايك'));
  assert.ok(html.includes('عدد اللايكات للتنبيهات'));
  assert.ok(html.includes('عدد اللايكات لإرسال صور وفيديو خاص'));
  assert.ok(html.includes('s.likeThresholds?.profile??100'));
  assert.ok(html.includes('s.likeThresholds?.privateChat??2000'));
  assert.ok(html.includes('s.likeThresholds?.roomMic??5000'));
  assert.ok(html.includes('s.likeThresholds?.notice??7000'));
  assert.ok(html.includes('s.likeThresholds?.privateMedia??90000'));
});


test('database snapshot list matches reference ID/database/state table and each row can be safely preview-restored', () => {
  assert.ok(html.includes('<th>ID</th><th>database</th><th>state</th>'));
  assert.ok(html.includes("previewLatestManagedSnapshotRestore('+jsq(item.id)+')"));
  assert.ok(html.includes('const latest=snapshotId?snapshots.find(item=>String(item.id)===String(snapshotId)):snapshots[0]'));
  assert.ok(html.includes('const canRestoreSnapshot=me?.owner||hasClientPermission(\'site_admin\')'));
  assert.ok(html.includes("phrase!=='استعادة ريماز'"));
  assert.ok(html.includes('confirmLatestManagedSnapshotRestore()'));
});

test('admin layout starts directly with the left navigation and right content like the reference video', () => {
  const adminCss = html.slice(html.indexOf('.overlay.admin{'), html.indexOf('.adminCard{', html.indexOf('.overlay.admin{')));
  assert.match(adminCss, /grid-template-rows:minmax\(0,1fr\)!important/);
  assert.doesNotMatch(adminCss, /grid-template-rows:34px/);
  assert.match(adminCss, /\.admin>\.tabs\{grid-column:1!important;grid-row:1!important;/);
  assert.match(adminCss, /\.admin>\.adminPanel\{grid-column:2!important;grid-row:1!important;/);
  const open = html.slice(html.indexOf('async function openAdmin()'), html.indexOf('function adminAuditRows'));
  assert.match(open, /<div class="overlay admin"><div class="tabs">/);
  assert.doesNotMatch(open, /<div class="overlay admin">\$\{head\(/);
});

test('left administration navigation preserves the exact reference-video order and labels', () => {
  const start = html.indexOf('async function openAdmin()');
  const end = html.indexOf('function adminAuditRows', start);
  const open = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const actualTabs = [...open.matchAll(/<button(?:\s+class="[^"]*")?\s+onclick="adminTab\('([^']+)'\)"/g)].map(match => match[1]);
  assert.deepEqual(actualTabs, [
    'loginhistory', 'audit', 'users', 'virtualaccounts', 'moderation',
    'rankpermissions', 'filter', 'rooms', 'shortcuts', 'subscriptions',
    'messages', 'site', 'smileys'
  ]);
  const labels = [
    '>السجل</button>', '>الحالات</button>', '>الأعضاء</button>',
    '>الوهمي الناطق</button>', '>الحظر</button>', '>الصلاحيات</button>',
    '>فلتر</button>', '>الغرف</button>', '>الاختصارات</button>',
    '>الاشتراكات</button>', '>الرسائل</button>', '>إدارة الموقع</button>',
    '>إضافات</button>'
  ];
  let previous = -1;
  for (const label of labels) {
    const position = open.indexOf(label);
    assert.ok(position > previous, 'reference navigation label order changed: ' + label);
    previous = position;
  }
  assert.ok(open.indexOf('onclick="closeLayer()"') > previous, 'Exit must remain the final navigation action');
});

test('admin reference tables share readable bordered headers, cell spacing, and alternating rows', () => {
  assert.match(html, /\.admin>\.adminPanel \.adminCard table\{display:table;width:100%;min-width:0;max-width:100%;overflow:visible;border-collapse:collapse;table-layout:fixed/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard table th,\.admin>\.adminPanel \.adminCard table td\{border:1px solid/);
  assert.match(html, /table tbody tr:nth-child\(even\)\{background:#f4f6f8\}/);
});

test('maintenance database_state is a permission-gated read-only diagnostic using existing health data', () => {
  const start = html.indexOf('const maintenanceCards=[];');
  const end = html.indexOf("const auditActions=[];", start);
  const maintenance = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(maintenance, /hasClientPermission\('health_view'\)/);
  assert.match(maintenance, /api\('\/api\/admin\/health'\)/);
  assert.match(maintenance, /database_state — حالة قاعدة البيانات/);
  assert.match(maintenance, /الحسابات المسجلة/);
  assert.match(maintenance, /الزوار المعروفون/);
  assert.match(maintenance, /حجم ملف قاعدة البيانات/);
  assert.match(maintenance, /تشخيص للقراءة فقط/);
  assert.ok(maintenance.includes('adminTab') && maintenance.includes('health'));
  assert.doesNotMatch(maintenance, /method:'DELETE'|method:'POST'|method:'PUT'/);
});

test('maintenance exposes the reference Add Banner action through the existing rank-banner manager', () => {
  const start = html.indexOf('const bannerActions=[];');
  const end = html.indexOf('const siteActions=[];', start);
  const actions = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(actions, /hasClientPermission\('chat_banners_manage'\)/);
  assert.ok(actions.includes("adminTab(\\'chatbanners\\')"));
  assert.match(actions, />إضافة بنر<\/button>/);
  assert.match(html, /chatbanners:can\('chat_banners_manage'\)/);
});

test('admin overlay escapes the centered chat layer and spans the mobile viewport', () => {
  assert.match(html, /#layer>\.overlay\.admin\{\s*position:fixed!important;/);
  assert.match(html, /#layer>\.overlay\.admin\{[\s\S]*?inset:0 0 39px 0!important;/);
  assert.match(html, /#layer>\.overlay\.admin\{[\s\S]*?width:100vw!important;/);
  assert.match(html, /#layer>\.overlay\.admin\{[\s\S]*?max-width:100vw!important;/);
});


test('rank permission rows use the reference blue permission labels and compact checkbox layout', () => {
  assert.match(html, /#permissionEditor \.adminUser span\{display:inline-block;max-width:calc\(100% - 28px\);padding:4px 7px;border-radius:4px;background:#356f96;color:#fff/);
  assert.match(html, /#permissionEditor \.adminUser input\[type=checkbox\]\{flex:0 0 18px;width:18px;height:18px/);
  assert.match(html, /#permissionEditor #permissionChecks>.adminCard h4\{display:table/);
  assert.match(html, /id="permissionRank"/);
  assert.match(html, /data-permission=/);
});

test('rank artwork manager uses the vertical reference list while gift and smiley grids remain separate', () => {
  assert.ok(html.includes('.rankArtAdminGrid{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;padding:4px;border:1px solid #c8cdd3;background:#fff;max-height:58vh;overflow-y:auto;overscroll-behavior:contain}'));
  assert.ok(html.includes('@media(max-width:420px){.rankArtAdminGrid{max-height:42vh;gap:2px;padding:2px}'));
  assert.ok(html.includes('<h3>أيقونات الرتب والسوبر</h3>'));
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
});

test('virtual speaking-account form uses responsive fields and the reference circular image control', () => {
  const start = html.indexOf('function adminVirtualAccountsPanel');
  const end = html.indexOf('async function saveVirtualAccount', start);
  const panel = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(panel, /class="virtualAccountForm"/);
  assert.match(panel, /id="virtualName"/);
  assert.match(panel, /id="virtualStatusText"/);
  assert.match(panel, /class="virtualAccountAvatar"/);
  assert.match(panel, /class="virtualAccountImageButton"/);
  assert.match(panel, /id="virtualImageFile"/);
  assert.match(panel, /id="virtualRoom"/);
  assert.match(panel, /id="virtualColor"/);
  assert.match(panel, /id="virtualCountry"/);
  assert.match(panel, /id="virtualIp"/);
  assert.ok(html.includes('.admin>.adminPanel .adminCard .virtualAccountForm{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:7px;width:100%;max-width:100%;margin:8px 0}'));
  assert.match(html, /\.virtualAccountAvatar\{position:relative;width:104px;height:104px/);
});

test('rank permission editor styles are centralized and not injected into rendered markup', () => {
  assert.ok(html.includes('.overlay.admin>.adminPanel .rankPermissionSelectorRow{'));
  assert.ok(html.includes('.overlay.admin>.adminPanel .rankPermissionDeletePanel[hidden]'));
  assert.doesNotMatch(html, /<style id="rankPermissionSelectorStyles">/);
});
test('admin tables fit narrow mobile content panes without a fixed desktop minimum width', () => {
  assert.match(html, /\.admin>\.adminPanel \.adminCard table\{[^}]*display:table;width:100%;min-width:0;max-width:100%;overflow:visible/);
  assert.match(html, /\.overlay\.admin>\.adminPanel table\{[^}]*table-layout:fixed!important/);
  assert.doesNotMatch(html, /min-width:(?:560|620)px/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard table th,\.admin>\.adminPanel \.adminCard table td\{border:1px solid/);
});


test('reference ban allowlists use blue section labels, compact two-column options, and existing save handler', () => {
  const start = html.indexOf('function adminClientAccessPanel');
  const end = html.indexOf('async function saveAdminClientAccess', start);
  const panel = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(panel.includes('clientAccessGroup'));
  assert.match(panel, /class="clientAccessHeading"/);
  assert.match(panel, /class="clientAccessAllowAll"/);
  assert.match(panel, /class="clientAccessOptions"/);
  assert.match(panel, /class="clientAccessOption"/);
  assert.match(panel, /data-client-allow-all=/);
  assert.match(panel, /data-client-item=/);
  assert.match(panel, /clientAccessSave/);
  assert.match(html, /\.clientAccessOptions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html, /\.clientAccessVpnStatus\{display:inline-block/);
});

test('site settings use responsive scoped fields while preserving original control IDs and save action', () => {
  const start = html.indexOf("if(t==='site'){");
  const end = html.indexOf("else if(t==='smileys')", start);
  const site = html.slice(start, end > start ? end : start + 16000);
  assert.match(site, /class="siteSettingsFields"/);
  for (const id of ['siteName','siteTagline','siteMetaTitle','siteMetaDescription','siteMetaKeywords','siteCustomJavaScript','siteThemeColor','siteContentColor','siteButtonColor','siteNotice','siteDailyMessageInterval','siteWallPostInterval','siteAllowRegistration','siteAllowGuests']) {
    assert.ok(site.includes('id="'+id+'"') || site.includes("id='"+id+"'"), 'missing '+id);
  }
  assert.ok(site.includes('saveSiteSettings()'));
  assert.doesNotMatch(site, /siteRadioStationUrl|رابط الإذاعة/);
  const saveSiteStart = html.indexOf('async function saveSiteSettings()');
  const saveSiteEnd = html.indexOf('function ', saveSiteStart + 10);
  assert.ok(saveSiteStart >= 0 && saveSiteEnd > saveSiteStart);
  assert.doesNotMatch(html.slice(saveSiteStart, saveSiteEnd), /radioStationUrl/);
  assert.ok(html.includes('.admin>.adminPanel .siteSettingsFields>.adminGrid{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:6px}'));
});


test('member profile admin controls open for any relevant rank or likes permission, not only banner permission', () => {
  assert.ok(html.includes("const memberAdminPermissions=['rank_assign','grant_likes','member_banner_manage'"));
  assert.ok(html.includes('memberAdminPermissions.some(permission=>hasClientPermission(permission))'));
  assert.ok(html.includes('if(hasMemberAdminAccess&&key(name)!==key(me.name))'));
});

test('member profile exposes the live like total as a primary reference-style action', () => {
  assert.ok(html.includes('rimazRefLikeAction'));
  assert.ok(html.includes('grantLikeFromProfile'));
  assert.ok(html.includes("toLocaleString('en-US')"));
  assert.ok(html.includes("api('/api/admin/grant-like'"));
});

test('member profile resolves the admin user before rendering the likes action', () => {
  const profileStart = html.indexOf('async function openMemberProfile(name)');
  const likesAction = html.indexOf('const likeAction=can(\'grant_likes\')', profileStart);
  const adminUser = html.indexOf('const uAdmin=(window.adminCachedUsers||[]).find', profileStart);
  assert.ok(profileStart >= 0 && adminUser > profileStart && likesAction > adminUser,
    'uAdmin must be initialized before the likes action reads its current balance');
});

test('member profile displays likes from the authenticated member projection when admin data is permission-redacted', () => {
  assert.ok(html.includes("Number(u.likes??uAdmin.likes??0).toLocaleString('en-US')"),
    'the /api/members projection includes likes even when /api/admin/data redacts them');
});

test('members tab uses the reference table gear to open the compact admin popup without duplicate likes controls', () => {
  const usersStart = html.indexOf('function adminUsers(d){');
  const likesStart = html.indexOf('function adminLikes(d){', usersStart);
  const usersPanel = html.slice(usersStart, likesStart);
  const rowsStart = html.indexOf('function adminUserRows(a){');
  const rowsEnd = html.indexOf('async function refreshMemberAdminMenu', rowsStart);
  const memberRows = html.slice(rowsStart, rowsEnd);
  assert.ok(usersStart >= 0 && likesStart > usersStart);
  assert.doesNotMatch(usersPanel, /إدارة اللايكات|grantName|grantAmount|grantLike\(/,
    'the members tab must not duplicate the dedicated likes-management tab');
  assert.match(memberRows, /adminMembersReferenceTable/);
  assert.match(memberRows, /<th>العضو<\/th><th>الزخرفة<\/th><th>الآي بي<\/th><th>الجهاز<\/th><th>الصلاحيات<\/th><th>آخر تواجد<\/th><th>السجل<\/th><th>إدارة<\/th>/,
    'the members table must follow the reference video column order');
  assert.match(memberRows, /activityByName/);
  assert.match(memberRows, /activity\.agent/);
  assert.match(memberRows, /activity\.ip/);
  assert.match(memberRows, /profile\.displayName/);
  assert.match(memberRows, /createdAt/);
  assert.match(memberRows, /onclick="memberAdminMenu\(/,
    'the end-of-row settings gear must open the compact member admin popup');
  assert.doesNotMatch(memberRows, /openMemberProfile\(|\+10 لايك|grantLike\(/,
    'member rows must not open the profile or expose duplicate quick likes actions');
});
test('desktop member profile uses the centered narrow reference card and compact portrait', () => {
  assert.ok(html.includes('id="rimaz-video-reference-profile-desktop-v1"'));
  assert.ok(html.includes('#layer .profileOverlay{position:absolute!important;top:15px!important;left:50%!important;right:auto!important;transform:translateX(-50%)!important;width:260px!important;max-width:260px!important;min-width:260px!important'));
  assert.ok(html.includes('#layer .profileOverlay .profilePhoto{width:156px!important;height:156px!important'));
  assert.ok(html.includes('@media(min-width:651px)'));
});

test('member profile admin tools label the rank selector as the group like the reference video', () => {
  assert.ok(html.includes('<label for="classicRankChoice">المجموعة</label>'));
  assert.ok(html.includes('id="classicRankDuration"'));
  assert.ok(html.includes('id="classicRoomChoice"'));
  assert.ok(html.includes('id="classicRoomPassword"'));
});

test('member nickname reveal is a separate permission-gated action with browser-scoped identity', () => {
  const primaryStart = html.indexOf('const primaryRows=[');
  const secondaryStart = html.indexOf('const secondaryRows=[', primaryStart);
  const primary = html.slice(primaryStart, secondaryStart);
  const secondaryEnd = html.indexOf('const renderAction=', secondaryStart);
  const secondary = html.slice(secondaryStart, secondaryEnd);
  assert.ok(primary.includes("['member_nicknames_view','كشف النكات 🔎'"));
  assert.ok(primary.includes("['member_banner_manage','البنر 🎖️'"));
  assert.ok(primary.includes('openAdminMemberBanner('));
  assert.ok(html.includes("can('rank_assign')") && html.includes('classicRankChoice'));
  assert.ok(primary.includes('showMemberNicknames('));
  assert.ok(secondary.includes("['member_ip','عرض IP 🔎'"));
  assert.ok(secondary.includes('showMemberIp('));
  assert.ok(html.includes("['كشف النكات',['member_nicknames_view']]"));
  assert.ok(html.includes("['إدارة نقاط الأعضاء',['member_points_manage']]"));
  assert.ok(html.includes("['مسح سجل كشف الأسماء',['member_nicknames_log_clear']]"));
  assert.ok(html.includes('clearMemberNicknameRevealLog()'));
  assert.ok(html.includes("api('/api/admin/member-nickname-reveal-log',{method:'DELETE'})"));
  assert.ok(html.includes("can('member_points_manage')"));
  const panelPointsGate = "can('panel_access')?`<div class=" + '"memberClassicRow"><label>النقاط';
  assert.equal(html.includes(panelPointsGate), false);
  assert.ok(html.includes("hasClientPermission('member_points_manage')"));
  assert.ok(html.includes('function hasClientPermission(p){if(!p)return false;if(me?.owner)return true;'));
  assert.ok(html.includes('async function showMemberNicknames(name)'));
  assert.ok(html.includes('function getRimazDeviceId()'));
  const authStart = html.indexOf('function getRimazDeviceId()');
  const authEnd = html.indexOf('async function boot()', authStart);
  const authHandlers = html.slice(authStart, authEnd);
  assert.equal((authHandlers.match(/deviceId:getRimazDeviceId\(\)/g)||[]).length, 3);
  assert.ok(html.includes('mode,deviceId:getRimazDeviceId()'));
  assert.doesNotMatch(html, /لأغراض الحماية من تعدد الحسابات|معرّفاً عشوائياً لهذا المتصفح/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes('registerMemberNicknameRevealRoutes'));
  const permissionMap = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.match(permissionMap, /member-nicknames.*req\.method==='GET'.*member_nicknames_view/);
  assert.ok(server.includes('db.memberNicknamesPermissionMigrationVersion=1'));
  const targetPermissions = server.match(/const needsTargets=\[([^\]]+)\]/)?.[1] || '';
  assert.match(targetPermissions, /member_nicknames_view/);
  assert.match(targetPermissions, /member_points_manage/);
  assert.match(targetPermissions, /member_reconnect/);
  assert.match(targetPermissions, /member_account_lock/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'member-nickname-reveal-routes.js'), 'utf8');
  assert.ok(routes.includes("hasPermission(actor, 'member_nicknames_view')"));
  assert.ok(routes.includes('denyHigherRankTarget(actor, targetName, res)'));
  const publicHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.equal(publicHtml, html);
});


test('member profile admin form exposes the bounded status editor through the existing protected route', () => {
  assert.ok(html.includes('classicMemberStatus'));
  assert.ok(html.includes('saveClassicMemberStatus'));
  assert.ok(html.includes('/api/admin/profile/status'));
  assert.ok(html.includes('maxlength="100"'));
});


test('member profile admin tools match the reference form and open only on demand', () => {
  assert.ok(html.includes('id="rimazRefToolsToggle"'));
  assert.ok(html.includes('>أدوات إدارية</button>'));
  assert.ok(html.includes('class="rimazRefToolsTitle"'));
  assert.ok(html.includes('>أدوات أخرى</div>'));
  assert.ok(html.includes('onclick="toggleMemberAdminTools()"'));
  assert.ok(html.includes('id="rimazRefForms" style="display:none"'));
  assert.ok(html.includes('label for="classicRankChoice">المجموعة</label>'));
  assert.ok(html.includes('function toggleMemberAdminTools()'));
  assert.ok(html.includes('>[${esc(r.id)}] ${esc(r.name)}</option>'));
});


test('member profile has one room-mute action and does not fake wall mute with the same handler', () => {
  const primaryStart = html.indexOf('const primaryRows=[');
  const secondaryStart = html.indexOf('const secondaryRows=[', primaryStart);
  const primary = html.slice(primaryStart, secondaryStart);
  assert.equal((primary.match(/\['mute_room'/g) || []).length, 1);
  assert.doesNotMatch(primary, /إسكات ح/);
  const legacyStart = html.indexOf('function memberAdminMenu(n){');
  const legacyEnd = html.indexOf('function ', legacyStart + 20);
  const legacy = html.slice(legacyStart, legacyEnd);
  assert.ok(legacyStart >= 0 && legacyEnd > legacyStart);
  assert.equal(legacy.split("modUser('mute'").length - 1, 0, 'compact reference popup must not mix unrelated room-moderation actions');
  assert.doesNotMatch(legacy, /إسكات ح/);
});


test('rank permissions screen includes the reference rank metadata editor and saves it through the existing protected route', () => {
  assert.match(html, /id="permissionRankMetadata"/);
  assert.match(html, /label>الترتيب<input id="rankLevel-/);
  assert.match(html, /label>اسم المجموعة<input id="rankName-/);
  assert.match(html, /label>الأيقونة<input id="rankIcon-/);
  assert.ok(html.includes("['الملف الشخصي',['nickname_change','profile_edit','avatar_delete']]"));
  assert.match(html, /rankQuotaName">الطرد<\/span><input id="rankQuotaKick-/);
  assert.match(html, /rankQuotaName">الإعلانات<\/span><input id="rankQuotaAnnouncements-/);
  assert.match(html, /rankQuotaName">أقصى حد للغرف الثابتة<\/span><input id="rankQuotaFixedRooms-/);
  assert.match(html, /rankQuotaName">الهدايا<\/span><input id="rankQuotaGifts-/);
  assert.match(html, /const quotaInputs=\['rankQuotaKick-','rankQuotaAnnouncements-','rankQuotaFixedRooms-','rankQuotaGifts-'\]\.map\(prefix=>document\.getElementById\(prefix\+id\)\)/);
  assert.ok(html.includes('if(quotas)payload.quotas=quotas'), 'rank metadata edits outside the permission screen must preserve existing quotas');
  assert.ok(html.includes('id="permissionRankMetadata"'));
  assert.ok(html.includes("saveRankDefinition('+jsq(rank)+"));
  assert.ok(html.includes("rankpermissions"));
  assert.match(html, /async function saveRankDefinition\(id,returnTab='roles'\)/);
  assert.match(html, /window\.adminCacheValid=false;\s*await adminTab\(returnTab\)/);
  assert.match(html, /\(me\?\.owner\|\|me\?\.role==='owner'\)&&selectedRankDefinition/);
});

test('member profile wall deletion is gated by wall_delete_user, never panel_access', () => {
  const bindings = [...html.matchAll(/\['wall_delete_user',[^\]]{0,260}adminDeleteWallUser/g)];
  assert.equal(bindings.length, 2);
  assert.equal((html.match(/\['panel_access',[^\]]{0,260}adminDeleteWallUser/g)||[]).length, 0);
  assert.ok(html.includes("['wall_delete_user'"));
});

test('admin route permission mapping fails closed for unclassified endpoints', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const map = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'permission-route-map.js'), 'utf8');
  assert.ok(server.includes('permissionForAdminPath(req,ALL_PERMISSION_KEYS)'));
  assert.ok(server.includes("if(!permission)return res.status(403).json({error:'هذا المسار الإداري غير مصنف بصلاحية'});"));
  assert.ok(map.includes("if(p==='/api/admin/ranks')"));
  assert.ok(map.includes("if(p==='/api/admin/smiley-integrity')"));
  assert.match(map, /member-preferences.*req\.method==='PATCH'/);
  assert.ok(map.includes('return null;'));
});

test('nickname-reveal maintenance cleanup is a separate permission-gated action and never clears login history', () => {
  assert.match(html, /if\(me\?\.owner\|\|hasClientPermission\('member_nicknames_log_clear'\)\)nicknameLogActions\.push/);
  assert.ok(html.includes('onclick="clearMemberNicknameRevealLog()">مسح سجل كشف الأسماء</button>'));
  assert.match(html, /async function clearMemberNicknameRevealLog\(\)[\s\S]*?api\('\/api\/admin\/member-nickname-reveal-log',\{method:'DELETE'\}\)/);
  assert.match(html, /تأكيد مسح سجل كشف الأسماء فقط؟ لن يُحذف سجل الدخول أو حسابات الأعضاء/);
  assert.ok(html.includes("const nicknameCard=takeMaintenanceCard('سجل كشف الأسماء')"));
});

test('maintenance presentation follows the reference control sequence and preserves extra tools separately', () => {
  assert.match(html, /const maintenanceSequence=\[loginCard,auditCard,filterCard,nicknameCard,wallCard,bannerCard,backupPanel,repeatCard,radioCard,siteCard,databaseCard\]/);
  assert.match(html, /class="adminMaintenanceSequence"/);
  assert.match(html, /class="adminMaintenanceExtras"/);
  assert.match(html, /const maintenanceExtras=\[memberCard,\.\.\.maintenanceCards\]\.filter\(Boolean\)/);
  assert.doesNotMatch(html, /const maintenanceExtras=\[auditCard,memberCard/);
  assert.match(html, /const maintenanceNavigation=maintenanceSequence\.length\|\|maintenanceExtras\.length/);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.doesNotMatch(html, /b\.innerHTML=maintenanceNavigation\+backupPanel/);
});

test('rank permission editor follows the reference flat list and places numeric quotas inline', () => {
  const start = html.indexOf('async function adminRankPermissionEditor()');
  const end = html.indexOf('\nfunction setAllRankPermissions', start);
  const editor = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(editor, /const videoPermissionOrder=\[/);
  assert.match(editor, /permissionRows\.join\(''\)/);
  assert.match(editor, /quotaRows\.kickDaily/);
  assert.match(editor, /quotaRows\.announcementsDaily/);
  assert.match(editor, /quotaRows\.fixedRooms/);
  assert.match(editor, /quotaRows\.giftsDaily/);
  assert.doesNotMatch(editor, /groups\.map\(\(\[group,ids\]\)/);
  assert.match(editor, /data-permission=/);
  assert.match(editor, /saveRankPermissions\(\)/);
});

test('subscription list is the first visible content in the reference section', () => {
  const start = html.indexOf("else if(t==='subscriptions')");
  const end = html.indexOf("else if(t==='ads')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const list = section.indexOf('<h3>سجل الاشتراكات</h3>');
  const plans = section.indexOf('<h3>⭐ خطط الاشتراك</h3>');
  const grant = section.indexOf('<h3>منح أو تجديد اشتراك</h3>');
  assert.ok(list >= 0 && plans > list && grant > list);
  assert.ok(section.includes('<th>الاشتراك</th><th>العضو</th><th>الزخرفة</th><th>المدة</th><th>الأيام المتبقية</th><th>الإجراء</th>'));
  assert.ok(section.includes("esc(x.rankName||x.planName||'اشتراك')"), 'the selected super rank remains visible in the subscription column without adding a reference-breaking column');
});

test('subscription plan editing uses an accessible inline form instead of sequential browser prompts', () => {
  const start = html.indexOf('function editSubscriptionPlan(');
  const end = html.indexOf('async function deleteSubscriptionPlan(', start);
  const editor = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(editor, /subscriptionPlanEditModal/);
  assert.match(editor, /saveSubscriptionPlanEdit/);
  assert.match(editor, /aria-modal="true"/);
  assert.doesNotMatch(editor, /prompt\(/);
});

test('message editor matches the reference composer and keeps the daily interval in Site settings only', () => {
  const editorStart = html.indexOf('async function adminMessagesEditor()');
  const editorEnd = html.indexOf('\nfunction adminMessageRows', editorStart);
  const editor = html.slice(editorStart, editorEnd);
  const saveStart = html.indexOf('async function saveAdminMessages()');
  const saveEnd = html.indexOf('\nasync function adminMessagesPanel', saveStart);
  const save = html.slice(saveStart, saveEnd);
  assert.ok(editorStart >= 0 && editorEnd > editorStart);
  assert.ok(editor.includes('adminMessageTitle'));
  assert.ok(editor.includes('adminMessageText'));
  assert.ok(editor.includes('adminMessageAdd'));
  assert.ok(editor.includes('welcome'));
  assert.ok(editor.includes('daily'));
  assert.ok(editor.includes('adminMessagesTableBody'));
  assert.doesNotMatch(editor, /adminDailyMessageInterval|إعداد الرسائل اليومية/);
  assert.ok(html.includes('id="siteDailyMessageInterval"'));
  assert.ok(save.includes('dailyMessages:window.adminDailyMessages'));
  assert.doesNotMatch(save, /dailyMessageIntervalMinutes/);
});


test('ban page presents the existing browser and OS access controls before moderation lists', () => {
  const start = html.indexOf("else if(t==='moderation'){");
  const end = html.indexOf("else if(t==='roles')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const access = section.indexOf('adminClientAccessPanel()');
  const moderation = section.indexOf('طرد وحظر من الدردشة بالكامل');
  assert.ok(access >= 0 && moderation > access);
  assert.ok(section.includes("siteGlobalMemberAction('global-kick')"));
  assert.ok(section.includes("siteGlobalMemberAction('global-ban')"));
  assert.ok(section.includes("modAction('ban')"));
  assert.ok(section.includes("modAction('mute')"));
  assert.match(section, /adminGlobalUnban/);
});

test('room list is shown before the retained room creation form', () => {
  const start = html.indexOf("else if(t==='rooms')b.innerHTML=");
  const end = html.indexOf(";else if(t==='welcome')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const list = section.indexOf('الغرف الحالية');
  const create = section.indexOf('إنشاء غرفة');
  assert.ok(list >= 0 && create > list);
  assert.match(section, /adminRoomsReferenceTable/);
  assert.match(section, /uploadRoomImage/);
  assert.match(section, /deleteRoomImage/);
  assert.ok(section.includes('createRoom()'));
});

test('reference Extensions page is one continuous rank-art, gift-icon and smiley sequence', () => {
  assert.ok(html.includes('function adminReferenceGiftIconGrid(d)'));
  assert.ok(html.includes('async function adminGiftCatalogManager(d)'), 'full animated gift and VIP manager remains available on its dedicated page');
  const start = html.indexOf("else if(t==='smileys'){");
  const end = html.indexOf("else if(t==='rooms')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(html.includes('b.innerHTML=rankArtPanel+giftIconPanel+smileySection+maintenanceNavigation+extraTools'));
  assert.ok(section.indexOf('await adminRankArtManager()') >= 0, 'rank artwork library is part of the reference Additions sequence');
  assert.ok(section.indexOf('adminReferenceGiftIconGrid(d)') >= 0);
  assert.ok(section.indexOf('adminSmileys(d)') >= 0);
  assert.ok(!section.includes('adminGiftCatalogManager(d)'), 'animated gifts and VIP assignment stay on the dedicated gifts page');
  assert.ok(!section.includes('addonNavigation'), 'the reference extensions view has no extra section-navigation card');

});

test('shortcut editor labels the primary action according to add or edit mode', () => {
  assert.match(html, /onclick="saveShortcut\(\)">\$\{editing\?'حفظ التعديل':'إضافة'\}<\/button>/);
  assert.match(html, /window\.editingShortcutId=String\(item\.id\);adminTab\('shortcuts'\)/);
  assert.match(html, /toast\(editingId\?'تم حفظ تعديل الاختصار':'تمت إضافة الاختصار'\)/);
});

test('chat filter editor exposes the persisted enable switch and monitored-term audit log', () => {
  assert.ok(html.includes('id="chatFilterEnabled"'));
  assert.ok(html.includes("f.enabled===true?'checked':''"));
  assert.ok(html.includes('async function saveAdminFilterEnabled(){'));
  assert.ok(html.includes('body:JSON.stringify(next)'));
  assert.ok(html.includes('async function clearAdminFilterMonitorLog(){'));
  assert.ok(html.includes('/api/admin/chat-filter/monitor-log'));
  assert.ok(html.includes('Array.isArray(f.monitorLog)?f.monitorLog:[]'));
  assert.ok(html.includes('سجل الكلمات المراقبة'));
});


test('extensions page shows the separate rank and super artwork library before gift icons and smileys', () => {
  const start = html.indexOf("else if(t==='smileys'){");
  const end = html.indexOf("else if(t==='rooms')", start);
  const panel = html.slice(start, end);
  assert.ok(panel.includes("const rankArtPanel=await adminRankArtManager()"));
  assert.ok(panel.includes("b.innerHTML=rankArtPanel+giftIconPanel+smileySection"));
  assert.ok(panel.includes("window.rankArtReturnTab='smileys'"));
});

test('rank permissions page exposes the existing rank catalog manager instead of leaving rank creation unreachable', () => {
  const start = html.indexOf('function adminRankPermissions()');
  const end = html.indexOf('function canAccessAdminTab', start);
  const panel = html.slice(start, end);
  assert.ok(panel.includes("canAccessAdminTab('roles')"));
  assert.ok(panel.includes("onclick=\"adminTab(\\'roles\\')\""));
  assert.ok(panel.includes('إدارة مجموعات الرتب والأيقونات'));
  assert.ok(html.includes("else if(t==='roles'){b.innerHTML=await adminRankManager(d)}"));
});

test('admin member target projection exposes rank expiry only to rank assigners', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("rankUntil:can('rank_assign')?u.profile?.rankUntil:undefined"));
  assert.match(server, /const safe=u=>\(\{name:u\.name,type:u\.type,role:u\.role,online:u\.online,room:u\.room,createdAt:can\('users_view'\)\?u\.createdAt:undefined,lastLoginAt:can\('member_ip'\)\?u\.lastLoginAt:undefined,profile:\{status:u\.profile\?\.status,displayName:u\.profile\?\.displayName,rank:u\.profile\?\.rank,rankUntil:can\('rank_assign'\)\?u\.profile\?\.rankUntil:undefined/);
});

test('member rank assignment shows the current expiry state alongside the current rank', () => {
  assert.match(html, /const currentRankUntil=Number\(uAdmin\.profile\?\.rankUntil\)\|\|0/);
  assert.match(html, /currentRankDurationLabel=!currentAssignedRank\?'—':currentRankUntil\?/);
  assert.ok(html.includes('مدة الرتبة الحالية:'));
  assert.ok(html.includes("new Date(currentRankUntil).toLocaleDateString('ar-IQ')"));
});

test('member admin rank assignment is visible in the member profile while other admin tools remain available', () => {
  const rankStart = html.indexOf('aria-label="إدارة رتبة العضو"');
  const toolsToggle = html.indexOf('id="rimazRefToolsToggle"');
  const formsStart = html.indexOf('id="rimazRefForms" style="display:none">');
  const extrasStart = html.indexOf('class="rimazRefExtraTools"');
  assert.ok(rankStart >= 0 && rankStart < toolsToggle && rankStart < formsStart,
    'rank assignment must be visible before the collapsed administrative tools');
  const rankSection = html.slice(rankStart, toolsToggle);
  for (const token of ['classicRankChoice','classicRankDuration','saveClassicSelectedRank(','الرتبة الحالية','المجموعة','اختر المجموعة','المدة بالأيام','>حفظ</button>']) {
    assert.ok(rankSection.includes(token), 'video rank workflow field/action is missing: '+token);
  }
  const core = html.slice(formsStart, extrasStart);
  assert.ok(html.includes('rimazRefLikeAction') && html.includes('grantLikeFromProfile'), 'likes must be a primary profile action, not hidden in collapsed tools');
  const order = [
    'for="classicDecorName"',
    'for="classicMemberStatus"',
    'for="classicRoomChoice"',
    'for="classicRoomPassword"',
    'moveClassicMember('
  ].map(token => core.indexOf(token));
  assert.ok(order.every(index => index >= 0), 'all remaining video-confirmed fields and actions must remain present');
  assert.deepEqual(order, order.slice().sort((a,b) => a-b), 'remaining video-confirmed fields must appear in reference order');
  assert.ok(html.includes('class="rimazRefExtraTools"><summary>أدوات إضافية</summary>'));
  for (const token of ['classicPointsAmount','openMemberDecorationPicker','memberPasswordReset','classicRoomSearch','rimazRefSecondaryGrid']) {
    const extras = html.slice(extrasStart, html.indexOf('</details>', extrasStart));
    assert.ok(extras.includes(token), 'extra capability moved, not removed: '+token);
  }
});


test('VPN restriction control matches the reference button presentation without claiming unsupported detection', () => {
  const start = html.indexOf('async function adminClientAccessPanel()');
  const end = html.indexOf('async function saveAdminClientAccess()', start);
  const panel = html.slice(start, end);
  assert.match(panel, /<button type="button" disabled[^>]*>حظر VPN<\/button>/);
  assert.match(panel, /id="clientAccessVpnStatus"[^>]*>\(غير مثبت\)<\/span>/);
  assert.match(panel, /لا يوجد مصدر كشف موثوق مهيأ حالياً/);
});


test('reference maintenance sequence places the status/audit clear after login history and before filter deletion', () => {
  const start = html.indexOf('const maintenanceSequence=');
  const end = html.indexOf('.filter(Boolean);', start);
  const sequence = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(sequence.indexOf('loginCard') < sequence.indexOf('auditCard'));
  assert.ok(sequence.indexOf('auditCard') < sequence.indexOf('filterCard'));
  assert.ok(html.includes('onclick="clearAdminAuditLogs()">حذف الحالات'));
});


test('site identity-only screen exposes reference rank, gift, and smiley grids without widening their permissions', () => {
  const start = html.indexOf("if(t==='siteidentity')");
  const end = html.indexOf("if(t==='site')", start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(section, /adminRankArtManager\(\)/);
  assert.match(section, /adminReferenceGiftIconGrid\(d\)/);
  assert.match(section, /adminSmileys\(d\)/);
  assert.match(section, /siteReferenceAddonPanels/);
  assert.match(section, /b\.innerHTML=adminSiteIdentityAssets\(s\)/);
  assert.match(html, /function adminSiteIdentityAssets\(s\)[\s\S]*?sitePeoplePlaceholder[\s\S]*?siteAssetField/);
  assert.match(html, /siteAssetField\('logo'[\s\S]*?siteAssetField\('loginBanner'[\s\S]*?siteAssetField\('defaultAvatar'[\s\S]*?siteAssetField\('defaultRoomImage'/);
  assert.match(html, /const identityAssets=adminSiteIdentityAssets\(s\)/);
  assert.match(section, /rankArtReturnTab='site'/);
  assert.match(section, /giftCatalogReturnTab='site'/);
  assert.match(section, /smileyReturnTab='site'/);
  assert.match(html, /async function adminRankArtManager\(\)[\s\S]*?if\(!canArt&&!canMember\)return ''/);
  assert.match(html, /function adminReferenceGiftIconGrid\(d\)[\s\S]*?if\(!\(me\?\.owner\|\|hasClientPermission\('gift_catalog_manage'\)\)\)return ''/);
  assert.match(html, /\(me\?\.owner\|\|hasClientPermission\('smileys_manage'\)\)\?adminSmileys\(d\):''/);
  const rootHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.equal(rootHtml, html, 'root and public browser entry files must remain identical');
});

test('site display domain is persisted as display-only text and never changes the canonical host', () => {
  assert.ok(html.includes('id="siteDisplayDomain"'));
  assert.ok(html.includes('نطاق العرض (وهمي)'));
  assert.ok(html.includes('لا يغيّر رابط الاستضافة أو تسجيل الدخول أو التوجيه أو شهادة HTTPS'));
  assert.ok(html.includes("displayDomain:document.getElementById('siteDisplayDomain')?.value||''"));
  assert.ok(html.includes('href="https://noble-horizon-5826.de.deplexo.com/"'));
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'site-settings-routes.js'), 'utf8');
  assert.ok(routes.includes('normalizeDisplayDomain(body.displayDomain, db.siteSettings?.displayDomain)'));
  assert.ok(routes.includes('displayDomain: normalizeDisplayDomain(settings.displayDomain) || \'\''));
  const publicHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.equal(publicHtml, html);
});


test('maintenance radio URL appears in reference order and uses a dedicated scoped persistence route', () => {
  const saveStart = html.indexOf('async function saveMaintenanceRadioStationUrl()');
  const saveEnd = html.indexOf('async function saveSiteSettings()', saveStart);
  const saveFunction = html.slice(saveStart, saveEnd);
  assert.ok(saveStart >= 0 && saveEnd > saveStart);
  assert.ok(saveFunction.includes("api('/api/admin/site-settings/radio'"));
  assert.match(html, /id="maintenanceRadioStationUrl" type="url" maxlength="2048"/);
  assert.ok(html.includes('grid-template-columns:auto minmax(0,1fr) auto'));
  assert.ok(html.includes('label for="maintenanceRadioStationUrl" style="white-space:nowrap">إذاعة الراديو:</label>'));
  assert.ok(html.includes('>ربط</button>'));
  assert.ok(html.includes("api('/api/public/settings')"), 'radio URL is loaded from the existing public setting');
  assert.match(html, /const radioCard=takeMaintenanceCard\('إذاعة الراديو'\)/);
  const start = html.indexOf('const maintenanceSequence=');
  const end = html.indexOf('.filter(Boolean);', start);
  const sequence = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(sequence.indexOf('repeatCard') < sequence.indexOf('radioCard'));
  assert.ok(sequence.indexOf('radioCard') < sequence.indexOf('siteCard'));
  assert.ok(html.includes('إدارة الموقع وبنر الدخول'));
  const publicHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.equal(publicHtml, html, 'root and public browser entry files must remain identical');
});


test('maintenance banner toggle controls the uploaded main login banner, not rank or personal chat banners', () => {
  const start = html.indexOf('async function toggleMaintenanceLoginBanner()');
  const end = html.indexOf('async function setSiteBannerEnabled', start);
  const toggle = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(toggle, /hasClientPermission\('site_identity_manage'\)/);
  assert.ok(toggle.includes("api('/api/admin/site-assets/banner-state'"));
  assert.ok(html.includes('maintenancePublicSettings.loginBannerEnabled'));
  assert.match(html, /id="maintenanceLoginBannerToggle" data-enabled=/);
  assert.match(html, /id="maintenanceLoginBannerStatus"/);
  assert.ok(html.includes('إطفاء بنر'));
  assert.ok(html.includes('تشغيل بنر'));
  assert.ok(html.includes("bannerCard='<div class=\"adminCard\">"));
  assert.ok(html.includes("if(me?.owner||hasClientPermission('chat_banners_manage'))bannerActions.push"));
  assert.ok(!html.includes("const bannerCard=takeMaintenanceCard('إضافة بنر')"));
});

test('member banner managers can reach target cards and receive only the banner field they are authorized to manage', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /member_decoration_manage'].some\(p=>hasPermission\(u,p\)\)/);
  assert.doesNotMatch(server.match(/function isStaff\(u\)[^\n]+/)?.[0]||'', /member_banner_manage/);
  assert.match(server, /member_decoration_manage','member_banner_manage','member_notifications_manage'/);
  assert.match(server, /banner:can\('member_banner_manage'\)\?u\.profile\?\.banner:undefined/);
  assert.ok(html.includes("const memberAdminPermissions=['rank_assign','grant_likes','member_banner_manage'"));
  assert.ok(html.includes("memberAdminPermissions.some(permission=>hasClientPermission(permission))"));
});


test('rank permission editor exposes the reference delete control for custom ranks with an explicit safe replacement', () => {
  const start = html.indexOf('async function adminRankPermissionEditor()');
  const end = html.indexOf('function setAllRankPermissions', start);
  const editor = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(editor, /rankPermissionSelectorRow/);
  assert.match(editor, /selectedIsCustomRank/);
  assert.match(editor, /rankPermissionDeletePanel/);
  assert.match(editor, /permissionRankDeleteReplacement/);
  assert.match(html, /async function deleteSelectedPermissionRank\(\)/);
  assert.match(html, /replacementRankId/);
  assert.match(html, /api\('\/api\/admin\/ranks\/'\+encodeURIComponent\(id\)/);
  assert.match(html, /const builtInRankIds=\['admin-full','admin-shield','crown-gold','crown-silver','super-black','super-white','super-red'\]/);
});

test('admin keeps the left navigation compact and gives right-pane forms a responsive full-width column', () => {
  assert.match(html, /grid-template-columns:minmax\(82px,min\(23%,130px\)\) minmax\(0,1fr\)/);
  assert.match(html, /\.admin>\.adminPanel \.adminCard \.adminGrid\{grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,280px\),1fr\)\);gap:5px\}/);
});



test('admin reference layout keeps tables, forms and grids inside the right pane without horizontal clipping', () => {
  assert.ok(html.includes('id="admin-reference-layout-contract"'));
  assert.match(html, /grid-template-columns:minmax\(82px,min\(23%,130px\)\) minmax\(0,1fr\)!important/);
  assert.match(html, /\.overlay\.admin>\.adminPanel\{[^}]*overflow-x:hidden!important;overflow-y:auto!important/);
  assert.match(html, /\.overlay\.admin>\.adminPanel table\{[^}]*display:table!important;width:100%!important;min-width:0!important;max-width:100%!important;\s*table-layout:fixed!important/);
  assert.match(html, /\.overlay\.admin>\.adminPanel :is\(\[style\*="overflow-x:auto"\],\.table-responsive,\.table-wrap,\.adminTableWrap\)\{[^}]*overflow-x:auto!important/);
  assert.match(html, /\.overlay\.admin>\.adminPanel :is\(th,td\)\{[^}]*overflow-wrap:anywhere!important/);
  assert.match(html, /@media\(max-width:420px\)/);
  const rootHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.equal(rootHtml, html, 'root and public browser entry files must remain identical');
});


test('rank permission screen saves owner quotas with permissions and scopes bulk selection to its own editor', () => {
  const start = html.indexOf('async function adminRankPermissionEditor()');
  const end = html.indexOf('function setAllRankPermissions', start);
  const editor = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(editor, /me\?\.owner\|\|me\?\.role==='owner'/);
  assert.match(html, /function setAllRankPermissions\(checked\)\{const editor=document\.getElementById\('permissionEditor'\)/);
  const saveStart = html.indexOf('async function saveRankPermissions()');
  const saveEnd = html.indexOf('function openPermissionRankDelete', saveStart);
  const save = html.slice(saveStart, saveEnd);
  assert.ok(save.includes('payload.quotas={kickDaily:values[0],announcementsDaily:values[1],fixedRooms:values[2],giftsDaily:values[3]}'));
  assert.ok(save.includes("editor.querySelectorAll('#permissionChecks [data-permission]:checked')"));
  assert.ok(html.includes('if(quotas)payload.quotas=quotas'));
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), html);
});

test('rank artwork grid is located in rank permissions and still uses the owner-uploaded catalog', () => {
  const managerStart = html.indexOf('async function adminRankArtManager()');
  const managerEnd = html.indexOf('async function uploadRankArtwork()', managerStart);
  const manager = html.slice(managerStart, managerEnd);
  assert.ok(managerStart >= 0 && managerEnd > managerStart);
  assert.match(manager, /api\('\/api\/admin\/rank-art'\)/);
  assert.match(manager, /window\.rankArtCatalog=Array\.isArray\(data\.items\)\?data\.items:\[\]/);
  assert.match(manager, /\(window\.rankArtCatalog\|\|\[\]\)\.map\(item=>/);
  assert.match(manager, /grid-template-columns:minmax\(0,1fr\);gap:2px;padding:4px/);
  assert.match(manager, /grid-template-columns:36px minmax\(0,1fr\) 26px/);
  assert.match(manager, /position:static;width:auto;height:auto/);
  assert.match(manager, /max-height:58vh;overflow-y:auto/);
  assert.match(manager, /accept="image\/gif,image\/png,image\/jpeg,image\/webp"/);
  assert.match(manager, /onclick="uploadRankArtwork\(\)"/);
  const permissionStart = html.indexOf('async function adminRankPermissionEditor()');
  const permissionEnd = html.indexOf('function setAllRankPermissions', permissionStart);
  const permission = html.slice(permissionStart, permissionEnd);
  assert.match(permission, /window\.rankArtReturnTab='rankpermissions'/);
  assert.match(permission, /adminRankPermissionWorkspace/);
  const additionsStart = html.indexOf("else if(t==='smileys'){");
  const additionsEnd = html.indexOf("else if(t==='rooms')", additionsStart);
  const additions = html.slice(additionsStart, additionsEnd);
  assert.match(additions, /const rankArtPanel=await adminRankArtManager\(\)/);
  const rankManagerStart = html.indexOf('async function adminRankManager(d)');
  const rankManagerEnd = html.indexOf('async function adminTab(', rankManagerStart);
  const rankManager = html.slice(rankManagerStart, rankManagerEnd);
  assert.match(rankManager, /window\.rankDefinitions=\(Array\.isArray\(data\.ranks\)\?data\.ranks:\[\]\)\.slice\(\)/);
  assert.match(rankManager, /const rankArtOptions=\(window\.rankArtCatalog\|\|\[\]\)\.map\(item=>item\)\.filter\(Boolean\)/);
  assert.match(rankManager, /rankArtOptions\.map\(item=>/);
  assert.match(rankManager, /window\.rankDefinitions\.map\(r=>/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /rankArtCatalog:\[\]/);
  const routes = fs.readFileSync(path.join(__dirname, '..', 'lib', 'admin', 'member-decoration-routes.js'), 'utf8');
  assert.match(routes, /db\.rankArtCatalog=\[\.\.\.\(previous\|\|\[\]\),item\]/);
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), html);
});

test('compact member admin popup matches the reference rank and likes workflow and refreshes in place', () => {
  const start = html.indexOf('function memberAdminMenu(n){');
  const end = html.indexOf('async function saveClassicMemberStats', start);
  const menu = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  const rank = menu.indexOf('memberClassicRankGroup');
  const likes = menu.indexOf('aria-label="تعديل لايكات العضو"');
  const password = menu.indexOf('memberPasswordReset');
  assert.ok(rank >= 0 && likes > rank, 'rank controls must appear before likes controls');
  assert.ok(menu.includes('currentRankLabel') && menu.includes('currentRankDuration'));
  assert.ok(menu.includes("id===currentRank?'selected':''"));
  assert.ok(menu.includes('saveClassicSelectedRank(') && menu.includes("saveClassicMemberStats("));
  assert.ok(password > likes, 'password reset remains after the core rank and likes controls');
  assert.match(menu, /memberAdminReferencePopup/);
  assert.ok(html.includes('async function refreshMemberAdminMenu(n)'));
  assert.ok(html.includes("if(activeOverlay==='memberAdmin')await refreshMemberAdminMenu(n);else await openMemberProfile(n)"));
});
test('rank permissions show the icon library beside the permission editor on wide screens and stack on phones', () => {
  const start = html.indexOf('async function adminRankPermissionEditor()');
  const end = html.indexOf('function setAllRankPermissions', start);
  const editor = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(editor, /adminRankPermissionWorkspace/);
  assert.match(editor, /grid-template-columns:minmax\(190px,\.82fr\) minmax\(0,1\.18fr\)/);
  assert.match(editor, /@media\(max-width:700px\)/);
  assert.match(editor, /adminRankArtColumn/);
  assert.match(editor, /adminRankPermissionColumn/);
});


test('member admin popup is rendered in an independent overlay host and preserves the admin panel', () => {
  assert.ok(html.includes('function memberAdminLayer(html){'));
  assert.ok(html.includes("document.querySelector('#layer>.overlay.admin')"));
  assert.ok(html.includes("host.id='memberAdminLayer'"));
  assert.ok(html.includes("window.memberAdminOverlayParent='admin'"));
  assert.ok(html.includes("if(activeOverlay==='memberAdmin'&&window.memberAdminOverlayParent==='admin'){clearMemberAdminOverlay();activeOverlay='admin';return;}"));
  assert.ok(html.includes('#memberAdminLayer .memberAdminReferenceShade{position:fixed'));
  assert.ok(html.includes('memberAdminReferenceAvatar'));
  const menuStart = html.indexOf('function memberAdminMenu(n){');
  const menuEnd = html.indexOf('async function saveClassicMemberStats', menuStart);
  const menu = html.slice(menuStart, menuEnd);
  assert.ok(menu.includes('avatarFor(u.profile)'));
  assert.ok(menu.includes('memberAdminLayer(html)'));
});

test('admin members use a reference table settings gear to open the compact rank and likes admin popup', () => {
  const rowsStart = html.indexOf('function adminUserRows(a){');
  const rowsEnd = html.indexOf('async function refreshMemberAdminMenu', rowsStart);
  const rows = html.slice(rowsStart, rowsEnd);
  assert.ok(rowsStart >= 0 && rowsEnd > rowsStart);
  assert.match(rows, /adminMembersReferenceTable/);
  assert.match(rows, /onclick="memberAdminMenu\(/);
  assert.match(rows, /adminMemberSettings/);
  assert.doesNotMatch(rows, /openMemberProfile\(/);
  const menuStart = html.indexOf('function memberAdminMenu(n){');
  const menuEnd = html.indexOf('async function saveClassicMemberStats', menuStart);
  const menu = html.slice(menuStart, menuEnd);
  assert.match(menu, /memberAdminReferencePopup/);
  assert.match(menu, /aria-label="تعديل لايكات العضو"/);
  assert.ok(menu.indexOf('memberClassicRankGroup') < menu.indexOf('aria-label="تعديل لايكات العضو"'));
  assert.match(menu, /saveClassicMemberStats\(/);
  assert.match(menu, /saveClassicSelectedRank\(/);
  assert.match(html, /adminMembersReferenceTableWrap/);
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), html);
});

test('member tools expose permanent account deletion behind its dedicated permission and confirmation', () => {
  const start = html.indexOf('async function adminDeleteMemberAccount(n){');
  const end = html.indexOf('async function adminReconnectMember(n){', start);
  const action = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(html.includes("'member_account_delete'"));
  assert.ok(html.includes("can('member_account_delete')&&uAdmin.role!=='owner'"));
  const groupsStart = html.indexOf('const groups=');
  const groupsEnd = html.indexOf('const videoPermissionOrder', groupsStart);
  assert.ok(groupsStart >= 0 && groupsEnd > groupsStart);
  assert.ok(html.slice(groupsStart, groupsEnd).includes("'member_account_delete'"));
  assert.ok(action.includes("if(!hasClientPermission('member_account_delete'))"));
  assert.ok(action.includes("body:JSON.stringify({confirm:true})"));
  assert.ok(action.includes("window.adminCacheValid=false"));
  assert.ok(action.includes("adminTab('members')"));
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), html);
});
