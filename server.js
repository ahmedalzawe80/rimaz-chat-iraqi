const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const { Readable, pipeline } = require('stream');
const { writeJsonSync, writeJsonAsync } = require('./lib/json-writer');
const { readJsonFile, validateJsonFile, validateJsonFileAsync } = require('./lib/json-reader');
const { inspectDatabaseRestoreFile } = require('./lib/restore-inspector');
const { createBackupMediaSnapshot } = require('./lib/backup-media-snapshot');
const { createBackupSnapshotStore } = require('./lib/admin/backup-snapshot-store');
const { registerBackupSnapshotRoutes } = require('./lib/admin/backup-snapshot-routes');
const { registerFullBackupRestoreRoutes } = require('./lib/admin/full-backup-restore-routes');
const { normalizeIp, normalizeTrustedProxyHeader, createTrustedProxyTrust, resolveClientIp } = require('./lib/client-ip');
const { readCgroupMetrics } = require('./lib/cgroup-metrics');
const { createMemorySampler } = require('./lib/memory-sampler');
const { auditReferencedUploads } = require('./lib/backup-media-snapshot');
const { inspectSmileyCatalog } = require('./lib/smiley-integrity');
const { reconcileSmileyCatalog } = require('./lib/smiley-catalogue-seed');
const { versionBuiltinSmileyUrl } = require('./lib/smiley-asset-urls');
const { cleanupStaleBackupTemps } = require('./lib/backup-temp-cleanup');
const { recoverFullBackupRestoreJournal } = require('./lib/full-backup-restore-journal');
const { syncFileAndDirectory, syncDirectory } = require('./lib/durable-file');
const bcrypt = require('bcryptjs');
const { createLoginAttemptLimiter } = require('./lib/login-attempt-limiter');
const { createVoiceSignalSecurity } = require('./lib/chat/voice-signal-security');
const { getWallPostCooldown } = require('./lib/chat/wall-post-policy');
const { createChatMessagePolicy } = require('./lib/chat/message-policy');
const { createPrivateMediaTicketStore } = require('./lib/chat/private-media-tickets');
const { registerPrivateMediaRoutes } = require('./lib/chat/private-media-routes');
const { registerPrivateConversationRoutes } = require('./lib/chat/private-conversation-routes');
const { registerMediaUploadRoute } = require('./lib/chat/media-upload-routes');
const { registerPrivateMessageHandler } = require('./lib/chat/private-message-handler');
const { registerPublicMessageRoutes, registerPublicMessageSocketHandler } = require('./lib/chat/public-message-handlers');
const { createTransactionQueue } = require('./lib/persistence/transaction-queue');
const { cloneDatabaseSnapshot } = require('./lib/persistence/database-snapshot');
const { createDatabaseSaveDiagnostics } = require('./lib/persistence/save-diagnostics');
const { createDatabaseAsyncSaver, createCommittedSave } = require('./lib/persistence/database-async-saver');
const { createSocketMessageRequestCache } = require('./lib/chat/socket-message-request-cache');
const { createPublicRetentionService } = require('./lib/chat/public-retention');
const { createRoomRuntime } = require('./lib/chat/room-runtime');
const { createPresenceService } = require('./lib/chat/presence-service');
const { createSessionTransientState } = require('./lib/chat/session-transient-state');
const { registerVoicePeerSignaling } = require('./lib/chat/voice-peer-signaling');
const { registerRoomMicrophoneControls } = require('./lib/chat/room-microphone-controls');
const { registerRoomMembershipHandlers } = require('./lib/chat/room-membership');
const { registerSessionDisconnectHandler } = require('./lib/chat/session-disconnect');
const { registerPrivateCallSignaling } = require('./lib/chat/private-call-signaling');
const { registerPrivateTyping } = require('./lib/chat/private-typing');
const { createBuiltInBotCommandHandler } = require('./lib/chat/bot-commands');
const { registerEntryRoutes } = require('./lib/auth/entry-routes');
const { createSessionRevoker } = require('./lib/auth/session-revoker');
const { createLoginAuditRecorder, anonymizeIpAddress } = require('./lib/auth/login-audit-recorder');
const { createSessionCreator } = require('./lib/auth/session-creator');
const { registerBotRoutes } = require('./lib/admin/bot-routes');
const { registerVirtualAccountRoutes } = require('./lib/admin/virtual-account-routes');
const { normalizeVirtualAccounts } = require('./lib/admin/virtual-account-policy');
const { registerWelcomeMessageRoutes } = require('./lib/admin/welcome-message-routes');
const { createDailyMessageScheduler } = require('./lib/chat/daily-message-scheduler');
const { registerRankPermissionRoutes } = require('./lib/admin/rank-permission-routes');
const { DEFAULT_RANK_QUOTAS, createRankQuotaPolicy } = require('./lib/admin/rank-quota-policy');
const { registerSiteSettingsRoutes } = require('./lib/admin/site-settings-routes');
const { registerClientAccessRoutes } = require('./lib/admin/client-access-routes');
const { getAdminAuditActionLabel } = require('./lib/admin/audit-action-label');
const { prependAdminAuditLog } = require('./lib/admin/audit-log-store');
const { registerLoginHistoryRoutes } = require('./lib/admin/login-history-routes');
const { registerMemberNicknameRevealRoutes } = require('./lib/admin/member-nickname-reveal-routes');
const { projectLatestMemberActivity } = require('./lib/admin/member-activity-policy');
const { getLikeThresholds } = require('./lib/like-thresholds');
const { registerWallRoutes } = require('./lib/chat/wall-routes');
const { registerSubscriptionRoutes } = require('./lib/admin/subscription-routes');
const { registerAdCampaignRoutes } = require('./lib/admin/ad-campaign-routes');
const { registerControlCenterRoutes } = require('./lib/admin/control-center-routes');
const { registerRoomAdministrationRoutes } = require('./lib/admin/room-administration-routes');
const { registerRoomModerationRoutes } = require('./lib/admin/room-moderation-routes');
const { registerSelfProfileRoutes } = require('./lib/profile/self-profile-routes');
const { registerPersonalBannerRoutes } = require('./lib/profile/personal-banner-routes');
const { registerMemberReadRoutes } = require('./lib/profile/member-read-routes');
const { registerLogoutRoute } = require('./lib/auth/logout-route');
const { registerNotificationRoutes } = require('./lib/profile/notification-routes');
const { isMemberNotificationsEnabled, shouldDeliverMemberEvent } = require('./lib/profile/notification-policy');
const { registerRuntimeInfoRoutes } = require('./lib/http/runtime-info-routes');
const { registerChatReadRoutes } = require('./lib/http/chat-read-routes');
const { registerLikeRoutes } = require('./lib/profile/like-routes');
const { registerGiftRoutes } = require('./lib/admin/gift-routes');
const { registerMemberActionRoutes } = require('./lib/admin/member-action-routes');
const { projectAuditLogsForViewer } = require('./lib/admin/audit-log-policy');
const { registerMemberDecorationRoutes } = require('./lib/admin/member-decoration-routes');
const { registerAdminMemberProfileRoutes } = require('./lib/admin/member-profile-routes');
const { registerChatToolsRoutes } = require('./lib/admin/chat-tools-routes');
const { registerChatFilterRoutes } = require('./lib/admin/chat-filter-routes');
const { registerAnnouncementRoutes } = require('./lib/admin/announcement-routes');
const loginAttemptLimiter = createLoginAttemptLimiter();
const multer = require('multer');
const { Server } = require('socket.io');
// Initialized before startup migrations, which may call save().
const { databaseSaveDiagnostics, recordDatabaseSaveDiagnostic } = createDatabaseSaveDiagnostics();
const chatPathDiagnostics={public:{count:0,lastMs:0,maxMs:0,totalMs:0},private:{count:0,lastMs:0,maxMs:0,totalMs:0},wallSave:{count:0,lastMs:0,maxMs:0,totalMs:0},publicQueueWait:{count:0,lastMs:0,maxMs:0,totalMs:0},publicCommit:{count:0,lastMs:0,maxMs:0,totalMs:0}};
// Initialized before any startup migration can invoke the durable save path.
let databaseSyncSaveGeneration=0;
const chatPersistenceQueue=createTransactionQueue();
function recordChatPathLatency(name,durationMs){
  const metric=chatPathDiagnostics[name];
  if(!metric)return;
  const duration=Math.max(0,Number(durationMs)||0);
  metric.count++;
  metric.lastMs=duration;
  metric.maxMs=Math.max(metric.maxMs,duration);
  metric.totalMs+=duration;
}
const { monitorEventLoopDelay } = require('perf_hooks');

// Initialize the Express application and its HTTP/Socket.IO servers before
// registering middleware, routes, or socket handlers below.
const app = express();
const server = http.createServer(app);
const SOCKET_MAX_PACKET_BYTES = 256 * 1024;
const io = new Server(server, {
  maxHttpBufferSize: SOCKET_MAX_PACKET_BYTES,
  perMessageDeflate: false
});

// Built-in asset discovery and compatibility metadata are owned by the HTTP asset module.
const { createStaticAssetRoutes } = require('./lib/http/static-asset-routes');
let BUILTIN_ASSET_DIRS, BUILTIN_SMILEY_FILES, BUILTIN_GIFT_FILES, BUILTIN_VIP_GIFT_FILES, SMILEY_ASSET_REVISION, BUILTIN_SMILEYS, SMILEY_FILE_ALIASES, BUILTIN_SMILEY_FILE_SET;
// The exact mobile emoji set requested for the refreshed gallery.
const ALL_MOBILE_EMOJIS = [
  "😂","🫦","👄","🖕","🤝","👌","🫵","🤌","😠","😡","☹️","😓","😲","😮","😳","🥺","🥹","😢","🫣","🥶","🥰","🤧","🤮","😮‍💨","☺️","😁","😭","😆","🤐","🙄","🤤","🙊","🙉","🙈"
];

const PORT = Number(process.env.PORT || 3000);
const eventLoopDelayMonitor=monitorEventLoopDelay({resolution:20});
eventLoopDelayMonitor.enable();
const MEMORY_SAMPLE_INTERVAL_MS = 30 * 1000;
const memorySampler = createMemorySampler({ capacity: 120, cgroupMetrics: readCgroupMetrics });
let memorySamplerTimer = null;
const ROOT = __dirname;
const INDEX_CANDIDATES = [path.join(ROOT, 'index.html'), path.join(ROOT, 'public', 'index.html')];
const INDEX_FILE = INDEX_CANDIDATES.find(file => fs.existsSync(file));
if (!INDEX_FILE) console.error('FATAL: index.html is missing. Expected /app/index.html or /app/public/index.html');
// One authoritative public origin is shared by canonical URLs, social metadata,
// structured data, robots.txt and sitemap.xml. Set PUBLIC_SITE_URL if the site
// is moved to a verified custom domain; never derive canonical URLs from Host.
const { resolvePublicSiteUrl, createSeoIndexHandler, registerCrawlerRoutes } = require('./lib/http/seo-routes');
const PUBLIC_SITE_URL = resolvePublicSiteUrl(process.env.PUBLIC_SITE_URL);
// Prefer the persistent hosting mount even when an old DATA_DIR points to
// an ephemeral container path. Never silently start a second empty member DB.
const { isWithinPersistentRoot, resolveDataDirectory, canInitializeEmptyDatabase } = require('./lib/data-directory');
const PERSISTENT_DATA_ROOT = fs.existsSync('/data') ? path.resolve('/data') : null;
const CONFIGURED_DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null;
const LEGACY_DATA_DIR = PERSISTENT_DATA_ROOT && CONFIGURED_DATA_DIR && !isWithinPersistentRoot(PERSISTENT_DATA_ROOT, CONFIGURED_DATA_DIR)
  ? CONFIGURED_DATA_DIR : null;
let DATA_DIR = resolveDataDirectory({
  persistentRoot: PERSISTENT_DATA_ROOT,
  configuredPath: CONFIGURED_DATA_DIR,
  defaultPath: path.join(ROOT, 'data')
});
if (LEGACY_DATA_DIR) console.error(`Configured DATA_DIR ${LEGACY_DATA_DIR} is outside persistent storage; using ${DATA_DIR}. The legacy directory will not be modified automatically.`);
let UP_DIR = path.join(DATA_DIR, 'uploads');
let DB_FILE = path.join(DATA_DIR, 'data.json');
try { fs.mkdirSync(UP_DIR, { recursive: true }); }
catch (err) {
  if (fs.existsSync('/data')) {
    const persistentDir = '/data/rimaz';
    try {
      fs.mkdirSync(path.join(persistentDir, 'uploads'), { recursive: true });
      console.error(`Cannot create configured data directory ${DATA_DIR}: ${err.message}. Using persistent mount ${persistentDir}.`);
      DATA_DIR = persistentDir;
      UP_DIR = path.join(DATA_DIR, 'uploads');
      DB_FILE = path.join(DATA_DIR, 'data.json');
    } catch (persistentErr) {
      console.error(`Cannot initialize persistent data directory ${persistentDir}: ${persistentErr.message}`);
      throw persistentErr;
    }
  } else {
    console.error(`Cannot initialize data directory ${DATA_DIR}: ${err.message}`);
    throw err;
  }
}
let PRIVATE_MEDIA_DIR = path.join(DATA_DIR, 'private-media');
try { fs.mkdirSync(PRIVATE_MEDIA_DIR, { recursive: true }); }
catch (error) { console.error(`Cannot initialize private media directory ${PRIVATE_MEDIA_DIR}: ${error.message}`); throw error; }
const fullRestoreRecovery=recoverFullBackupRestoreJournal({dataDirectory:DATA_DIR,databasePath:DB_FILE,uploadsPath:UP_DIR});
if(fullRestoreRecovery.recovered)console.warn('Recovered an interrupted full backup restore before loading the database.');
else if(fullRestoreRecovery.reason==='committed-cleanup')console.log('Cleaned up a committed full restore journal; recovery copies were preserved.');
const staleBackupTemps=cleanupStaleBackupTemps(DATA_DIR,DB_FILE);
if(staleBackupTemps.removedDirectories||staleBackupTemps.removedFiles)console.log(`Removed stale backup temp data: ${staleBackupTemps.removedDirectories} media snapshot directories, ${staleBackupTemps.removedFiles} database temp files.`);
for(const item of staleBackupTemps.errors)console.warn(`Could not remove stale backup temp ${item.path}: ${item.message}`);

app.disable('x-powered-by');
app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('Permissions-Policy','camera=(self), microphone=(self), geolocation=()');if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');next();});
// Chat and control APIs exchange small structured payloads; uploads use disk-backed multipart routes.
// A strict parser ceiling prevents concurrent oversized JSON requests from multiplying RSS.
const HTTP_JSON_BODY_LIMIT = '512kb';
app.use(express.json({ limit: HTTP_JSON_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: '64kb', parameterLimit: 100 }));
const staticAssets = createStaticAssetRoutes({ app, staticMiddleware: express.static, root: ROOT, uploadDir: UP_DIR, version: require('./package.json').version, fsImpl: fs, logger: console });
({ assetDirs: BUILTIN_ASSET_DIRS, smileyFiles: BUILTIN_SMILEY_FILES, giftFiles: BUILTIN_GIFT_FILES, vipGiftFiles: BUILTIN_VIP_GIFT_FILES, assetRevision: SMILEY_ASSET_REVISION, smileys: BUILTIN_SMILEYS, smileyFileAliases: SMILEY_FILE_ALIASES, smileyFileSet: BUILTIN_SMILEY_FILE_SET } = staticAssets);
// Keep crawler directives and the sitemap on the same authoritative origin.
registerCrawlerRoutes(app, PUBLIC_SITE_URL);
// Static assets must not serve index.html before the dynamic SEO-aware page handler.
app.get('/index.html', (req,res)=>res.redirect(301,'/'));
app.use(express.static(path.join(ROOT, 'public'), { index: false }));

const sendSeoIndex = createSeoIndexHandler({
  fsImpl: fs,
  indexFile: INDEX_FILE,
  publicSiteUrl: PUBLIC_SITE_URL,
  getSiteSettings: () => db?.siteSettings,
  logger: console
});
// Render SEO metadata on the server so search engines receive the saved description in raw HTML.
app.get('/', sendSeoIndex);

const defaults = () => ({
  users: {}, guests: {}, virtualAccounts: [], sessions: {}, memberNumbers: {}, nextMemberNumber: 1, messages: [], wall: [], wallEnabled:true, notifications: {}, announcements: [], adminAuditLogs: [], loginHistory: [], adCampaigns: [], subscriptionPlans: [], subscriptions: [], ownerSetupCompleted:false, giftCatalogV3Initialized:false, smileysSeedVersion:0, smileysSeeded:false, rankDefinitions:[], rankArtCatalog:[], siteSettings: {siteName:'دردشة ريماز عراقية',tagline:'دردشة ريماز العراقية - دردشة عراقية للتواصل والتعارف والغرف والمحادثات العامة والخاصة.',notice:'',allowRegistration:true,allowGuests:true,modules:{wall:true,privateChat:true,voiceRooms:true,videoCalls:true,gifts:true}}, chatFilter: {enabled:false, words:[]}, welcomeMessages: [
    {id:'welcome-visitors',title:'دردشة ريماز عراقية',text:'إعزإئنا زوإر (دردشة ريماز عراقية)\nحياَكم الله منـورين الشاَت . الاعضاء الجدد نتمنيُ لكم اوقاَت سعيده',enabled:true},
    {id:'welcome-search',title:'الترحيب',text:'عزيزي الزائر للرجوع الينا اكتب في محرك البحث ( دردشة ريماز عراقية )\nنتمنا لكم وقت ممتعا',enabled:true}
  ],
  profiles: {}, lastLike: {}, accountPermissions: {}, permissionModelVersion:0, rankAudit: [], giftCatalog: [], vipGiftCatalog: [],
  chatShortcuts: [], customSmileys: [],
  rooms: [
    { id:'public', name:'الغرفة العامة', desc:'غرفة عامة ..', kind:'public', capacity:200, mics:0, owner:'admin' },
    { id:'friends', name:'غرفة الأصدقاء', desc:'غرفة خاصة ..', kind:'private', capacity:100, mics:0, owner:'admin' },
    { id:'love', name:'غرفة الحب', desc:'غرفة خاصة ..', kind:'private', capacity:100, mics:0, owner:'admin' },
    { id:'voice', name:'غرفة الصوت', desc:'مايك ..', kind:'voice', capacity:50, mics:5, owner:'admin' },
    { id:'admin-room', name:'غرفة الإدارة', desc:'غرفة الإدارة ..', kind:'private', capacity:100, mics:0, owner:'admin', theme:'black' }
  ],
  roomBans:{}, roomMutes:{}, roomKicks:{}, globalBans:{}, globalIpBans:{},
  wallLikes:{}, wallComments:{}, wallReadAt:{}, privateMessages:[], privateHidden:{}, privateRead:{}, ignored:{}
});
const LAST_KNOWN_GOOD_INTERVAL_MS = 60 * 1000;
const LAST_KNOWN_GOOD_FILE = DB_FILE + '.previous';
let lastKnownGoodDatabaseBackupAt = 0;

let db;
try {
  db = readJsonFile(DB_FILE);
  if (!db || typeof db !== 'object' || Array.isArray(db)) throw new Error('Database root must be a JSON object');
} catch (error) {
  if (error.code === 'ENOENT') {
    const legacyDatabaseFile = LEGACY_DATA_DIR ? path.join(LEGACY_DATA_DIR, 'data.json') : null;
    const legacyDatabaseExists = !!(legacyDatabaseFile && fs.existsSync(legacyDatabaseFile));
    if (legacyDatabaseExists) {
      console.error(`FATAL: persistent database is missing at ${DB_FILE}, but a legacy database exists at ${legacyDatabaseFile}. Refusing to create an empty member database; migrate the complete data directory after an independent backup.`);
      throw new Error('Refusing to initialize an empty database while a legacy member database exists outside persistent storage.');
    }
    if (!canInitializeEmptyDatabase({
      persistentRoot: PERSISTENT_DATA_ROOT,
      allowEmpty: process.env.RIMAZ_ALLOW_EMPTY_DATABASE_INIT === 'true',
      legacyDatabaseExists
    })) {
      console.error(`FATAL: persistent database is missing at ${DB_FILE}. Refusing to initialize empty accounts on an existing persistent mount. Restore the database or explicitly allow a first-time empty initialization.`);
      throw new Error('Refusing to initialize an empty database on persistent storage without explicit first-install approval.');
    }
    db = defaults();
  } else if (error instanceof SyntaxError || /Database root must be/.test(error.message || '')) {
    // Never replace a damaged database with empty defaults: preserve the original
    // bytes for recovery and stop startup before any migration can overwrite it.
    const recoveryCopy = `${DB_FILE}.corrupt-${Date.now()}`;
    try { fs.copyFileSync(DB_FILE, recoveryCopy, fs.constants.COPYFILE_EXCL); }
    catch (copyError) { console.error(`Could not create database recovery copy: ${copyError.message}`); }
    console.error(`FATAL: database JSON is invalid. Original file was preserved${fs.existsSync(recoveryCopy) ? ` at ${recoveryCopy}` : ''}. Repair or restore it before restarting.`);
    if(fs.existsSync(LAST_KNOWN_GOOD_FILE)){
      try{
        validateJsonFile(LAST_KNOWN_GOOD_FILE);
        console.error(`A separately preserved, JSON-valid last-known-good candidate exists at ${LAST_KNOWN_GOOD_FILE}. It was NOT applied automatically; inspect/restore it deliberately to avoid silently rolling back newer data.`);
      }catch(previousError){console.error(`Last-known-good candidate is not valid and must not be restored: ${previousError.message}`);}
    }else{
      console.error('No last-known-good database candidate exists; use an independently verified backup for recovery.');
    }
    throw new Error('Refusing to start with an invalid database to prevent data loss.');
  } else {
    console.error(`FATAL: cannot read database ${DB_FILE}: ${error.message}`);
    throw error;
  }
}
for (const [k,v] of Object.entries(defaults())) if (db[k] === undefined) db[k] = v;
db.virtualAccounts=normalizeVirtualAccounts(db.virtualAccounts,db.rooms);
if(!db.wallReadAt||typeof db.wallReadAt!=='object'||Array.isArray(db.wallReadAt))db.wallReadAt={};
if(!Array.isArray(db.adminAuditLogs)) db.adminAuditLogs=[];
if(!Array.isArray(db.loginHistory)) db.loginHistory=[];
if(!Array.isArray(db.adCampaigns)) db.adCampaigns=[];
if(!Array.isArray(db.subscriptionPlans)) db.subscriptionPlans=[];
if(!Array.isArray(db.subscriptions)) db.subscriptions=[];
if(!db.siteSettings||typeof db.siteSettings!=='object') db.siteSettings={siteName:'دردشة ريماز عراقية',tagline:'دردشة ريماز العراقية - دردشة عراقية للتواصل والتعارف والغرف والمحادثات العامة والخاصة.',notice:'',allowRegistration:true,allowGuests:true,modules:{}};
const DEFAULT_SITE_MODULES={wall:true,privateChat:true,voiceRooms:true,videoCalls:true,gifts:true};
if(!db.siteSettings.modules||typeof db.siteSettings.modules!=='object')db.siteSettings.modules={};
for(const [key,value] of Object.entries(DEFAULT_SITE_MODULES))db.siteSettings.modules[key]=db.siteSettings.modules[key]!==false;
Object.assign(db.siteSettings,{siteName:String(db.siteSettings.siteName||'دردشة ريماز عراقية').slice(0,60),tagline:String(db.siteSettings.tagline||'دردشة ريماز العراقية - دردشة عراقية للتواصل والتعارف والغرف والمحادثات العامة والخاصة.').slice(0,300),notice:String(db.siteSettings.notice||'').slice(0,300),allowRegistration:db.siteSettings.allowRegistration!==false,allowGuests:db.siteSettings.allowGuests!==false});
function siteModuleEnabled(name){return db.siteSettings?.modules?.[name]!==false;}
if(!db.chatFilter || typeof db.chatFilter!=='object') db.chatFilter={enabled:false,words:[]};
if(!Array.isArray(db.chatFilter.words)) db.chatFilter.words=[];else db.chatFilter.words=db.chatFilter.words.slice(0,200);
if(!Array.isArray(db.chatFilter.blockedWords)) db.chatFilter.blockedWords=db.chatFilter.words.slice(0,200);else db.chatFilter.blockedWords=db.chatFilter.blockedWords.slice(0,200);
if(!Array.isArray(db.chatFilter.allowedWords)) db.chatFilter.allowedWords=[];else db.chatFilter.allowedWords=db.chatFilter.allowedWords.slice(0,200);
if(!Array.isArray(db.chatFilter.monitoredWords)) db.chatFilter.monitoredWords=[];else db.chatFilter.monitoredWords=db.chatFilter.monitoredWords.slice(0,200);
if(!Array.isArray(db.chatFilter.monitorLog)) db.chatFilter.monitorLog=[];else db.chatFilter.monitorLog=db.chatFilter.monitorLog.slice(-200);
if(!Array.isArray(db.chatShortcuts)) db.chatShortcuts=[]; if(!Array.isArray(db.customSmileys)) db.customSmileys=[];
// Gallery migration v9: install the supplied artwork pack and requested mobile emojis once.
// Migration v10 repairs an empty/partial built-in catalogue without replacing member-added entries.
// Seed items have stable IDs, so re-running this reconciliation cannot duplicate them.
{
  const classicFiles=Object.keys(BUILTIN_SMILEYS).sort();
  const artwork=classicFiles.map((file,i)=>({id:'rimaz-art-'+String(i+1).padStart(3,'0'),icon:BUILTIN_SMILEYS[file],name:'سميل '+String(i+1),shortcut:''}));
  const mobile=ALL_MOBILE_EMOJIS.map((icon,i)=>({id:'rimaz-mobile-'+String(i+1).padStart(3,'0'),icon,name:'إيموجي موبايل '+String(i+1),shortcut:''}));
  let changed=false;
  if(Number(db.smileysSeedVersion||0)<9){
    db.customSmileys=[...artwork,...mobile];
    db.smileysSeedVersion=9;
    db.smileysSeeded=true;
    changed=true;
  }
  if(Number(db.smileysSeedVersion||0)<10){
    const reconciliation=reconcileSmileyCatalog(db.customSmileys,[...artwork,...mobile]);
    db.customSmileys=reconciliation.smileys;
    db.smileysSeedVersion=10;
    db.smileysSeeded=true;
    changed=true;
    console.log(`Reconciled smiley catalogue migration v10; restored ${reconciliation.restoredCount} missing built-in entries while preserving ${db.customSmileys.length-reconciliation.restoredCount} existing entries.`);
  }
  if(Number(db.smileysSeedVersion||0)<11){
    let normalizedCount=0;
    for(const item of db.customSmileys){
      if(!item||typeof item!=='object')continue;
      const normalized=versionBuiltinSmileyUrl(item.icon,{
        files:BUILTIN_SMILEY_FILE_SET,
        aliases:SMILEY_FILE_ALIASES,
        revision:SMILEY_ASSET_REVISION
      });
      if(normalized!==item.icon){item.icon=normalized;normalizedCount++;changed=true;}
    }
    db.smileysSeedVersion=11;
    changed=true;
    console.log(`Migrated built-in smiley URLs to canonical revision ${SMILEY_ASSET_REVISION}; normalized ${normalizedCount} saved catalogue entries.`);
  }
  if(changed){
    try { save(); }
    catch(e) { console.error('FATAL: could not persist smiley gallery migration; startup stopped:',e.message); throw new Error('Smiley gallery migration could not be persisted; refusing to start with uncommitted startup state.'); }
  }
}


// Ensure the agreed administration room exists on older saved databases.
if(!Array.isArray(db.rooms)) db.rooms=[];
if(!db.rooms.some(r=>r.id==='admin-room')) db.rooms.push({id:'admin-room',name:'غرفة الإدارة',desc:'غرفة الإدارة ..',kind:'private',capacity:100,mics:0,owner:'admin',theme:'black'});
for(const r of db.rooms){delete r.micLikesRequired;if(!['black','red'].includes(r.theme))r.theme=(r.id==='public'||r.id==='admin-room')?'black':'red';if(!/^#[0-9a-fA-F]{6}$/.test(String(r.nameColor||'')))r.nameColor=r.theme==='black'?'#111111':'#c91624';if(typeof r.micEnabled!=='boolean')r.micEnabled=r.kind==='voice';const likesRequired=Number(r.likesRequired);r.likesRequired=Number.isSafeInteger(likesRequired)&&likesRequired>=0&&likesRequired<=1000000?likesRequired:0;}
if(!Array.isArray(db.welcomeMessages) || db.welcomeMessages.length===0) db.welcomeMessages=defaults().welcomeMessages;
// Migrate the earlier placeholder/default greeting set to the agreed editable pair,
// while preserving any genuinely customized messages.
const agreedWelcomeDefaults=defaults().welcomeMessages;
const legacyWelcomeTexts=new Set(['إدارة ريماز ترحب بالأعضاء الداخلين','أهلاً وسهلاً بكم في دردشة ريماز عراقية']);
if(Array.isArray(db.welcomeMessages) && db.welcomeMessages.length && db.welcomeMessages.every(m=>legacyWelcomeTexts.has(String(m.text||'').trim()))) db.welcomeMessages=agreedWelcomeDefaults;
// If the saved set is the old default pair, replace it with the approved default text.
if(Array.isArray(db.welcomeMessages) && db.welcomeMessages.length===2 && db.welcomeMessages.some(m=>String(m.text||'').includes('إدارة ريماز ترحب'))) db.welcomeMessages=agreedWelcomeDefaults;
try { save(); } catch(e) { console.error('FATAL: could not persist welcome-message defaults/migration; startup stopped:',e.message); throw new Error('Welcome-message migration could not be persisted; refusing to start with uncommitted startup state.'); }
// Remove expired timed announcements after restarts; expiry is stored with the announcement.
const expiredAnnouncementIds=new Set((db.announcements||[]).filter(a=>a&&['5m','15m'].includes(a.duration)&&Number(a.at)+900000<=Date.now()).map(a=>String(a.id)));
if(expiredAnnouncementIds.size){
  const expiredAnnouncementMessages=(db.messages||[]).filter(message=>[...expiredAnnouncementIds].some(id=>String(message.announcementId||'')===id||String(message.id||'').startsWith(id+'-')));
  db.announcements=(db.announcements||[]).filter(a=>!expiredAnnouncementIds.has(String(a.id)));
  db.messages=(db.messages||[]).filter(message=>![...expiredAnnouncementIds].some(id=>String(message.announcementId||'')===id||String(message.id||'').startsWith(id+'-')));
  try{save()}catch(e){console.error('FATAL: could not persist expired-announcement cleanup; startup stopped:',e.message);throw new Error('Expired-announcement cleanup could not be persisted; refusing to start with uncommitted startup state.')}
  for(const message of expiredAnnouncementMessages)if(message?.media?.url)removePublicUploadIfUnreferenced(message.media.url);
}
// Direct private conversations and the wall are separate from db.rooms.
// Keep room announcements available in every configured room, including rooms
// whose access kind is private; only one-to-one DMs and the wall are excluded.
// One permission model: the seven visible ranks. Legacy generic roles are migrated once below.
const RANK_PERMISSION_PROFILES=['admin-full','admin-shield','crown-gold','crown-silver','super-black','super-white','super-red'];
db.accountPermissions=db.accountPermissions&&typeof db.accountPermissions==='object'?db.accountPermissions:{};
function refreshLastKnownGoodDatabase(){
  if(!fs.existsSync(DB_FILE))return;
  const now=Date.now();
  if(now-lastKnownGoodDatabaseBackupAt<LAST_KNOWN_GOOD_INTERVAL_MS)return;
  const tempFile=`${DB_FILE}.${process.pid}.database-backup.${crypto.randomBytes(8).toString('hex')}.tmp`;
  let fd=null;
  try{
    // Preserve the prior committed generation, but never promote an invalid recovery copy.
    fs.copyFileSync(DB_FILE,tempFile,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(tempFile,0o600);
    fd=fs.openSync(tempFile,'r+');
    fs.fsyncSync(fd);
    fs.closeSync(fd);fd=null;
    validateJsonFile(tempFile);
    fs.renameSync(tempFile,LAST_KNOWN_GOOD_FILE);
    try{const dirFd=fs.openSync(DATA_DIR,'r');try{fs.fsyncSync(dirFd);}finally{fs.closeSync(dirFd);}}
    catch(syncError){console.error('Last-known-good database directory sync unavailable:',syncError.message);}
    lastKnownGoodDatabaseBackupAt=now;
  }catch(error){
    if(fd!==null){try{fs.closeSync(fd);}catch(_){}}
    try{fs.unlinkSync(tempFile);}catch(_){}
    throw new Error('Could not refresh the verified last-known-good database copy: '+error.message);
  }
}


function withChatPersistenceTransaction(work){
  return chatPersistenceQueue.run(work);
}

async function refreshLastKnownGoodDatabaseAsync(syncGeneration){
  try{await fs.promises.access(DB_FILE);}catch(error){if(error.code==='ENOENT')return;throw error;}
  const now=Date.now();
  if(now-lastKnownGoodDatabaseBackupAt<LAST_KNOWN_GOOD_INTERVAL_MS)return;
  const tempFile=`${DB_FILE}.${process.pid}.database-backup.${crypto.randomBytes(8).toString('hex')}.tmp`;
  let handle=null;
  try{
    await fs.promises.copyFile(DB_FILE,tempFile,fs.constants.COPYFILE_EXCL);
    await fs.promises.chmod(tempFile,0o600);
    handle=await fs.promises.open(tempFile,'r+');
    await handle.sync();
    await handle.close();handle=null;
    await validateJsonFileAsync(tempFile);
    if(syncGeneration!==databaseSyncSaveGeneration){await fs.promises.unlink(tempFile).catch(()=>{});return;}
    // No await between the generation fence and rename: a synchronous save
    // cannot interleave and replace the backup with an older generation.
    fs.renameSync(tempFile,LAST_KNOWN_GOOD_FILE);
    lastKnownGoodDatabaseBackupAt=now;
    try{const dir=await fs.promises.open(DATA_DIR,'r');try{await dir.sync();}finally{await dir.close();}}
    catch(syncError){console.error('Last-known-good database directory sync unavailable:',syncError.message);}
  }catch(error){
    if(handle){try{await handle.close();}catch(_){}}
    try{await fs.promises.unlink(tempFile);}catch(_){}
    throw new Error('Could not refresh the verified last-known-good database copy asynchronously: '+error.message);
  }
}

const databaseAsyncSaver=createDatabaseAsyncSaver({
  fsImpl:fs,
  cryptoImpl:crypto,
  getDataDirectory:()=>DATA_DIR,
  getDatabaseFile:()=>DB_FILE,
  getSyncGeneration:()=>databaseSyncSaveGeneration,
  getDatabase:()=>db,
  cloneDatabaseSnapshot,
  writeJsonAsync,
  validateJsonFileAsync,
  refreshLastKnownGoodDatabaseAsync,
  recordDatabaseSaveDiagnostic,
  logger:console
});
function saveAsyncRaw(){return databaseAsyncSaver.saveAsync();}
const saveAsync=createCommittedSave(saveAsyncRaw);

function save(){
  // Startup migrations and legacy low-frequency paths retain the synchronous durable contract.
  // Runtime chat writes use saveAsync() and are fenced against this commit generation.
  // Private messages are deliberately memory-only and are never written to disk.
  const startedAt=Date.now(),phases={};
  const snapshot = { ...db, privateMessages: [] };
  const tempFile = `${DB_FILE}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let fd = null,bytes=0,error=null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fd = fs.openSync(tempFile, 'wx', 0o600);
    let phaseAt=Date.now();
    writeJsonSync(fd, snapshot);
    phases.serializeAndWriteMs=Date.now()-phaseAt;
    try{bytes=fs.fstatSync(fd).size}catch(_){}
    phaseAt=Date.now();
    fs.fsyncSync(fd);
    phases.fileSyncMs=Date.now()-phaseAt;
    fs.closeSync(fd); fd = null;
    phaseAt=Date.now();
    validateJsonFile(tempFile);
    phases.validationMs=Date.now()-phaseAt;
    phaseAt=Date.now();
    refreshLastKnownGoodDatabase();
    phases.backupMs=Date.now()-phaseAt;
    phaseAt=Date.now();
    fs.renameSync(tempFile, DB_FILE);
    try { const dirFd=fs.openSync(DATA_DIR,'r'); try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); } }
    catch (syncError) { console.error('Database directory sync unavailable after atomic replacement:',syncError.message); }
    phases.renameAndDirectorySyncMs=Date.now()-phaseAt;
    databaseSyncSaveGeneration++;
  } catch (caught) {
    error=caught;
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
    try { fs.unlinkSync(tempFile); } catch (_) {}
    throw caught;
  } finally {
    if(typeof recordDatabaseSaveDiagnostic==='function')recordDatabaseSaveDiagnostic(startedAt,phases,bytes,error);
  }
}
// v46.82.0: seed the current standard catalogue once and forcibly replace legacy VIP entries once.
let giftCatalogMigrationChanged=false;
if(db.giftCatalogV4Initialized!==true){
  giftCatalogMigrationChanged=true;
  db.giftCatalog=BUILTIN_GIFT_FILES.map((file,i)=>({id:'gift-pack-'+String(i+1).padStart(3,'0'),name:'هدية',icon:'🎁',image:'/gifts/'+file,price:0,builtin:true,packVersion:5}));
  db.giftCatalogV4Initialized=true;
  db.giftCatalogV5Initialized=true;
}
if(db.giftCatalogV5Initialized!==true){
  giftCatalogMigrationChanged=true;
  db.giftCatalog=BUILTIN_GIFT_FILES.map((file,i)=>({id:'gift-pack-'+String(i+1).padStart(3,'0'),name:'هدية',icon:'🎁',image:'/gifts/'+file,price:0,builtin:true,packVersion:5}));
  db.giftCatalogV5Initialized=true;
}
// v46.83.0: replace the legacy VIP gift catalogue with the exact latest user-supplied asset.
// This is a one-time data migration, not a display filter: old VIP catalogue entries are discarded.
// v46.84.0: canonical VIP catalogue reset. Remove every legacy VIP catalogue item
// and obsolete VIP gift assignment from profiles; retain VIP membership itself and ordinary gifts.
if(db.vipGiftCatalogV7Initialized!==true){
  giftCatalogMigrationChanged=true;
  db.vipGiftCatalog=[{id:'vip-gift-pack-001',name:'هدية VIP',icon:'👑',image:'/vip-gifts/vip-special.gif',builtin:true,packVersion:4,category:'vip'}];
  db.vipGiftCatalogV7Initialized=true;
  for(const profileData of Object.values(db.profiles||{})){
    if(!profileData||!Array.isArray(profileData.gifts))continue;
    const before=profileData.gifts.length;
    profileData.gifts=profileData.gifts.filter(g=>String(g?.category||'')!=='vip' && !String(g?.giftId||'').toLowerCase().includes('vip') && !String(g?.giftImage||'').startsWith('/vip-gifts/'));
    if(profileData.gifts.length!==before)giftCatalogMigrationChanged=true;
  }
}
if(!Array.isArray(db.vipGiftCatalog))db.vipGiftCatalog=[];
try{if(giftCatalogMigrationChanged)save();}catch(error){console.error('FATAL: could not persist gift catalogue migration; startup stopped:',error.message);throw new Error('Gift catalogue migration could not be persisted; refusing to start with uncommitted startup state.')}

function migratePrivateMediaToProtectedStorage(){
  let changed=false;
  for(const message of (db.privateMessages||[])){
    const media=message?.media;
    const url=String(media?.url||'');
    if(!url.startsWith('/uploads/'))continue;
    const filename=path.basename(url.slice('/uploads/'.length));
    if(!filename||filename!==url.slice('/uploads/'.length)||! /^[a-zA-Z0-9._-]{1,180}$/.test(filename))continue;
    const publicPath=path.join(UP_DIR,filename),privatePath=path.join(PRIVATE_MEDIA_DIR,filename);
    try{
      const publicUrl='/uploads/'+filename;
      const referencedOutsidePrivateMessages=Object.entries(db).some(([key,value])=>key!=='privateMessages'&&containsStoredUrl(value,publicUrl));
      let privateFileCreated=false,publicDirectoryChanged=false;
      if(fs.existsSync(privatePath)){
        if(fs.existsSync(publicPath)&&!referencedOutsidePrivateMessages){
          fs.unlinkSync(publicPath);
          publicDirectoryChanged=true;
        }
      }else if(fs.existsSync(publicPath)){
        if(referencedOutsidePrivateMessages)fs.copyFileSync(publicPath,privatePath);
        else{
          fs.renameSync(publicPath,privatePath);
          publicDirectoryChanged=true;
        }
        privateFileCreated=true;
      }
      // A legacy private-media move is not committed until the protected file
      // and every changed directory entry are durable. Startup must stop rather
      // than persist a private URL whose bytes could disappear after a crash.
      if(privateFileCreated)syncFileAndDirectory(privatePath,PRIVATE_MEDIA_DIR);
      if(publicDirectoryChanged)syncDirectory(UP_DIR);
      media.url='/api/private/media/'+filename;
      changed=true;
    }catch(error){
      console.error(`FATAL: could not secure legacy private media ${filename}: ${error.message}`);
      throw new Error('Private media migration failed; startup stopped to avoid exposing private uploads.');
    }
  }
  if(changed){
    try{save();console.log('Migrated legacy private media into protected storage.');}
    catch(error){console.error('FATAL: private media migration could not be saved:',error.message);throw new Error('Private media migration could not be persisted; startup stopped.');}
  }
}
migratePrivateMediaToProtectedStorage();

// Private conversations are transient by design: remove any history left by an
// older release and purge its protected media when this server starts.
function purgePrivateHistoryAtStartup(){
  const hadHistory=(db.privateMessages||[]).length>0;
  db.privateMessages=[];
  let notificationsChanged=false;
  for(const [name,items] of Object.entries(db.notifications||{})){
    if(!Array.isArray(items))continue;
    const retained=items.filter(item=>!String(item?.type||'').startsWith('private'));
    if(retained.length!==items.length){db.notifications[name]=retained;notificationsChanged=true;}
  }
  let removedFiles=0;
  for(const entry of fs.readdirSync(PRIVATE_MEDIA_DIR,{withFileTypes:true})){
    if(!entry.isFile())continue;
    try{fs.unlinkSync(path.join(PRIVATE_MEDIA_DIR,entry.name));removedFiles++;}
    catch(error){if(error.code!=='ENOENT')console.warn('Startup private media purge failed:',error.message);}
  }
  if(hadHistory||removedFiles)console.log(`Purged transient private history and ${removedFiles} private media file(s).`);
  // Persist notification-only cleanup too; otherwise stale private notices remain on disk
  // and are needlessly reprocessed after every restart.
  if(hadHistory||removedFiles||notificationsChanged)save();
}
purgePrivateHistoryAtStartup();

const ANNOUNCEMENT_INTERVAL_MS=15*60*1000;
function announcementMessage(item,at=Date.now(),idSuffix=String(at)){
  if(item.duration==='15m')return {id:String(item.id)+'-'+idSuffix,announcementId:String(item.id),room:'__broadcast__',from:item.from,displayName:item.displayName||displayName(item.from),role:item.role||roleOf({name:item.from}),type:'announcement',text:item.text,at,duration:item.duration,profile:item.profile||profile(item.from)};
  return {id:String(item.id)+'-'+idSuffix,announcementId:String(item.id),room:'__broadcast__',from:'الإدارة',displayName:'الإدارة',title:item.title||'إعلان إداري',role:'member',type:'announcement',text:item.text,at,duration:item.duration,profile:{}};
}
// Room history on entry contains presence notices only. Announcements are
// live scheduled broadcasts; replaying them here made every room entry look like
// a fresh ad delivery and caused multiple permanent ads to stack with greetings.
function roomHistoryWithAnnouncements(roomId,viewer,createdAt=0){
  const items=(db.messages||[]).filter(m=>m.room===roomId&&Number(m.at||0)>=createdAt&&m.type==='presence'&&canSeePresenceNotice(viewer,m));
  // Message identity is account-backed, not a stale snapshot captured when the
  // message was sent. Resolve the current display name and profile on every history
  // delivery so rank/name changes are consistent across browsers and old messages.
  const currentItems=items.map(item=>{
    if(!item?.from || ['announcement','welcome'].includes(item.type))return item;
    const currentProfile=profile(item.from);
    const account=getUser(item.from)||getGuest(item.from);
    return {...item,displayName:displayName(item.from),profile:currentProfile,role:roleOf({name:item.from,role:account?.role})};
  });
  return currentItems.sort((a,b)=>Number(a.at||0)-Number(b.at||0)).slice(-200);
}
async function publishAnnouncement(item,{register=false}={}){
  if(!item||!item.id)return [];
  return withChatPersistenceTransaction(async()=>{
    const quotaActor=item._rankQuotaActor||null;if(Object.prototype.hasOwnProperty.call(item,'_rankQuotaActor'))delete item._rankQuotaActor;
    const quota=quotaActor?consumeDailyRankQuota(quotaActor,'announcementsDaily'):null;
    if(quota&&!quota.ok){const error=new Error('Daily announcement quota exceeded');error.code='RANK_QUOTA_EXCEEDED';error.quota=quota;throw error;}
    const at=Date.now();
    const previousAnnouncements=db.announcements;
    const previousMessages=db.messages;
    const previousLastPublishedAt=item.lastPublishedAt;
    const hadLastPublishedAt=Object.prototype.hasOwnProperty.call(item,'lastPublishedAt');
    const previousNextScheduledAt=item.nextScheduledAt;
    const hadNextScheduledAt=Object.prototype.hasOwnProperty.call(item,'nextScheduledAt');
    if(register)db.announcements=[...(db.announcements||[]),item].slice(-100).reverse();
    if(item.duration==='permanent'){item.lastPublishedAt=at;delete item.nextScheduledAt;}
    const message=announcementMessage(item,at,String(at));
    const nextMessages=[...(db.messages||[]),message];
    const evictedMessages=nextMessages.slice(0,Math.max(0,nextMessages.length-1000));
    db.messages=nextMessages.slice(-1000);
    try{await saveAsync();}
    catch(error){
      quota?.rollback?.();
      if(register){if(previousAnnouncements===undefined)delete db.announcements;else db.announcements=previousAnnouncements;}
      if(previousMessages===undefined)delete db.messages;else db.messages=previousMessages;
      if(hadLastPublishedAt)item.lastPublishedAt=previousLastPublishedAt;else delete item.lastPublishedAt;
      if(hadNextScheduledAt)item.nextScheduledAt=previousNextScheduledAt;else delete item.nextScheduledAt;
      throw error;
    }
    // Retire media evicted by the bounded history only after its replacement is durable.
    for(const evicted of evictedMessages)if(evicted?.media?.url)removePublicUploadIfUnreferenced(evicted.media.url);
    // Announcements are site-wide; broadcast only after durable commit.
    io.emit('message',message);
    return [message];
  });
}
const permanentAnnouncementTimers=new Map();
const announcementExpiryTimers=new Map();
async function removeAnnouncement(itemId){
  const id=String(itemId);
  return withChatPersistenceTransaction(async()=>{
    const previousAnnouncements=db.announcements;
    const previousMessages=db.messages;
    const removed=(db.messages||[]).filter(m=>String(m.announcementId||'')===id||String(m.id||'').startsWith(id+'-'));
    db.announcements=(db.announcements||[]).filter(a=>String(a.id)!==id);
    db.messages=(db.messages||[]).filter(m=>String(m.announcementId||'')!==id&&!String(m.id||'').startsWith(id+'-'));
    try{await saveAsync();}
    catch(error){
      if(previousAnnouncements===undefined)delete db.announcements;else db.announcements=previousAnnouncements;
      if(previousMessages===undefined)delete db.messages;else db.messages=previousMessages;
      throw error;
    }
    const expiryTimer=announcementExpiryTimers.get(id);if(expiryTimer)clearTimeout(expiryTimer);announcementExpiryTimers.delete(id);
    const permanentTimer=permanentAnnouncementTimers.get(id);if(permanentTimer)clearTimeout(permanentTimer);permanentAnnouncementTimers.delete(id);
    // Remove any attached media only after the announcement/message snapshot is durable.
    for(const message of removed)if(message?.media?.url)removePublicUploadIfUnreferenced(message.media.url);
    for(const message of removed)io.emit('message-deleted',{id:message.id});
    scheduleAllPermanentAnnouncements();
    return removed;
  });
}
function scheduleAnnouncementExpiry(item,retryDelay=null){
  if(!item||!['5m','15m'].includes(item.duration)||!item.id)return;
  const id=String(item.id),oldTimer=announcementExpiryTimers.get(id);if(oldTimer)clearTimeout(oldTimer);
  const due=retryDelay===null?Number(item.at||Date.now())+ANNOUNCEMENT_INTERVAL_MS:Date.now()+Math.max(1000,Number(retryDelay)||60000);
  const timer=setTimeout(async()=>{
    announcementExpiryTimers.delete(id);
    try{await removeAnnouncement(id);}catch(error){
      console.error('Timed announcement expiry save failed; retrying:',error.message);
      const current=(db.announcements||[]).find(a=>String(a.id)===id);
      if(current)scheduleAnnouncementExpiry(current,60000);
    }
  },Math.max(0,due-Date.now()));
  timer.unref?.();announcementExpiryTimers.set(id,timer);
}
function schedulePermanentAnnouncement(item,retryDelay=null){
  if(!item||item.duration!=='permanent'||!item.id)return;
  const id=String(item.id),oldTimer=permanentAnnouncementTimers.get(id);if(oldTimer)clearTimeout(oldTimer);
  const now=Date.now();
  const due=retryDelay!==null?now+Math.max(1000,Number(retryDelay)||60000):(Number(item.lastPublishedAt||0)>0?Number(item.lastPublishedAt)+ANNOUNCEMENT_INTERVAL_MS:Math.max(now,Number(item.nextScheduledAt||now)));
  const timer=setTimeout(async()=>{
    permanentAnnouncementTimers.delete(id);
    const current=(db.announcements||[]).find(a=>String(a.id)===id&&a.duration==='permanent');
    if(!current)return;
    try{await publishAnnouncement(current);schedulePermanentAnnouncement(current);}
    catch(error){console.error('Permanent announcement publish failed; retrying:',error.message);schedulePermanentAnnouncement(current,60000);}
  },Math.max(0,due-now));
  timer.unref?.();permanentAnnouncementTimers.set(id,timer);
}
function scheduleAllPermanentAnnouncements(){
  for(const timer of permanentAnnouncementTimers.values())clearTimeout(timer);
  permanentAnnouncementTimers.clear();
  const now=Date.now();
  const items=(db.announcements||[]).filter(a=>a&&a.duration==='permanent'&&a.id).slice().sort((a,b)=>Number(a.at||0)-Number(b.at||0));
  const pending=items.filter(a=>!(Number(a.lastPublishedAt)>0));
  const slot=ANNOUNCEMENT_INTERVAL_MS/Math.max(1,items.length);
  const firstOffset=items.some(a=>Number(a.lastPublishedAt)>0)?1:0;
  pending.forEach((item,index)=>{item.nextScheduledAt=now+Math.round((index+firstOffset)*slot);schedulePermanentAnnouncement(item);});
  items.filter(a=>Number(a.lastPublishedAt)>0).forEach(schedulePermanentAnnouncement);
}

function scheduleAllAnnouncements(){
  for(const timer of announcementExpiryTimers.values())clearTimeout(timer);
  announcementExpiryTimers.clear();
  for(const timer of permanentAnnouncementTimers.values())clearTimeout(timer);
  permanentAnnouncementTimers.clear();
  for(const item of (db.announcements||[]))if(['5m','15m'].includes(item.duration))scheduleAnnouncementExpiry(item);
  scheduleAllPermanentAnnouncements();
}
scheduleAllAnnouncements();

const PUBLIC_RETENTION_MS=12*60*60*1000;
function containsStoredUrl(value,url,seen=new Set()){
  if(value===url)return true;
  if(!value||typeof value!=='object'||seen.has(value))return false;
  seen.add(value);
  for(const child of Object.values(value))if(containsStoredUrl(child,url,seen))return true;
  return false;
}
function removePrivateMediaIfUnreferenced(url){
  const value=String(url||'');
  const prefix='/api/private/media/';
  if(!value.startsWith(prefix))return;
  const filename=value.slice(prefix.length);
  if(!filename||path.basename(filename)!==filename||!/^[a-zA-Z0-9._-]{1,180}$/.test(filename))return;
  // Check retained messages and every other database branch. Avoid rescanning
  // the entire 5,000-message history for each item evicted at the retention edge.
  if((db.privateMessages||[]).some(message=>message?.media?.url===value))return;
  for(const [key,branch] of Object.entries(db))if(key!=='privateMessages'&&containsStoredUrl(branch,value))return;
  const file=path.resolve(PRIVATE_MEDIA_DIR,filename);
  if(path.dirname(file)!==path.resolve(PRIVATE_MEDIA_DIR))return;
  try{fs.unlinkSync(file);}
  catch(error){if(error.code!=='ENOENT')console.warn('Private media retention cleanup failed:',error.message);}
}
function removePublicUploadIfUnreferenced(url){
  const value=String(url||'');
  if(!value.startsWith('/uploads/'))return;
  const filename=value.slice('/uploads/'.length);
  if(!filename||path.basename(filename)!==filename||!/^[a-zA-Z0-9._-]{1,180}$/.test(filename))return;
  if(containsStoredUrl(db,value))return;
  try{fs.unlinkSync(path.join(UP_DIR,filename));}
  catch(error){if(error.code!=='ENOENT')console.warn('Expired public media cleanup failed:',error.message);}
}
const MAX_WALL_POSTS=300;
async function appendWallPostTransaction(post){
  const cooldown=getWallPostCooldown({posts:db.wall,author:post?.from,intervalMinutes:db.siteSettings?.wallPostIntervalMinutes,now:Date.now(),keyName});
  if(cooldown.remainingMs>0){const error=new Error('يجب الانتظار قبل نشر منشور آخر على الحائط');error.code='WALL_POST_COOLDOWN';error.retryAfterSeconds=Math.ceil(cooldown.remainingMs/1000);throw error;}
  const previousWall=db.wall;
  const previousWallLikes=db.wallLikes;
  const previousWallComments=db.wallComments;
  const next=[...(Array.isArray(db.wall)?db.wall:[]),post];
  const overflow=Math.max(0,next.length-MAX_WALL_POSTS);
  const removed=overflow?next.slice(0,overflow):[];
  db.wall=next.slice(-MAX_WALL_POSTS);
  if(removed.length){
    const nextLikes={...(db.wallLikes||{})};
    const nextComments={...(db.wallComments||{})};
    for(const item of removed){
      const id=String(item?.id??'');
      if(!id)continue;
      delete nextLikes[id];
      delete nextComments[id];
    }
    db.wallLikes=nextLikes;
    db.wallComments=nextComments;
  }
  const wallSaveStartedAt=Date.now();
  try{await saveAsync();}
  catch(error){
    if(previousWall===undefined)delete db.wall;else db.wall=previousWall;
    if(previousWallLikes===undefined)delete db.wallLikes;else db.wallLikes=previousWallLikes;
    if(previousWallComments===undefined)delete db.wallComments;else db.wallComments=previousWallComments;
    throw error;
  }finally{if(typeof recordChatPathLatency==='function')recordChatPathLatency('wallSave',Date.now()-wallSaveStartedAt);}
  // Files and client state are changed only after the bounded wall snapshot is durable.
  for(const item of removed)if(item?.media?.url)removePublicUploadIfUnreferenced(item.media.url);
  return removed;
}

function appendWallPost(post){return withChatPersistenceTransaction(()=>appendWallPostTransaction(post));}

const publicRetentionService=createPublicRetentionService({
  db,
  retentionMs:PUBLIC_RETENTION_MS,
  save:saveAsync,
  emit:(event,payload)=>io.emit(event,payload),
  removeMedia:removePublicUploadIfUnreferenced,
  logger:console
});
async function cleanupExpiredPublicContentTransaction(now=Date.now()){
  return publicRetentionService.cleanup(now);
}
async function cleanupExpiredPublicContent(now=Date.now()){return withChatPersistenceTransaction(()=>cleanupExpiredPublicContentTransaction(now));}

const publicRetentionStartup=cleanupExpiredPublicContent();
const publicRetentionTimer=setInterval(()=>{cleanupExpiredPublicContent().catch(error=>console.error('Unexpected 12-hour public retention failure:',error.message));},60*1000);
publicRetentionTimer.unref?.();

const sessions = new Map(); // sid -> {name,type,created}
const adminBackupDownloadTickets = new Map(); // bounded, short-lived, one-use browser download tickets
const MAX_ADMIN_BACKUP_DOWNLOAD_TICKETS = 4;
const ADMIN_BACKUP_DOWNLOAD_TTL_MS = 60 * 1000;
const MAX_PRIVATE_MEDIA_TICKETS=4096;
const MAX_PRIVATE_MEDIA_TICKETS_PER_ACCOUNT=32;
const privateMediaTicketStore=createPrivateMediaTicketStore({randomBytes:bytes=>crypto.randomBytes(bytes),maxTickets:MAX_PRIVATE_MEDIA_TICKETS,maxPerAccount:MAX_PRIVATE_MEDIA_TICKETS_PER_ACCOUNT});
const privateMediaPlaybackTickets=privateMediaTicketStore.tickets;
function createPrivateMediaPlaybackTicket(filename,account,now=Date.now()){return privateMediaTicketStore.issue(filename,account,now);}
const privateMediaPlaybackTicketCleanup=setInterval(()=>privateMediaTicketStore.prune(),5*60*1000);
privateMediaPlaybackTicketCleanup.unref?.();
for (const [sid,s] of Object.entries(db.sessions||{})) sessions.set(sid,s);
const roomSockets = new Map();
const socketUsers = new Map();
// WebRTC signaling is relayed only between peers with a recent, server-authorized offer.
const activeCallPairs = new Map();
const { createPrivateCallState } = require('./lib/chat/private-call-state');
const privateCallState = createPrivateCallState({ activeCallPairs, socketBySession });
function clearActiveCallPair(pair){return privateCallState.clearPair(pair);}
function clearActiveCallPairsForSession(sid,name){return privateCallState.clearForSession(sid,name);}
const activeVoicePairs = new Map(); // Authorized room-scoped speaker/listener negotiations.
const MAX_ACTIVE_VOICE_PAIRS=8192;
const VOICE_PAIR_TTL_MS=120000;
function pruneActiveVoicePairs(now=Date.now()){for(const [key,state] of activeVoicePairs){if(!state||!Number.isFinite(state.created)||now-state.created>VOICE_PAIR_TTL_MS)activeVoicePairs.delete(key);}}
const activeVoicePairCleanup=setInterval(()=>pruneActiveVoicePairs(),30000);
activeVoicePairCleanup.unref?.();
function voiceRoomPairKey(room,a,b){return String(room)+'::'+callPairKey(a,b);}
const callSignalWindows = new Map();
const voiceSignalWindows = new Map(); // Separate signaling budget: room microphones never consume private-call quota.
const voiceSignalSecurity = createVoiceSignalSecurity({ callSignalWindows, voiceSignalWindows });
function callPairKey(a,b){return voiceSignalSecurity.callPairKey(a,b);}
function allowCallSignal(sid){return voiceSignalSecurity.allowCallSignal(sid);}
function allowVoiceSignal(sid){return voiceSignalSecurity.allowVoiceSignal(sid);}
function validSessionDescription(value,type){return voiceSignalSecurity.validSessionDescription(value,type);}
function validIceCandidate(value){return voiceSignalSecurity.validIceCandidate(value);}
// Send configured welcome cards only once per authenticated session, not on every room change.
const welcomeSentSessions = new Set();
// Per-room raised-mic state (not shared across rooms).
const voiceSpeakers = new Map();
const roomRuntime=createRoomRuntime({
  roomSockets,
  socketUsers,
  voiceSpeakers,
  activeVoicePairs,
  getRooms:()=>db.rooms,
  emitRoom:(room,event,payload)=>io.to(room).emit(event,payload),
  socketBySession
});
function emitVoiceState(room){return roomRuntime.emitVoiceState(room);}
function removeSessionFromRoomRuntime(sid,room){return roomRuntime.removeSessionFromRoom(sid,room);}
function clearDeletedRoomRuntime(room){return roomRuntime.clearDeletedRoom(room);}
const { createDisconnectCleanupScheduler } = require('./lib/chat/disconnect-cleanup-scheduler');
const disconnectCleanupScheduler=createDisconnectCleanupScheduler({
  isSessionEligible:(sid,user)=>!!sid&&!!user?.name&&sessions.has(sid),
  isUserConnected:hasConnectedSessionForUser,
  normalizeUserKey:keyName,
  cleanupSession:performSessionDisconnectCleanup,
  cleanupPrivateConversation:clearPrivateConversationForUser,
  onSessionCommitted:(sid)=>{clearSessionTransientState(sid);emitState();},
  onError:(label,error)=>console.error(label,error?.message||error)
});
const sessionDisconnectTimers=disconnectCleanupScheduler.sessionTimers;
const privateDisconnectTimers=disconnectCleanupScheduler.privateTimers;
const SESSION_DISCONNECT_GRACE_MS=5*60*1000;
const PRIVATE_DISCONNECT_GRACE_MS=5*60*1000;
function hasConnectedSessionForUser(name){const wanted=keyName(name);if(!wanted)return false;for(const active of socketUsers.values())if(keyName(active?.name)===wanted)return true;return false;}
function cancelSessionDisconnectCleanup(sid){return disconnectCleanupScheduler.cancelSession(sid);}
async function performSessionDisconnectCleanup(sid,user){
  if(!sid||!user?.name||!sessions.has(sid))return {skipped:true};
  const result=await withChatPersistenceTransaction(async()=>{
      if(socketUsers.has(sid))return {skipped:true};
      const current=sessions.get(sid);if(!current)return {skipped:true};
      const hadWelcome=welcomeSentSessions.has(sid);
      const hadDbSession=Object.prototype.hasOwnProperty.call(db.sessions||{},sid),previousDbSession=db.sessions?.[sid];
      const guestKey=keyName(current.name);
      const guestSnapshot=current.type==='guest'?{
        hadGuest:Object.prototype.hasOwnProperty.call(db.guests||{},current.name),guest:db.guests?.[current.name],
        hadProfile:Object.prototype.hasOwnProperty.call(db.profiles||{},current.name),profile:db.profiles?.[current.name],
        hadWallRead:Object.prototype.hasOwnProperty.call(db.wallReadAt||{},guestKey),wallRead:db.wallReadAt?.[guestKey]
      }:null;
      sessions.delete(sid);welcomeSentSessions.delete(sid);if(db.sessions)delete db.sessions[sid];
      if(current.type==='guest'&&!hasConnectedSessionForUser(current.name)){if(db.guests)delete db.guests[current.name];if(db.profiles)delete db.profiles[current.name];if(db.wallReadAt)delete db.wallReadAt[guestKey];}
      try{await saveAsync();return {committed:true,current};}
      catch(error){
        sessions.set(sid,current);
        if(hadDbSession){db.sessions=db.sessions||{};db.sessions[sid]=previousDbSession;}
        if(guestSnapshot){
          if(guestSnapshot.hadGuest){db.guests=db.guests||{};db.guests[current.name]=guestSnapshot.guest;}
          if(guestSnapshot.hadProfile){db.profiles=db.profiles||{};db.profiles[current.name]=guestSnapshot.profile;}
          if(guestSnapshot.hadWallRead){db.wallReadAt=db.wallReadAt||{};db.wallReadAt[guestKey]=guestSnapshot.wallRead;}
        }
        if(hadWelcome)welcomeSentSessions.add(sid);
        return {error,current};
      }
    });
  return result;
}
function scheduleSessionDisconnectCleanup(sid,user){return disconnectCleanupScheduler.scheduleSession(sid,user);}
const startupSessionDatabase=db;
let startupSessionEntries=[...sessions.entries()];
function cleanupOrphanedStartupSessions(){
  if(db!==startupSessionDatabase){startupSessionEntries=[];return;}
  const candidates=startupSessionEntries.filter(([sid,user])=>sessions.get(sid)===user&&!socketUsers.has(sid)&&!sessionDisconnectTimers.has(sid));
  if(!candidates.length){startupSessionEntries=[];return;}
  const removedSessions=[];
  const guestSnapshots=new Map();
  for(const [sid,user] of candidates){
    const hadDbSession=Object.prototype.hasOwnProperty.call(db.sessions||{},sid);
    const dbSession=db.sessions?.[sid];
    sessions.delete(sid);
    if(db.sessions)delete db.sessions[sid];
    removedSessions.push({sid,user,hadDbSession,dbSession});
    if(user.type==='guest'&&!hasConnectedSessionForUser(user.name)&&!guestSnapshots.has(user.name)){
      const name=user.name,guestKey=keyName(name);
      guestSnapshots.set(name,{
        guestHad:Object.prototype.hasOwnProperty.call(db.guests||{},name),
        guest:db.guests?.[name],
        profileHad:Object.prototype.hasOwnProperty.call(db.profiles||{},name),
        profile:db.profiles?.[name],
        wallReadHad:Object.prototype.hasOwnProperty.call(db.wallReadAt||{},guestKey),
        wallRead:db.wallReadAt?.[guestKey]
      });
      if(db.guests)delete db.guests[name];
      if(db.profiles)delete db.profiles[name];
      if(db.wallReadAt)delete db.wallReadAt[guestKey];
    }
  }
  try{save();}catch(error){
    for(const item of removedSessions){
      sessions.set(item.sid,item.user);
      if(item.hadDbSession){db.sessions=db.sessions||{};db.sessions[item.sid]=item.dbSession;}
    }
    for(const [name,snapshot] of guestSnapshots){
      if(snapshot.guestHad){db.guests=db.guests||{};db.guests[name]=snapshot.guest;}
      if(snapshot.profileHad){db.profiles=db.profiles||{};db.profiles[name]=snapshot.profile;}
      const guestKey=keyName(name);
      if(snapshot.wallReadHad){db.wallReadAt=db.wallReadAt||{};db.wallReadAt[guestKey]=snapshot.wallRead;}
    }
    console.error('Startup disconnected-session cleanup failed:',error.message);
    const retry=setTimeout(cleanupOrphanedStartupSessions,30000);
    retry.unref?.();
    return;
  }
  for(const {sid} of removedSessions)clearSessionTransientState(sid);
  startupSessionEntries=[];
  console.log('Startup cleanup removed '+removedSessions.length+' orphaned session(s) after reconnect grace.');
  emitState();
}
const startupSessionCleanupTimer=setTimeout(cleanupOrphanedStartupSessions,SESSION_DISCONNECT_GRACE_MS);
startupSessionCleanupTimer.unref?.();

async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){
  return withChatPersistenceTransaction(async()=>{
  
      const userKey=keyName(name);
      if(!userKey||hasConnectedSessionForUser(name))return true;
    const messages=Array.isArray(db.privateMessages)?db.privateMessages:[];
    const peers=new Set();
    for(const message of messages){
      const from=keyName(message?.from),to=keyName(message?.to);
      if(from===userKey&&to&&to!==userKey)peers.add(to);
      else if(to===userKey&&from&&from!==userKey)peers.add(from);
    }
    // Retain each pair while either participant is online. The other participant's
    // own five-minute disconnect timer will retry eligibility when they leave.
    const eligiblePeers=new Set([...peers].filter(peer=>!hasConnectedSessionForUser(peer)));
    if(!eligiblePeers.size)return true;
    const pairKey=(left,right)=>[left,right].sort().join('\\u0000');
    const eligiblePairs=new Set([...eligiblePeers].map(peer=>pairKey(userKey,peer)));
    const removed=messages.filter(message=>eligiblePairs.has(pairKey(keyName(message?.from),keyName(message?.to))));
    if(!removed.length)return true;
    const previousMessages=db.privateMessages,previousRead=db.privateRead,previousHidden=db.privateHidden,previousNotifications=db.notifications;
    const nextMessages=messages.filter(message=>!eligiblePairs.has(pairKey(keyName(message?.from),keyName(message?.to))));
    const readRoot={...(db.privateRead||{})},hiddenRoot={...(db.privateHidden||{})},notificationRoot={...(db.notifications||{})};
    for(const peer of eligiblePeers){
      if(readRoot[userKey]){
        readRoot[userKey]={...readRoot[userKey]};
        delete readRoot[userKey][peer];
        if(Object.keys(readRoot[userKey]).length===0)delete readRoot[userKey];
      }
      if(readRoot[peer]){
        readRoot[peer]={...readRoot[peer]};
        delete readRoot[peer][userKey];
        if(Object.keys(readRoot[peer]).length===0)delete readRoot[peer];
      }
      if(Array.isArray(hiddenRoot[userKey])){
        hiddenRoot[userKey]=hiddenRoot[userKey].filter(item=>keyName(item)!==peer);
        if(hiddenRoot[userKey].length===0)delete hiddenRoot[userKey];
      }
      if(Array.isArray(hiddenRoot[peer])){
        hiddenRoot[peer]=hiddenRoot[peer].filter(item=>keyName(item)!==userKey);
        if(hiddenRoot[peer].length===0)delete hiddenRoot[peer];
      }
    }
    for(const [owner,items] of Object.entries(notificationRoot)){
      if(!Array.isArray(items))continue;
      notificationRoot[owner]=items.filter(item=>!String(item?.type||'').startsWith('private')||
        !eligiblePairs.has(pairKey(keyName(owner),keyName(item?.from))));
    }
    db.privateMessages=nextMessages;
    db.privateRead=readRoot;
    db.privateHidden=hiddenRoot;
    db.notifications=notificationRoot;
    const restorePreviousPrivateState=()=>{
      if(previousMessages===undefined)delete db.privateMessages;else db.privateMessages=previousMessages;
      if(previousRead===undefined)delete db.privateRead;else db.privateRead=previousRead;
      if(previousHidden===undefined)delete db.privateHidden;else db.privateHidden=previousHidden;
      if(previousNotifications===undefined)delete db.notifications;else db.notifications=previousNotifications;
    };
    const persistPrivateStateRollback=async()=>{
      // A stale async snapshot may have lost a race with the synchronous saver.
      // Restore through the async queue first, then use the synchronous durable
      // contract as a last resort so a failed rollback cannot be mistaken for success.
      try{if(await saveAsyncRaw())return true;}
      catch(error){console.error('Transient private conversation cleanup async rollback save failed:',error.message);}
      try{save();return true;}
      catch(error){console.error('Transient private conversation cleanup rollback save failed:',error.message);return false;}
    };
    try{
      const saved=await saveAsyncRaw();
      if(saved!==true)throw new Error('private cleanup snapshot was superseded by a newer synchronous save');
    }catch(error){
      restorePreviousPrivateState();
      await persistPrivateStateRollback();
      console.error('Transient private conversation cleanup save failed; retrying:',error.message);
      return false;
    }
    // A reconnect invalidates the cleanup lease while the durable snapshot is being written.
    // Restore the previous state before releasing the transaction so the reconnect sees its messages.
    if(!isCleanupCurrent()||hasConnectedSessionForUser(name)||[...eligiblePeers].some(peer=>hasConnectedSessionForUser(peer))){
      restorePreviousPrivateState();
      if(!await persistPrivateStateRollback())return false;
      return true;
    }
    for(const message of removed)removePrivateMediaIfUnreferenced(message?.media?.url);
    for(const peer of eligiblePeers)emitToUser(peer,'private-conversation-ended',{with:name});
    return true;
  
  });
}
function schedulePrivateConversationCleanup(name,delay=PRIVATE_DISCONNECT_GRACE_MS){return disconnectCleanupScheduler.schedulePrivate(name,delay);}
function cancelPrivateConversationCleanup(name){return disconnectCleanupScheduler.cancelPrivate(name);}

function cleanName(v){ return String(v||'').trim().replace(/\s+/g,' ').slice(0,32); }
function keyName(n){ return cleanName(n).toLowerCase(); }

// Maintain case-insensitive account indexes alongside the canonical objects.
// Proxies keep them correct for direct writes, deletes, rollbacks and restore.
function createAccountKeyIndex(source){
  const buckets=new Map();
  const add=key=>{const normalized=keyName(key);if(!normalized)return;let keys=buckets.get(normalized);if(!keys){keys=new Set();buckets.set(normalized,keys);}keys.add(String(key));};
  const remove=key=>{const normalized=keyName(key),keys=buckets.get(normalized);if(!keys)return;keys.delete(String(key));if(!keys.size)buckets.delete(normalized);};
  const target=source&&typeof source==='object'&&!Array.isArray(source)?source:{};
  for(const key of Object.keys(target))add(key);
  const accounts=new Proxy(target,{
    set(object,key,value){const existed=Object.prototype.hasOwnProperty.call(object,key),result=Reflect.set(object,key,value);if(result&&typeof key==='string'&&!existed)add(key);return result;},
    deleteProperty(object,key){const existed=Object.prototype.hasOwnProperty.call(object,key),result=Reflect.deleteProperty(object,key);if(result&&existed&&typeof key==='string')remove(key);return result;}
  });
  return {accounts,findKey(name){return buckets.get(keyName(name))?.values().next().value;}};
}
function installAccountKeyIndex(property){
  let index=createAccountKeyIndex(db[property]);
  Object.defineProperty(db,property,{configurable:true,enumerable:true,get(){return index.accounts;},set(value){if(value===index.accounts)return;index=createAccountKeyIndex(value);}});
  return name=>index.findKey(name);
}
const findUserKey=installAccountKeyIndex('users');
const findGuestKey=installAccountKeyIndex('guests');
function memberNumberIdentity(name,type){return `${type==='guest'?'guest':'member'}:${keyName(name)}`;}
let memberNumberIndexSource=null;
let memberNumberCounts=new Map();
function rebuildMemberNumberIndex(){
  const counts=new Map();
  for(const raw of Object.values(db.memberNumbers||{})){
    const value=Number(raw);
    if(Number.isSafeInteger(value)&&value>0)counts.set(value,(counts.get(value)||0)+1);
  }
  memberNumberCounts=counts;
  memberNumberIndexSource=db.memberNumbers;
}
function ensureMemberNumberIndex(){
  if(memberNumberIndexSource!==db.memberNumbers)rebuildMemberNumberIndex();
}
function decrementMemberNumberCount(value){
  const count=memberNumberCounts.get(value)||0;
  if(count<=1)memberNumberCounts.delete(value);
  else memberNumberCounts.set(value,count-1);
}
function allocateMemberNumber(name,type,account){
  if(!db.memberNumbers||typeof db.memberNumbers!=='object'||Array.isArray(db.memberNumbers))db.memberNumbers={};
  ensureMemberNumberIndex();
  const identity=memberNumberIdentity(name,type);
  const storedValue=db.memberNumbers[identity];
  let value=Number(storedValue||account?.memberNumber||0);
  const valid=Number.isSafeInteger(value)&&value>0;
  const ownsStoredValue=!!storedValue&&Number.isSafeInteger(Number(storedValue))&&Number(storedValue)>0;
  const otherOwners=(memberNumberCounts.get(value)||0)-(ownsStoredValue?1:0);
  if(!valid||otherOwners>0){
    if(ownsStoredValue)decrementMemberNumberCount(Number(storedValue));
    value=Math.max(1,Number(db.nextMemberNumber)||1);
    while(memberNumberCounts.has(value))value++;
    memberNumberCounts.set(value,(memberNumberCounts.get(value)||0)+1);
  }else if(!ownsStoredValue){
    memberNumberCounts.set(value,(memberNumberCounts.get(value)||0)+1);
  }
  db.memberNumbers[identity]=value;
  db.nextMemberNumber=Math.max(Number(db.nextMemberNumber)||1,value+1);
  if(account)account.memberNumber=value;
  return value;
}
function getMemberNumber(name,type){const account=type==='guest'?getGuest(name):getUser(name);return allocateMemberNumber(name,type,account);}
let memberNumbersMigrated=false;
for(const [name,account] of Object.entries(db.users||{})){
  const identity=memberNumberIdentity(name,'member');
  const previousRegistryValue=db.memberNumbers?.[identity],previousAccountValue=account?.memberNumber;
  const assigned=allocateMemberNumber(name,'member',account);
  if(Number(previousRegistryValue)!==assigned||Number(previousAccountValue)!==assigned)memberNumbersMigrated=true;
}
for(const [name,account] of Object.entries(db.guests||{})){
  const identity=memberNumberIdentity(name,'guest');
  const previousRegistryValue=db.memberNumbers?.[identity],previousAccountValue=account?.memberNumber;
  const assigned=allocateMemberNumber(name,'guest',account);
  if(Number(previousRegistryValue)!==assigned||Number(previousAccountValue)!==assigned)memberNumbersMigrated=true;
}
if(memberNumbersMigrated){try{save();}catch(error){console.error('Could not persist member-number migration:',error.message);}}
function isOwnerName(name){ const n=keyName(name); if(n==='owner'||(!!process.env.OWNER_NAME&&n===keyName(process.env.OWNER_NAME)))return true; const userKey=findUserKey(n); if(userKey&&String(db.users[userKey]?.role||'')==='owner')return true; const guestKey=findGuestKey(n); return !!(guestKey&&String(db.guests[guestKey]?.role||'')==='owner'); }
function roleOf(u){if(!u)return 'member';return isOwnerName(u.name)?'owner':'member';}
function canMessageClosedPrivate(u){return !!(u&&(isOwner(u)||hasPermission(u,'private_chat_override')));}
function isOwner(u){return !!u&&isOwnerName(u.name);}
function isAdmin(u){return !!u&&(isOwner(u)||hasPermission(u,'panel_access'));}
function isStaff(u){return !!u&&(isOwner(u)||['panel_access','presence_hidden_view','kick_room','ban_room','mute_room','global_kick','global_ban','rank_art_manage','member_decoration_manage'].some(p=>hasPermission(u,p)));}
function getUser(name){ const k=findUserKey(name); return k ? db.users[k] : null; }
function getGuest(name){ const k=findGuestKey(name); return k ? db.guests[k] : null; }
function accountKey(name){ return findUserKey(name) || findGuestKey(name) || cleanName(name); }
function userLikes(u){ if(!u)return 0;if(isOwner(u))return 999999;return Number(getUser(u.name)?.likes??getGuest(u.name)?.likes??u.likes??0); }
const getLikeThreshold = key => getLikeThresholds(db.siteSettings)[key];
const NOTICE_LIKES_REQUIRED=400;
const ROOM_MIC_LIKES_REQUIRED=30;
const PRIVATE_MEDIA_LIKES_REQUIRED=500;
function level(l){ l=Number(l)||0; return l>=500?3:l>=400?2:1; }
function canEditProfile(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('profile')); }
function canChangeAvatar(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('avatar')); }
function canUsePrivateChat(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('privateChat')); }
function canNotice(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('notice')); }
function canMedia(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('privateMedia')); }
function canSendRoomMessage(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('roomMessage')); }
function canCreateWallPost(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('wallPost')); }
function canUploadWallMedia(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('wallMedia')); }
function canRaiseRoomMic(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('roomMic')); }
let vipSubscriptionIndexSource=null;
let vipSubscriptionIndex=new Map();
function rebuildVipSubscriptionIndex(now=Date.now()){
  const index=new Map();
  for(const sub of Array.isArray(db.subscriptions)?db.subscriptions:[]){
    const accountKey=keyName(sub?.name),expiresAt=Number(sub?.expiresAt);
    if(!accountKey||sub?.status!=='active'||!Number.isFinite(expiresAt)||expiresAt<=now)continue;
    let records=index.get(accountKey);
    if(!records){records=[];index.set(accountKey,records);}
    records.push(sub);
  }
  vipSubscriptionIndex=index;
  vipSubscriptionIndexSource=db.subscriptions;
}
function hasActiveVipSubscription(name,p,now){
  const subscriptions=Array.isArray(db.subscriptions)?db.subscriptions:[];
  if(vipSubscriptionIndexSource!==subscriptions)rebuildVipSubscriptionIndex(now);
  const records=vipSubscriptionIndex.get(keyName(name))||[];
  return records.some(sub=>{
    const expiresAt=Number(sub?.expiresAt);
    if(sub?.status!=='active'||!Number.isFinite(expiresAt)||expiresAt<=now)return false;
    return sub.grantsVip===true||(sub.grantsVip!==false&&String(p.vipSubscriptionId||'')===String(sub.id||''));
  });
}
function vipActive(name){
  const now=Date.now(),p=profile(name),manualUntil=Math.max(Number(p.vipManualUntil)||0,p.vipSubscriptionId?0:(Number(p.vipUntil)||0));
  if(manualUntil>now)return true;
  return hasActiveVipSubscription(name,p,now);
}
function defaultStatus(name){ return getGuest(name) ? '(غير مسجل)' : '(عضو جديد)'; }
let deferredMaintenanceSaveTimer=null;
let deferredMaintenanceSavePending=false;
let deferredMaintenanceSaveAttempts=0;
function scheduleDeferredMaintenanceSave(reason='expired metadata'){
  deferredMaintenanceSavePending=true;
  if(deferredMaintenanceSaveTimer)return;
  const delay=deferredMaintenanceSaveAttempts?Math.min(30000,1000*2**Math.min(deferredMaintenanceSaveAttempts-1,5)):250;
  deferredMaintenanceSaveTimer=setTimeout(async()=>{
    deferredMaintenanceSaveTimer=null;
    if(!deferredMaintenanceSavePending)return;
    deferredMaintenanceSavePending=false;
    try{
      await saveAsync();
      deferredMaintenanceSaveAttempts=0;
    }catch(error){
      deferredMaintenanceSavePending=true;
      deferredMaintenanceSaveAttempts=Math.min(deferredMaintenanceSaveAttempts+1,32);
      console.error(`Deferred ${reason} persistence failed (attempt ${deferredMaintenanceSaveAttempts}); retrying:`,error.message);
      scheduleDeferredMaintenanceSave(reason);
    }
  },delay);
  deferredMaintenanceSaveTimer.unref?.();
}

function profile(name){
  if (!db.profiles[name]) db.profiles[name]={displayName:cleanName(name),avatar:'',status:defaultStatus(name),bio:'عضو في دردشة ريماز عراقية',nameColor:'#222222',fontColor:'#222222',bgColor:'#ffffff',privateOpen:true,notificationsOpen:true};
  const p=db.profiles[name];
  if(!p.displayName) p.displayName=cleanName(name);
  // Expiry is a read-side projection; persist its cleanup through one deferred batch, never inside a chat request.
  if(p.rankUntil && Number(p.rankUntil)<=Date.now()) {
    p.rank='none';delete p.rankUntil;delete p.rankPreviousRole;delete p.rankDurationDays;
    scheduleDeferredMaintenanceSave('expired profile rank');
  }
  const visualRank=rankDefinition(p.rank);
  p.rankArt=visualRank?.artUrl||'';
  p.rankBanner=visualRank?.bannerUrl||'';
  p.rankBannerName=visualRank?.bannerName||'';
  p.customDecorationImage=String(p.customDecorationImage||'');
  // Never let the old automatic status survive as a default. Custom statuses remain untouched.
  if(!p.status || p.status==='متصل الآن' || p.status==='زائر جديد' || p.status==='غير مسجل' || p.status==='عضو جديد') p.status=defaultStatus(name);
  if(!p.fontColor) p.fontColor=p.nameColor||'#222222';
  return p;
}
// Migrate the old automatic status to the new type-specific default, while keeping custom statuses.
let statusMigrated=false;const migratedProfileStatuses=[];
for (const name of Object.keys(db.profiles||{})) {
  const p=db.profiles[name];
  if(p && (!p.status || p.status==='متصل الآن' || p.status==='زائر جديد' || p.status==='غير مسجل' || p.status==='عضو جديد')) { const next=defaultStatus(name); if(p.status!==next){migratedProfileStatuses.push([p,p.status]);p.status=next;statusMigrated=true;} }
}
if(statusMigrated){try{save();}catch(error){for(const [p,previous] of migratedProfileStatuses){if(previous===undefined)delete p.status;else p.status=previous;}console.error('Profile status migration save failed:',error.message);}}
const rankQuotaPolicy=createRankQuotaPolicy({db,accountKey,keyName,profile,rankDefinition,isOwner,now:()=>Date.now()});
const consumeDailyRankQuota=rankQuotaPolicy.consumeDaily;
const canPinFixedRoom=rankQuotaPolicy.canPinFixedRoom;
function displayName(name){ return profile(name).displayName || cleanName(name); }
function sessionUser(sid){ const s=sessions.get(sid); if(!s)return null; if(s.type==='member'){const account=getUser(s.name);if(account?.adminLocked===true||Number(s.credentialVersion||0)!==Number(account?.passwordChangedAt||0))return null;} const role=roleOf(s); return {...s, memberNumber:getMemberNumber(s.name,s.type), role, owner:isOwner(s), admin:isAdmin(s), fullAdmin:isFullPermissionAdmin(s), staff:isStaff(s), myPermissions:Object.keys(PERMISSION_CATALOG).filter(permission=>hasPermission(s,permission)), panelAccess:isOwner(s)||hasPermission(s,'panel_access')||hasPermission(s,'health_view'), vip:vipActive(s.name), likes:isOwner(s)?999999:userLikes(s)}; }
const { createSession: makeSession } = createSessionCreator({
  sessions,
  getDatabase:()=>db,
  randomBytes:crypto.randomBytes,
  getMemberNumber,
  now:Date.now,
  cancelPrivateConversationCleanup,
  schedulePrivateConversationCleanup,
  saveAsync,
  logger:console
});
const { revokeUncommittedSession } = createSessionRevoker({
  sessions,
  getDatabase:()=>db,
  saveAsync,
  scheduleDeferredMaintenanceSave,
  schedulePrivateConversationCleanup,
  logger:console
});
function requireAuth(req,res,next){
  const u=sessionUser(req.get('x-session')); if(!u)return res.status(401).json({error:'يجب تسجيل الدخول'}); req.user=u; next();
}
registerPrivateConversationRoutes(app, {
  requireAuth,
  siteModuleEnabled,
  db,
  keyName,
  cleanName,
  getUser,
  getGuest,
  displayName,
  profile,
  roleOf,
  vipActive,
  userLikes,
  canUsePrivateChat,
  getOnlineUsers,
  withChatPersistenceTransaction,
  saveAsync,
  removePrivateMediaIfUnreferenced
});

registerPrivateMediaRoutes(app, {
  requireAuth,
  siteModuleEnabled,
  db,
  keyName,
  privateMediaDir: PRIVATE_MEDIA_DIR,
  privateMediaTicketStore,
  fsImpl: fs
});

const PERMISSION_CATALOG = {
  panel_access:'فتح لوحة التحكم', users_view:'عرض الأعضاء', kick_room:'طرد من الغرفة', ban_room:'حظر من الغرفة', mute_room:'كتم العضو', global_kick:'طرد خارج الدردشة', global_ban:'حظر خارج الدردشة',
  messages_delete:'حذف الرسائل', announcement_post:'نشر الإعلانات', announcement_delete:'حذف الإعلانات',
  gifts:'إرسال الهدايا', vip:'منح VIP', nickname_change:'تغيير النك', profile_edit:'تغيير النكات',
  avatar_delete:'حذف الصور', grant_likes:'منح اللايكات',
  rank_assign:'منح الشارات ومدتها', personal_banner:'إدارة البنر الشخصي — رفع وحذف بنر الحساب نفسه', chat_banners_manage:'إدارة بنرات الدردشة للرتب السبع', rank_art_manage:'إدارة مكتبة أشكال الرتب وربطها بالرتب', member_decoration_manage:'تخصيص وإزالة زخرفة عضو محدد', permission_manage:'تعديل صلاحيات الرتب', member_ip:'عرض IP', member_nicknames_view:'كشف النكات', member_points_manage:'تعديل نقاط الأعضاء', member_account_lock:'قفل وفتح حساب العضو وإلغاء جلساته الحالية', member_password_reset:'تغيير كلمة مرور عضو مسجل وإلغاء جلساته الحالية', member_reconnect:'طلب إعادة اتصال عضو متصل', private_chat_manage:'إدارة فتح وإغلاق الخاص لعضو محدد', member_notifications_manage:'إدارة فتح وإغلاق التنبيهات لعضو محدد', site_identity_manage:'رفع واستبدال شعار الموقع وبنر الدخول والصورة الافتراضية',
  reset_likes:'تصفير اللايكات', shortcuts_manage:'إدارة الاختصارات', smileys_manage:'إدارة السميلات', room_move:'نقل عضو بين الغرف', room_create:'إنشاء غرفة', room_edit:'تعديل بيانات الغرفة', room_delete:'حذف غرفة', room_lock:'تعيين أو إزالة كلمة مرور الغرفة', room_access_restricted:'الدخول إلى الغرف الممتلئة والمغلقة', room_image_manage:'إدارة صور الغرف', room_pin:'تثبيت الغرف وإلغاء تثبيتها', gift_catalog_manage:'إضافة وحذف هدايا الكتالوج', wall_stop:'إيقاف الحائط', wall_restart:'تشغيل الحائط', wall_clear:'حذف جميع منشورات الحائط', wall_delete_user:'حذف منشورات عضو محدد من الحائط', welcome_manage:'إدارة رسائل الترحيب',
  audit_view:'عرض سجل العمليات وتصديره', audit_clear:'مسح سجل العمليات مع الاحتفاظ بأثر المسح', stats_view:'عرض إحصائيات الموقع', chat_filter_manage:'إدارة فلتر الكلمات', member_status_manage:'إدارة حالات الأعضاء', private_chat_override:'تجاوز إغلاق المحادثات الخاصة', presence_hidden_view:'مشاهدة الأعضاء المخفيين', hidden_login:'الدخول المخفي', ghost_login:'دخول الشبح', bots_manage:'إدارة وتشغيل بوتات الدردشة', virtual_accounts_manage:'إدارة الحسابات الوهمية الناطقة', site_admin:'إدارة الموقع الكاملة (الإعدادات والسجلات والنسخ والاستعادة)', backup_manage:'إنشاء وعرض وتنزيل وحذف نسخ قاعدة البيانات المحفوظة', subscriptions_manage:'إدارة خطط واشتراكات الأعضاء وتجديدها وإلغاؤها', ads_manage:'إدارة الحملات الإعلانية والصور والروابط والمدد', control_center_manage:'التحكم بتشغيل وإيقاف وحدات الدردشة', audit_details_view:'عرض تفاصيل الأهداف والإجراءات في سجل العمليات', health_view:'مراقبة صحة الخادم واستهلاك الذاكرة'
};
// Every permission is an independent capability; no rank name grants implicit access.
const ALL_PERMISSION_KEYS=Object.keys(PERMISSION_CATALOG);
// Convert old bundled permissions into the granular capabilities used by the current UI.
function normalizePermissionList(list){
 const set=new Set(Array.isArray(list)?list:[]);
 if(set.has('banner_upload')){set.add('personal_banner');set.delete('banner_upload');}
 if(set.has('rooms_manage')){for(const key of ['room_create','room_edit','room_delete','room_lock','room_image_manage','room_pin'])set.add(key);set.delete('rooms_manage');}
 if(set.has('chat_tools_manage')){set.add('shortcuts_manage');set.add('smileys_manage');set.delete('chat_tools_manage');}
 if(set.has('gifts'))set.add('gift_catalog_manage');
 return [...set].filter(key=>Object.hasOwn(PERMISSION_CATALOG,key));
}
const DEFAULT_RANK_PERMISSIONS = {
  'admin-full':ALL_PERMISSION_KEYS.filter(permission=>permission!=='health_view'),
  'admin-shield':['panel_access','users_view','kick_room','mute_room','messages_delete'],
  'crown-gold':['panel_access','users_view','kick_room','mute_room','announcement_post'],
  'crown-silver':['panel_access','users_view','kick_room'],
  'super-black':['panel_access','users_view','mute_room'],
  'super-white':['panel_access','users_view'],
  'super-red':['panel_access'],
};
const LEGACY_RANK_DEFINITIONS=[
 {id:'admin-full',name:'ADMIN كامل الصلاحيات',level:1000,icon:'👑',permissions:[...DEFAULT_RANK_PERMISSIONS['admin-full']]},
 {id:'admin-shield',name:'الإداري',level:900,icon:'⬟',permissions:[...DEFAULT_RANK_PERMISSIONS['admin-shield']]},
 {id:'crown-gold',name:'البنر الذهبي',level:800,icon:'♛',permissions:[...DEFAULT_RANK_PERMISSIONS['crown-gold']]},
 {id:'crown-silver',name:'البنر الفضي',level:700,icon:'♛',permissions:[...DEFAULT_RANK_PERMISSIONS['crown-silver']]},
 {id:'super-black',name:'السوبر الأسود',level:600,icon:'★',permissions:[...DEFAULT_RANK_PERMISSIONS['super-black']]},
 {id:'super-white',name:'السوبر الأبيض',level:500,icon:'★',permissions:[...DEFAULT_RANK_PERMISSIONS['super-white']]},
 {id:'super-red',name:'السوبر الأحمر',level:400,icon:'★',permissions:[...DEFAULT_RANK_PERMISSIONS['super-red']]}
];
if(!Array.isArray(db.rankDefinitions))db.rankDefinitions=[];
for(const legacy of LEGACY_RANK_DEFINITIONS){
 const existing=db.rankDefinitions.find(r=>String(r.id)===legacy.id);
 if(!existing){const saved=Array.isArray(db.rolePermissions?.[legacy.id])?db.rolePermissions[legacy.id]:null;db.rankDefinitions.push({...legacy,permissions:saved?normalizePermissionList(saved):[...legacy.permissions]});}
 else {if(!Array.isArray(existing.permissions)){existing.permissions=[...legacy.permissions];}if(existing.baseRole!==undefined){delete existing.baseRole;}}
}
for(const r of db.rankDefinitions){r.permissions=normalizePermissionList(r.permissions);const legacy=LEGACY_RANK_DEFINITIONS.find(item=>item.id===r.id);const savedLevel=Number(r.level);r.level=Number.isSafeInteger(savedLevel)&&savedLevel>=0&&savedLevel<=9999?savedLevel:(legacy?.level??0);const savedQuotas=r.quotas&&typeof r.quotas==='object'&&!Array.isArray(r.quotas)?r.quotas:{};r.quotas=Object.fromEntries(Object.entries(DEFAULT_RANK_QUOTAS).map(([key,fallback])=>{const value=Number(savedQuotas[key]);return [key,Number.isSafeInteger(value)&&value>=0&&value<=999999?value:fallback];}));delete r.baseRole;}
const validBuiltInRanks=new Set(RANK_PERMISSION_PROFILES);const rankCountBeforePrune=db.rankDefinitions.length;db.rankDefinitions=db.rankDefinitions.filter(r=>validBuiltInRanks.has(r.id));if(db.rankDefinitions.length!==rankCountBeforePrune)for(const p of Object.values(db.profiles||{})){if(p?.rank&&p.rank!=='none'&&!validBuiltInRanks.has(p.rank)){p.rank='none';delete p.rankUntil;delete p.rankPreviousRole;delete p.rankDurationDays;}}
function rankDefinition(id){const rank=String(id||'');if(!RANK_PERMISSION_PROFILES.includes(rank))return null;return (db.rankDefinitions||[]).find(r=>String(r.id)===rank)||null;}
function coreRankLevelForName(name){const canonical=accountKey(name)||cleanName(name);if(!canonical||isOwnerName(canonical))return null;const p=profile(canonical),rank=String(p?.rank||'');if(!rank||rank==='none'||(p.rankUntil&&Number(p.rankUntil)<=Date.now()))return null;const definition=rankDefinition(rank),level=Number(definition?.level);return definition&&Number.isSafeInteger(level)&&level>=0?level:null;}
function higherRankTargetError(actor,targetName){if(!actor||isOwner(actor)||!targetName||isOwnerName(targetName))return false;const actorLevel=coreRankLevelForName(actor.name),targetLevel=coreRankLevelForName(targetName);return actorLevel!==null&&targetLevel!==null&&targetLevel>actorLevel;}
function denyHigherRankTarget(actor,targetName,res){if(!higherRankTargetError(actor,targetName))return false;res.status(403).json({error:'صلاحية هذه الرتبة أعلى منك',code:'HIGHER_RANK_PROTECTED'});return true;}
function effectivePermissionsForUser(user){
 if(!user)return new Set();
 if(isOwner(user))return new Set(ALL_PERMISSION_KEYS);
 const name=keyName(user.name||''),accountSet=db.accountPermissions?.[name];
 if(Array.isArray(accountSet))return new Set(accountSet.filter(p=>Object.hasOwn(PERMISSION_CATALOG,p)));
 const p=user.name?profile(user.name):null;
 const rank=p&&p.rank&&p.rank!=='none'&&(!p.rankUntil||Number(p.rankUntil)>Date.now())?rankDefinition(p.rank):null;
 const inherited=Array.isArray(rank?.permissions)?rank.permissions:[];
 return new Set(inherited.filter(p=>Object.hasOwn(PERMISSION_CATALOG,p)));
}
function hasPermission(user,permission){if(!user||!permission||!Object.hasOwn(PERMISSION_CATALOG,permission))return false;if(isOwner(user))return true;return effectivePermissionsForUser(user).has(permission);}
function isFullPermissionAdmin(user){if(!user)return false;if(isOwner(user))return true;const permissions=effectivePermissionsForUser(user);return ALL_PERMISSION_KEYS.filter(permission=>permission!=='health_view').every(permission=>permissions.has(permission));}
function hasActiveVisualRank(p){return !!(p&&p.rank&&p.rank!=='none'&&(!p.rankUntil||Number(p.rankUntil)>Date.now())&&!!rankDefinition(p.rank));}
function denyBadgeForRank(name,p,res){if(!hasActiveVisualRank(p))return false;res.status(409).json({error:'لا يمكن استبدالها بهدية أو VIP؛ أزل الرتبة أولاً'});return true;}

// One-time migration only: convert the former generic role/override stores into the single seven-rank model.
function migrateLegacyPermissionModel(){
 if(Number(db.permissionModelVersion)>=3)return;
const legacyRankMap={admin:'admin-full',super:'super-red',banner:'crown-silver'};
const oldGenericProfiles={admin:[...ALL_PERMISSION_KEYS],super:['panel_access','users_view','shortcuts_manage','smileys_manage'],banner:['panel_access','users_view','kick_room','ban_room','mute_room','messages_delete','gifts','announcement_post','announcement_delete','shortcuts_manage','smileys_manage']};
const legacyMeta=db.rolePermissionMeta||{};
for(const [name,account] of [...Object.entries(db.users||{}),...Object.entries(db.guests||{})]){
 const oldRole=String(account?.role||'member');if(!Object.hasOwn(legacyRankMap,oldRole))continue;
 const p=profile(name),mapped=legacyRankMap[oldRole],active=!!p.rank&&p.rank!=='none'&&(!p.rankUntil||Number(p.rankUntil)>Date.now());
 if(!active){p.rank=mapped;delete p.rankUntil;p.rankGrantedName=rankDefinition(mapped)?.name||mapped;}
 const assignedRank=active?p.rank:mapped,rankDef=rankDefinition(assignedRank);
 const oldRolePermissions=normalizePermissionList(Array.isArray(db.rolePermissions?.[oldRole])?db.rolePermissions[oldRole]:oldGenericProfiles[oldRole]);
 const rankPermissions=normalizePermissionList(rankDef?.permissions);
 const baseWasCustomized=legacyMeta.customized?.[oldRole]===true,rankWasCustomized=!!(rankDef&&legacyMeta.customized?.[assignedRank]===true);
 const baseUpdated=Number(legacyMeta.updatedAt?.[oldRole]||0),rankUpdated=Number(rankDef?.updatedAt||legacyMeta.updatedAt?.[assignedRank]||0);
 const baseWins=baseWasCustomized?(!rankWasCustomized||baseUpdated>rankUpdated):!rankWasCustomized;
 const selected=baseWins?oldRolePermissions:rankPermissions;
 const key=keyName(name),oldManual=Array.isArray(db.permissionOverrides?.[key])?db.permissionOverrides[key]:[];
 if(rankDef&&assignedRank===mapped&&baseWins){rankDef.permissions=normalizePermissionList(selected);if(baseUpdated)rankDef.updatedAt=baseUpdated;}
 else if(assignedRank!==mapped&&baseWins){db.accountPermissions[key]=normalizePermissionList([...selected,...oldManual]);}
 account.role='member';
}
// Convert old additive per-member arrays to an exact permission set without reducing current access.
for(const [name,legacy] of Object.entries(db.permissionOverrides||{})){
 const key=keyName(name);
 if(Array.isArray(legacy)){
  const p=profile(name),rank=p.rank&&(!p.rankUntil||Number(p.rankUntil)>Date.now())?rankDefinition(p.rank):null;
  const inherited=Array.isArray(rank?.permissions)?rank.permissions:[];
  if(!Array.isArray(db.accountPermissions[key]))db.accountPermissions[key]=normalizePermissionList([...inherited,...legacy]);
 }else if(legacy&&typeof legacy==='object'&&legacy.mode==='replace'&&Array.isArray(legacy.permissions)&&!Array.isArray(db.accountPermissions[key])){
  db.accountPermissions[key]=normalizePermissionList(legacy.permissions);
 }
 if(name!==key)delete db.permissionOverrides[name];
}
// Normalize exact per-account sets, then retire all duplicate legacy stores.
for(const [name,permissions] of Object.entries(db.accountPermissions||{}))if(Array.isArray(permissions))db.accountPermissions[name]=normalizePermissionList(permissions);
delete db.rolePermissions;delete db.rolePermissionMeta;delete db.permissionOverrides;
db.permissionModelVersion=3;
 try{save()}catch(error){console.error('Rank permission model migration could not be saved:',error.message)}
}
migrateLegacyPermissionModel();
for(const [name,permissions] of Object.entries(db.accountPermissions||{}))if(Array.isArray(permissions))db.accountPermissions[name]=normalizePermissionList(permissions);
// Split the former banner permission into personal banners and rank/chat banners.
// Legacy banner_upload maps only to personal_banner; full-access admins also receive chat_banners_manage.
if(Number(db.bannerPermissionsSplitMigrationVersion||0)<1){
 const introduced=['personal_banner','chat_banners_manage'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='room_access_restricted'&&key!=='nickname_change'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),'personal_banner','chat_banners_manage'])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.bannerPermissionsSplitMigrationVersion=1;
 try{save()}catch(error){console.error('Could not persist split banner permission migration:',error.message);}
}
// One-time permission-schema migration: preserve full-admin intent when new admin capabilities are introduced.
// Only accounts/ranks that already held every prior capability receive the new ones; limited custom overrides stay limited.
if(Number(db.adminFeaturePermissionMigrationVersion||0)<1){
 const introduced=['subscriptions_manage','ads_manage','control_center_manage'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='room_access_restricted'&&key!=='nickname_change'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),...introduced])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.adminFeaturePermissionMigrationVersion=1;
 try{save();}catch(error){console.error('Could not persist v46.76 permission migration:',error.message);}
}
// Health monitoring is an explicit opt-in capability, even for full-admin ranks.
// Remove the automatic grant made by the first health permission migration.
if(Number(db.healthViewPermissionMigrationVersion||0)<2){
 const previous=ALL_PERMISSION_KEYS.filter(key=>key!=='health_view'&&key!=='room_access_restricted'&&key!=='nickname_change'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=(adminFull.permissions||[]).filter(key=>key!=='health_view'&&key!=='member_nicknames_view');
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key))){const index=permissions.indexOf('health_view');if(index!==-1)permissions.splice(index,1);}
 db.healthViewPermissionMigrationVersion=2;
 try{save();}catch(error){console.error('Could not persist explicit health-view permission migration:',error.message);}
}

// Preserve full-admin intent when the self-nickname capability is introduced.
if(Number(db.nicknamePermissionMigrationVersion||0)<1){
 const introduced=['nickname_change','room_access_restricted'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='health_view'&&key!=='member_nicknames_view'&&key!=='member_points_manage');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),'nickname_change'])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key))&&!permissions.includes('nickname_change'))permissions.push('nickname_change');
 db.nicknamePermissionMigrationVersion=1;
 try{save();}catch(error){console.error('Could not persist nickname permission migration:',error.message);}
}

// Preserve full-admin intent when the full/locked-room access capability is introduced.
if(Number(db.roomAccessPermissionMigrationVersion||0)<1){
 const introduced=['room_access_restricted'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='health_view'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),...introduced])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.roomAccessPermissionMigrationVersion=1;
 try{save();}catch(error){console.error('Could not persist restricted-room permission migration:',error.message);}
}

// Preserve the existing full-admin intent when the member account lock control is introduced.
if(Number(db.memberAccountPermissionMigrationVersion||0)<3){
 const introduced=['member_account_lock','member_password_reset','member_reconnect'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='room_access_restricted'&&key!=='nickname_change'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),...introduced])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.memberAccountPermissionMigrationVersion=3;
 try{save();}catch(error){console.error('Could not persist member-account-lock permission migration:',error.message);}
}

// Preserve full-admin intent when browser-linked nickname reveal is introduced.
if(Number(db.memberNicknamesPermissionMigrationVersion||0)<1){
 const introduced=['member_nicknames_view'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='health_view'&&key!=='member_nicknames_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),...introduced])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.memberNicknamesPermissionMigrationVersion=1;
 try{save();}catch(error){console.error('Could not persist member-nickname permission migration:',error.message);}
}

// Keep member-point editing independent from panel access and like grants.
if(Number(db.memberPointsPermissionMigrationVersion||0)<1){
 const introduced=['member_points_manage'];
 const previous=ALL_PERMISSION_KEYS.filter(key=>!introduced.includes(key)&&key!=='health_view');
 const adminFull=rankDefinition('admin-full');
 if(adminFull&&previous.every(key=>(adminFull.permissions||[]).includes(key)))adminFull.permissions=[...new Set([...(adminFull.permissions||[]),...introduced])];
 for(const permissions of Object.values(db.accountPermissions||{}))if(Array.isArray(permissions)&&previous.every(key=>permissions.includes(key)))for(const key of introduced)if(!permissions.includes(key))permissions.push(key);
 db.memberPointsPermissionMigrationVersion=1;
 try{save();}catch(error){console.error('Could not persist member-points permission migration:',error.message);}
}

function requirePermission(permission){return (req,res,next)=>requireAuth(req,res,()=>hasPermission(req.user,permission)?next():res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'}));}
function permissionForAdminPath(req){
 const p=req.path;
 if(p==='/api/admin/data')return ALL_PERMISSION_KEYS;
 if(p==='/api/admin/audit-logs')return req.method==='DELETE'?'audit_clear':'audit_view';
 if(p.startsWith('/api/admin/subscriptions'))return 'subscriptions_manage';
 if(p.startsWith('/api/admin/ads'))return 'ads_manage';
 if(p.startsWith('/api/admin/control-center'))return 'control_center_manage';
 if(p==='/api/admin/chat-filter'||p==='/api/admin/chat-filter/monitor-log')return 'chat_filter_manage';
 if(p==='/api/admin/profile/status')return 'member_status_manage';
 if(p==='/api/admin/chat-tools/smiley-upload')return 'smileys_manage';
 if(p==='/api/admin/chat-tools')return req.method==='GET'?'shortcuts_manage':['shortcuts_manage','smileys_manage'];
 if(p==='/api/admin/data')return ALL_PERMISSION_KEYS;
 if(p==='/api/admin/rank')return 'rank_assign';
 if(p==='/api/admin/permissions')return 'permission_manage';
 if(p.startsWith('/api/admin/member-nicknames/'))return 'member_nicknames_view';
 if(p.startsWith('/api/admin/member-ip/'))return 'member_ip';
 if(p.startsWith('/api/admin/member-account/'))return 'member_account_lock';
 if(p.startsWith('/api/admin/member-password/'))return 'member_password_reset';
 if(p.startsWith('/api/admin/member-reconnect/'))return 'member_reconnect';
 if(p==='/api/admin/reset-likes')return 'reset_likes'; if(p==='/api/admin/unban')return 'ban_room'; if(p==='/api/admin/unmute')return 'mute_room';
 if(p==='/api/admin/kick')return 'kick_room'; if(p==='/api/admin/mute')return 'mute_room'; if(p==='/api/admin/ban')return 'ban_room';
 if(p==='/api/admin/member-action')return ({'global-kick':'global_kick','global-ban':'global_ban',kick:'kick_room',ban:'ban_room',mute:'mute_room','grant-like':'grant_likes','reset-likes':'reset_likes','grant-vip':'vip',gift:'gifts'})[String(req.body?.action||'')]||'panel_access';
 if(p.startsWith('/api/admin/member-stats/'))return req.body?.field==='likes'?'grant_likes':(req.body?.field==='points'?'member_points_manage':'panel_access');
 if(p==='/api/admin/grant-like')return 'grant_likes';
 if(p==='/api/admin/broadcast')return 'announcement_post'; if(p.startsWith('/api/admin/announcement/'))return 'announcement_delete';
 if(p.startsWith('/api/admin/message/'))return 'messages_delete';
 if(p==='/api/admin/move-member')return 'room_move';
 if(p.startsWith('/api/admin/wall/control')){const a=String(req.body?.action||'');return a==='stop'?'wall_stop':a==='restart'?'wall_restart':a==='clear'?'wall_clear':a==='delete-user'?'wall_delete_user':'wall_stop';}
 if(p.startsWith('/api/admin/room')){if(p==='/api/admin/room'&&req.method==='POST')return 'room_create';if(/\/pin$/.test(p))return 'room_pin';if(/\/lock$/.test(p))return 'room_lock';if(/\/image(?:\/delete)?$/.test(p))return 'room_image_manage';if(req.method==='DELETE'&&/^\/api\/admin\/room\/[^/]+$/.test(p))return 'room_delete';if(req.method==='PATCH')return 'room_edit';return 'room_edit';}
 if(p.startsWith('/api/admin/profile/'))return 'profile_edit';
 if(p.startsWith('/api/admin/avatar/'))return 'avatar_delete';
 if(p==='/api/admin/welcome-messages')return 'welcome_manage';
 if(p==='/api/admin/gift-vip'||p.startsWith('/api/admin/vip/'))return 'vip';
 if(p==='/api/admin/gift')return 'gifts';
 if(p==='/api/admin/gifts/catalog')return 'gift_catalog_manage';
 if(p==='/api/admin/gift/delete')return 'gifts';
 if(p.startsWith('/api/admin/gifts/catalog/'))return 'gift_catalog_manage';
 if(p==='/api/admin/rank-art')return ['rank_art_manage','member_decoration_manage'];
 if(p.startsWith('/api/admin/rank-art/'))return 'rank_art_manage';
 if(p==='/api/admin/ranks')return ['rank_assign','rank_art_manage','member_decoration_manage'];
 if(p.startsWith('/api/admin/chat-banners'))return 'chat_banners_manage';
 if(p==='/api/admin/member-decoration')return 'member_decoration_manage';
 if(p.startsWith('/api/admin/bots'))return 'bots_manage';
 if(p.startsWith('/api/admin/virtual-accounts'))return 'virtual_accounts_manage';
 if(p.startsWith('/api/admin/account-permissions/'))return 'permission_manage';
 if(p.startsWith('/api/admin/site-assets/'))return 'site_identity_manage';
 if(p==='/api/admin/site-settings'||p==='/api/admin/login-history'||p==='/api/admin/client-access')return 'site_admin';
 if(p==='/api/admin/health'||p==='/api/admin/media-integrity')return ['health_view','site_admin'];
 if(p==='/api/admin/backup/snapshots'||p.startsWith('/api/admin/backup/snapshots/'))return 'backup_manage';
 if(p.startsWith('/api/admin/backup/'))return 'site_admin';
 if(p.startsWith('/api/admin/restore/full/'))return 'site_admin';
 if(p.startsWith('/api/admin/restore/database/'))return 'site_admin';
 if(p==='/api/admin/grant-like')return 'grant_likes';
 return 'panel_access';
}
function requireAdmin(req,res,next){
  requireAuth(req,res,()=>{
    const permission=permissionForAdminPath(req);
    const acceptedPermissions=Array.isArray(permission)?permission:[permission];
    if(!acceptedPermissions.some(key=>hasPermission(req.user,key)))return res.status(403).json({error:'ما عندك صلاحية لهذا القسم أو الإجراء'});
    const write=['POST','PUT','PATCH','DELETE'].includes(req.method);
    if(write)res.on('finish',()=>{
      if(res.statusCode<200||res.statusCode>=300)return;
      // The clear endpoint writes its own durable marker inside its transaction.
      if(req.method==='DELETE'&&req.path==='/api/admin/audit-logs')return;
      withChatPersistenceTransaction(async()=>{
        const previous=db.adminAuditLogs;
        const body=req.body&&typeof req.body==='object'?req.body:{};
        const target=String(body.name||body.target||body.member||'').slice(0,40);
        const secondMember=String(body.secondMember||body.member2||'').slice(0,40);
        const room=String(body.room||body.roomId||'').slice(0,40);
        const action=getAdminAuditActionLabel({method:req.method,path:req.path,body});
        const entry={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),at:Date.now(),actor:String(req.user?.name||'إدارة').slice(0,32),method:req.method,path:String(req.path||'').slice(0,120),status:res.statusCode,ip:anonymizeIpAddress(requestClientIp(req)),target,secondMember,room,action,details:[target&&('العضو: '+target),secondMember&&('العضو الثاني: '+secondMember),room&&('الغرفة: '+room),action&&('التفصيل: '+action)].filter(Boolean).join(' · ')};
        db.adminAuditLogs=prependAdminAuditLog(previous,entry);
        try{await saveAsync();}
        catch(error){if(previous===undefined)delete db.adminAuditLogs;else db.adminAuditLogs=previous;console.error('Admin audit log save failed:',error.message);}
      }).catch(error=>console.error('Admin audit log transaction failed:',error.message));
    });
    return next();
  });
}
// Presence policy and public online projections are owned by one injected service.
let presenceService;
function buildPresenceContext(){return presenceService.buildPresenceContext();}
function canSeePresence(viewer,target,context=null){return presenceService.canSeePresence(viewer,target,context);}
function canSeePresenceNotice(viewer,notice){return presenceService.canSeePresenceNotice(viewer,notice);}
function visibleRooms(viewer,context=null){return presenceService.visibleRooms(viewer,context);}
function hasInvisibleActiveSession(name,viewer,context=null){return presenceService.hasInvisibleActiveSession(name,viewer,context);}
function emitState(){return presenceService.emitState();}
function socketBySession(sid){
  const active=socketUsers.get(sid);
  if(!active?.socketId)return null;
  const socket=io.sockets.sockets.get(active.socketId);
  return socket?.connected&&socket.data?.sid===sid?socket:null;
}
function isCurrentSessionSocket(socket){
  const sid=socket?.data?.sid,active=sid&&socketUsers.get(sid);
  return !!(sid&&socket?.connected&&active?.socketId===socket.id&&socket.data?.sid===sid);
}
function emitToUser(name,event,payload){
  // Keep the established three-argument helper contract; privileged callers
  // may pass an explicit fourth options argument for narrowly scoped bypasses.
  const options=arguments[3]||{};
  // Enforce member notification preferences at the final delivery boundary so
  // every route (including legacy admin actions) observes the same policy.
  if(!shouldDeliverMemberEvent(profile(name),event,options))return false;
  const target=keyName(name);
  for(const [sid,u] of socketUsers){
    if(keyName(u.name)===target)socketBySession(sid)?.emit(event,payload);
  }
  return true;
}
function emitMemberNotification(name,event,payload,options={}){
  if(!shouldDeliverMemberEvent(profile(name),event,options))return false;
  return emitToUser(name,event,payload,options);
}
function countryCodeFromSocket(so){return presenceService.countryCodeFromSocket(so);}
function getOnlineUsers(viewer=null,context=null){return presenceService.getOnlineUsers(viewer,context);}
function onlineInRoom(room,viewer=null,context=null){return presenceService.onlineInRoom(room,viewer,context);}
function emitPresenceToRoom(room,notice){return presenceService.emitPresenceToRoom(room,notice);}
presenceService=createPresenceService({
  socketUsers,io,sessions,getRooms:()=>db.rooms,getDatabase:()=>db,keyName,
  isOwner,hasPermission,roleOf,sessionUser,profile,userLikes,memberNumberIdentity,level,
  roomSockets,socketBySession
});
function roomBanned(name,room){
  const list=Array.isArray(db.roomBans[room])?db.roomBans[room]:[];
  const n=keyName(name),now=Date.now();let changed=false;
  const active=list.filter(item=>{if(typeof item==='string')return keyName(item)===n;if(item&&item.name){if(item.until&&Number(item.until)<=now){changed=true;return false;}return keyName(item.name)===n;}return false;});
  if(changed){db.roomBans[room]=list.filter(item=>!(item&&item.until&&Number(item.until)<=now));scheduleDeferredMaintenanceSave('expired room bans');}
  return active.some(item=>typeof item==='string'?keyName(item)===n:(item&&keyName(item.name)===n));
}
function roomMuted(name,room){ return Array.isArray(db.roomMutes[room]) && db.roomMutes[room].includes(keyName(name)); }
const trustProxyForClientIp=createTrustedProxyTrust(process.env.TRUSTED_PROXY_CIDRS||'');
const trustedProxyHeader=normalizeTrustedProxyHeader(process.env.TRUSTED_PROXY_HEADER||'');
function requestClientIp(req){ return resolveClientIp(req.headers,req.socket?.remoteAddress||req.connection?.remoteAddress||'',trustProxyForClientIp,trustedProxyHeader); }
const { recordLoginEvent, recordLoginFailure } = createLoginAuditRecorder({
  getDatabase:()=>db,
  saveAsync,
  resolveRequestIp:requestClientIp,
  randomUUID:()=>crypto.randomUUID(),
  now:Date.now,
  logger:console
});
function socketClientIp(socket){ const h=socket.handshake?.headers||{}; const remote=socket.handshake?.address||socket.conn?.remoteAddress||socket.request?.socket?.remoteAddress||''; return resolveClientIp(h,remote,trustProxyForClientIp,trustedProxyHeader); }
function globalBanStatus(name,ip,now=Date.now()){
  const n=keyName(name);let until=0,changed=false;
  const nameBan=(db.globalBans||{})[n];
  if(nameBan){const expiry=Number(nameBan.until)||0;if(expiry>now)until=Math.max(until,expiry);else{delete db.globalBans[n];changed=true;}}
  const ipKey=normalizeIp(ip),ipBan=ipKey?(db.globalIpBans||{})[ipKey]:null;
  if(ipBan){const expiry=Number(ipBan.until)||0;if(expiry>now)until=Math.max(until,expiry);else{delete db.globalIpBans[ipKey];changed=true;}}
  if(changed)scheduleDeferredMaintenanceSave('expired global bans');
  if(!until)return null;
  const remainingMs=Math.max(0,until-now),totalSeconds=Math.ceil(remainingMs/1000),minutes=Math.floor(totalSeconds/60),seconds=totalSeconds%60;
  const remainingText=minutes?`${minutes} دقيقة و${seconds} ثانية`:`${seconds} ثانية`;
  return {until,remainingMs,remainingSeconds:totalSeconds,remainingText};
}
function globalBanResponse(res,name,ip){const ban=globalBanStatus(name,ip);if(!ban)return false;return res.status(403).json({error:`أنت محظور من الدردشة. الوقت المتبقي: ${ban.remainingText}. حاول الدخول بعد انتهاء الحظر.`,code:'GLOBAL_BAN_ACTIVE',...ban});}
function globalBanned(name,ip){return !!globalBanStatus(name,ip);}
function nameTaken(name){const n=keyName(name);if(!n)return false;return n==='owner'||n==='admin'||(!!process.env.OWNER_NAME&&n===keyName(process.env.OWNER_NAME))||!!findUserKey(n)||!!findGuestKey(n);} 
function removeFromChat(name, banned){ const n=keyName(name); for(const so of io.sockets.sockets.values()){ const sid2=so.data?.sid, u2=so.data?.user||socketUsers.get(sid2); if(!u2||keyName(u2.name)!==n)continue; const oldRoom=u2.room||''; if(oldRoom){so.leave(oldRoom);removeSessionFromRoomRuntime(sid2,oldRoom);} if(so.data?.user)so.data.user.room=''; if(socketUsers.get(sid2))socketUsers.get(sid2).room=''; so.emit('kicked',{global:true,banned:!!banned,room:oldRoom,...(banned?(globalBanStatus(n,'')||{}):{})}); if(banned)so.disconnect(true); } emitState(); }
let shutdownStarted=false;
let messageSaveTimer=null;
let pendingMessageWrites=[];
let messageSaveAttempts=0;
const MAX_PENDING_MESSAGE_WRITES=1000;
function scheduleMessageSave(delay=100){
  if(messageSaveTimer||shutdownStarted)return;
  messageSaveTimer=setTimeout(()=>{messageSaveTimer=null;return flushMessageWrites().catch(error=>console.error('Unexpected asynchronous public-message flush failure:',error.message));},delay);
  messageSaveTimer.unref?.();
}
async function flushMessageWritesTransaction(){
  if(messageSaveTimer){clearTimeout(messageSaveTimer);messageSaveTimer=null;}
  if(!pendingMessageWrites.length)return true;
  const batch=pendingMessageWrites.slice();
  const previousMessages=db.messages;
  const nextMessages=[...previousMessages,...batch.map(entry=>entry.message)];
  const evictedMessages=nextMessages.slice(0,Math.max(0,nextMessages.length-1000));
  db.messages=nextMessages.slice(-1000);
  for(const entry of batch)if(typeof recordChatPathLatency==='function')recordChatPathLatency('publicQueueWait',Date.now()-(entry.enqueuedAt||Date.now()));
  const commitStartedAt=Date.now();
  try{
    await saveAsync();
    pendingMessageWrites.splice(0,batch.length);
    messageSaveAttempts=0;
    // Retention can orphan public media. Delete only after the reduced message
    // set is committed; the reference guard preserves files shared elsewhere.
    for(const evicted of evictedMessages)if(evicted?.media?.url)removePublicUploadIfUnreferenced(evicted.media.url);
    for(const entry of batch)entry.resolve();
    if(pendingMessageWrites.length)scheduleMessageSave();
    return true;
  }catch(error){
    db.messages=previousMessages;
    messageSaveAttempts=Math.min(messageSaveAttempts+1,32);
    const retryDelay=Math.min(30000,1000*2**Math.min(messageSaveAttempts-1,5));
    console.error(`Batched chat-message save failed (attempt ${messageSaveAttempts}); retaining ${pendingMessageWrites.length} pending message(s) and retrying in ${retryDelay}ms:`,error.message);
    scheduleMessageSave(retryDelay);
    return false;
  }finally{if(typeof recordChatPathLatency==='function')recordChatPathLatency('publicCommit',Date.now()-commitStartedAt);}
}
function flushMessageWrites(){return withChatPersistenceTransaction(()=>flushMessageWritesTransaction());}

function addMessage(m){
  return new Promise((resolve,reject)=>{
    if(shutdownStarted)return reject(new Error('Server is shutting down'));
    if(pendingMessageWrites.length>=MAX_PENDING_MESSAGE_WRITES)return reject(new Error('Message persistence queue is full; message was not accepted'));
    pendingMessageWrites.push({message:m,resolve,reject,enqueuedAt:Date.now()});
    scheduleMessageSave();
  });
}

const dailyMessageScheduler = createDailyMessageScheduler({
  getMessages: () => db.dailyMessages || [],
  getIntervalMinutes: () => Number(db.siteSettings?.dailyMessageIntervalMinutes) || 5,
  publish: async item => {
    await addMessage(item);
    io.to('public').emit('message', item);
  },
  createId: () => crypto.randomUUID(),
  now: Date.now,
  logger: console
});
dailyMessageScheduler.start();

function notify(name,item){
  name=accountKey(name);
  const force=item?.forceDelivery===true,storedItem={...(item||{})};
  delete storedItem.forceDelivery;
  return withChatPersistenceTransaction(async()=>{
    if(!isMemberNotificationsEnabled(profile(name),{force}))return null;
    const previous=db.notifications[name],had=Object.prototype.hasOwnProperty.call(db.notifications,name);
    db.notifications[name]=[{...storedItem,id:crypto.randomUUID(),at:Date.now()},...(Array.isArray(previous)?previous:[])].slice(0,100);
    try{await saveAsync();return true;}
    catch(error){
      if(had)db.notifications[name]=previous;else delete db.notifications[name];
      console.error('Notification save failed:',error.message);
      return false;
    }
  });
}
function protectedOwnerAccountName(){
  const member=Object.entries(db.users||{}).find(([,u])=>String(u?.role||'')==='owner');
  if(member)return member[0];
  const guest=Object.entries(db.guests||{}).find(([,u])=>String(u?.role||'')==='owner');
  if(guest)return guest[0];
  return String(process.env.OWNER_NAME||'owner');
}
function notifyOwnerProtectedAttempt(actor,action){
  const ownerName=protectedOwnerAccountName(),actorName=String(actor?.name||'إداري').slice(0,32);
  const title='🛡️ محاولة إجراء على حساب صاحب الموقع';
  const text=`حاول ${actorName} تنفيذ إجراء «${String(action||'إداري').slice(0,100)}» على حسابك، لكن تم منع الإجراء بواسطة حماية صاحب الموقع.`;
  notify(ownerName,{type:'admin-protected-attempt',title,from:actorName,text,forceDelivery:true}).catch(error=>console.error('Owner protection notification save failed:',error.message));
  emitMemberNotification(ownerName,'admin-action-notice',{title,text},{force:true});
}

// Never trust the client-supplied filename/extension: files are served from /uploads.
// Derive the stored extension from a strict MIME allow-list so an uploaded file
// cannot be saved as .html/.svg merely by choosing a dangerous original name.
const SAFE_UPLOAD_TYPES = Object.freeze({
  'image/jpeg':'.jpg', 'image/png':'.png', 'image/gif':'.gif', 'image/webp':'.webp',
  'image/avif':'.avif', 'image/bmp':'.bmp',
  'video/mp4':'.mp4', 'video/webm':'.webm', 'video/ogg':'.ogv', 'video/quicktime':'.mov',
  'audio/mpeg':'.mp3', 'audio/mp3':'.mp3', 'audio/ogg':'.ogg',
  'audio/wav':'.wav', 'audio/x-wav':'.wav', 'audio/mp4':'.m4a',
  'audio/aac':'.aac', 'audio/webm':'.weba'
});
const uploadStorage = multer.diskStorage({
  destination:UP_DIR,
  filename:(req,file,cb)=>cb(null,Date.now()+'-'+crypto.randomBytes(8).toString('hex')+(SAFE_UPLOAD_TYPES[String(file.mimetype||'').toLowerCase()]||'.bin'))
});
function uploadFilter(req,file,cb){
  const allowed=Object.hasOwn(SAFE_UPLOAD_TYPES,String(file.mimetype||'').toLowerCase());
  cb(allowed?null:new Error('نوع الملف غير مسموح'),allowed);
}
const upload = multer({storage:uploadStorage,limits:{fileSize:50*1024*1024,files:1,fields:12,fieldSize:64*1024},fileFilter:uploadFilter});
const uploadImage = multer({storage:uploadStorage,limits:{fileSize:8*1024*1024,files:1,fields:8,fieldSize:32*1024},fileFilter:(req,file,cb)=>{
  const allowed=String(file.mimetype||'').toLowerCase().startsWith('image/') && Object.hasOwn(SAFE_UPLOAD_TYPES,String(file.mimetype||'').toLowerCase());
  cb(allowed?null:new Error('اختر صورة بصيغة مدعومة'),allowed);
}});
const uploadSmallImage = multer({storage:uploadStorage,limits:{fileSize:1024*1024,files:1,fields:8,fieldSize:32*1024},fileFilter:(req,file,cb)=>{
  const allowed=['image/gif','image/png','image/jpeg','image/webp'].includes(String(file.mimetype||'').toLowerCase());
  cb(allowed?null:new Error('اختر صورة بصيغة مدعومة'),allowed);
}});
// Restore files are staged on the private persistent volume, never in public uploads
// and never in Multer memory storage. Pending previews retain only a path and metadata.
const RESTORE_TMP_DIR=path.join(DATA_DIR,'.restore-tmp');
try{
  fs.mkdirSync(RESTORE_TMP_DIR,{recursive:true,mode:0o700});
  try{fs.chmodSync(RESTORE_TMP_DIR,0o700);}catch(_){}
  // Preview tokens are process-local. Any staged file left by a prior crashed process
  // is therefore orphaned and safe to remove at startup.
  for(const name of fs.readdirSync(RESTORE_TMP_DIR)){
    const orphan=path.join(RESTORE_TMP_DIR,name);
    try{
      const stat=fs.lstatSync(orphan);
      if(stat.isSymbolicLink())continue;
      if(stat.isFile()&&(/^restore-\d+-[a-f0-9]{32}\.json$/.test(name)||/^restore-full-\d+-[a-f0-9]{32}\.tar\.gz$/.test(name)))fs.unlinkSync(orphan);
      else if(stat.isDirectory()&&/^full-preview-\d+-[a-f0-9]{64}$/.test(name))fs.rmSync(orphan,{recursive:true,force:true});
    }catch(_){}
  }
}catch(error){console.error('Could not initialize private restore staging directory:',error.message);throw error;}
function createRestoreUploadGate(maxConcurrent){
 let active=0;
 return function restoreUploadGate(req,res,next){
  if(active>=maxConcurrent)return res.status(429).json({error:'يوجد رفع نسخة استعادة قيد التنفيذ؛ حاول بعد قليل'});
  active++;
  let released=false;
  const release=()=>{if(released)return;released=true;active=Math.max(0,active-1);};
  res.once('finish',release);
  res.once('close',release);
  req.once('aborted',release);
  next();
 };
}
const restoreUploadGate=createRestoreUploadGate(1);
const restoreUpload=multer({storage:multer.diskStorage({destination:RESTORE_TMP_DIR,filename:(req,file,cb)=>cb(null,`restore-${process.pid}-${crypto.randomBytes(16).toString('hex')}.json`)}),limits:{fileSize:20*1024*1024,files:1,fields:0}});
const fullRestoreUpload=multer({storage:multer.diskStorage({destination:RESTORE_TMP_DIR,filename:(req,file,cb)=>cb(null,`restore-full-${process.pid}-${crypto.randomBytes(16).toString('hex')}.tar.gz`)}),limits:{fileSize:512*1024*1024,files:1,fields:0},fileFilter:(req,file,cb)=>{if(/\.(?:tar\.gz|tgz)$/i.test(String(file.originalname||'')))return cb(null,true);return cb(new Error('اختر أرشيف TAR.GZ صالحاً'));}});
let invalidatePendingFullRestorePreviews=()=>{};
const pendingDatabaseRestores=new Map();
const MAX_PENDING_DATABASE_RESTORES=2;
function validateDatabaseRestoreData(parsed){
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!['rimaz-database-backup','rimaz-full-backup'].includes(parsed.format)||parsed.version!==1||!parsed.database||typeof parsed.database!=='object'||Array.isArray(parsed.database))throw new Error('صيغة النسخة غير مدعومة أو تالفة');
  const template=defaults(),incoming=parsed.database,clean={};
  for(const [key,defaultValue] of Object.entries(template)){
    if(key==='sessions'||key==='privateMessages'){clean[key]=key==='sessions'?{}:[];continue;}
    const value=incoming[key];
    if(value===undefined){clean[key]=defaultValue;continue;}
    const valid=Array.isArray(defaultValue)?Array.isArray(value):defaultValue&&typeof defaultValue==='object'?value&&typeof value==='object'&&!Array.isArray(value):typeof value===typeof defaultValue;
    if(!valid)throw new Error('نوع بيانات غير صالح داخل النسخة: '+key);
    clean[key]=value;
  }
  if(!clean.users||!clean.guests||!Array.isArray(clean.rooms)||!Array.isArray(clean.messages))throw new Error('النسخة لا تحتوي البنية الأساسية لقاعدة بيانات ريماز');
  for(const collection of ['users','guests'])for(const [name,account] of Object.entries(clean[collection]))if(!account||typeof account!=='object'||Array.isArray(account))throw new Error('سجل حساب غير صالح داخل النسخة: '+name);
  if(Object.keys(clean.users).length>100000||Object.keys(clean.guests).length>100000||clean.rooms.length>10000||clean.messages.length>2000000)throw new Error('حجم البيانات داخل النسخة يتجاوز الحدود الآمنة');
  return {clean,summary:{members:Object.keys(clean.users).length,guests:Object.keys(clean.guests).length,rooms:clean.rooms.length,messages:clean.messages.length,wall:Array.isArray(clean.wall)?clean.wall.length:0,createdAt:parsed.createdAt||null,appVersion:parsed.appVersion||'غير معروف'}};
}
function restoreContainsOwner(candidate,ownerName){
 const users=candidate.users||{},guests=candidate.guests||{};
 const validAccount=account=>!!account&&typeof account==='object'&&!Array.isArray(account);
 const configured=String(process.env.OWNER_NAME||'').trim();
 if(configured){const wanted=keyName(configured);return Object.entries(users).some(([name,account])=>validAccount(account)&&keyName(name)===wanted)||Object.entries(guests).some(([name,account])=>validAccount(account)&&keyName(name)===wanted);}
 const wanted=keyName(ownerName);
 if(wanted&&wanted!=='owner'){
  for(const [name,account] of Object.entries(users))if(validAccount(account)&&keyName(name)===wanted&&String(account.role||'')==='owner')return true;
  for(const [name,account] of Object.entries(guests))if(validAccount(account)&&keyName(name)===wanted&&String(account.role||'')==='owner')return true;
 }
 for(const [name,account] of Object.entries(users))if(validAccount(account)&&(keyName(name)==='owner'||String(account.role||'')==='owner'))return true;
 for(const [name,account] of Object.entries(guests))if(validAccount(account)&&(keyName(name)==='owner'||String(account.role||'')==='owner'))return true;
 return false;
}
function removeRestoreStagedFile(filePath){
 if(!filePath)return false;
 const resolved=path.resolve(filePath);
 const restoreRoot=path.resolve(RESTORE_TMP_DIR);
 const name=path.basename(resolved);
 // Only remove files created by this restore uploader inside its private staging directory.
 if(path.dirname(resolved)!==restoreRoot||!/^restore-\d+-[a-f0-9]{32}\.json$/.test(name)){
  console.warn('Restore staging cleanup skipped an unrecognized path:',name);
  return false;
 }
 try{
  const stat=fs.lstatSync(resolved);
  if(!stat.isFile()||stat.isSymbolicLink()){
   console.warn('Restore staging cleanup skipped a non-regular file:',name);
   return false;
  }
  fs.unlinkSync(resolved);
  return true;
 }catch(error){
  if(error.code!=='ENOENT')console.warn('Restore preview file cleanup failed:',error.message);
  return false;
 }
}
function discardDatabaseRestorePreview(token,item=pendingDatabaseRestores.get(token)){
 pendingDatabaseRestores.delete(token);
 if(item?.filePath)removeRestoreStagedFile(item.filePath);
}
function purgeExpiredDatabaseRestores(){const now=Date.now();for(const [token,item] of pendingDatabaseRestores)if(item.expiresAt<=now)discardDatabaseRestorePreview(token,item);}
function restorePreviewCapacityAvailable(ownerName){
 const owner=keyName(ownerName);
 let occupied=0;
 for(const item of pendingDatabaseRestores.values())if(item.owner!==owner)occupied++;
 return occupied<MAX_PENDING_DATABASE_RESTORES;
}
const databaseRestoreCleanupTimer=setInterval(purgeExpiredDatabaseRestores,30*1000);
databaseRestoreCleanupTimer.unref?.();

function removeUploadedFile(file){
 if(!file?.path)return;
 const resolved=path.resolve(file.path);
 const uploadRoot=path.resolve(UP_DIR);
 // Multer writes directly into UP_DIR. Never let a cleanup call unlink a
 // protected-media, restore, database, or arbitrary path outside that directory.
 if(path.dirname(resolved)!==uploadRoot){
  console.warn('Upload cleanup skipped because the file is outside the upload directory:',path.basename(resolved));
  return;
 }
 if(containsStoredUrl(db,'/uploads/'+path.basename(resolved))){
  console.warn('Upload cleanup skipped because the file is still referenced by the database:',path.basename(resolved));
  return;
 }
 try{fs.unlinkSync(resolved)}catch(error){if(error.code!=='ENOENT')console.warn('Upload cleanup failed:',error.message);}
}
function restoreDatabaseFileFromRecovery(recoveryFile){
 const rollbackTemp=`${DB_FILE}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.rollback.tmp`;
 let fd=null;
 try{
  fs.copyFileSync(recoveryFile,rollbackTemp,fs.constants.COPYFILE_EXCL);
  fs.chmodSync(rollbackTemp,0o600);
  fd=fs.openSync(rollbackTemp,'r+');
  fs.fsyncSync(fd);
  fs.closeSync(fd);fd=null;
  fs.renameSync(rollbackTemp,DB_FILE);
  try{const dirFd=fs.openSync(DATA_DIR,'r');try{fs.fsyncSync(dirFd);}finally{fs.closeSync(dirFd);}}
  catch(syncError){console.error('Database rollback directory sync unavailable:',syncError.message);}
 }catch(error){
  if(fd!==null){try{fs.closeSync(fd);}catch(_){}}
  try{fs.unlinkSync(rollbackTemp);}catch(_){}
  throw error;
 }
}

// MIME headers are supplied by the client, so verify the file's actual container
// signature before the file can be referenced by a profile, room, wall or message.
function uploadedSignatureMatches(file, category='any') {
  if (!file?.path) return false;
  let fd;
  try {
    fd = fs.openSync(file.path, 'r');
    const head = Buffer.alloc(32);
    const bytes = fs.readSync(fd, head, 0, head.length, 0);
    const b = head.subarray(0, bytes);
    const mime = String(file.mimetype || '').toLowerCase();
    const ascii = (offset, value) => b.length >= offset + value.length && b.toString('ascii', offset, offset + value.length) === value;
    const isFtyp = () => ascii(4, 'ftyp') && b.length >= 12;
    let actual = '';
    if (b.length >= 3 && b[0]===0xff && b[1]===0xd8 && b[2]===0xff) actual='image';
    else if (b.length >= 8 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) actual='image';
    else if (ascii(0,'GIF87a') || ascii(0,'GIF89a') || ascii(0,'BM')) actual='image';
    else if (ascii(0,'RIFF') && ascii(8,'WEBP')) actual='image';
    else if (isFtyp() && /^(avif|avis)$/.test(b.toString('ascii',8,12))) actual='image';
    else if (isFtyp()) actual='mp4';
    else if (b.length >= 4 && b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) actual='webm';
    else if (ascii(0,'OggS')) actual='ogg';
    else if (ascii(0,'RIFF') && ascii(8,'WAVE')) actual='audio';
    else if (ascii(0,'ID3') || (b.length >= 2 && b[0]===0xff && (b[1]&0xe0)===0xe0)) actual='audio';
    else if (b.length >= 2 && b[0]===0xff && (b[1]&0xf6)===0xf0) actual='audio';
    if (category === 'image') return actual === 'image' && mime.startsWith('image/');
    if (category === 'media') {
      if (mime.startsWith('image/')) return actual === 'image';
      if (mime.startsWith('video/')) return (['video/mp4','video/quicktime'].includes(mime) && actual==='mp4') || (mime==='video/webm' && actual==='webm') || (mime==='video/ogg' && actual==='ogg');
      if (mime.startsWith('audio/')) return (['audio/mpeg','audio/mp3','audio/aac'].includes(mime) && actual==='audio') || (['audio/ogg'].includes(mime) && actual==='ogg') || (['audio/wav','audio/x-wav'].includes(mime) && actual==='audio') || (mime==='audio/mp4' && actual==='mp4') || (mime==='audio/webm' && actual==='webm');
      return false;
    }
    return actual === 'image';
  } catch (error) {
    console.warn('Uploaded file signature check failed:', error.message);
    return false;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}
function validateUploadedContent(category='any') {
  return (req,res,next) => {
    if (!req.file) return next();
    if (!uploadedSignatureMatches(req.file, category)) {
      removeUploadedFile(req.file);
      return res.status(415).json({error:category==='media'?'محتوى الملف لا يطابق نوع الوسائط المعلن':'محتوى الملف ليس صورة صالحة'});
    }
    // Multer has closed the upload, but close alone does not guarantee that
    // file contents and the new directory entry survive a host crash. Commit
    // both before any route can persist a /uploads reference in data.json.
    try {
      syncFileAndDirectory(req.file.path, UP_DIR);
    } catch (error) {
      removeUploadedFile(req.file);
      console.error('Uploaded file durability sync failed:', error.message);
      return res.status(500).json({error:'تعذر تثبيت ملف الرفع على التخزين الدائم. حاول مرة أخرى.'});
    }
    next();
  };
}

registerEntryRoutes(app, {
  cleanName,
  keyName,
  globalBanResponse,
  requestClientIp,
  findUserKey,
  nameTaken,
  db,
  env: process.env,
  bcrypt,
  allocateMemberNumber,
  profile,
  makeSession,
  revokeSession: revokeUncommittedSession,
  sessionUser,
  recordLoginEvent,
  recordLoginFailure,
  isOwner,
  hasPermission,
  loginAttemptLimiter
});
registerLogoutRoute(app, {
  requireAuth,
  sessions,
  db,
  keyName,
  welcomeSentSessions,
  saveAsync,
  cancelSessionDisconnectCleanup,
  clearSessionTransientState,
  io,
  schedulePrivateConversationCleanup,
  logger: console
});

registerRuntimeInfoRoutes(app, {
  requireAuth,
  getOnlineUsers,
  db,
  defaultStatus,
  env: process.env
});
registerChatReadRoutes(app, {
  requireAuth,
  roomHistoryWithAnnouncements,
  visibleRooms
});
registerMemberReadRoutes(app, {
  requireAuth,
  db,
  withChatPersistenceTransaction,
  saveAsync,
  profile,
  userLikes,
  visibleRooms,
  level,
  isAdmin,
  isOwner,
  isStaff,
  roleOf,
  vipActive,
  canNotice,
  canMedia,
  getOnlineUsers,
  buildPresenceContext,
  hasInvisibleActiveSession,
  keyName,
  getMemberNumber,
  isOwnerName,
  logger: console
});
registerWallRoutes(app, {
  requireAuth,
  requireAdmin,
  hasPermission,
  db,
  siteModuleEnabled,
  keyName,
  withChatPersistenceTransaction,
  saveAsync,
  cleanName,
  crypto,
  appendWallPost,
  io,
  denyHigherRankTarget,
  isOwnerName,
  isOwner,
  getUser,
  getGuest,
  removePublicUploadIfUnreferenced,
  canCreateWallPost
});
registerNotificationRoutes(app, {
  requireAuth,
  NOTICE_LIKES_REQUIRED,
  getNoticeLikesRequired: () => getLikeThreshold('notice'),
  canNotice,
  cleanName,
  accountKey,
  getUser,
  getGuest,
  profile,
  isOwner,
  notify,
  emitToUser: emitMemberNotification,
  db,
  withChatPersistenceTransaction,
  saveAsync,
  logger: console
});



registerPublicMessageRoutes(app, {
  requireAuth,
  globalBanResponse,
  requestClientIp,
  io,
  isCurrentSessionSocket,
  keyName,
  roomBanned,
  roomMuted,
  blockedChatTerm,
  recordMonitoredChatTerms,
  roomMessageRateLimitError,
  canSendRoomMessage,
  processBuiltInBotCommand: (...args) => processBuiltInBotCommand(...args),
  db,
  createId: () => crypto.randomUUID(),
  now: () => Date.now(),
  displayName,
  userLikes,
  roleOf,
  vipActive,
  profile,
  addMessage,
  logger: console
});
registerLikeRoutes(app, {
  requireAuth,
  requireAdmin,
  hasPermission,
  accountKey,
  cleanName,
  denyHigherRankTarget,
  getUser,
  getGuest,
  isOwnerName,
  isOwner,
  keyName,
  db,
  withChatPersistenceTransaction,
  saveAsync,
  displayName,
  profile,
  notify,
  emitToUser: emitMemberNotification,
  io,
  level,
  now: () => Date.now(),
  logger: console
});
registerGiftRoutes(app, {
  requireAdmin, requireAuth, siteModuleEnabled, hasPermission, accountKey,
  denyHigherRankTarget, cleanName, getUser, getGuest, isOwnerName, isOwner, keyName,
  db, crypto, denyBadgeForRank, withChatPersistenceTransaction, profile,
  saveAsync, emitToUser: emitMemberNotification, displayName, roleOf, io, emitState,
  uploadSmallImage, validateUploadedContent, fs, path, UP_DIR,
  removeUploadedFile, removePublicUploadIfUnreferenced, consumeDailyRankQuota, logger: console
});
app.post('/api/admin/move-member',requireAdmin,async(req,res)=>{
  if(!hasPermission(req.user,'room_move'))return res.status(403).json({error:'ما عندك صلاحية نقل الأعضاء بين الغرف'});
  const n=accountKey(req.body.name),to=String(req.body.to||''),target=getUser(n)||getGuest(n);
  if(!target)return res.status(404).json({error:'العضو غير موجود'});
  if(isOwnerName(n)||isOwner({name:n,role:target.role})){if(!isOwner(req.user))notifyOwnerProtectedAttempt(req.user,'نقل حسابك إلى غرفة أخرى');return res.status(403).json({error:'صاحب الموقع محمي من النقل الإداري'});}
  if(denyHigherRankTarget(req.user,n,res))return;
  const room=db.rooms.find(r=>r.id===to);if(!room)return res.status(404).json({error:'الغرفة الجديدة غير موجودة'});
  if(req.body.enforceRoomPassword===true&&room.passwordHash&&!await bcrypt.compare(String(req.body.password||''),room.passwordHash))return res.status(403).json({error:'كلمة مرور الغرفة غير صحيحة'});
  const active=[...socketUsers.entries()].filter(([,u])=>keyName(u.name)===keyName(n));
  if(!active.length)return res.status(409).json({error:'العضو غير متصل حالياً؛ حدّث القائمة وجرب مرة ثانية'});
  const movable=active.filter(([,u])=>(u.room||'public')!==to);
  if(!movable.length)return res.status(400).json({error:'العضو موجود بالفعل في الغرفة المحددة'});
  let moved=0;
  for(const [sid2,u2] of movable){const so=socketBySession(sid2);if(!so)continue;so.emit('admin-moved-room',{room:to,roomName:room.name,from:u2.room||'public'});if(shouldDeliverMemberEvent(profile(u2.name),'admin-action-notice'))so.emit('admin-action-notice',{title:'🔀 نقل بين الغرف',text:'تم نقلك إلى '+room.name});moved++;}
  if(!moved)return res.status(409).json({error:'تعذر نقل العضو؛ حدّث القائمة وجرب مرة ثانية'});
  emitState();return res.json({ok:true,name:n,to,room:room.name,moved});
});
registerMemberActionRoutes(app, {
  requireAdmin, accountKey, keyName, hasPermission, getUser, getGuest,
  isOwnerName, isOwner, notifyOwnerProtectedAttempt, denyHigherRankTarget,
  emitToUser: emitMemberNotification, removeFromChat, withChatPersistenceTransaction, db, io,
  socketUsers, socketClientIp, saveAsync, profile, level, notify,
  displayName, roleOf, emitState, crypto, cleanName, denyBadgeForRank,
  socketBySession, removeSessionFromRoomRuntime, consumeDailyRankQuota, logger: console
});
registerAnnouncementRoutes(app, {
  requireAdmin, hasPermission, crypto, db, displayName, roleOf, profile,
  publishAnnouncement, scheduleAnnouncementExpiry, schedulePermanentAnnouncement,
  removeAnnouncement, withChatPersistenceTransaction, saveAsync,
  removePublicUploadIfUnreferenced, io, consumeDailyRankQuota, logger: console
});
app.post('/api/admin/rank',requireAdmin,async(req,res)=>{
  const actor=req.user,n=accountKey(cleanName(req.body.name)),rank=String(req.body.rank||'');
  if(!hasPermission(actor,'rank_assign'))return res.status(403).json({error:'ما عندك صلاحية منح الرتب'});
  const user=getUser(n),guest=getGuest(n),target=user||guest;
  if(!n||!target)return res.status(404).json({error:'العضو غير موجود'});
  if(denyHigherRankTarget(actor,n,res))return;
  if(isOwnerName(n)||roleOf({name:n,role:target.role})==='owner')return res.status(403).json({error:'رتبة صاحب الموقع محمية'});
  const definition=rank==='none'?null:(RANK_PERMISSION_PROFILES.includes(rank)?rankDefinition(rank):null);
  if(rank!=='none'&&!definition)return res.status(400).json({error:'الرتبة غير موجودة'});
  const rawDays=req.body.durationDays,days=rawDays===undefined||rawDays===null||rawDays===''?0:Number(rawDays);
  if(!Number.isInteger(days)||days<0||days>36500)return res.status(400).json({error:'المدة يجب أن تكون 0 أو عدد أيام صحيح بين 1 و36500'});
  if(definition){
    const actorCanGrantElevatedRank=isOwner(actor),actorPermissions=ALL_PERMISSION_KEYS.filter(k=>hasPermission(actor,k));
    if(!actorCanGrantElevatedRank&&definition.permissions.some(k=>!actorPermissions.includes(k)))return res.status(403).json({error:'لا يمكنك منح رتبة تحتوي صلاحيات أعلى من صلاحياتك'});
  }
  const result=await withChatPersistenceTransaction(async()=>{
    const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles||{},n),p=profile(n),previousProfile=JSON.parse(JSON.stringify(p));
    const hadRankAudit=Object.prototype.hasOwnProperty.call(db,'rankAudit'),previousRankAudit=db.rankAudit;
    const hadNotificationsRoot=Object.prototype.hasOwnProperty.call(db,'notifications'),hadMemberNotifications=Object.prototype.hasOwnProperty.call(db.notifications||{},n),previousNotifications=hadMemberNotifications?JSON.parse(JSON.stringify(db.notifications[n])):undefined;
    db.rankAudit=Array.isArray(db.rankAudit)?db.rankAudit.slice():[];
    const grantedAt=Date.now();delete p.rankPreviousRole;
    if(definition){p.gifts=[];delete p.vipManualUntil;if(!p.vipSubscriptionId)delete p.vipUntil;}
    p.rank=rank;p.rankGrantedBy=cleanName(actor.name);p.rankGrantedAt=grantedAt;p.rankGrantedName=definition?.name||'بدون رتبة إضافية';
    const until=(definition&&days>0)?grantedAt+days*86400000:null;
    db.rankAudit.unshift({id:crypto.randomUUID(),member:n,rank,rankName:definition?.name||'بدون رتبة إضافية',by:cleanName(actor.name),at:grantedAt,durationDays:days,until});
    db.rankAudit=db.rankAudit.slice(0,1000);p.rankDurationDays=definition?days:0;
    if(until)p.rankUntil=until;else delete p.rankUntil;
    const durationText=!definition?'':days===0?'دائمة':'لمدة '+days+' يوم';
    const noticeText='لقد منحك '+actor.name+' رتبة '+(definition?.name||'بدون رتبة إضافية')+(durationText?' · '+durationText:'');
    const inboxItem=isMemberNotificationsEnabled(p)?{id:crypto.randomUUID(),type:'rank-granted',title:'🏅 تم منحك رتبة',from:actor.name,text:noticeText,rank,rankUntil:p.rankUntil||null,at:grantedAt}:null;
    if(inboxItem){db.notifications=db.notifications||{};db.notifications[n]=[inboxItem,...(Array.isArray(db.notifications[n])?db.notifications[n]:[])].slice(0,100);}
    try{await saveAsync();return {profile:p,inboxItem,until,durationText};}
    catch(error){
      if(hadProfile)db.profiles[n]=previousProfile;else delete db.profiles[n];
      if(hadRankAudit)db.rankAudit=previousRankAudit;else delete db.rankAudit;
      if(hadNotificationsRoot){if(hadMemberNotifications)db.notifications[n]=previousNotifications;else delete db.notifications[n];}else delete db.notifications;
      console.error('Rank assignment persistence failed:',error.message);return {error};
    }
  });
  if(result.error)return res.status(500).json({error:'تعذر حفظ منح الرتبة وإشعارها؛ لم يتم تطبيق التغيير'});
  io.emit('profile-changed',{name:n,profile:result.profile});
  if(definition&&result.inboxItem)emitMemberNotification(n,'rank-granted',{
    id:result.inboxItem.id,name:n,rank,rankName:definition.name,durationText:result.durationText,
    from:actor.name,fromDisplayName:displayName(actor.name),fromProfile:{...profile(actor.name)},fromRole:roleOf(actor),awardedAt:result.inboxItem.at
  });
  return res.json({ok:true,rank,rankName:definition?.name||'بدون رتبة إضافية',rankUntil:result.profile.rankUntil||null,name:n,type:guest?'guest':'member',cardQueued:!!definition,notificationId:result.inboxItem?.id||null});
});
app.get('/api/admin/member-ip/:name' ,requireAdmin,(req,res)=>{if(!hasPermission(req.user,'member_ip'))return res.status(403).json({error:'ما عندك صلاحية عرض معلومات الاتصال'});const n=keyName(req.params.name);if(isOwnerName(n))return res.status(403).json({error:'معلومات اتصال صاحب الموقع محمية'});if(denyHigherRankTarget(req.user,n,res))return;const matches=[];for(const so of io.sockets.sockets.values()){const sid2=so.data?.sid,u2=so.data?.user||socketUsers.get(sid2);if(u2&&keyName(u2.name)===n){matches.push({ip:socketClientIp(so),room:u2.room||'',connected:true});}}res.json({name:req.params.name,connections:matches});});
function canManageRankArt(user){return isOwner(user)||hasPermission(user,'rank_art_manage')||hasPermission(user,'member_decoration_manage');}
registerMemberDecorationRoutes(app, {
  requireAdmin, isOwner, hasPermission, canManageRankArt,
  RANK_PERMISSION_PROFILES, rankDefinition, db, cleanName, removeUploadedFile,
  uploadSmallImage, validateUploadedContent, crypto, withChatPersistenceTransaction,
  saveAsync, logger: console, io, removePublicUploadIfUnreferenced, emitState,
  uploadImage, accountKey, getUser, getGuest, isOwnerName,
  notifyOwnerProtectedAttempt, denyHigherRankTarget, profile
});
// Built-in chat bots: durable settings, normalized defaults and permission-checked writes.
const BOT_DEFAULTS=Object.freeze({welcome:{enabled:false,text:'أهلاً وسهلاً بك في دردشة رماز ❤️'},antiSpam:{enabled:true},games:{enabled:false},stats:{enabled:false},adminCommands:{enabled:false}});
function normalizedBotSettings(value={}){const b=value&&typeof value==='object'?value:{};const repeatLimit=Number(b.antiSpam?.repeatLimit);return {welcome:{enabled:b.welcome?.enabled===true,text:String(b.welcome?.text||BOT_DEFAULTS.welcome.text).trim().slice(0,240)||BOT_DEFAULTS.welcome.text},antiSpam:{enabled:b.antiSpam?.enabled!==false,repeatLimit:Number.isSafeInteger(repeatLimit)&&repeatLimit>=1&&repeatLimit<=20?repeatLimit:3},games:{enabled:b.games?.enabled===true},stats:{enabled:b.stats?.enabled===true},adminCommands:{enabled:b.adminCommands?.enabled===true}};}
registerBotRoutes(app, { requireAdmin, isOwner, hasPermission, db, normalizedBotSettings, withChatPersistenceTransaction, saveAsync, io, logger: console });
registerVirtualAccountRoutes(app, { requireAdmin, isOwner, hasPermission, db, crypto, withChatPersistenceTransaction, saveAsync, addMessage, blockedChatTerm, recordMonitoredChatTerms, uploadImage, validateUploadedContent, removeUploadedFile, removePublicUploadIfUnreferenced, io, logger: console });
 // Rank definitions are editable independently from chat UI, buttons and colors.
app.get('/api/admin/ranks' ,requireAdmin,(req,res)=>{const canAssign=isOwner(req.user)||hasPermission(req.user,'rank_assign');const canArt=canManageRankArt(req.user);if(!canAssign&&!canArt)return res.status(403).json({error:'ما عندك صلاحية عرض الرتب أو أشكالها'});const ranks=(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).slice().sort((a,b)=>Number(b.level)-Number(a.level)).map(r=>{const item={...r};if(!canAssign)delete item.permissions;return item;});res.json({appVersion:require('./package.json').version||'unknown',permissionSchemaVersion:20,permissionKeys:canAssign?ALL_PERMISSION_KEYS:[],ranks,catalog:canAssign?PERMISSION_CATALOG:{}});});
// Rank definitions are fixed: only the seven built-in ranks can be assigned or permission-edited.
registerRankPermissionRoutes(app, { requireAdmin, isOwner, hasPermission, effectivePermissionsForUser, emitState, RANK_PERMISSION_PROFILES, rankDefinition, PERMISSION_CATALOG, DEFAULT_RANK_PERMISSIONS, ALL_PERMISSION_KEYS, db, getUser, profile, keyName, accountKey, isOwnerName, withChatPersistenceTransaction, saveAsync, io, logger: console });
registerWelcomeMessageRoutes(app, { requireAdmin, hasPermission, db, crypto, withChatPersistenceTransaction, saveAsync, logger: console });

registerChatToolsRoutes(app, {
  requireAuth, requireAdmin, db, hasPermission, siteModuleEnabled, uploadSmallImage,
  validateUploadedContent, removeUploadedFile, crypto,
  withChatPersistenceTransaction, saveAsync, removePublicUploadIfUnreferenced,
  logger: console
});

registerChatFilterRoutes(app, { requireAdmin, hasPermission, db, withChatPersistenceTransaction, saveAsync, logger: console });

app.get('/api/admin/audit-logs',requireAdmin,(req,res)=>{
  if(!hasPermission(req.user,'audit_view'))return res.status(403).json({error:'ما عندك صلاحية عرض سجل العمليات'});
  const items=projectAuditLogsForViewer((db.adminAuditLogs||[]).slice(0,500),hasPermission(req.user,'audit_details_view'));
  res.set('Cache-Control','no-store');
  res.json({items,total:(db.adminAuditLogs||[]).length});
});
app.delete('/api/admin/audit-logs',requireAdmin,async(req,res)=>{
  if(!hasPermission(req.user,'audit_clear'))return res.status(403).json({error:'ما عندك صلاحية مسح سجل العمليات'});
  const result=await withChatPersistenceTransaction(async()=>{
    if(!hasPermission(req.user,'audit_clear'))return {forbidden:true};
    const previous=db.adminAuditLogs;
    const entry={id:crypto.randomUUID(),at:Date.now(),actor:String(req.user?.name||'إدارة').slice(0,32),method:'DELETE',path:'/api/admin/audit-logs',status:200,target:'',action:'مسح سجل العمليات',details:'تم مسح السجل مع الاحتفاظ بأثر عملية المسح'};
    db.adminAuditLogs=[entry];
    try{await saveAsync();return {entry};}
    catch(error){
      if(previous===undefined)delete db.adminAuditLogs;else db.adminAuditLogs=previous;
      console.error('Admin audit clear save failed:',error.message);
      return {error};
    }
  });
  if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية مسح سجل العمليات'});
  if(result.error)return res.status(500).json({error:'تعذر مسح سجل العمليات؛ بقي السجل السابق محفوظاً'});
  res.set('Cache-Control','no-store');
  return res.json({ok:true,items:[projectAuditLogsForViewer([result.entry],hasPermission(req.user,'audit_details_view'))[0]],total:1});
});

// Stream a standards-compliant USTAR archive without loading uploads into RAM.
function tarOctal(value,length){return Buffer.from(Math.max(0,Number(value)||0).toString(8).padStart(length-1,'0')+'\0','ascii');}
function tarHeader(name,size,mtime){
 const header=Buffer.alloc(512);let fileName=String(name||'').replace(/^\/+/, '');let prefix='';
 if(Buffer.byteLength(fileName)>100){const split=fileName.lastIndexOf('/');if(split>0&&Buffer.byteLength(fileName.slice(split+1))<=100&&Buffer.byteLength(fileName.slice(0,split))<=155){prefix=fileName.slice(0,split);fileName=fileName.slice(split+1);}}
 if(Buffer.byteLength(fileName)>100||Buffer.byteLength(prefix)>155)throw new Error('Backup path is too long');
 header.write(fileName,0,100,'utf8');tarOctal(0o600,8).copy(header,100);tarOctal(0,8).copy(header,108);tarOctal(0,8).copy(header,116);tarOctal(size,12).copy(header,124);tarOctal(mtime,12).copy(header,136);header.fill(32,148,156);header[156]=48;header.write('ustar\0',257,6,'ascii');header.write('00',263,2,'ascii');header.write('rimaz',265,32,'ascii');header.write('rimaz',297,32,'ascii');if(prefix)header.write(prefix,345,155,'utf8');let sum=0;for(const byte of header)sum+=byte;header.write(sum.toString(8).padStart(6,'0')+'\0 ',148,8,'ascii');return header;
}
function createDatabaseBackupTempFile(snapshot,purpose){
 const tempFile=DB_FILE+'.'+process.pid+'.'+String(purpose||'backup')+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
 let fd=null;
 try{
  fd=fs.openSync(tempFile,'wx',0o600);
  writeJsonSync(fd,snapshot,{space:2});
  fs.fsyncSync(fd);
  fs.closeSync(fd);fd=null;
  return tempFile;
 }catch(error){
  if(fd!==null){try{fs.closeSync(fd);}catch(_){}}
  try{fs.unlinkSync(tempFile);}catch(_){}
  throw error;
 }
}
async function* fullBackupTarEntries(){
 let databaseBackupFile='';
 let mediaSnapshot=null;
 try{
  const snapshot={format:'rimaz-full-backup',version:1,createdAt:new Date().toISOString(),appVersion:require('./package.json').version||'unknown',database:{...db,sessions:{},privateMessages:[]}};
  // Capture the database and referenced public uploads before yielding to the response stream.
  // Hard links preserve each file if normal retention/deletion removes its original path later.
  databaseBackupFile=createDatabaseBackupTempFile(snapshot,'full-backup');
  mediaSnapshot=createBackupMediaSnapshot({database:snapshot.database,uploadDirectory:UP_DIR,dataDirectory:DATA_DIR});
  const databaseStat=fs.statSync(databaseBackupFile);
  yield {name:'database/rimaz-database.json',disk:databaseBackupFile,size:databaseStat.size,mtime:databaseStat.mtimeMs};
  for(const entry of mediaSnapshot.entries)yield entry;
 }finally{
  if(mediaSnapshot){try{mediaSnapshot.cleanup();}catch(error){console.error('Full backup media snapshot cleanup failed:',error.message);}}
  if(databaseBackupFile){try{fs.unlinkSync(databaseBackupFile);}catch(error){if(error.code!=='ENOENT')console.error('Full backup temporary database cleanup failed:',error.message);}}
 }
}
async function prepareFullBackupEntries(){
 const entries=fullBackupTarEntries();
 const firstEntry=await entries.next();
 if(firstEntry.done)throw new Error('Full backup snapshot is empty');
 if(Number(firstEntry.value?.size)>20*1024*1024){
  try{await entries.return();}catch(_){}
  const error=new RangeError('قاعدة البيانات أكبر من حد الاستعادة الآمن البالغ 20MB؛ لم يتم إنشاء أرشيف لا يمكن استعادته من لوحة الموقع');
  error.code='FULL_BACKUP_DATABASE_SIZE_LIMIT';
  throw error;
 }
 return {entries,firstEntry};
}
async function* fullBackupTar(entries=fullBackupTarEntries(),firstEntry=null){
 const emitEntry=async function*(entry){
  yield tarHeader(entry.name,entry.size,Math.floor((entry.mtime||Date.now())/1000));
  if(entry.buffer)yield entry.buffer;else for await(const chunk of fs.createReadStream(entry.disk))yield chunk;
  const padding=(512-(entry.size%512))%512;if(padding)yield Buffer.alloc(padding);
 };
 const first=firstEntry||await entries.next();
 if(!first.done)yield* emitEntry(first.value);
 for await(const entry of entries)yield* emitEntry(entry);
 yield Buffer.alloc(1024);
}
async function sendFullBackupResponse(res){
 let prepared;
 try{prepared=await prepareFullBackupEntries();}
 catch(error){
  console.error('Full backup preparation failed:',error);
  const mediaIntegrityFailure=/Backup media integrity check failed|Referenced public upload/.test(String(error?.message||''));
  const databaseSizeFailure=error?.code==='FULL_BACKUP_DATABASE_SIZE_LIMIT';
  return res.status(mediaIntegrityFailure?409:databaseSizeFailure?413:500).json({error:mediaIntegrityFailure?'تعذر تجهيز النسخة الكاملة: قاعدة البيانات تشير إلى ملف وسائط مفقود أو غير صالح. راجع سجل الخادم.':databaseSizeFailure?error.message:'تعذر تجهيز النسخة الاحتياطية الكاملة. راجع سجل الخادم.'});
 }
 res.set('Cache-Control','no-store, no-cache, must-revalidate');
 res.set('Content-Type','application/gzip');
 res.set('Content-Disposition',`attachment; filename="rimaz-full-backup-${new Date().toISOString().slice(0,10)}.tar.gz"`);
 const source=Readable.from(fullBackupTar(prepared.entries,prepared.firstEntry)),archive=zlib.createGzip({level:6});
 pipeline(source,archive,res,error=>{if(error&&error.code!=='ERR_STREAM_PREMATURE_CLOSE')console.error('Full backup pipeline failed:',error);});
}

// Owner-only site controls, login history and database backup. These endpoints
// intentionally do not expose password hashes or active session tokens to staff.
// Subscription plans and member subscriptions. This is manual administration; no payment gateway is implied.
function subscriptionAudit(actor,action,target,details='',route='/api/admin/subscriptions'){const previous=db.adminAuditLogs;db.adminAuditLogs=[{id:crypto.randomUUID(),at:Date.now(),actor:String(actor?.name||'إدارة').slice(0,32),method:'ADMIN',path:route,status:200,target:String(target||'').slice(0,40),action:String(action||'').slice(0,80),details:String(details||'').slice(0,180)},...(Array.isArray(previous)?previous:[])].slice(0,500);}
registerSubscriptionRoutes(app, {
  requireAdmin, requireAuth, isOwner, hasPermission, db, keyName, cleanName,
  getUser, isOwnerName, profile, withChatPersistenceTransaction, crypto,
  saveAsync, subscriptionAudit, logger: console
});

registerAdCampaignRoutes(app, {
  requireAdmin, requireAuth, isOwner, hasPermission, db, uploadImage,
  validateUploadedContent, removeUploadedFile, removePublicUploadIfUnreferenced,
  crypto, withChatPersistenceTransaction, saveAsync, subscriptionAudit, logger: console
});

registerControlCenterRoutes(app, {
  requireAdmin, requireAuth, isOwner, hasPermission, db, DEFAULT_SITE_MODULES,
  withChatPersistenceTransaction, subscriptionAudit, saveAsync, io, logger: console
});
// Existing site settings, login history and backup endpoints.
registerSiteSettingsRoutes(app, { requireAdmin, isOwner, hasPermission, db, DEFAULT_SITE_MODULES, withChatPersistenceTransaction, crypto, saveAsync, io, uploadImage, validateUploadedContent, removeUploadedFile, removePublicUploadIfUnreferenced, logger: console });
registerClientAccessRoutes(app, { requireAdmin, isOwner, hasPermission, db, withChatPersistenceTransaction, saveAsync, logger: console });
registerLoginHistoryRoutes(app, { requireAdmin, isOwner, hasPermission, db, withChatPersistenceTransaction, saveAsync, logger: console });
registerMemberNicknameRevealRoutes(app, { requireAdmin, hasPermission, isOwner, isOwnerName, denyHigherRankTarget, higherRankTargetError, keyName, db });
app.get('/api/admin/health',requireAdmin,(req,res)=>{if(!isOwner(req.user)&&!hasPermission(req.user,'health_view')&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية فحص النظام'});const walk=(dir)=>{let files=0,bytes=0;try{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory()){const child=walk(full);files+=child.files;bytes+=child.bytes;}else if(entry.isFile()){const st=fs.statSync(full);files++;bytes+=st.size;}}}catch{}return {files,bytes};};let dbBytes=0;try{dbBytes=fs.statSync(DB_FILE).size}catch{}const uploads=walk(UP_DIR),memory=process.memoryUsage(),cgroup=readCgroupMetrics(),messageWindowCounts=chatMessagePolicy.getWindowCounts();const runtimeCounts={activeSockets:io.sockets.sockets.size,sessions:sessions.size,roomSocketGroups:roomSockets.size,roomSocketMemberships:[...roomSockets.values()].reduce((total,members)=>total+members.size,0),socketRequestCache:socketMessageRequestCache.size,pendingMessageWrites:pendingMessageWrites.length,privateMessages:(db.privateMessages||[]).length,activePrivateCalls:activeCallPairs.size,activeVoicePairs:activeVoicePairs.size,privateMediaTickets:privateMediaPlaybackTickets.size,sessionDisconnectTimers:sessionDisconnectTimers.size,privateDisconnectTimers:privateDisconnectTimers.size,restorePreviews:pendingDatabaseRestores.size,wallPosts:(db.wall||[]).length,wallMediaPosts:(db.wall||[]).filter(post=>!!post?.media?.url).length,adCampaigns:(db.adCampaigns||[]).length,subscriptions:(db.subscriptions||[]).length,subscriptionPlans:(db.subscriptionPlans||[]).length,announcements:(db.announcements||[]).length,permanentAnnouncementTimers:permanentAnnouncementTimers.size,announcementExpiryTimers:announcementExpiryTimers.size,botMessageWindows:messageWindowCounts.bot,privateMessageWindows:messageWindowCounts.private,callSignalWindows:callSignalWindows.size,voiceSignalWindows:voiceSignalWindows.size,welcomeSentSessions:welcomeSentSessions.size,adminBackupDownloadTickets:adminBackupDownloadTickets.size};res.set('Cache-Control','no-store');res.json({appVersion:require('./package.json').version||'unknown',node:process.version,uptimeSeconds:Math.floor(process.uptime()),dbBytes,uploads,databaseSaveDiagnostics:{...databaseSaveDiagnostics},chatPathDiagnostics:Object.fromEntries(Object.entries(chatPathDiagnostics).map(([name,value])=>[name,{...value,averageMs:value.count?Number((value.totalMs/value.count).toFixed(2)):0}])),eventLoopDelayMs:{mean:Number.isFinite(eventLoopDelayMonitor.mean)?Number((eventLoopDelayMonitor.mean/1e6).toFixed(2)):0,max:Number((eventLoopDelayMonitor.max/1e6).toFixed(2)),p95:Number((eventLoopDelayMonitor.percentile(95)/1e6).toFixed(2))},heapUsed:memory.heapUsed,heapTotal:memory.heapTotal,external:memory.external,arrayBuffers:memory.arrayBuffers||0,rss:memory.rss,cgroup,memorySampleIntervalSeconds:30,memoryHistory:memorySampler.snapshot(60),runtimeCounts,ipAttribution:{trustedProxyConfigured:!!process.env.TRUSTED_PROXY_CIDRS&&!!trustedProxyHeader,trustedProxyRangesCount:String(process.env.TRUSTED_PROXY_CIDRS||'').split(',').map(x=>x.trim()).filter(Boolean).length,trustedProxyHeader:trustedProxyHeader||null},online:getOnlineUsers(req.user).length,rooms:(db.rooms||[]).length,modules:{...DEFAULT_SITE_MODULES,...(db.siteSettings?.modules||{})}});});
app.get('/api/admin/media-integrity',requireAdmin,(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin')&&!hasPermission(req.user,'health_view'))return res.status(403).json({error:'ما عندك صلاحية فحص سلامة الوسائط'});
 try{
  const report=auditReferencedUploads({database:db,uploadDirectory:UP_DIR,maxResults:100,maxLocationsPerFile:8});
  res.set('Cache-Control','no-store');
  return res.json({ok:report.missingCount===0&&report.invalidCount===0&&report.unreadableCount===0,report});
 }catch(error){
  console.error('Media integrity diagnostic failed:',error);
  return res.status(500).json({error:'تعذر فحص سلامة مراجع الوسائط'});
 }
});
app.get('/api/admin/smiley-integrity',requireAdmin,(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin')&&!hasPermission(req.user,'health_view')&&!hasPermission(req.user,'smileys_manage'))return res.status(403).json({error:'ما عندك صلاحية فحص سلامة السميلات'});
 try{
  const report=inspectSmileyCatalog({
   smileys:db.customSmileys,
   builtinDirectory:BUILTIN_ASSET_DIRS.smileys,
   uploadDirectory:UP_DIR,
   builtinFiles:BUILTIN_SMILEY_FILE_SET,
   aliases:SMILEY_FILE_ALIASES,
   maxResults:100
  });
  res.set('Cache-Control','no-store');
  return res.json({ok:report.counts.missing===0&&report.counts.invalid===0&&report.counts.unsupported===0,report});
 }catch(error){
  console.error('Smiley catalogue diagnostic failed:',error);
  return res.status(500).json({error:'تعذر فحص قائمة السميلات'});
 }
});
const backupSnapshotStore=createBackupSnapshotStore({
 dataDirectory:DATA_DIR,
 crypto,
 writeJson:writeJsonSync,
 validateJsonFile
});
registerBackupSnapshotRoutes(app,{
 requireAdmin,hasPermission,store:backupSnapshotStore,db,crypto,
 withChatPersistenceTransaction,saveAsync,
 appVersion:require('./package.json').version||'unknown',
 logger:console
});
app.get('/api/admin/backup/database',requireAdmin,(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية النسخ الاحتياطي'});
 let backupFile='';
 try{
  const snapshot={format:'rimaz-database-backup',version:1,createdAt:new Date().toISOString(),appVersion:require('./package.json').version||'unknown',database:{...db,sessions:{},privateMessages:[]}};
  backupFile=createDatabaseBackupTempFile(snapshot,'database-backup');
  const stream=fs.createReadStream(backupFile);
  const cleanup=()=>{if(!backupFile)return;const file=backupFile;backupFile='';try{fs.unlinkSync(file);}catch(error){if(error.code!=='ENOENT')console.error('Database backup temporary file cleanup failed:',error.message);}};
  stream.once('close',cleanup);
  stream.once('error',error=>{cleanup();console.error('Database backup stream failed:',error);if(!res.headersSent)res.status(500).json({error:'تعذر إنشاء النسخة الاحتياطية'});else res.destroy(error);});
  res.once('close',()=>{if(!stream.destroyed)stream.destroy();});
  res.set('Cache-Control','no-store, no-cache, must-revalidate');
  res.set('Content-Type','application/json; charset=utf-8');
  res.set('Content-Disposition','attachment; filename="rimaz-database-backup-'+new Date().toISOString().slice(0,10)+'.json"');
  stream.pipe(res);
 }catch(e){
  if(backupFile){try{fs.unlinkSync(backupFile);}catch(_){}}
  console.error('Database backup failed:',e);
  if(!res.headersSent)res.status(500).json({error:'تعذر إنشاء النسخة الاحتياطية'});
  else res.destroy(e);
 }
});
app.post('/api/admin/backup/full-ticket',requireAdmin,(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية النسخة الاحتياطية الكاملة'});
 const now=Date.now();
 for(const [token,ticket] of adminBackupDownloadTickets)if(ticket.expiresAt<=now)adminBackupDownloadTickets.delete(token);
 if(adminBackupDownloadTickets.size>=MAX_ADMIN_BACKUP_DOWNLOAD_TICKETS)return res.status(429).json({error:'هناك تنزيلات نسخ احتياطية قيد البدء؛ حاول بعد قليل'});
 const sid=String(req.get('x-session')||'');
 if(!sid)return res.status(401).json({error:'انتهت الجلسة؛ سجل الدخول مجدداً'});
 const token=crypto.randomBytes(32).toString('hex');
 adminBackupDownloadTickets.set(token,{sid,account:keyName(req.user.name),expiresAt:now+ADMIN_BACKUP_DOWNLOAD_TTL_MS});
 res.set('Referrer-Policy','no-referrer').json({url:'/api/admin/backup/full-download/'+token});
});
app.get('/api/admin/backup/full-download/:token',(req,res)=>{
 const token=String(req.params.token||'');
 if(!/^[a-f0-9]{64}$/.test(token))return res.status(404).json({error:'رابط التنزيل غير صالح أو منتهي'});
 const ticket=adminBackupDownloadTickets.get(token);
 if(!ticket)return res.status(404).json({error:'رابط التنزيل غير صالح أو منتهي'});
 adminBackupDownloadTickets.delete(token);
 if(ticket.expiresAt<=Date.now())return res.status(410).json({error:'انتهت صلاحية رابط التنزيل؛ اطلب رابطاً جديداً'});
 const user=sessionUser(ticket.sid);
 if(!user||keyName(user.name)!==ticket.account||(!isOwner(user)&&!hasPermission(user,'site_admin')))return res.status(403).json({error:'انتهت الجلسة أو لم تعد تملك صلاحية النسخ الاحتياطي'});
 res.set('Referrer-Policy','no-referrer');
 return sendFullBackupResponse(res);
});
app.get('/api/admin/backup/full',requireAdmin,(req,res)=>{if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية النسخة الاحتياطية الكاملة'});return sendFullBackupResponse(res);});
app.post('/api/admin/restore/database/preview',requireAdmin,restoreUploadGate,(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية استعادة النسخة'});
 purgeExpiredDatabaseRestores();
 if(!restorePreviewCapacityAvailable(req.user.name))return res.status(400).json({error:'توجد معاينات استعادة أخرى قيد الانتظار؛ أكمل إحداها أو انتظر انتهاء صلاحيتها'});
 restoreUpload.single('backup')(req,res,error=>{
  if(error)return res.status(400).json({error:error.code==='LIMIT_FILE_SIZE'?'حجم ملف النسخة أكبر من 20MB':(error.message||'تعذر قراءة ملف النسخة')});
  if(!req.file)return res.status(400).json({error:'اختر ملف نسخة JSON أولاً'});
  const uploadedFile=req.file;
  try{
   try{fs.chmodSync(uploadedFile.path,0o600);}catch(_){}
   purgeExpiredDatabaseRestores();
   const summary=inspectDatabaseRestoreFile(uploadedFile.path,{
    template:defaults(),
    maxBytes:20*1024*1024,
    ownerName:req.user.name,
    configuredOwnerName:process.env.OWNER_NAME||'',
    normalizeName:keyName
   });
   for(const [oldToken,oldPreview] of pendingDatabaseRestores)if(oldPreview.owner===keyName(req.user.name))discardDatabaseRestorePreview(oldToken,oldPreview);
   if(pendingDatabaseRestores.size>=MAX_PENDING_DATABASE_RESTORES)throw new Error('توجد معاينات استعادة أخرى قيد الانتظار؛ أكمل إحداها أو انتظر انتهاء صلاحيتها');
   const token=crypto.randomBytes(32).toString('hex');
   pendingDatabaseRestores.set(token,{filePath:uploadedFile.path,summary,owner:keyName(req.user.name),expiresAt:Date.now()+5*60*1000});
   uploadedFile.path='';
   res.set('Cache-Control','no-store');
   res.json({ok:true,token,expiresInSeconds:300,summary,warning:'سيتم استبدال بيانات قاعدة البيانات الحالية. الجلسات النشطة والرسائل الخاصة المؤقتة لن تُستعاد.'});
  }catch(e){removeRestoreStagedFile(uploadedFile.path);res.status(400).json({error:e.message||'ملف النسخة غير صالح'});}
 });
});
app.post('/api/admin/restore/database/confirm',requireAdmin,async(req,res)=>{
 if(!isOwner(req.user)&&!hasPermission(req.user,'site_admin'))return res.status(403).json({error:'ما عندك صلاحية استعادة النسخة'});
 purgeExpiredDatabaseRestores();
 const token=String(req.body?.token||''),confirmation=String(req.body?.confirmation||'');
 const pending=pendingDatabaseRestores.get(token);
 if(!pending||pending.owner!==keyName(req.user.name))return res.status(400).json({error:'انتهت صلاحية المعاينة؛ ارفع الملف مرة ثانية'});
 if(confirmation!=='استعادة ريماز')return res.status(400).json({error:'اكتب عبارة استعادة ريماز للتأكيد'});
 await withChatPersistenceTransaction(async()=>{
  // saveAsync is the persistence queue barrier: it waits behind earlier durable
  // writes and commits the current state before the rollback copy is made.
 let previous=db;
 let previousPrivateMessages=null;
 let databaseReleased=false;
 let databasePersisted=false;
 let recoveryFile='';
 let recoveryReady=false;
 let hadDatabaseFile=false;
 try{
  // A full archive restore may invalidate this preview while it waits for the
  // persistence queue. Recheck the token inside the serialized transaction.
  if(pendingDatabaseRestores.get(token)!==pending||pending.expiresAt<=Date.now())throw new Error('انتهت صلاحية المعاينة؛ ارفع الملف مرة ثانية');
  if(await saveAsyncRaw()===false)throw new Error('Current database snapshot was superseded before restore');
  hadDatabaseFile=fs.existsSync(DB_FILE);
  if(hadDatabaseFile){
   recoveryFile=DB_FILE+'.pre-restore-'+Date.now()+'.json';
   // Copy disk-to-disk so the live database is never duplicated into a full RAM Buffer.
   try{
    fs.copyFileSync(DB_FILE,recoveryFile,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(recoveryFile,0o600);
    const recoveryFd=fs.openSync(recoveryFile,'r+');
    try{fs.fsyncSync(recoveryFd);}finally{fs.closeSync(recoveryFd);}
   }catch(recoveryError){try{fs.unlinkSync(recoveryFile);}catch(_){}throw recoveryError;}
   try{const recoveryDirFd=fs.openSync(DATA_DIR,'r');try{fs.fsyncSync(recoveryDirFd);}finally{fs.closeSync(recoveryDirFd);}}catch(syncError){console.error('Recovery database directory sync unavailable:',syncError.message);}
   recoveryReady=true;
   // Keep only intentionally transient private messages in RAM; the full prior
   // database is now recoverable from disk and can be released before parsing.
   previousPrivateMessages=previous.privateMessages;
   previous=null;
   db=null;
   databaseReleased=true;
  }
  const checked=validateDatabaseRestoreData(readJsonFile(pending.filePath,{maxBytes:20*1024*1024}));
  const protectedOwnerName=process.env.OWNER_NAME||'owner';if(!restoreContainsOwner(checked.clean,protectedOwnerName))throw new Error('النسخة لا تحتوي حساب صاحب الموقع؛ رُفضت لحماية إمكانية الدخول للإدارة');
  db=checked.clean;
  db.sessions={};db.privateMessages=[];
  db.adminAuditLogs=Array.isArray(db.adminAuditLogs)?db.adminAuditLogs:[];
  db.adminAuditLogs.unshift({id:crypto.randomUUID(),at:Date.now(),actor:String(req.user.name||'المالك').slice(0,32),method:'POST',path:'/api/admin/restore/database/confirm',status:200});
  db.adminAuditLogs=db.adminAuditLogs.slice(0,500);
  if(await saveAsyncRaw()===false)throw new Error('Restored database snapshot was superseded before commit');
  databasePersisted=true;
  discardDatabaseRestorePreview(token,pending);
  invalidatePendingFullRestorePreviews();
  // A restored database has a different announcement schedule; discard every old timer and rebuild from committed data.
  scheduleAllAnnouncements();
  // Invalidate every pre-restore in-memory identity before disconnect callbacks run.
  // Otherwise the old sessions Map can continue authenticating stale session IDs during
  // the normal disconnect grace period, even though the restored database has no sessions.
  for(const timer of sessionDisconnectTimers.values())clearTimeout(timer);
  sessionDisconnectTimers.clear();
  for(const timer of privateDisconnectTimers.values())clearTimeout(timer);
  privateDisconnectTimers.clear();
  sessions.clear();
  socketUsers.clear();
  roomSockets.clear();
  for(const pair of activeCallPairs.keys())clearActiveCallPair(pair);
  activeVoicePairs.clear();
  chatMessagePolicy.clearWindows();callSignalWindows.clear();voiceSignalWindows.clear();welcomeSentSessions.clear();
  voiceSpeakers.clear();
  privateMediaPlaybackTickets.clear();
  try{io.disconnectSockets(true);}catch(e){console.warn('Could not disconnect restored sessions:',e.message);}
  res.json({ok:true,message:'تمت استعادة قاعدة البيانات. تم إنهاء الجلسات النشطة.',recoveryFile:path.basename(recoveryFile||DB_FILE)});
 }catch(e){
  if(recoveryFile&&!recoveryReady){try{fs.unlinkSync(recoveryFile);}catch(_){}}
  try{
   if(databaseReleased){
    if(databasePersisted)restoreDatabaseFileFromRecovery(recoveryFile);
    db=readJsonFile(recoveryFile);
    db.privateMessages=previousPrivateMessages||[];
   }else{
    db=previous;
    if(!hadDatabaseFile&&databasePersisted){try{fs.unlinkSync(DB_FILE);}catch(unlinkError){if(unlinkError.code!=='ENOENT')throw unlinkError;}}
   }
  }catch(rollbackError){
   console.error('FATAL: database restore rollback could not reload the preserved snapshot:',rollbackError);
   process.exit(1);
  }
  res.status(500).json({error:'فشلت الاستعادة وتمت محاولة الرجوع للبيانات السابقة. احتفظ بنسخة الاسترداد قبل أي محاولة أخرى.'});
 }
 });
});
const fullBackupRestoreRoutes=registerFullBackupRestoreRoutes(app,{
 requireAdmin,isOwner,hasPermission,upload:fullRestoreUpload,uploadGate:restoreUploadGate,
 stagingDirectory:RESTORE_TMP_DIR,dataDirectory:DATA_DIR,databasePath:DB_FILE,uploadsPath:UP_DIR,
 defaults,readJsonFile,writeJsonSync,validateDatabaseRestoreData,restoreContainsOwner,
 normalizeName:keyName,configuredOwnerName:process.env.OWNER_NAME||'',
 getDatabase:()=>db,setDatabase:value=>{db=value;},
 withChatPersistenceTransaction,
 afterRestore:async()=>{
  for(const [token,item] of pendingDatabaseRestores)discardDatabaseRestorePreview(token,item);
  scheduleAllAnnouncements();
  for(const timer of sessionDisconnectTimers.values())clearTimeout(timer);
  sessionDisconnectTimers.clear();
  for(const timer of privateDisconnectTimers.values())clearTimeout(timer);
  privateDisconnectTimers.clear();
  sessions.clear();socketUsers.clear();roomSockets.clear();
  for(const pair of activeCallPairs.keys())clearActiveCallPair(pair);
  activeVoicePairs.clear();
  chatMessagePolicy.clearWindows();callSignalWindows.clear();voiceSignalWindows.clear();welcomeSentSessions.clear();
  voiceSpeakers.clear();privateMediaPlaybackTickets.clear();
  try{io.disconnectSockets(true);}catch(error){console.warn('Could not disconnect restored sessions:',error.message);}
 }
});
invalidatePendingFullRestorePreviews=fullBackupRestoreRoutes.discardAll;
app.get('/api/admin/data',requireAdmin,(req,res)=>{
 const allowed=Object.keys(PERMISSION_CATALOG).some(p=>hasPermission(req.user,p));
 if(!allowed)return res.status(403).json({error:'ما عندك صلاحية لهذا القسم'});
 const presence=buildPresenceContext();
 const visibleOnline=new Map(getOnlineUsers(req.user,presence).map(x=>[keyName(x.name),x]));
 const registeredAccountKeys=new Set(Object.keys(db.users||{}).map(keyName));
 const seenAdminAccountKeys=new Set();
 const payload={memberActivity:hasPermission(req.user,'member_ip')?projectLatestMemberActivity(db.loginHistory,{keyName,normalizeIp,anonymizeIpAddress,includeHidden:isOwner(req.user)}):[],users:Object.entries(db.users).filter(([name])=>{const k=keyName(name);if(seenAdminAccountKeys.has(k))return false;seenAdminAccountKeys.add(k);return true;}).filter(([name])=>!hasInvisibleActiveSession(name,req.user,presence)).sort(([a],[b])=>Number(isOwnerName(b))-Number(isOwnerName(a))).map(([name,u])=>({name,type:'member',likes:Number(u.likes)||0,points:Number(u.points)||0,level:level(Number(u.likes)||0),role:isOwnerName(name)?'owner':'member',locked:u.adminLocked===true,vip:vipActive(name),online:visibleOnline.has(keyName(name)),room:visibleOnline.get(keyName(name))?.room||'',profile:profile(name)})),guests:Object.entries(db.guests).filter(([name])=>{const k=keyName(name);if(registeredAccountKeys.has(k)||seenAdminAccountKeys.has(k))return false;seenAdminAccountKeys.add(k);return true;}).sort(([a],[b])=>Number(isOwnerName(b))-Number(isOwnerName(a))).map(([name,g])=>({name,type:'guest',likes:Number(g.likes)||0,points:Number(g.points)||0,level:level(Number(g.likes)||0),role:isOwnerName(name)?'owner':'member',online:visibleOnline.has(keyName(name)),room:visibleOnline.get(keyName(name))?.room||'',profile:profile(name)})).filter(x=>x.online),rooms:db.rooms.map(r=>{const {passwordHash,pinnedBy,...safe}=r;return {...safe,locked:!!passwordHash,online:onlineInRoom(r.id,req.user,presence)};}),announcements:(db.announcements||[]).slice(0,100),messages:db.messages.slice(-100).reverse(),virtualAccounts:normalizeVirtualAccounts(db.virtualAccounts,db.rooms),bans:Object.entries(db.roomBans||{}).flatMap(([room,items])=>(items||[]).map(x=>({room,name:typeof x==='string'?x:x.name,until:typeof x==='string'?null:x.until}))),mutes:Object.entries(db.roomMutes||{}).flatMap(([room,items])=>(items||[]).map(name=>({room,name}))),globalBans:Object.values(db.globalBans||{}).filter(x=>Number(x.until)>Date.now()),globalIpBans:Object.values(db.globalIpBans||{}).filter(x=>Number(x.until)>Date.now()),rankAudit:(db.rankAudit||[]).slice(0,200),adminAuditLogs:projectAuditLogsForViewer((db.adminAuditLogs||[]).slice(0,200),hasPermission(req.user,'audit_details_view')),chatFilter:db.chatFilter||{enabled:false,words:[]},stats:{registeredUsers:Object.keys(db.users||{}).length,knownGuests:Object.keys(db.guests||{}).length,onlineUsers:getOnlineUsers(req.user,presence).length,rooms:(db.rooms||[]).length,publicMessages:(db.messages||[]).length,privateMessages:(db.privateMessages||[]).length,wallPosts:(db.wall||[]).length,adminOperations:(db.adminAuditLogs||[]).length,rankChanges:(db.rankAudit||[]).length},rankDefinitions:(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).slice().sort((a,b)=>Number(b.level)-Number(a.level)),myPermissions:Object.keys(PERMISSION_CATALOG).filter(permission=>hasPermission(req.user,permission)),wallEnabled:db.wallEnabled!==false,wallCount:(db.wall||[]).length,giftCatalog:Array.isArray(db.giftCatalog)?db.giftCatalog:[],vipGiftCatalog:Array.isArray(db.vipGiftCatalog)?db.vipGiftCatalog:[],chatShortcuts:db.chatShortcuts||[],customSmileys:(db.customSmileys||[]).map((item,index)=>({...item,sortOrder:Number.isSafeInteger(Number(item.sortOrder))&&Number(item.sortOrder)>0?Number(item.sortOrder):index+1})).sort((a,b)=>a.sortOrder-b.sortOrder) };
 payload.subscriptionPlans=(isOwner(req.user)||hasPermission(req.user,'subscriptions_manage'))?(db.subscriptionPlans||[]):[];payload.subscriptions=(isOwner(req.user)||hasPermission(req.user,'subscriptions_manage'))?(db.subscriptions||[]):[];payload.adCampaigns=(isOwner(req.user)||hasPermission(req.user,'ads_manage'))?(db.adCampaigns||[]):[];
 // Always shape the response by the caller's exact permissions. panel_access
 // opens the panel only; it never grants access to every dataset or button.
 const can=p=>hasPermission(req.user,p);
 const needsTargets=['kick_room','ban_room','mute_room','global_kick','global_ban','grant_likes','reset_likes','vip','gifts','rank_assign','permission_manage','profile_edit','avatar_delete','personal_banner','member_ip','member_nicknames_view','member_points_manage','member_account_lock','member_password_reset','member_reconnect','member_status_manage','member_decoration_manage','member_notifications_manage','private_chat_manage','room_move','wall_delete_user'].some(can);
 if(!can('virtual_accounts_manage'))payload.virtualAccounts=[];
 if(!can('users_view')){
   if(!needsTargets){payload.users=[];payload.guests=[];}
   else {const safe=u=>({name:u.name,type:u.type,role:u.role,online:u.online,room:u.room,profile:{status:u.profile?.status,displayName:u.profile?.displayName,rank:u.profile?.rank}});payload.users=payload.users.map(safe);payload.guests=payload.guests.map(safe);}
 }
 if(!['room_create','room_edit','room_delete','room_lock','room_image_manage','room_pin','kick_room','ban_room','mute_room','global_kick','global_ban','room_move'].some(can))payload.rooms=[];
 if(!can('announcement_post')&&!can('announcement_delete'))payload.announcements=[];
 if(!can('messages_delete'))payload.messages=[];
 if(!can('ban_room')&&!can('kick_room'))payload.bans=[];
 if(!can('mute_room'))payload.mutes=[];
 if(!can('global_ban')&&!can('global_kick')){payload.globalBans=[];payload.globalIpBans=[];}
 if(!can('rank_assign'))payload.rankAudit=[];
 if(!can('audit_view'))payload.adminAuditLogs=[];
 if(!can('chat_filter_manage'))payload.chatFilter={enabled:false,words:[],blockedWords:[],allowedWords:[],monitoredWords:[],monitorLog:[]};
 if(!can('stats_view'))payload.stats={};
 if(!can('rank_assign'))payload.rankDefinitions=[];
 if(!can('gifts')&&!can('gift_catalog_manage')){payload.giftCatalog=[];payload.vipGiftCatalog=[];}
 if(!can('shortcuts_manage'))payload.chatShortcuts=[];
 if(!can('smileys_manage'))payload.customSmileys=[];
 if(!['wall_stop','wall_restart','wall_clear','wall_delete_user'].some(can)){payload.wallEnabled=null;payload.wallCount=0;}
 res.json(payload);
});
registerRoomAdministrationRoutes(app, {
  requireAuth, requireAdmin, db, cleanName, keyName, withChatPersistenceTransaction,
  saveAsync, crypto, bcrypt, uploadImage, validateUploadedContent, removeUploadedFile,
  removePublicUploadIfUnreferenced, isOwner, hasPermission, emitState, clearDeletedRoomRuntime,
  canPinFixedRoom, logger: console
});


registerRoomModerationRoutes(app, {
  requireAdmin, hasPermission, db, keyName, denyHigherRankTarget, withChatPersistenceTransaction, saveAsync,
  isOwnerName, isOwner, getUser, getGuest, notifyOwnerProtectedAttempt, socketUsers,
  socketBySession, removeSessionFromRoomRuntime, consumeDailyRankQuota, emitState, logger: console
});

registerAdminMemberProfileRoutes(app, {
  requireAdmin, accountKey, keyName, getUser, getGuest, isOwnerName, isOwner,
  denyHigherRankTarget, notifyOwnerProtectedAttempt, cleanName, profile,
  withChatPersistenceTransaction, saveAsync, io, hasPermission, level, emitState,
  removePublicUploadIfUnreferenced, defaultStatus, roleOf, env: process.env, db,
  sessions, socketUsers, socketBySession, bcrypt,
  logger: console
});

registerSelfProfileRoutes(app, {
  requireAuth, cleanName, keyName, db, withChatPersistenceTransaction, saveAsync,
  profile, defaultStatus, isOwner, getUser, getGuest, getAvatarLikesRequired: () => getLikeThreshold('avatar'), canChangeAvatar, canEditProfile, canChangeNickname: user => isOwner(user) || hasPermission(user, 'nickname_change'), uploadImage, validateUploadedContent,
  removeUploadedFile, removePublicUploadIfUnreferenced, io, emitState, logger: console
});
registerPersonalBannerRoutes(app, {
  requireAuth, hasPermission, uploadImage, validateUploadedContent, db, profile,
  withChatPersistenceTransaction, saveAsync, removeUploadedFile, removePublicUploadIfUnreferenced,
  io, emitState, cleanName, logger: console
});

registerMediaUploadRoute(app, {
  requireAuth, upload, validateUploadedContent, cleanName, siteModuleEnabled,
  globalBanned, requestClientIp, canMedia, canUsePrivateChat, privateMediaLikesRequired: () => getLikeThreshold('privateMedia'),
  canUploadWallMedia, wallMediaLikesRequired: () => getLikeThreshold('wallMedia'),
  db, getUser, getGuest, profile, canMessageClosedPrivate, displayName, keyName,
  hasConnectedSessionForUser, fs, path, privateMediaDirectory: PRIVATE_MEDIA_DIR,
  uploadDirectory: UP_DIR, syncFileAndDirectory, syncDirectory,
  removeUploadedFile, removePrivateMediaIfUnreferenced, crypto, roleOf, vipActive,
  userLikes, withChatPersistenceTransaction, saveAsync, emitToUser,
  appendWallPost, io, logger: console
});

const chatMessagePolicy=createChatMessagePolicy({getChatFilter:()=>db.chatFilter,getAntiSpamConfig:()=>normalizedBotSettings(db.botSettings).antiSpam});

function normalizeChatFilterText(value){return chatMessagePolicy.normalizeChatFilterText(value);}
function blockedChatTerm(text){return chatMessagePolicy.blockedChatTerm(text);}
async function recordMonitoredChatTerms(user, room, text, channel='public'){
 const terms=chatMessagePolicy.monitoredChatTerms(text);
 if(!terms.length)return;
 const event={id:crypto.randomUUID(),at:Date.now(),actor:String(user?.name||'حساب افتراضي').slice(0,32),channel:String(channel||'public').slice(0,16),room:channel==='public'||channel==='virtual'?String(room||'').slice(0,80):'',terms};
 try{
  await withChatPersistenceTransaction(async()=>{
   const previous=db.chatFilter;
   const current=previous&&typeof previous==='object'?previous:{enabled:false,words:[],blockedWords:[],allowedWords:[],monitoredWords:[],monitorLog:[]};
   db.chatFilter={...current,monitorLog:[...(Array.isArray(current.monitorLog)?current.monitorLog:[]),event].slice(-200)};
   try{await saveAsync();return {ok:true};}
   catch(error){if(previous===undefined)delete db.chatFilter;else db.chatFilter=previous;console.warn('Chat filter monitoring log save failed:',error.message);return {ok:false};}
  });
 }catch(error){console.warn('Chat filter monitoring transaction failed:',error.message);}
}
function roomMessageRateLimitError(sid,text,now=Date.now()){return chatMessagePolicy.roomMessageRateLimitError(sid,text,now);}
function allowPrivateMessage(sid,text,now=Date.now()){return chatMessagePolicy.allowPrivateMessage(sid,text,now);}

async function emitRoomBotMessage(room,text){const message={id:crypto.randomUUID(),room,from:'رماز بوت',displayName:'🤖 رماز بوت',type:'text',text:String(text||'').slice(0,1000),at:Date.now(),role:'bot',bot:true};try{await addMessage(message);io.to(room).emit('message',message);}catch(error){console.warn('Chat bot response failed:',error.message);}}
const processBuiltInBotCommand = createBuiltInBotCommandHandler({
  getSettings: () => normalizedBotSettings(db.botSettings),
  emitRoomBotMessage,
  emitRoomEvent: (room, event, payload) => io.to(room).emit(event, payload),
  canNotice,
  displayName,
  userLikes,
  rankDefinition,
  profile,
  level,
  getOnlineUsers,
  getDatabaseStats: () => ({ registered: Object.keys(db.users || {}).length, guests: Object.keys(db.guests || {}).length }),
  getRoomName: room => db.rooms.find(item => item.id === room)?.name || ''
});


const SOCKET_MESSAGE_REQUEST_LIMIT=2048;
const SOCKET_MESSAGE_REQUEST_TTL_MS=5*60*1000;
const socketMessageRequests=createSocketMessageRequestCache({
  sessions,
  hashPayload:value=>crypto.createHash('sha256').update(String(value)).digest('hex'),
  recordLatency:recordChatPathLatency,
  logger:console,
  maxEntries:SOCKET_MESSAGE_REQUEST_LIMIT,
  ttlMs:SOCKET_MESSAGE_REQUEST_TTL_MS
});
const socketMessageRequestCache=socketMessageRequests.cache;

const sessionTransientState=createSessionTransientState({
  sessions,socketUsers,sessionDisconnectTimers,callSignalWindows,voiceSignalWindows,welcomeSentSessions,
  chatMessagePolicy,socketMessageRequests
});
function clearCompletedSocketMessageRequests(sid){return sessionTransientState.clearCompletedSocketMessageRequests(sid);}
function clearSessionTransientState(sid){return sessionTransientState.clearSession(sid);}
function pruneOrphanedSessionState(){return sessionTransientState.pruneOrphanedSessions();}
const sessionTransientCleanupTimer=setInterval(pruneOrphanedSessionState,5*60*1000);
sessionTransientCleanupTimer.unref?.();
function sendSocketMessageResponse(socket,acknowledge,result){
  if(typeof acknowledge==='function'){acknowledge(result);return;}
  if(!result?.ok)socket.emit('error-msg',{error:result?.error||'تعذر إرسال الرسالة، حاول مرة أخرى'});
}
function executeSocketMessageRequest(sid,requestId,scope,task,payloadFingerprint=''){
  return socketMessageRequests.execute(sid,requestId,scope,task,payloadFingerprint);
}

io.on('connection',socket=>{
  registerRoomMembershipHandlers(socket, {
    isCurrentSessionSocket,
    sessionUser,
    getRoom: room => db.rooms.find(item => item.id === room),
    hasPermission,
    siteModuleEnabled,
    comparePassword: (password, hash) => bcrypt.compareSync(password, hash),
    globalBanned,
    socketClientIp,
    roomBanned,
    socketUsers,
    keyName,
    socketBySession,
    removeSessionFromRoomRuntime,
    displayName,
    profile,
    createId: () => crypto.randomUUID(),
    addMessage,
    emitPresenceToRoom,
    emitVoiceState,
    cancelSessionDisconnectCleanup,
    cancelPrivateConversationCleanup,
    clearActiveCallPairsForSession,
    roomSockets,
    welcomeSentSessions,
    getWelcomeMessages: () => db.welcomeMessages || [],
    getBotWelcomeSettings: () => normalizedBotSettings(db.botSettings).welcome,
    getUserLikes: userLikes,
    emitState,
    roomHistoryWithAnnouncements,
    getVoiceSpeakers: room => voiceSpeakers.get(room) || new Map(),
    emitToRoom: (room, event, payload) => io.to(room).emit(event, payload)
  });
  registerRoomMicrophoneControls(socket, {
    isCurrentSessionSocket,
    siteModuleEnabled,
    canRaiseRoomMic,
    getRoom: room => db.rooms.find(item => item.id === room),
    roomMicLikesRequired: () => getLikeThreshold('roomMic'),
    socketUsers,
    voiceSpeakers,
    roomSockets,
    displayName,
    profile,
    emitVoiceState
  });
  registerVoicePeerSignaling(socket,{
    isCurrentSessionSocket,siteModuleEnabled,allowVoiceSignal,
    validSessionDescription,validIceCandidate,voiceSpeakers,roomSockets,
    socketUsers,pruneActiveVoicePairs,voiceRoomPairKey,activeVoicePairs,
    maxActivePairs:MAX_ACTIVE_VOICE_PAIRS,pairTtlMs:VOICE_PAIR_TTL_MS,socketBySession
  });
  registerPublicMessageSocketHandler(socket, {
    isCurrentSessionSocket,
    executeSocketMessageRequest,
    sendSocketMessageResponse,
    globalBanned,
    socketClientIp,
    roomMuted,
    roomBanned,
    blockedChatTerm,
    recordMonitoredChatTerms,
    roomMessageRateLimitError,
    canSendRoomMessage,
    processBuiltInBotCommand,
    db,
    addMessage,
    io,
    displayName,
    userLikes,
    roleOf,
    vipActive,
    profile,
    createId: () => crypto.randomUUID(),
    now: () => Date.now(),
    logger: console
  });
  registerPrivateTyping(socket, {
    isCurrentSessionSocket,
    siteModuleEnabled,
    canUsePrivateChat,
    accountKey,
    keyName,
    globalBanned,
    socketClientIp,
    getUser,
    getGuest,
    hasConnectedSessionForUser,
    profile,
    canMessageClosedPrivate,
    getIgnoredUsers: name => db.ignored?.[keyName(name)] || [],
    emitToUser
  });
  registerPrivateMessageHandler(socket, {
    isCurrentSessionSocket,
    siteModuleEnabled,
    globalBanned,
    socketClientIp,
    keyName,
    accountKey,
    getUser,
    getGuest,
    profile,
    canMessageClosedPrivate,
    displayName,
    blockedChatTerm,
    recordMonitoredChatTerms,
    hasConnectedSessionForUser,
    roleOf,
    vipActive,
    userLikes,
    canUsePrivateChat,
    allowPrivateMessage,
    emitToUser,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    removePrivateMediaIfUnreferenced,
    executeSocketMessageRequest,
    sendSocketMessageResponse,
    createId: () => crypto.randomUUID(),
    now: () => Date.now(),
    clearTimeoutImpl: clearTimeout
  });
  registerPrivateCallSignaling(socket, {
    isCurrentSessionSocket,
    siteModuleEnabled,
    canMedia,
    allowCallSignal,
    validSessionDescription,
    validIceCandidate,
    keyName,
    socketUsers,
    activeCallPairs,
    callPairKey,
    clearActiveCallPair,
    socketBySession,
    voiceSpeakers,
    displayName,
    profile,
    roleOf,
    vipActive,
    userLikes,
    privateMediaLikesRequired: () => getLikeThreshold('privateMedia')
  });
  registerSessionDisconnectHandler(socket, {
    socketUsers, activeVoicePairs, callSignalWindows, voiceSignalWindows, roomSockets,
    emitToUser, clearActiveCallPairsForSession, removeSessionFromRoomRuntime, keyName,
    addMessage, emitPresenceToRoom, createId: () => crypto.randomUUID(),
    now: () => Date.now(), displayName, profile,
    schedulePrivateConversationCleanup, scheduleSessionDisconnectCleanup, emitState
  });
});

app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(err?.type==='entity.too.large')return res.status(413).json({error:'حجم بيانات الطلب أكبر من الحد المسموح'});
  if(err instanceof multer.MulterError){
    const tooLarge=err.code==='LIMIT_FILE_SIZE';
    return res.status(tooLarge?413:400).json({error:tooLarge?'حجم الملف أكبر من الحد المسموح':'تعذر استقبال الملف؛ تحقق من الملف وحاول مجدداً'});
  }
  if(err && /نوع الملف غير مسموح|اختر صورة بصيغة مدعومة/.test(String(err.message||'')))return res.status(415).json({error:err.message});
  console.error(`Unhandled request error on ${req.method} ${req.path}:`, err && err.stack ? err.stack : err);
  return res.status(500).json({error:'حدث خطأ غير متوقع في الخادم'});
});
// Unknown API routes must stay JSON 404s; never fall through to the SEO HTML page.
app.use('/api',(req,res)=>res.status(404).json({error:'المسار غير موجود'}));
app.get(/.*/,(req,res)=>sendSeoIndex(req,res));
const processBootId=crypto.randomUUID();
function processLifecycleMemorySummary(){
  const memory=process.memoryUsage();
  return `boot=${processBootId} pid=${process.pid} uptime=${Math.floor(process.uptime())}s rss=${memory.rss} heapUsed=${memory.heapUsed} external=${memory.external} arrayBuffers=${memory.arrayBuffers||0}`;
}
// Observe fatal exceptions without changing Node's default termination behavior.
process.on('uncaughtExceptionMonitor',(error,origin)=>{
  console.error(`FATAL: uncaught exception from ${origin}; process will terminate:`,error?.stack||error);
  console.error('Rimaz fatal-process diagnostics: '+processLifecycleMemorySummary());
});
process.once('exit',code=>{
  console.log(`Rimaz process exiting: code=${code}; ${processLifecycleMemorySummary()}`);
});
publicRetentionStartup.then(()=>server.listen(PORT,'0.0.0.0',()=>{
  try { memorySampler.capture(); }
  catch (error) { console.warn('Initial memory diagnostic sample failed:', error.message); }
  memorySamplerTimer=setInterval(()=>{
    try { memorySampler.capture(); }
    catch (error) { console.warn('Memory diagnostic sample failed:', error.message); }
  },MEMORY_SAMPLE_INTERVAL_MS);
  memorySamplerTimer.unref?.();
  console.log(`Rimaz server listening on ${PORT}; ${processLifecycleMemorySummary()}`);
})).catch(error=>{console.error('FATAL: startup public-retention commit failed; server was not started:',error.message);process.exitCode=1;});
async function persistPendingMessagesDuringShutdownTransaction(maxAttempts=8,retryDelayMs=250){
  if(messageSaveTimer){clearTimeout(messageSaveTimer);messageSaveTimer=null;}
  for(let attempt=1;pendingMessageWrites.length&&attempt<=maxAttempts;attempt++){
    const batch=pendingMessageWrites.slice();
    const previousMessages=db.messages;
    const nextMessages=[...previousMessages,...batch.map(entry=>entry.message)];
    const evictedMessages=nextMessages.slice(0,Math.max(0,nextMessages.length-1000));
    db.messages=nextMessages.slice(-1000);
    try{
      await saveAsync();
      pendingMessageWrites.splice(0,batch.length);
      messageSaveAttempts=0;
      // Retire evicted media only after the retained message snapshot is durable.
      for(const evicted of evictedMessages)if(evicted?.media?.url)removePublicUploadIfUnreferenced(evicted.media.url);
      for(const entry of batch)entry.resolve();
    }catch(error){
      db.messages=previousMessages;
      console.error(`Shutdown message flush failed (attempt ${attempt}/${maxAttempts}):`,error.message);
      if(attempt<maxAttempts)await new Promise(resolve=>setTimeout(resolve,retryDelayMs));
    }
  }
  return pendingMessageWrites.length===0;
}
function persistPendingMessagesDuringShutdown(maxAttempts=8,retryDelayMs=250){return withChatPersistenceTransaction(()=>persistPendingMessagesDuringShutdownTransaction(maxAttempts,retryDelayMs));}

function gracefulShutdown(signal){
  if(shutdownStarted)return;
  if(typeof eventLoopDelayMonitor!=='undefined')eventLoopDelayMonitor.disable();
  clearInterval(memorySamplerTimer);memorySamplerTimer=null;
  console.warn(`Rimaz graceful shutdown requested: signal=${signal}; ${processLifecycleMemorySummary()}`);
  shutdownStarted=true;
  if(messageSaveTimer){clearTimeout(messageSaveTimer);messageSaveTimer=null;}
  if(deferredMaintenanceSaveTimer){clearTimeout(deferredMaintenanceSaveTimer);deferredMaintenanceSaveTimer=null;}
  const forceExit=setTimeout(()=>process.exit(1),10000);
  let transportsClosed=false,messagesSaved=null,finished=false,finalSaveStarted=false;
  const finishShutdown=()=>{
    if(finished||finalSaveStarted||!transportsClosed||messagesSaved===null)return;
    finalSaveStarted=true;
    // The final durable snapshot is serialized behind all accepted chat mutations.
    // Keep shutdown non-blocking: never fall back to synchronous filesystem writes.
    (async()=>{
      let finalSaveSucceeded=messagesSaved;
      try{await withChatPersistenceTransaction(()=>saveAsync());}
      catch(error){finalSaveSucceeded=false;console.error(`Final asynchronous database save failed during ${signal}:`,error.message);}
      if(pendingMessageWrites.length)console.error(`Shutdown aborted with ${pendingMessageWrites.length} uncommitted chat message(s); process will exit nonzero.`);
      finished=true;
      clearTimeout(forceExit);
      process.exit(finalSaveSucceeded&&pendingMessageWrites.length===0?0:1);
    })();
  };
  const rejectUncommittedMessages=()=>{
    const error=new Error('Server shutdown: chat message could not be committed to storage');
    for(const entry of pendingMessageWrites){try{entry.reject(error);}catch(rejectError){console.error('Could not reject a pending chat request during shutdown:',rejectError.message);}}
  };
  // Initiate transport closure, but drain the message queue immediately rather
  // than waiting for the HTTP close callback: active HTTP message handlers may
  // themselves be waiting for these queued writes to finish.
  try{
    io.close(()=>{
      transportsClosed=true;
      finishShutdown();
    });
  }catch(error){
    console.error(`Transport shutdown failed during ${signal}:`,error.message);
    transportsClosed=true;
  }
  persistPendingMessagesDuringShutdown(8,250).then(saved=>{
    messagesSaved=saved;
    if(!saved)rejectUncommittedMessages();
    finishShutdown();
  }).catch(error=>{
    messagesSaved=false;
    console.error(`Unexpected shutdown persistence failure during ${signal}:`,error.message);
    rejectUncommittedMessages();
    finishShutdown();
  });
}
process.once('SIGTERM',()=>gracefulShutdown('SIGTERM'));
process.once('SIGINT',()=>gracefulShutdown('SIGINT'));
