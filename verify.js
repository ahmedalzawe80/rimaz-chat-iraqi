'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { writeJsonSync, writeJsonAsync } = require('./lib/json-writer');
const { readJsonFile, validateJsonFile, validateJsonFileAsync } = require('./lib/json-reader');
const { inspectDatabaseRestoreFile } = require('./lib/restore-inspector');
const { createBackupMediaSnapshot, collectReferencedUploadReferences, auditReferencedUploads } = require('./lib/backup-media-snapshot');
const { createMemorySampler } = require('./lib/memory-sampler');
const { inspectSmileyCatalog, imageSignature } = require('./lib/smiley-integrity');
const { reconcileSmileyCatalog } = require('./lib/smiley-catalogue-seed');
const { versionBuiltinSmileyUrl } = require('./lib/smiley-asset-urls');
const { normalizeTrustedProxyHeader, createTrustedProxyTrust, resolveClientIp } = require('./lib/client-ip');
const { readCgroupMetrics } = require('./lib/cgroup-metrics');
const { cleanupStaleBackupTemps } = require('./lib/backup-temp-cleanup');
const { syncFileAndDirectory, syncDirectory } = require('./lib/durable-file');
const { isWithinPersistentRoot, resolveDataDirectory, canInitializeEmptyDatabase } = require('./lib/data-directory');
const { createDailyMessageScheduler } = require('./lib/chat/daily-message-scheduler');
const { getLikeThresholds } = require('./lib/like-thresholds');
const { getWallPostCooldown } = require('./lib/chat/wall-post-policy');

const root = __dirname;
const giftRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/gift-routes.js'), 'utf8');
const giftRoutesCompact = giftRoutesSource.replace(/\s+/g, '');
const memberActionRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/member-action-routes.js'), 'utf8');
const memberDecorationRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/member-decoration-routes.js'), 'utf8');
const memberProfileRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/member-profile-routes.js'), 'utf8');
const mediaUploadRoutesSource = fs.readFileSync(path.join(root, 'lib/chat/media-upload-routes.js'), 'utf8');
const memberProfileRoutesCompact = memberProfileRoutesSource.replace(/\s+/g, '');
const chatToolsRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/chat-tools-routes.js'), 'utf8');
const announcementRoutesSource = fs.readFileSync(path.join(root, 'lib/admin/announcement-routes.js'), 'utf8');
const runtimeInfoRoutesSource = fs.readFileSync(path.join(root, 'lib/http/runtime-info-routes.js'), 'utf8');
const chatReadRoutesSource = fs.readFileSync(path.join(root, 'lib/http/chat-read-routes.js'), 'utf8');
const memberReadRoutesSource = fs.readFileSync(path.join(root, 'lib/profile/member-read-routes.js'), 'utf8');
const presenceServiceSource = fs.readFileSync(path.join(root, 'lib/chat/presence-service.js'), 'utf8');
const presenceServiceCompact = presenceServiceSource.replace(/\s+/g, '');
const logoutRouteSource = fs.readFileSync(path.join(root, 'lib/auth/logout-route.js'), 'utf8');
const failures = [];
const pass = (label) => console.log(`✓ ${label}`);
const fail = (label, detail) => { failures.push(label); console.error(`✗ ${label}${detail ? `: ${detail}` : ''}`); };
// Built-in smiley catalogue URLs are migrated to canonical, revisioned paths.
try {
  const files=new Set(['smiley-001.gif','smiley-125.gif','smiley-190.jpg']);
  const aliases={'smiley-125.png':'smiley-125.gif','smiley-190.jpeg':'smiley-190.jpg'};
  assert.equal(versionBuiltinSmileyUrl('/smileys/smiley-001.gif',{files,aliases,revision:'46.93.73'}),'/smileys/smiley-001.gif?v=46.93.73');
  assert.equal(versionBuiltinSmileyUrl('/smileys/smiley-125.png',{files,aliases,revision:'46.93.73'}),'/smileys/smiley-125.gif?v=46.93.73');
  assert.equal(versionBuiltinSmileyUrl('/classic-smileys/smiley-190.jpeg?old=1',{files,aliases,revision:'46.93.73'}),'/smileys/smiley-190.jpg?v=46.93.73');
  assert.equal(versionBuiltinSmileyUrl('/uploads/member.gif',{files,aliases,revision:'46.93.73'}),'/uploads/member.gif');
  pass('built-in smiley catalogue URLs normalize aliases and rotate to a new cache key');
} catch(error) { fail('built-in smiley URL revision migration',error.message); }

// Regression: smiley URLs must revalidate instead of being marked immutable for a year.
try {
  const staticServerSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const staticAssetModuleSource = fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8');
  assert.ok(staticAssetModuleSource.includes("app.use('/smileys',staticMiddleware(assetDirs.smileys,{maxAge:0,fallthrough:true}))"));
  assert.ok(staticAssetModuleSource.includes("if(url==='smileys')continue"));
  pass('built-in smiley assets avoid immutable caching and allow cache revalidation');
} catch (error) { fail('smiley cache policy regression', error.message); }



// Memory diagnostics keep a bounded in-process history and never retain runtime objects.
try {
  let time = 1000, sequence = 0;
  const sampler = createMemorySampler({
    capacity: 3,
    now: () => time,
    memoryUsage: () => ({ rss: ++sequence * 100, heapUsed: sequence * 20, heapTotal: sequence * 40, external: sequence * 5, arrayBuffers: sequence }),
    cgroupMetrics: () => ({ memory: { currentBytes: sequence * 110, peakBytes: sequence * 120, oomEvents: 0, oomKillEvents: 0 } })
  });
  for (let index = 0; index < 5; index++) { time += 30000; sampler.capture(); }
  const samples = sampler.snapshot();
  assert.equal(samples.length, 3);
  assert.equal(samples[0].rssBytes, 300);
  assert.equal(samples[2].rssBytes, 500);
  assert.equal(samples[2].cgroupPeakBytes, 600);
  samples[0].rssBytes = -1;
  assert.equal(sampler.snapshot()[0].rssBytes, 300);
  assert.deepEqual(sampler.snapshot(0), []);
  assert.throws(() => createMemorySampler({ capacity: 0 }), /capacity/);
  const memoryServerSource=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.match(memoryServerSource,/server\.listen\(PORT,'0\.0\.0\.0',\(\)=>\{\s*try\s*\{\s*memorySampler\.capture\(\)/);
  assert.match(memoryServerSource,/clearInterval\(memorySamplerTimer\)/);
  pass('memory diagnostics retain a bounded immutable history with RSS, heap, external, buffers and cgroup OOM counters');
} catch (error) { fail('bounded memory sampler regression', error.message); }

// Public uploads must be flushed to disk before their URLs can be committed.
try {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-durable-upload-'));
  const file = path.join(temp, 'media.jpg');
  try {
    fs.writeFileSync(file, Buffer.from('durable-media-test'));
    syncFileAndDirectory(file, temp);
    syncDirectory(temp);
    assert.equal(fs.readFileSync(file, 'utf8'), 'durable-media-test');
    assert.throws(() => syncFileAndDirectory(file, path.dirname(temp)), /containing directory do not match/);
    const link = path.join(temp, 'media-link.jpg');
    fs.symlinkSync(file, link);
    assert.throws(() => syncFileAndDirectory(link, temp), /regular file/);
    pass('uploaded media file contents and directory entries are synchronously committed before database references');
    pass('durable upload sync rejects path mismatches and symbolic-link substitution');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
} catch (error) {
  fail('durable uploaded-media persistence tests', error.message);
}

 
// Persistent data-directory selection must never silently redirect an existing site to an ephemeral path.
try {
  const persistent = path.resolve('/data');
  assert.equal(resolveDataDirectory({ persistentRoot: persistent, configuredPath: '/app/data', defaultPath: '/app/data' }), path.join(persistent, 'rimaz'));
  assert.equal(resolveDataDirectory({ persistentRoot: persistent, configuredPath: '/data/custom', defaultPath: '/app/data' }), path.join(persistent, 'custom'));
  assert.equal(resolveDataDirectory({ persistentRoot: null, configuredPath: '/app/data', defaultPath: '/app/data' }), path.resolve('/app/data'));
  assert.equal(isWithinPersistentRoot(persistent, '/data/rimaz'), true);
  assert.equal(isWithinPersistentRoot(persistent, '/data-old/rimaz'), false);
  assert.equal(canInitializeEmptyDatabase({ persistentRoot: persistent }), false);
  assert.equal(canInitializeEmptyDatabase({ persistentRoot: persistent, allowEmpty: true }), true);
  assert.equal(canInitializeEmptyDatabase({ persistentRoot: persistent, allowEmpty: true, legacyDatabaseExists: true }), false);
  assert.equal(canInitializeEmptyDatabase({ persistentRoot: null }), true);
  const symlinkRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-data-boundary-'));
  const externalData = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-data-external-'));
  try {
    fs.mkdirSync(path.join(symlinkRoot, 'inside'));
    fs.symlinkSync(path.join(symlinkRoot, 'inside'), path.join(symlinkRoot, 'inside-link'), 'dir');
    fs.symlinkSync(externalData, path.join(symlinkRoot, 'escape'), 'dir');
    const danglingTarget = path.join(os.tmpdir(), 'rimaz-dangling-target-not-created', 'future');
    fs.rmSync(path.dirname(danglingTarget), { recursive: true, force: true });
    fs.symlinkSync(danglingTarget, path.join(symlinkRoot, 'dangling'), 'dir');
    assert.equal(isWithinPersistentRoot(symlinkRoot, path.join(symlinkRoot, 'inside-link', 'future')), true);
    assert.equal(isWithinPersistentRoot(symlinkRoot, path.join(symlinkRoot, 'escape', 'future')), false);
    assert.equal(isWithinPersistentRoot(symlinkRoot, path.join(symlinkRoot, 'dangling', 'future')), false);
    assert.equal(resolveDataDirectory({
      persistentRoot: symlinkRoot,
      configuredPath: path.join(symlinkRoot, 'escape'),
      defaultPath: path.join(symlinkRoot, 'escape')
    }), path.join(symlinkRoot, 'rimaz'));
    fs.symlinkSync(externalData, path.join(symlinkRoot, 'rimaz'), 'dir');
    assert.throws(() => resolveDataDirectory({
      persistentRoot: symlinkRoot,
      configuredPath: path.join(symlinkRoot, 'escape'),
      defaultPath: path.join(symlinkRoot, 'escape')
    }), /outside the persistent storage root/);
    fs.unlinkSync(path.join(symlinkRoot, 'rimaz'));
    fs.symlinkSync(danglingTarget, path.join(symlinkRoot, 'rimaz'), 'dir');
    assert.throws(() => resolveDataDirectory({
      persistentRoot: symlinkRoot,
      configuredPath: path.join(symlinkRoot, 'escape'),
      defaultPath: path.join(symlinkRoot, 'escape')
    }), /outside the persistent storage root/);
  } finally {
    fs.rmSync(symlinkRoot, { recursive: true, force: true });
    fs.rmSync(externalData, { recursive: true, force: true });
  }
  pass('persistent data paths reject symlink escapes while allowing in-root symlinks');
  pass('persistent data path is enforced and missing member databases fail closed unless first-install initialization is explicit');
} catch (error) { fail('persistent member database path and empty-initialization guard', error.message); }


const server = path.join(root, 'server.js');
const serverSourceForResourceLimits=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
try{
  assert.match(serverSourceForResourceLimits,/const SOCKET_MAX_PACKET_BYTES\s*=\s*256\s*\*\s*1024/);
  assert.match(serverSourceForResourceLimits,/maxHttpBufferSize:\s*SOCKET_MAX_PACKET_BYTES/);
  assert.match(serverSourceForResourceLimits,/perMessageDeflate:\s*false/);
  assert.match(serverSourceForResourceLimits,/const HTTP_JSON_BODY_LIMIT\s*=\s*'512kb'/);
  assert.match(serverSourceForResourceLimits,/express\.json\(\{\s*limit:\s*HTTP_JSON_BODY_LIMIT\s*\}\)/);
  assert.match(serverSourceForResourceLimits,/express\.urlencoded\(\{\s*extended:\s*true,\s*limit:\s*'64kb',\s*parameterLimit:\s*100\s*\}\)/);
  assert.match(serverSourceForResourceLimits,/err\?\.type===['\"]entity\.too\.large['\"]/);
  assert.match(serverSourceForResourceLimits,/const runtimeCounts=\{activeSockets:io\.sockets\.sockets\.size/);
  assert.match(serverSourceForResourceLimits,/pendingMessageWrites:pendingMessageWrites\.length/);
  assert.match(serverSourceForResourceLimits,/activeVoicePairs:activeVoicePairs\.size/);
  pass('HTTP and Socket.IO payload ceilings bound per-request memory and disable WebSocket compression buffers');
}catch(error){fail('HTTP and Socket.IO payload memory ceilings',error.message);}

const serverCheck = spawnSync(process.execPath, ['--check', server], { encoding: 'utf8' });
if (serverCheck.status === 0) pass('server.js syntax');
else fail('server.js syntax', serverCheck.stderr || serverCheck.stdout);

// The streaming JSON reader must match JSON.parse semantics without materializing the source text.
try {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-json-reader-'));
  try {
    const file = path.join(tempDir, 'database.json');
    const value = { text: 'x'.repeat(1013) + '💚' + 'ع'.repeat(2048), nested: [{ok:true}, null, 42] };
    Object.defineProperty(value, '__proto__', { value: { safe: true }, enumerable: true, configurable: true, writable: true });
    const source = JSON.stringify(value);
    fs.writeFileSync(file, source);
    const parsed = readJsonFile(file, { chunkSize: 1024, maxBytes: Buffer.byteLength(source) });
    assert.equal(JSON.stringify(parsed), source);
    assert.equal(Object.getPrototypeOf(parsed), Object.prototype);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), true);
    assert.equal(parsed.__proto__.safe, true);

    fs.writeFileSync(file, '{"duplicate":1,"duplicate":2}');
    assert.equal(readJsonFile(file).duplicate, 2);
    fs.writeFileSync(file, '{"broken":');
    assert.throws(() => readJsonFile(file), SyntaxError);
    fs.writeFileSync(file, '');
    assert.throws(() => readJsonFile(file), SyntaxError);
    fs.writeFileSync(file, String.fromCharCode(0xfeff) + '{"bom":true}');
    assert.throws(() => readJsonFile(file), SyntaxError);
    fs.writeFileSync(file, '{"too":"large"}');
    assert.throws(() => readJsonFile(file, { maxBytes: 4 }), RangeError);
    fs.writeFileSync(file, '['.repeat(6) + '0' + ']'.repeat(6));
    assert.throws(() => readJsonFile(file, { maxDepth: 5 }), SyntaxError);

    const largeFile = path.join(tempDir, 'large.json');
    const largeValue = 'R'.repeat(4 * 1024 * 1024);
    fs.writeFileSync(largeFile, JSON.stringify({ payload: largeValue }));
    assert.equal(readJsonFile(largeFile).payload.length, largeValue.length);
    pass('streaming JSON reader handles chunk boundaries, Unicode, __proto__, duplicate keys, limits, invalid input, and multi-megabyte files');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
} catch (error) { fail('streaming JSON reader regression fixtures', error.message); }

// Validate complete JSON object files without retaining a second database object graph.
try{
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-json-validator-'));
  try{
    const file=path.join(tempDir,'candidate.json');
    const valid='{"users":{},"messages":[]}';
    fs.writeFileSync(file,valid);
    assert.deepEqual(validateJsonFile(file),{bytes:Buffer.byteLength(valid)});
    for(const invalid of ['','{broken','[]','null','{"unfinished":']){
      fs.writeFileSync(file,invalid);
      assert.throws(()=>validateJsonFile(file));
    }
    pass('streaming JSON integrity validator accepts complete object roots and rejects malformed, empty, and non-object files');
  }finally{fs.rmSync(tempDir,{recursive:true,force:true});}
}catch(error){fail('streaming JSON integrity validator fixtures',error.message);}

// Last-known-good recovery rotation must validate, restrict, sync, and atomically replace its candidate.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberReadRoutesSource+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + runtimeInfoRoutesSource);
  const start=source.indexOf('function refreshLastKnownGoodDatabase(){');
  const end=source.indexOf('\n\nfunction withChatPersistenceTransaction',start);
  const fn=source.slice(start,end);
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-last-known-good-'));
  try{
    const databaseFile=path.join(tempDir,'data.json');
    const previousFile=databaseFile+'.previous';
    fs.writeFileSync(databaseFile,'{"generation":1}');
    const context={
      fs,crypto,validateJsonFile,Date,
      DB_FILE:databaseFile,DATA_DIR:tempDir,LAST_KNOWN_GOOD_FILE:previousFile,
      LAST_KNOWN_GOOD_INTERVAL_MS:60000,lastKnownGoodDatabaseBackupAt:0,
      process:{pid:process.pid},console:{error(){}}
    };
    vm.createContext(context);
    vm.runInContext(fn+';globalThis.rotateLastKnownGood=refreshLastKnownGoodDatabase;',context);
    context.rotateLastKnownGood();
    const original=fs.readFileSync(previousFile,'utf8');
    const mode=fs.statSync(previousFile).mode&0o777;
    context.lastKnownGoodDatabaseBackupAt=0;
    fs.writeFileSync(databaseFile,'{corrupt');
    assert.throws(()=>context.rotateLastKnownGood());
    assert.equal(fs.readFileSync(previousFile,'utf8'),original);
    assert.equal(mode,0o600);
    assert.deepEqual(fs.readdirSync(tempDir).sort(),['data.json','data.json.previous']);
    pass('last-known-good rotation preserves a verified restrictive prior generation and rejects corrupt candidates without replacing it');
  }finally{fs.rmSync(tempDir,{recursive:true,force:true});}
}catch(error){fail('last-known-good recovery rotation fixture',error.message);}

// Database save must validate its candidate and preserve only a parseable previous generation.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + announcementRoutesSource);
  const saveStart=source.indexOf('function save(){');
  const saveEnd=source.indexOf('// v46.82.0:',saveStart);
  const saveBody=source.slice(saveStart,saveEnd);
  const startupHasCandidate=source.includes('fs.existsSync(LAST_KNOWN_GOOD_FILE)')&&source.includes('It was NOT applied automatically');
  const checks=[
    ['database candidate JSON is validated before atomic promotion',saveBody.includes('validateJsonFile(tempFile)')&&saveBody.indexOf('validateJsonFile(tempFile)')<saveBody.indexOf('fs.renameSync(tempFile, DB_FILE)')],
    ['database save preserves the previous verified generation before replacing the live file',saveBody.includes('refreshLastKnownGoodDatabase()')&&saveBody.indexOf('refreshLastKnownGoodDatabase()')<saveBody.indexOf('fs.renameSync(tempFile, DB_FILE)')],
    ['invalid startup database never auto-applies an older recovery candidate',startupHasCandidate],
    ['database save records bounded phase timings without changing its synchronous durable commit contract',saveBody.includes('recordDatabaseSaveDiagnostic(startedAt,phases,bytes,error)')&&saveBody.includes('phases.serializeAndWriteMs')&&saveBody.includes('phases.fileSyncMs')&&saveBody.includes('phases.validationMs')&&saveBody.includes('phases.backupMs')&&saveBody.includes('phases.renameAndDirectorySyncMs')&&saveBody.includes('fs.fsyncSync(fd)')&&saveBody.includes('fs.renameSync(tempFile, DB_FILE)')],
    ['admin health exposes database save phase timings and event-loop delay percentiles',source.includes('databaseSaveDiagnostics:{...databaseSaveDiagnostics}')&&source.includes('eventLoopDelayMs:{mean:')&&source.includes('eventLoopDelayMonitor.percentile(95)')&&source.includes("const { monitorEventLoopDelay } = require('perf_hooks')")],
    ['chat latency diagnostics separately measure public queue wait, durable commit, private processing and wall persistence',source.includes('chatPathDiagnostics={public:')&&source.includes("recordChatPathLatency('publicQueueWait'")&&source.includes("recordChatPathLatency('publicCommit'")&&fs.readFileSync(path.join(root,'lib/chat/socket-message-request-cache.js'),'utf8').includes("scope === 'public' || scope === 'private'")&&fs.readFileSync(path.join(root,'lib/chat/socket-message-request-cache.js'),'utf8').includes('recordLatency(scope,')&&source.includes("recordChatPathLatency('wallSave'")&&source.includes('chatPathDiagnostics:Object.fromEntries')],
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
}catch(error){fail('database integrity/recovery guard checks',error.message);}

// Account indexes must remain correct through direct mutations, deletes and restore replacement.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('function createAccountKeyIndex(source){');
  const end=source.indexOf("const findGuestKey=installAccountKeyIndex('guests');",start);
  assert(start>=0&&end>start,'account index helpers are present');
  const helpers=source.slice(start,end+"const findGuestKey=installAccountKeyIndex('guests');".length);
  const ownerStart=source.indexOf('function isOwnerName(name){',end);
  const ownerEnd=source.indexOf('\nfunction roleOf',ownerStart);
  assert(ownerStart>=0&&ownerEnd>ownerStart,'indexed owner lookup is present');
  const ownerLookup=source.slice(ownerStart,ownerEnd);
  const context={
    db:{users:{Ahmed:{role:'owner'},AHMED:{role:'member'},Other:{role:'member'}},guests:{Visitor:{role:'member'}}},
    process:{env:{}},
    cleanName:value=>String(value||'').trim().replace(/\s+/g,' ').slice(0,32),
    keyName:value=>String(value||'').trim().replace(/\s+/g,' ').slice(0,32).toLowerCase()
  };
  vm.createContext(context);
  vm.runInContext(helpers+';'+ownerLookup+';globalThis.userKey=findUserKey;globalThis.guestKey=findGuestKey;globalThis.isOwnerName=isOwnerName;',context);
  assert.equal(context.userKey('ahmed'),'Ahmed');
  assert.equal(context.isOwnerName('Ahmed'),true);
  context.db.users.Ahmed.role='member';
  assert.equal(context.isOwnerName('Ahmed'),false);
  context.db.users.Ahmed.role='owner';
  assert.equal(context.guestKey('visitor'),'Visitor');
  context.db.users.NewMember={role:'member'};
  assert.equal(context.userKey('newmember'),'NewMember');
  delete context.db.users.Other;
  assert.equal(context.userKey('other'),undefined);
  delete context.db.users.Ahmed;
  assert.equal(context.userKey('AHMED'),'AHMED');
  context.db.guests={RestoredGuest:{role:'member'}};
  assert.equal(context.guestKey('RESTOREDGUEST'),'RestoredGuest');
  assert.equal(context.guestKey('visitor'),undefined);
  pass('case-insensitive account indexes track direct writes, deletes and whole-object restore replacement');
}catch(error){fail('account index mutation and restore checks',error.message);}

// Restore preview inspection must validate the complete file while retaining no database object graph.
try {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-restore-inspector-'));
  try {
    const file = path.join(tempDir, 'backup.json');
    const template = {
      users: {}, guests: {}, sessions: {}, privateMessages: [], rooms: [], messages: [],
      wall: [], label: '', count: 0, enabled: false, nullable: null
    };
    const options = { template, ownerName: 'admin', normalizeName: value => String(value || '').trim().toLowerCase() };
    const backup = {
      format: 'rimaz-database-backup', version: 1, createdAt: '2026-11-25T12:00:00Z', appVersion: '46.93.72',
      database: {
        users: { owner: { role: 'owner' }, member: { role: 'member' } },
        guests: { visitor: { role: 'guest' } },
        sessions: { ignored: true }, privateMessages: [{ ignored: true }],
        rooms: [{ id: 1 }, { id: 2 }], messages: [{ id: 1 }, { id: 2 }, { id: 3 }],
        wall: [{ id: 1 }], label: 'ok', count: 7, enabled: true, nullable: null
      }
    };
    fs.writeFileSync(file, JSON.stringify(backup));
    const summary = inspectDatabaseRestoreFile(file, options);
    assert.deepEqual(summary, {
      members: 2, guests: 1, rooms: 2, messages: 3, wall: 1,
      createdAt: '2026-11-25T12:00:00Z', appVersion: '46.93.72'
    });

    const configuredOwnerBackup = {
      format: 'rimaz-full-backup', version: 1,
      database: { users: { Boss: { role: 'member' } }, guests: {}, rooms: [], messages: [] }
    };
    fs.writeFileSync(file, JSON.stringify(configuredOwnerBackup));
    assert.equal(inspectDatabaseRestoreFile(file, { ...options, configuredOwnerName: 'boss' }).members, 1);
    assert.throws(() => inspectDatabaseRestoreFile(file, { ...options, configuredOwnerName: 'missing' }), /النسخة لا تحتوي حساب صاحب الموقع/);

    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"admin":{"role":"owner"}},"guests":{},"rooms":[],"messages":[]}}');
    assert.equal(inspectDatabaseRestoreFile(file, options).members, 1);

    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"owner":{"role":"owner"},"owner":{"role":"member"},"member":{}},"guests":{},"rooms":[],"messages":[]}}');
    assert.equal(inspectDatabaseRestoreFile(file, options).members, 2);

    const invalidType = { ...backup, database: { ...backup.database, label: {} } };
    fs.writeFileSync(file, JSON.stringify(invalidType));
    assert.throws(() => inspectDatabaseRestoreFile(file, options), /نوع بيانات غير صالح داخل النسخة: label/);

    // Missing core collections must be rejected before restore can fill them
    // from defaults and silently replace existing rooms or chat history.
    for (const missingField of ['users', 'guests', 'rooms', 'messages']) {
      const incompleteBackup = { ...backup, database: { ...backup.database } };
      delete incompleteBackup.database[missingField];
      fs.writeFileSync(file, JSON.stringify(incompleteBackup));
      assert.throws(
        () => inspectDatabaseRestoreFile(file, options),
        /النسخة لا تحتوي البنية الأساسية لقاعدة بيانات ريماز/,
        'restore preview must reject a backup missing ' + missingField
      );
    }

    for (const invalidAccount of [null, [], 'not-an-account', 17]) {
      const malformedAccountBackup = {
        format: 'rimaz-database-backup', version: 1,
        database: { users: { owner: invalidAccount }, guests: {}, rooms: [], messages: [] }
      };
      fs.writeFileSync(file, JSON.stringify(malformedAccountBackup));
      assert.throws(() => inspectDatabaseRestoreFile(file, options), /سجل حساب غير صالح داخل النسخة/);
    }

    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"owner":{"role":"owner"}},"users":{"member":{"role":"member"}},"guests":{},"rooms":[],"messages":[]}}');
    assert.throws(() => inspectDatabaseRestoreFile(file, options), /النسخة لا تحتوي حساب صاحب الموقع/);

    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"administrator":{"role":"owner","role":"member"}},"guests":{},"rooms":[],"messages":[]}}');
    assert.throws(() => inspectDatabaseRestoreFile(file, options), /النسخة لا تحتوي حساب صاحب الموقع/);

    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"administrator":{"role":"OWNER"}},"guests":{},"rooms":[],"messages":[]}}');
    assert.throws(() => inspectDatabaseRestoreFile(file, options), /النسخة لا تحتوي حساب صاحب الموقع/);

    const largeMessages = '[' + Array.from({ length: 5000 }, (_, index) => JSON.stringify({ id: index, text: 'x'.repeat(256) })).join(',') + ']';
    fs.writeFileSync(file, '{"format":"rimaz-database-backup","version":1,"database":{"users":{"owner":{}},"guests":{},"rooms":[],"messages":' + largeMessages + '}}');
    assert.equal(inspectDatabaseRestoreFile(file, options).messages, 5000);
    pass('restore preview inspector validates schema, owner, duplicate-key semantics, counts, metadata and large streams');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
} catch (error) { fail('restore preview streaming inspector fixtures', error.message); }


try {
  const validationSource = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const validationStart = validationSource.indexOf('function validateDatabaseRestoreData');
  const validationEnd = validationSource.indexOf('function restoreContainsOwner', validationStart);
  if (validationStart < 0 || validationEnd <= validationStart) throw new Error('validateDatabaseRestoreData implementation not found');
  const validationFunction = validationSource.slice(validationStart, validationEnd).trim();
  const validationContext = { defaults: () => ({ users: {}, guests: {}, rooms: [], messages: [] }) };
  vm.createContext(validationContext);
  vm.runInContext(validationFunction + '\nglobalThis.validateRestoreData = validateDatabaseRestoreData;', validationContext);
  for (const invalidAccount of [null, [], 'not-an-account', 17]) {
    assert.throws(() => validationContext.validateRestoreData({
      format: 'rimaz-database-backup', version: 1,
      database: { users: { owner: invalidAccount }, guests: {}, rooms: [], messages: [] }
    }), /سجل حساب غير صالح داخل النسخة/);
  }
  pass('restore confirmation rejects malformed account records');
} catch (error) { fail('restore confirmation account-record validation', error.message); }

// The bounded-memory writer must preserve native JSON output for persisted values.
try {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-json-writer-'));
  try {
    const shared = { label: 'مشترك', value: 42 };
    const sparse = [];
    sparse.length = 4;
    sparse[1] = undefined;
    sparse[2] = NaN;
    sparse[3] = Infinity;
    const value = {
      arabic: 'دردشة ريماز عراقية',
      unicode: '💚🌹'.repeat(12000),
      escaped: 'quotes " slash \\ newline\n tab\t',
      sparse,
      date: new Date('2026-11-24T12:34:56.000Z'),
      bytes: Buffer.from([0, 1, 127, 128, 255]),
      first: shared,
      second: shared,
      omitted: undefined
    };
    for (const space of [0, 2, '  ']) {
      const file = path.join(tempDir, 'snapshot-' + String(space).length + '-' + String(space).replace(/\s/g, 's') + '.json');
      const fd = fs.openSync(file, 'wx', 0o600);
      let count;
      try { count = writeJsonSync(fd, value, { space, chunkSize: 1024 }); }
      finally { fs.closeSync(fd); }
      const actual = fs.readFileSync(file, 'utf8');
      const expected = JSON.stringify(value, null, space);
      if (actual !== expected || count !== Buffer.byteLength(expected, 'utf8')) { let index=0; while(index<actual.length&&index<expected.length&&actual[index]===expected[index])index++; throw new Error('streamed JSON differs from native JSON.stringify at space='+JSON.stringify(space)+' index='+index+' expected='+JSON.stringify(expected.slice(index,index+50))+' actual='+JSON.stringify(actual.slice(index,index+50))+' bytes='+count+'/'+Buffer.byteLength(expected,'utf8')); }
    }
    const cycle = {}; cycle.self = cycle;
    const fd = fs.openSync(path.join(tempDir, 'cycle.json'), 'wx', 0o600);
    let cycleRejected = false;
    try { writeJsonSync(fd, cycle); } catch (error) { cycleRejected = /circular/i.test(error.message); }
    finally { fs.closeSync(fd); }
    if (!cycleRejected) throw new Error('circular values were not rejected');
    pass('bounded-memory JSON writer matches native serialization across Unicode, arrays, dates, buffers, and shared references');
    pass('bounded-memory JSON writer rejects circular values before atomic replacement');
  } finally { fs.rmSync(tempDir, { recursive: true, force: true }); }
} catch (error) { fail('bounded-memory JSON writer regression checks', error.message); }

// Startup expiry cleanup must use the canonical atomic save path, which also keeps private DMs off disk.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + announcementRoutesSource);
  const cleanupStart = source.indexOf('// Remove expired timed announcements after restarts;');
  const cleanupEnd = source.indexOf('// Direct private conversations and the wall are separate', cleanupStart);
  const cleanup = cleanupStart >= 0 && cleanupEnd > cleanupStart ? source.slice(cleanupStart, cleanupEnd) : '';
  const saveStart = source.indexOf('function save(){');
  const saveEnd = source.indexOf('// v46.82.0:', saveStart);
  const saveBody = saveStart >= 0 && saveEnd > saveStart ? source.slice(saveStart, saveEnd) : '';
  if (cleanup.includes('try{save()}') && !cleanup.includes('fs.writeFileSync(DB_FILE') && saveBody.includes('privateMessages: []') && saveBody.includes('fs.renameSync(tempFile, DB_FILE)')) pass('startup announcement cleanup uses atomic save and never persists private messages');
  else fail('startup announcement cleanup must preserve atomic and private-message persistence contracts');
} catch (error) { fail('startup announcement persistence regression check', error.message); }

// Full backup browser download must use a one-use ticket and native navigation, not a buffered Blob.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + fs.readFileSync(path.join(root, 'lib/admin/permission-route-map.js'), 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const wallRoutes = fs.readFileSync(path.join(root, 'lib/chat/wall-routes.js'), 'utf8');
  const htmlText = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const start = htmlText.indexOf('async function downloadFullBackup(){');
  const end = htmlText.indexOf('function loadAdminMemberStatus(){', start);
  const downloadFunction = start >= 0 && end > start ? htmlText.slice(start, end) : '';
  const ok = serverText.includes("app.post('/api/admin/backup/full-ticket',requireAdmin") &&
    serverText.includes("app.get('/api/admin/backup/full-download/:token'") &&
    serverText.includes('adminBackupDownloadTickets.delete(token)') &&
    serverText.includes('sessionUser(ticket.sid)') &&
    downloadFunction.includes("fetch('/api/admin/backup/full-ticket'") &&
    downloadFunction.includes('location.assign(result.url)') &&
    !downloadFunction.includes('r.blob()');
  if (ok) pass('full backup browser download uses a short-lived one-use ticket and native navigation instead of buffering the archive with response.blob()');
  else fail('full backup browser download must use a short-lived one-use ticket and native navigation');
} catch (error) { fail('full backup browser download regression check', error.message); }

// Rank-art assignment must restore the exact prior definition state when save fails.
try {
  const source = memberDecorationRoutesSource;
  const start = source.indexOf("app.put('/api/admin/rank-art/assign'");
  const end = source.indexOf("\n  });", start);
  const route = start >= 0 && end > start ? source.slice(start, end) : '';
  const saveIndex = route.indexOf('await saveAsync()');
  const catchStart = route.indexOf('catch(error){', saveIndex);
  const checks = [
    ['rank-art assignment captures prior art ID and URL before mutation',route.includes('const old={artId:definition.artId,artUrl:definition.artUrl}')],
    ['rank-art assignment restores prior art ID or removes newly introduced ID on save failure',route.includes('if(old.artId!==undefined)definition.artId=old.artId;else delete definition.artId;')],
    ['rank-art assignment restores prior art URL or removes newly introduced URL on save failure',route.includes('if(old.artUrl!==undefined)definition.artUrl=old.artUrl;else delete definition.artUrl;')],
    ['rank-art assignment emits update only after durable save succeeds',saveIndex>=0&&route.indexOf("io.emit('rank-art-updated'")>saveIndex&&catchStart>=0]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);

} catch (error) { fail('rank-art assignment exact rollback regression checks', error.message); }


// Every ordinary async persistence call must reject a superseded snapshot.
// Only generation-aware rollback/restore paths use the raw boolean-returning saver.
try {
  const saverSource = fs.readFileSync(path.join(root, 'lib/persistence/database-async-saver.js'), 'utf8');
  const serverText = fs.readFileSync(server, 'utf8');
  const ok = serverText.includes('const saveAsync=createCommittedSave(saveAsyncRaw);') &&
    saverSource.includes('if (committed !== true)') &&
    serverText.includes('const saved=await saveAsyncRaw();') &&
    serverText.includes('if(await saveAsyncRaw()===false)');
  if (ok) pass('ordinary async writes require a confirmed durable commit while generation-aware rollback paths retain the raw saver result');
  else fail('async persistence must distinguish committed saves from superseded snapshots');
} catch (error) { fail('async persistence commit-contract regression check', error.message); }


// Startup private-history purge must durably save notification-only cleanup.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('function purgePrivateHistoryAtStartup(){');
  const end=source.indexOf('\npurgePrivateHistoryAtStartup();',start);
  const fn=start>=0&&end>start?source.slice(start,end):'';
  if(!fn)throw new Error('startup private-history purge function not found');
  const db={privateMessages:[],notifications:{member:[{type:'private-message'},{type:'welcome'}]}};
  const files={readdirSync:()=>[]};
  let saves=0;
  const context={db,fs:files,path:{join:(...parts)=>parts.join('/')},PRIVATE_MEDIA_DIR:'/private-media',save:()=>{saves++;},console:{log:()=>{},warn:()=>{}}};
  vm.createContext(context);
  vm.runInContext(fn+';purgePrivateHistoryAtStartup();',context);
  const cleaned=db.notifications.member.length===1&&db.notifications.member[0].type==='welcome';
  const checks=[
    ['startup purge removes stale private notifications even when no private messages or media remain',cleaned],
    ['startup purge persists notification-only cleanup to disk',saves===1]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('startup private-history notification persistence regression checks',error.message); }

// Legacy private-media migration must preserve public assets shared by other database records.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const migration=source.match(/function migratePrivateMediaToProtectedStorage\(\)\{[\s\S]*?\n\}/)?.[0];
  const contains=source.match(/function containsStoredUrl\(value,url,seen=new Set\(\)\)\{[\s\S]*?\n\}/)?.[0];
  if(!migration||!contains)throw new Error('private-media migration or reference scanner not found');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-private-media-migration-'));
  try {
    const uploads=path.join(temp,'uploads'),privateMedia=path.join(temp,'private-media');
    fs.mkdirSync(uploads);fs.mkdirSync(privateMedia);
    const sharedBytes=Buffer.from('shared-public-and-private-media');
    const privateBytes=Buffer.from('private-only-media');
    const existingBytes=Buffer.from('existing-protected-media');
    fs.writeFileSync(path.join(uploads,'shared.png'),sharedBytes);
    fs.writeFileSync(path.join(uploads,'private-only.png'),privateBytes);
    fs.writeFileSync(path.join(uploads,'shared-existing.png'),Buffer.from('public-copy'));
    fs.writeFileSync(path.join(privateMedia,'shared-existing.png'),existingBytes);
    const db={
      privateMessages:[
        {media:{url:'/uploads/shared.png'}},
        {media:{url:'/uploads/private-only.png'}},
        {media:{url:'/uploads/shared-existing.png'}}
      ],
      profiles:{member:{avatar:'/uploads/shared.png',banner:'/uploads/shared-existing.png'}}
    };
    let saves=0;
    const context={db,fs,path,UP_DIR:uploads,PRIVATE_MEDIA_DIR:privateMedia,syncFileAndDirectory,syncDirectory,save:()=>{saves++;},console:{log:()=>{},error:(...args)=>{throw new Error(args.join(' '));}}};
    vm.createContext(context);
    vm.runInContext(contains+'\n'+migration+'\nmigratePrivateMediaToProtectedStorage();',context);
    assert.equal(fs.readFileSync(path.join(uploads,'shared.png')).compare(sharedBytes),0,'shared public asset must remain at its public path');
    assert.equal(fs.readFileSync(path.join(privateMedia,'shared.png')).compare(sharedBytes),0,'shared public asset must also be copied into protected storage');
    assert.equal(fs.existsSync(path.join(uploads,'private-only.png')),false,'private-only public copy should be moved out of public storage');
    assert.equal(fs.readFileSync(path.join(privateMedia,'private-only.png')).compare(privateBytes),0,'private-only media must be preserved in protected storage');
    assert.equal(fs.readFileSync(path.join(uploads,'shared-existing.png')).toString(),'public-copy','existing private copy must not cause deletion of a still-referenced public asset');
    assert.equal(fs.readFileSync(path.join(privateMedia,'shared-existing.png')).compare(existingBytes),0,'existing protected media must remain unchanged');
    assert.deepEqual(db.privateMessages.map(x=>x.media.url),[
      '/api/private/media/shared.png','/api/private/media/private-only.png','/api/private/media/shared-existing.png'
    ]);
    assert.equal(saves,1,'all URL changes must be committed once');
    pass('legacy private-media migration protects private copies without breaking shared public upload references');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
} catch(error) { fail('legacy private-media shared-upload migration regression',error.message); }


// Startup data migrations must fail closed when their durable commit fails.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + mediaUploadRoutesSource);
  const checks = [
    ['smiley gallery migration aborts startup when persistence fails', source.includes("FATAL: could not persist smiley gallery migration; startup stopped:") && source.includes('Smiley gallery migration could not be persisted; refusing to start with uncommitted startup state.')],
    ['welcome-message migration aborts startup when persistence fails', source.includes("FATAL: could not persist welcome-message defaults/migration; startup stopped:") && source.includes('Welcome-message migration could not be persisted; refusing to start with uncommitted startup state.')],
    ['expired-announcement cleanup aborts startup when persistence fails', source.includes("FATAL: could not persist expired-announcement cleanup; startup stopped:") && source.includes('Expired-announcement cleanup could not be persisted; refusing to start with uncommitted startup state.')],
    ['expired-announcement startup cleanup removes attached media only after durable save', source.includes('const expiredAnnouncementMessages=') && source.includes("String(message.announcementId||'')===id") && source.indexOf("try{save()}catch(e){console.error('FATAL: could not persist expired-announcement cleanup")<source.indexOf('for(const message of expiredAnnouncementMessages)if(message?.media?.url)removePublicUploadIfUnreferenced(message.media.url)')],
    ['gift catalogue migration aborts startup when persistence fails', source.includes("FATAL: could not persist gift catalogue migration; startup stopped:") && source.includes('Gift catalogue migration could not be persisted; refusing to start with uncommitted startup state.')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('startup migration fail-closed regression checks', error.message); }

// Regression checks for the production startup bootstrap and packed smiley assets.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const appInit = source.indexOf('const app = express();');
  const serverInit = source.indexOf('const server = http.createServer(app);');
  const ioInit = source.indexOf('const io = new Server(server, {');
  const firstUse = source.indexOf("app.disable('x-powered-by');");
  if (appInit >= 0 && serverInit > appInit && ioInit > serverInit && firstUse > ioInit && /maxHttpBufferSize:\s*SOCKET_MAX_PACKET_BYTES/.test(source) && /perMessageDeflate:\s*false/.test(source)) pass('Express, HTTP, and Socket.IO are initialized before first use with bounded packet buffers');
  else fail('server bootstrap initialization order');
  const smileyDir = path.join(root, 'public', 'smileys');
  const names = fs.readdirSync(smileyDir).filter(name => /^smiley-\d+\.(?:gif|png|jpe?g|webp)$/i.test(name));
  const valid = names.length === 238 && names.every(name => {
    const bytes = fs.readFileSync(path.join(smileyDir, name));
    if (!bytes.length) return false;
    if (/\.gif$/i.test(name)) return ['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString());
    if (/\.png$/i.test(name)) return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if (/\.jpe?g$/i.test(name)) return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    if (/\.webp$/i.test(name)) return bytes.subarray(0,4).toString()==='RIFF' && bytes.subarray(8,12).toString()==='WEBP';
    return false;
  });
  if (valid) pass('all 238 smileys are disk assets with valid image signatures');
  else fail('smiley asset integrity or image signature');
  const staticAssetSource = fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8');
  const smileyStaticMount = staticAssetSource.indexOf("app.use('/smileys',staticMiddleware(assetDirs.smileys,{maxAge:0,fallthrough:true}))");
  const legacySmileyAlias = staticAssetSource.indexOf("app.get('/smileys/:file'");
  const publicStaticRoot = source.indexOf("app.use(express.static(path.join(ROOT, 'public'), { index: false }));");
  if (smileyStaticMount >= 0 && legacySmileyAlias > smileyStaticMount && publicStaticRoot > 0) pass('existing smiley files are served before legacy extension redirects');
  else fail('smiley static middleware must precede legacy extension redirects');
  if (fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8').includes('smileyFileSet.has(target)')) pass('legacy classic-smiley catalogue URLs are redirected only to verified bundled assets');
  else fail('legacy classic-smiley URL compatibility must validate bundled asset targets');
} catch (error) { fail('startup and smiley-pack regression checks', error.message); }

const mainPath = path.join(root, 'index.html');
const publicPath = path.join(root, 'public', 'index.html');
let html = '';
try {
  html = fs.readFileSync(mainPath, 'utf8');
  const publicHtml = fs.readFileSync(publicPath, 'utf8');
  if (html === publicHtml) pass('index.html and public/index.html are identical');
  else fail('index.html and public/index.html differ');
} catch (error) { fail('HTML files readable', error.message); }

// All chat input fields align their entry point left while retaining RTL text direction.
try {
  const composerRule = html.match(/\.composerRichInput\{min-width:0;min-height:32px;[^}]*\}/);
  const publicRule = html.match(/\.chat \.composer>\.composerRichInput\{[^}]*\}/);
  const ok = !!composerRule && /text-align:left/.test(composerRule[0]) && /direction:rtl/.test(composerRule[0]) && !!publicRule && /text-align:left/.test(publicRule[0]);
  if (ok) pass('public, private, and wall composer inputs start from the left without changing RTL direction');
  else fail('chat composer input alignment and RTL direction');
} catch (error) { fail('chat composer alignment regression check', error.message); }

// Passwords must be handled by the browser password manager, never plaintext site storage.
try {
  const passwordRead = /localStorage\.getItem\(['"]rimaz_saved_password['"]\)/.test(html);
  const passwordWrite = /localStorage\.setItem\(['"]rimaz_saved_password['"]/.test(html);
  const legacyCleanup = /localStorage\.removeItem\(['"]rimaz_saved_password['"]\)/.test(html);
  const rememberedPassword = /remembered\.password/.test(html);
  const loginPassword = html.match(/<input id="lp" name="password" type="password" autocomplete="current-password"[^>]*>/);
  const browserManaged = !!loginPassword && !/\bvalue=/.test(loginPassword[0]);
  if (!passwordRead && !passwordWrite && legacyCleanup && !rememberedPassword && browserManaged) pass('plaintext saved passwords are removed; browser password manager handles login credentials');
  else fail('plaintext password storage removal and browser autofill', JSON.stringify({passwordRead,passwordWrite,legacyCleanup,rememberedPassword,browserManaged}));
} catch (error) { fail('password storage regression checks', error.message); }

// Privileged login and role-aware presence visibility are enforced server-side.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const membershipSource = fs.readFileSync(path.join(root, 'lib/chat/room-membership.js'), 'utf8');
  const disconnectSource = fs.readFileSync(path.join(root, 'lib/chat/session-disconnect.js'), 'utf8');
  const authSource = fs.readFileSync(path.join(root, 'lib/auth/entry-routes.js'), 'utf8');
  const privileged = authSource.slice(authSource.indexOf("app.post('/api/login-privileged'"));
  const html = fs.readFileSync(mainPath, 'utf8');
  const checks = [

    ['shortcut manager exposes edit and delete actions for each saved shortcut', html.includes('editChatShortcut(${jsq(x.id)})') && html.includes("deleteChatTool('shortcut',${jsq(x.id)})") && html.includes('shortcutSavedActions')],
    ['shortcut edit loads the selected record and preserves its stable ID on save', html.includes('function editChatShortcut(id)') && html.includes('window.editingShortcutId=String(item.id)') && html.includes('String(x.id)===editingId?{...x,title,text}:x')],
    ['shortcut editing can be cancelled without changing saved data', html.includes('function cancelShortcutEdit()') && html.includes("window.editingShortcutId='';adminTab('shortcuts')")],
    ['shortcut create and update share one validated persistence workflow', html.includes('async function saveShortcut()') && html.includes('await saveChatTools(updated,d.customSmileys||[])') && html.includes('duplicate shortcut') === false && html.includes('اسم الاختصار مستخدم مسبقاً')],
    ['unused saveNewShortcut wrapper removed from both synchronized browser files', !html.includes('saveNewShortcut') && fs.readFileSync(path.join(root, 'public/index.html'), 'utf8').includes('async function saveShortcut()') && !fs.readFileSync(path.join(root, 'public/index.html'), 'utf8').includes('saveNewShortcut')],
    ['shortcut editor has one canonical full-width grid and multiline RTL textarea', html.includes('.shortcutEditorGrid{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;width:100%;min-width:0;box-sizing:border-box}') && html.includes('.shortcutEditorGrid>*{grid-column:1;display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box}') && html.includes('direction:rtl;text-align:right;unicode-bidi:plaintext') && html.includes('.shortcutSavedRow{grid-template-columns:minmax(0,1fr) auto;') && html.includes('shortcutSavedText')],
    ['admin three-column grid excludes shortcut editor instead of overriding it', html.includes('.adminPanel .adminGrid:not(.shortcutEditorGrid){grid-template-columns:repeat(3,minmax(0,1fr))}') && !html.includes('rimaz-shortcut-editor-and-arabic-message-fix')],
    ['shortcut editor text field matches the compact reference height and remains fixed', html.includes('height:44px;min-height:44px;max-height:44px') && !html.includes('window.innerHeight||600)*0.52')],
    ['shortcut text is normalized to one logical line before persistence and insertion', html.includes('function normalizeShortcutText(value)') && html.includes('text=normalizeShortcutText(document.getElementById(\'shortcutText\')?.value||\'\')') && html.includes('normalizeShortcutText(shortcut.text)')],
    ['public Arabic shortcut messages stay on one RTL line with horizontal access and no forced wrap', html.includes('.msgtext{display:block;min-width:0;max-width:100%;direction:ltr;text-align:left;unicode-bidi:plaintext;white-space:nowrap;overflow-x:auto;overflow-y:hidden;word-break:normal;scrollbar-width:none;}') && !html.includes('.msg .msgtext{display:block!important;clear:both!important;white-space:pre!important;')],
    ['ghost login is restricted to owner or explicitly authorized admin', privileged.includes("mode === 'ghost' && !isOwner(account) && !hasPermission(account, 'ghost_login')")],
    ['hidden login remains restricted to staff or panel-authorized rank', privileged.includes("mode === 'hidden' && !isOwner(account) && !hasPermission(account, 'hidden_login')")],
    ['presence visibility is viewer-aware and ghost is invisible to others', presenceServiceSource.includes('function canSeePresence(viewer, target, context = null)') && presenceServiceCompact.includes('if(target.ghost)returnfalse;')],
    ['hidden presence is visible only to staff and self', presenceServiceCompact.includes("if(target.hidden)return!!viewer&&(isOwner(viewer)||hasPermission(viewer,'presence_hidden_view'))")],
    ['live presence state is emitted individually per viewer', presenceServiceSource.includes('const context = buildPresenceContext();') && presenceServiceSource.includes("socket.emit('live-state'") && presenceServiceSource.includes('online: getOnlineUsers(viewer, context)')],
    ['built-in media are served as disk files without Base64 packs loaded into memory', fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8').includes("staticMiddleware(directory,{maxAge:'1y',immutable:true,fallthrough:true})") && !source.includes('decodePackedAssets') && !source.includes('SMILEY_PACK') && !source.includes('GIFT_PACK')],
    ['legacy smiley URLs redirect after correcting asset file extensions', fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8').includes('SMILEY_FILE_ALIASES') && fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8').includes("res.set('Cache-Control','no-store').redirect(302,'/smileys/'+target)")],
    ['unhandled errors log the HTTP method, safe request path, and stack trace', source.includes('Unhandled request error on ${req.method} ${req.path}:') && source.includes('err.stack ? err.stack : err')],
    ['presence broadcasts reuse indexed session and socket lookups', presenceServiceSource.includes('function buildPresenceContext()') && presenceServiceSource.includes('sessionsBySid') && presenceServiceSource.includes('sessionsByAccount') && presenceServiceSource.includes('socketsBySid')],
    ['member directory omits accounts hidden from the current viewer', memberReadRoutesSource.includes('if (hasInvisibleActiveSession(name, req.user, presence)) continue;')],
    ['member visibility reuses the account-group index instead of rescanning and allocating from every active session', presenceServiceCompact.includes('constactive=context.sessionsByAccount.get(keyName(name))||[];') && !presenceServiceCompact.includes('constactive=[...context.sessionsBySid.entries()].filter(([sid,u])=>keyName(u.name)===keyName(name));')],
    ['connected-session lookup short-circuits without materializing all socket users', source.includes("function hasConnectedSessionForUser(name){const wanted=keyName(name);if(!wanted)return false;for(const active of socketUsers.values())if(keyName(active?.name)===wanted)return true;return false;}") && !source.includes('function hasConnectedSessionForUser(name){return [...socketUsers.values()].some(active=>keyName(active?.name)===keyName(name));}')],
    ['hidden join/leave notices are staff-only and ghost emits no presence notices', (membershipSource.includes("presenceVisibility: user.hidden ? 'staff' : 'public'") || disconnectSource.includes("presenceVisibility: user.hidden ? 'staff' : 'public'")) && source.includes('function emitPresenceToRoom(room,notice)')],
    ['private conversation history is memory-only and cleared after full disconnect', source.includes('privateMessages: []') && source.includes('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true)') && disconnectSource.includes('schedulePrivateConversationCleanup(user.name)')],
    ['existing private conversations can be reopened even when the peer is not publicly online', html.includes("const existing=contacts.find(x=>key(x.name)===key(name))")]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  if (html.includes("api('/api/login-privileged'") && html.includes('rlLogoTaps.length>=5') && !html.includes('<div class="rlSpecial">')) pass('privileged login entry gesture remains intact');
  else fail('privileged login entry gesture remains intact');
} catch (error) { fail('hidden/ghost login checks', error.message); }

// Private chat window controls have distinct, non-destructive semantics.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const checks = [
    ['private X stops typing and closes only the window while preserving conversation history', html.includes("function closePrivateConversation(){stopPrivateTyping();const other=String(privateTo||'').trim();")&&html.includes('clearPrivateMediaObjectUrls();closeLayer();')],
    ['private typing is not cancelled on composer blur and server owns the timeout', html.includes('let privateTypingActive=false;function setPrivateTyping(active)') && !html.includes('onblur=\"stopPrivateTyping()\"') && !html.includes('privateTypingTimer')],
    ['private minimize preserves a restorable peer entry instead of discarding the conversation', html.includes('privateMinimizedPeer={name:other') && html.includes("a.unshift({name:privateMinimizedPeer.name") && html.includes('محادثة مصغّرة')],
    ['private contacts and members load concurrently without marking every chat as read', /Promise\.all\(\[api\('\/api\/private\/contacts'\),api\('\/api\/members'\)\]\)/.test(html) && !html.slice(html.indexOf('async function openPrivateList()'),html.indexOf('function showBlockModal')).includes('/api/private/read-all')],
    ['conversation deletion remains an explicit action in the private contacts list', html.includes('onclick="event.stopPropagation();hidePrivate(') && html.includes("api('/api/private/hide'")]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('private conversation control regression checks', error.message); }

// Navigation uses a lightweight rooms payload and welcome cards precede room history.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const membershipSource = fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8');
  const html = fs.readFileSync(mainPath, 'utf8');
  const joinStart = membershipSource.indexOf("socket.emit('room-joined', { room });");
  const welcomeAt = membershipSource.indexOf('if (!welcomeSentSessions.has(sid))', joinStart);
  const historyAt = membershipSource.indexOf("socket.emit('history'", joinStart);
  const checks = [
    ['room navigation has a dedicated lightweight authenticated rooms endpoint', chatReadRoutesSource.includes("app.get('/api/rooms', requireAuth") && chatReadRoutesSource.includes('visibleRooms(req.user)') && html.includes("async function openRooms(){rooms=await api('/api/rooms');")],
    ['welcome messages are emitted before room history and only once per session', joinStart>=0 && welcomeAt>joinStart && historyAt>welcomeAt && membershipSource.includes('welcomeSentSessions.add(sid)')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('navigation and welcome-order regression checks', error.message); }

// Voice rooms use one room-scoped WebRTC mesh and a single active mic-seat flow.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const disconnectSource = fs.readFileSync(path.join(root, 'lib/chat/session-disconnect.js'), 'utf8');
  const html = fs.readFileSync(mainPath, 'utf8');
  const voicePeerSource=fs.readFileSync(path.join(root,'lib/chat/voice-peer-signaling.js'),'utf8');
  const micControlSource=fs.readFileSync(path.join(root,'lib/chat/room-microphone-controls.js'),'utf8');
  const checks = [
    ['voice room uses server-authorized mic seats and emits a peer roster', micControlSource.includes("socket.emit('voice-mic-granted'") && micControlSource.includes("socket.on('request-mic'") && source.includes('registerRoomMicrophoneControls(socket') && fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('voice-peer-joined')],
    ['voice WebRTC offers are speaker-authorized while answers/ICE include room listeners', voicePeerSource.includes("socket.on('voice-peer-offer'") && voicePeerSource.includes("socket.on('voice-peer-answer'") && voicePeerSource.includes("socket.on('voice-peer-ice'") && voicePeerSource.includes('speakers?.has(sid)') && voicePeerSource.includes('members?.has(d.to)') && voicePeerSource.includes('activeVoicePairs')],
    ['room-mic signaling has a separate rate limit from private calls', source.includes('const voiceSignalWindows = new Map()') && source.includes('function allowVoiceSignal(sid)') && voicePeerSource.includes("socket.on('voice-peer-offer',d=>") && voicePeerSource.includes('allowVoiceSignal(sid)') && disconnectSource.includes('voiceSignalWindows.delete(sid)')],
    ['voice peers are removed on room leave and disconnect', fs.readFileSync(path.join(root,'lib/chat/room-runtime.js'),'utf8').includes("socketBySession(peerSessionId)?.emit('voice-peer-left'") && fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8').includes("socket.on('disconnect'")],
    ['client captures microphone audio and creates room peer connections', html.includes('navigator.mediaDevices.getUserMedia({audio:') && html.includes('new RTCPeerConnection') && html.includes("'voice-peer-offer'" )],
    ['lowering a room mic removes only the outgoing audio track and preserves listening peer connections', html.includes('function stopRoomMicrophone()') && html.includes('sender.replaceTrack(null)') && html.includes('voiceRequestPending=true') && html.includes('voiceMicRequestId') && html.includes("socket.on('voice-mic-lowered',()=>stopRoomMicrophone())") && !html.includes("socket.on('voice-mic-lowered',()=>{micRaised=false;closeVoiceAudio()})")],
    ['voice room layout uses circular mic seats and the reference room-create microphone toggle', html.includes('border-radius:50%!important') && html.includes('id="publicRoomMics" type="number" min="1" max="20" value="5"') && html.includes('id="rmicEnabled" type="checkbox"') && html.includes('mics:5')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('voice-room regression checks', error.message); }

// Entry identity and five-minute global-ban feedback must be enforced consistently.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const authSource = fs.readFileSync(path.join(root, 'lib/auth/entry-routes.js'), 'utf8');
  const html = fs.readFileSync(mainPath, 'utf8');
  const routes = ['/api/register','/api/login','/api/login-privileged','/api/guest'];
  const checks = [
    ['registration rejects existing accounts and reserves the legacy admin display identity', source.includes('function nameTaken(name)') && source.includes("n==='owner'||n==='admin'") && source.includes('!!findUserKey(n)||!!findGuestKey(n)') && authSource.includes('nameTaken(name) && !ownerRequested') && authSource.includes('likes: 0,') && !authSource.includes("likes: keyName(name) === 'admin' ? 999999 : 0")],
    ['guest entry rejects names already held by members or guests', authSource.includes("app.post('/api/guest'") && authSource.includes('if (nameTaken(name)) return res.status(409)')],
    ['all entry routes return remaining global-ban time', routes.every(route => { const start=authSource.indexOf("app.post('"+route+"',"), end=authSource.indexOf('\n  });',start); const block=start>=0&&end>start?authSource.slice(start,end):''; return !!block&&block.includes('globalBanResponse(res, name, requestClientIp(req))'); })],
    ['global-ban response calculates remaining minutes and seconds from stored expiry', source.includes('function globalBanStatus(name,ip,now=Date.now())') && source.includes('remainingSeconds:totalSeconds') && source.includes('remainingText') && source.includes('GLOBAL_BAN_ACTIVE')],
    ['login forms show actionable errors without leaving the entry screen', html.includes('async function doRegister()') && html.includes('async function doLogin()') && html.includes('async function doGuest()') && html.includes("document.getElementById('ln')?.focus()") && html.includes('الوقت المتبقي|دقيقة|ثانية|الاسم موجود')],
    ['duplicate-name response uses the requested exact Arabic message', authSource.includes("error: 'هذا الاسم موجود'") && !authSource.includes('هذا الاسم موجود بالفعل، اختار اسماً آخر')],
    ['forced global-ban return displays the remaining time on the entry page', source.includes("...(banned?(globalBanStatus(n,'')||{}):{})") && html.includes("d?.remainingText?' · الوقت المتبقي: '+d.remainingText:''") && html.includes('if(message)showLoginFeedback(message)')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  const banFn = source.match(/function globalBanStatus\(name,ip,now=Date\.now\(\)\)\{[\s\S]*?\n\}/);
  if (!banFn) throw new Error('globalBanStatus not found');
  const context = { db:{globalBans:{ali:{until:160000}},globalIpBans:{'1.2.3.4':{until:190000}}}, keyName:x=>String(x||'').toLowerCase(), normalizeIp:x=>String(x||'').toLowerCase(), save(){}, Date:{now:()=>100000} };
  vm.createContext(context); vm.runInContext(`${banFn[0]}\nglobalThis.checkBan=globalBanStatus;`,context);
  const named=context.checkBan('ali','',100000), ip=context.checkBan('other','1.2.3.4',100000);
  if(named?.remainingSeconds===60 && ip?.remainingSeconds===90) pass('remaining-ban timer runtime fixtures cover name and IP bans');
  else fail('remaining-ban timer runtime fixtures',JSON.stringify({named,ip}));
} catch(error) { fail('entry and ban regression checks',error.message); }

// Ensure every supported text-send transport applies the server-side chat filter.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const publicHandlers = fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
  const httpStart = publicHandlers.indexOf("app.post('/api/message'");
  const httpEnd = publicHandlers.indexOf('return { routes: 1 }', httpStart);
  const httpRoute = httpStart >= 0 && httpEnd > httpStart ? [publicHandlers.slice(httpStart, httpEnd)] : null;
  const socketStart = publicHandlers.indexOf("socket.on('send-message'");
  const socketEnd = publicHandlers.indexOf('return { registered: true }', socketStart);
  const socketRoute = socketStart >= 0 && socketEnd > socketStart ? [publicHandlers.slice(socketStart, socketEnd)] : null;
  const privateMessageSource = fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8');
  const privateRoute = [privateMessageSource];
  if (httpRoute && httpRoute[0].includes('blockedChatTerm(text)') && httpRoute[0].includes('.slice(0, 2000)')) pass('HTTP room messages enforce chat filter and 2000-character limit');
  else fail('HTTP room messages enforce chat filter and 2000-character limit');
  if (httpRoute && httpRoute[0].includes('globalBanResponse(res, user.name, requestClientIp(req))') && httpRoute[0].indexOf('globalBanResponse') < httpRoute[0].indexOf('const room')) pass('HTTP room messages reject global bans before room checks or message creation');
  else fail('HTTP room messages reject global bans before message creation');
  if (socketRoute && socketRoute[0].includes('blockedChatTerm(text)')) pass('Socket room messages enforce chat filter');
  else fail('Socket room messages enforce chat filter');
  if (privateRoute[0].includes('blockedChatTerm(text)')) pass('private messages enforce chat filter');
  else fail('private messages enforce chat filter');
  if (socketRoute && socketRoute[0].includes('globalBanned(user.name, socketClientIp(socket))') && socketRoute[0].includes('لا يمكنك الكتابة أثناء الحظر العام')) pass('public room messages recheck global bans at send time, not only on room join');
  else fail('public room messages recheck global bans at send time');
  if (httpRoute && httpRoute[0].includes('roomMessageRateLimitError(sessionId, text)') && socketRoute && socketRoute[0].includes('roomMessageRateLimitError(sid, text)')) pass('HTTP and Socket.IO public messages share the same anti-spam policy');
  else fail('HTTP and Socket.IO public messages share the same anti-spam policy');
  if (httpRoute && httpRoute[0].includes('isCurrentSessionSocket(socket)') && httpRoute[0].includes("keyName(socket.data?.user?.name || '') === keyName(user.name)")) pass('HTTP fallback requires the current socket and matching authenticated account');
  else fail('HTTP fallback requires the current socket and matching authenticated account');
  if (socketRoute && socketRoute[0].includes("String(data?.text || '').trim().slice(0, 2000)") && socketRoute[0].includes('roomMessageRateLimitError')) pass('Socket.IO normalizes the same 2000-character message before anti-spam and filtering');
  else fail('Socket.IO normalizes the same 2000-character message before anti-spam and filtering');
} catch (error) { fail('chat filter route checks', error.message); }

// Exercise the shared public-room anti-spam policy independently of either transport.
try {
  const {createChatMessagePolicy}=require('./lib/chat/message-policy');
  let enabled=true;
  const policy=createChatMessagePolicy({getChatFilter:()=>({}),getAntiSpamConfig:()=>({enabled})});
  const firstSeven=Array.from({length:7},(_,i)=>policy.roomMessageRateLimitError('session-a','message-'+i,1000)).every(x=>x==='');
  const eighth=!!policy.roomMessageRateLimitError('session-a','message-8',1000);
  const repeats=Array.from({length:3},()=>policy.roomMessageRateLimitError('session-b','same text',1000)).every(x=>x==='')&&!!policy.roomMessageRateLimitError('session-b','same text',1000);
  const reset=policy.roomMessageRateLimitError('session-a','after-window',7001)==='';
  enabled=false;
  if(firstSeven&&eighth&&repeats&&reset&&policy.roomMessageRateLimitError('session-c','disabled',8000)==='')pass('shared room anti-spam policy enforces burst/repeat limits and resets its five-second window');
  else fail('shared room anti-spam runtime fixture',JSON.stringify({firstSeven,eighth,repeats,reset}));
} catch (error) { fail('shared room anti-spam runtime fixture', error.message); }

// Upload hardening: whitelist client MIME values, derive safe stored extensions,
// apply smaller image limits, and clean files rejected by post-upload policy checks.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const personalBannerRoutes = fs.readFileSync(path.join(root, 'lib/profile/personal-banner-routes.js'), 'utf8');
  const selfProfileRoutes = fs.readFileSync(path.join(root, 'lib/profile/self-profile-routes.js'), 'utf8');
  const roomRoutes = fs.readFileSync(path.join(root, 'lib/admin/room-administration-routes.js'), 'utf8');
  const checks = [
    ['upload extension lookup normalizes MIME casing exactly like the allow-list filter', source.includes("SAFE_UPLOAD_TYPES[String(file.mimetype||'').toLowerCase()]") && source.includes('Object.hasOwn(SAFE_UPLOAD_TYPES,String(file.mimetype||\'\').toLowerCase())') && !source.includes("path.extname(file.originalname||'')")],
    ['general upload size is capped at 50 MB', source.includes('fileSize:50*1024*1024')],
    ['image upload size is capped at 8 MB', source.includes('fileSize:8*1024*1024')],
    ['image endpoints use image-only upload middleware', ((source.match(/uploadImage\.single\('file'\)/g)||[]).length+(personalBannerRoutes.match(/uploadImage\.single\('file'\)/g)||[]).length+(selfProfileRoutes.match(/uploadImage\.single\('file'\)/g)||[]).length+(roomRoutes.match(/uploadImage\.single\('file'\)/g)||[]).length) >= 3],
    ['rejected uploads are removed from disk', source.includes('function removeUploadedFile(file)') && source.includes('removeUploadedFile(req.file)')],
    ['upload errors return controlled JSON responses', source.includes('err instanceof multer.MulterError') && source.includes('status(415)')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('upload security checks', error.message); }


// Upload cleanup must be confined to direct Multer children of UP_DIR.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const fn=source.match(/function removeUploadedFile\(file\)\{[\s\S]*?\n\}/)?.[0];
  const contains=source.match(/function containsStoredUrl\(value,url,seen=new Set\(\)\)\{[\s\S]*?\n\}/)?.[0];
  if(!fn||!contains)throw new Error('upload cleanup or database reference scanner not found');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-upload-cleanup-'));
  try {
    const uploads=path.join(temp,'uploads'),protectedDir=path.join(temp,'private-media');
    fs.mkdirSync(uploads);fs.mkdirSync(protectedDir);
    const referenced=path.join(uploads,'referenced.jpg');
    const orphan=path.join(uploads,'orphan.jpg');
    const protectedFile=path.join(protectedDir,'protected.jpg');
    for(const file of [referenced,orphan,protectedFile])fs.writeFileSync(file,'keep-or-delete');
    const context={fs,path,UP_DIR:uploads,db:{profiles:{member:{avatar:'/uploads/referenced.jpg'}}},console:{warn:()=>{}}};
    vm.createContext(context);
    vm.runInContext(contains+'\n'+fn,context);
    context.removeUploadedFile({path:referenced});
    context.removeUploadedFile({path:orphan});
    context.removeUploadedFile({path:protectedFile});
    assert.equal(fs.existsSync(referenced),true,'database-referenced upload must remain');
    assert.equal(fs.existsSync(orphan),false,'unreferenced upload inside UP_DIR should be removed');
    assert.equal(fs.existsSync(protectedFile),true,'file outside UP_DIR must never be removed');
    pass('upload cleanup is confined to unreferenced files directly inside UP_DIR');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
} catch(error) { fail('upload cleanup path-boundary regression checks',error.message); }

try {
  const wallRoutes = fs.readFileSync(path.join(root, 'lib/chat/wall-routes.js'), 'utf8');
  const wallLikeStart = wallRoutes.indexOf("app.post('/api/wall/like'");
  const wallLikeEnd = wallRoutes.indexOf("app.post('/api/admin/wall/control'", wallLikeStart);
  const wallLike = wallRoutes.slice(wallLikeStart, wallLikeEnd);
  if (wallLikeStart >= 0 && wallLike.includes('p.likedBy.some') && wallLike.includes('p.likedBy.push') && wallLike.includes('liked:false')) pass('wall likes are unique per account and repeat requests are idempotent');
  else fail('wall likes are unique per account');
} catch (error) { fail('wall-like protection checks', error.message); }

// Chat identity is independent from visual rank and browser translation; likes remain intact.
try {
  const client = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const history = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource).match(/function roomHistoryWithAnnouncements\([\s\S]*?\n}\nasync function publishAnnouncement/);
  if (client.includes('translate="no"') && client.includes('rimazIdentityName notranslate') && client.includes("nameEl.setAttribute('translate','no')")) pass('chat display names are protected from browser translation');
  else fail('chat display names are protected from browser translation');
  if (!client.includes("m.likes>=500?'<span class=\"badge\">500+</span>'")) pass('500+ likes badge is removed from chat message headers');
  else fail('500+ likes badge is removed from chat message headers');
  if (history && history[0].includes('displayName:displayName(item.from)') && history[0].includes('profile:currentProfile')) pass('room history resolves current account name and rank profile for old messages');
  else fail('room history resolves current account name and rank profile for old messages');
} catch (error) { fail('chat identity regression checks', error.message); }


if (html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(match => !/type=["']application\/ld\+json["']/i.test(match[1]))
    .map(match => match[2]).filter(source => source.trim());
  if (!scripts.length) fail('inline browser scripts found');
  else {
    let valid = true;
    scripts.forEach((source, index) => {
      try { new vm.Script(source, { filename: `index.html:inline-script-${index + 1}` }); }
      catch (error) { valid = false; fail(`inline browser script ${index + 1} syntax`, error.message); }
    });
    if (valid) pass(`${scripts.length} inline browser script(s) compile`);
  }
}

// SEO and crawler behavior is covered by focused module tests; keep composition wiring guarded here.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const seoSource = fs.readFileSync(path.join(root, 'lib/http/seo-routes.js'), 'utf8');
  if (!source.includes("registerCrawlerRoutes(app, PUBLIC_SITE_URL)") || !source.includes("const sendSeoIndex = createSeoIndexHandler(")) {
    throw new Error('server composition must register the extracted crawler and homepage handlers');
  }
  if (!seoSource.includes('Disallow: /api/') || !seoSource.includes('Disallow: /socket.io/') || !seoSource.includes('Disallow: /private-media/')) {
    throw new Error('robots.txt must continue excluding private application endpoints');
  }
  if (!html.includes('id="siteTagline" maxlength=300')) throw new Error('SEO description limit is not consistently 300 characters');
  pass('SEO and crawler handlers are isolated and registered through the application composition root');
} catch (error) { fail('SEO route module integration', error.message); }


// Admin member changes must not leave memory ahead of durable storage after a failed save.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + announcementRoutesSource);
  const messageStart=source.indexOf("app.delete('/api/admin/message/:id'");
  const profileStart=source.indexOf("app.patch('/api/admin/profile/:name'");
  const statsStart=source.indexOf("app.patch('/api/admin/member-stats/:name'");
  const avatarStart=source.indexOf("app.delete('/api/admin/avatar/:name'");
  const messageEnd=announcementRoutesSource.indexOf("\n  });",announcementRoutesSource.indexOf("app.delete('/api/admin/message/:id'"));
  const message=announcementRoutesSource.slice(announcementRoutesSource.indexOf("app.delete('/api/admin/message/:id'"),messageEnd+5);
  const messageCompact=message.replace(/\s+/g,'');
  const profile=source.slice(profileStart,statsStart);
  const stats=source.slice(statsStart,avatarStart);
  const avatar=memberProfileRoutesSource.slice(memberProfileRoutesSource.indexOf("app.delete('/api/admin/avatar/:name'"),memberProfileRoutesSource.indexOf("app.post('/api/admin/profile/status'"));
  const checks=[
    ['admin message deletion restores the original collection on save failure and cleans media only after commit',messageCompact.includes('previousMessages=db.messages')&&messageCompact.includes('removed=(db.messages||[]).filter')&&messageCompact.includes('catch(error){db.messages=previousMessages')&&messageCompact.includes('withChatPersistenceTransaction(async()=>')&&messageCompact.includes('awaitsaveAsync()')&&messageCompact.indexOf('await saveAsync()')<messageCompact.indexOf('removePublicUploadIfUnreferenced(message.media.url)')&&messageCompact.indexOf('removePublicUploadIfUnreferenced(message.media.url)')<messageCompact.indexOf("io.emit('message-deleted'")],
    ['admin profile updates validate all fields before mutation and restore the full profile on save failure',profile.includes('const updates = {}')&&profile.indexOf('for (const [field, label]')<profile.indexOf('Object.assign(current, updates)')&&profile.includes('for (const key of Object.keys(current)) delete current[key]')&&profile.includes('Object.assign(current, previous)')&&profile.includes('withChatPersistenceTransaction(async () =>')&&profile.includes('await saveAsync()')],
    ['admin likes and points changes restore the prior value on save failure and emit only after commit',stats.includes('const previous = target[field];')&&stats.includes('target[field] = value;')&&stats.includes('catch (error) {')&&stats.includes('target[field] = previous;')&&stats.includes('withChatPersistenceTransaction(async () =>')&&stats.includes('await saveAsync()')&&stats.indexOf('await saveAsync()')<stats.indexOf("io.emit('likes-changed'")],
    ['admin avatar deletion saves the profile first and removes only an unreferenced upload after commit',avatar.includes('withChatPersistenceTransaction(async () =>')&&avatar.includes('await saveAsync()')&&avatar.indexOf('await saveAsync()')<avatar.indexOf('removePublicUploadIfUnreferenced(result.previous)')&&avatar.includes('current.avatar = previous;')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('admin member mutation transaction checks',error.message); }


// Room moderation, ignore lists, and notification-read state must roll back on failed persistence.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const selfProfileRoutes=fs.readFileSync(path.join(root,'lib/profile/self-profile-routes.js'),'utf8');
  const selfProfileCompact=selfProfileRoutes.replace(/\s+/g,'');
  const roomModeration=fs.readFileSync(path.join(root,'lib/admin/room-moderation-routes.js'),'utf8');
  const roomModerationCompact=roomModeration.replace(/\s+/g,'');
  const roomStart=roomModerationCompact.indexOf('asyncfunctionroomAction(type,req,res){');
  const roomEnd=roomModerationCompact.indexOf("app.post('/api/admin/kick'",roomStart);
  const room=roomModerationCompact.slice(roomStart,roomEnd);
  const unmuteStart=roomModerationCompact.indexOf("app.post('/api/admin/unmute'");
  const unmute=roomModerationCompact.slice(unmuteStart,roomStart);
  const unbanStart=roomModerationCompact.indexOf("app.post('/api/admin/unban'");
  const unban=roomModerationCompact.slice(unbanStart);
  const ignoreStart=selfProfileCompact.indexOf("app.post('/api/ignore'");
  const ignore=selfProfileCompact.slice(ignoreStart,selfProfileCompact.indexOf("app.post('/api/profile',",ignoreStart));
  const notificationRoutes=fs.readFileSync(path.join(root,'lib/profile/notification-routes.js'),'utf8');
  const notify=notificationRoutes.replace(/\s+/g,'');
  const checks=[
    ['room mute/ban operations serialize durable commits, restore original lists on failure, and disconnect only after commit',room.includes('withChatPersistenceTransaction(async()=>')&&room.includes('previousRoom=Array.isArray(db[type][room])?db[type][room].slice():db[type][room]')&&room.includes('catch(error){if(hadRoom)db[type][room]=previousRoom;elsedeletedb[type][room]')&&room.includes('awaitsaveAsync()')&&room.indexOf('awaitsaveAsync()')<room.indexOf('for(const[sid,user]ofsocketUsers)')],
    ['unmute and unban serialize durable commits and preserve the previous list when saving fails',unmute.includes('withChatPersistenceTransaction(async()=>')&&unmute.includes('awaitsaveAsync()')&&unmute.includes('if(had)db.roomMutes[room]=previous')&&unban.includes('withChatPersistenceTransaction(async()=>')&&unban.includes('awaitsaveAsync()')&&unban.includes('if(had)db.roomBans[room]=previous')],
    ['ignore-list toggles replace a copied map and restore the original map on save failure',ignore.includes('constprevious=db.ignored;constnext={...(db.ignored||{})')&&ignore.includes('catch(error){if(previous===undefined)deletedb.ignored;elsedb.ignored=previous')],
    ['notification read-all restores the previous unread list if save fails',notify.includes('consthad=Object.prototype.hasOwnProperty.call(db.notifications,key);')&&notify.includes('constprevious=db.notifications[key];')&&notify.includes('catch(error){if(had)db.notifications[key]=previous;elsedeletedb.notifications[key]')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('room moderation and chat state transaction checks',error.message); }


// Likes, gifts, profile settings, and wall administration commit before notifying clients.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const selfProfileRoutes=fs.readFileSync(path.join(root,'lib/profile/self-profile-routes.js'),'utf8');
  const selfProfileCompact=selfProfileRoutes.replace(/\s+/g,'');
  const disconnectSource=fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8');
  const wallRoutes=fs.readFileSync(path.join(root,'lib/chat/wall-routes.js'),'utf8');
  const likeRoutes=fs.readFileSync(path.join(root,'lib/profile/like-routes.js'),'utf8');
  const likeRoutesCompact=likeRoutes.replace(/\s+/g,'');
  const likeStart=likeRoutesCompact.indexOf("app.post('/api/like'");
  const grantStart=likeRoutesCompact.indexOf("app.post('/api/admin/grant-like'");
  const resetStart=likeRoutesCompact.indexOf("app.post('/api/admin/reset-likes'");
  const giftStart=giftRoutesSource.indexOf("app.post('/api/admin/gift'");
  const giftDeleteStart=giftRoutesSource.indexOf("app.post('/api/admin/gift/delete'");
  const wallStart=wallRoutes.indexOf("app.post('/api/admin/wall/control'");
  const profileStart=selfProfileCompact.indexOf("app.post('/api/profile',requireAuth,async(req,res)=>{");
  const avatarStart=selfProfileCompact.indexOf("app.post('/api/profile/avatar',requireAuth,");
  const like=likeRoutesCompact.slice(likeStart,grantStart),grant=likeRoutesCompact.slice(grantStart,resetStart),reset=likeRoutesCompact.slice(resetStart),gift=giftRoutesSource.slice(giftStart,giftDeleteStart),giftDelete=giftRoutesSource.slice(giftDeleteStart,giftRoutesSource.indexOf("\n  app.post('/api/admin/gifts/catalog/upload'",giftDeleteStart)),wall=wallRoutes.slice(wallStart,wallRoutes.indexOf("\n  app.post('/api/notify'",wallStart)),profile=selfProfileCompact.slice(profileStart,avatarStart);
  const notifyStart=source.indexOf('function notify(name,item)');
  const notifyEnd=source.indexOf('\nfunction protectedOwnerAccountName()',notifyStart);
  const notifyBlock=source.slice(notifyStart,notifyEnd);
  const notificationRoutes=fs.readFileSync(path.join(root,'lib/profile/notification-routes.js'),'utf8');
  const notificationRead=notificationRoutes.replace(/\s+/g,'');
  const checks=[
    ['notifications commit through the serialized asynchronous persistence queue and roll back on failure',notifyStart>=0&&notifyBlock.includes('withChatPersistenceTransaction(async()=>')&&notifyBlock.includes('await saveAsync()')&&notifyBlock.includes('if(had)db.notifications[name]=previous')],
    ['notification read-state commits asynchronously and restores the prior state on failure',notificationRead.includes('withChatPersistenceTransaction(async()=>')&&notificationRead.includes('awaitsaveAsync()')&&notificationRead.includes('if(had)db.notifications[key]=previous')],
    ['member likes serialize their rate-limit and count mutation before durable async commit',like.includes('withChatPersistenceTransaction(async()=>')&&like.includes('awaitsaveAsync()')&&like.includes('if(previousLastLike)db.lastLike[key]=previousLastLike')&&like.includes('if(result.error)returnres.status(500)')],
    ['admin like grants persist asynchronously and restore the previous count on failure',grant.includes('withChatPersistenceTransaction(async()=>')&&grant.includes('awaitsaveAsync()')&&grant.includes('target.likes=previous')],
    ['admin like resets restore the previous count when saving fails',reset.includes('catch(error){target.likes=previous')],
    ['sending/deleting gifts preserve VIP membership and roll back only gift records on failed saves',gift.includes('previousGifts=p.gifts')&&!gift.includes('vipManualUntil')&&gift.includes("logger.error('Admin gift send save failed:'")&&giftDelete.includes('catch(error){p.gifts=previousGifts')&&giftDelete.includes('withChatPersistenceTransaction(async()=>')&&giftDelete.includes('await saveAsync()')],
    ['wall stop/restart/clear/delete serialize durable commits and restore previous state on failure',wall.includes('withChatPersistenceTransaction(async()=>')&&wall.includes('await saveAsync()')&&wall.includes('db.wallEnabled=previous')&&wall.includes('db.wall=previous')&&wall.includes('تعذر حفظ حالة الحائط')],
    ['member profile settings validate before mutation and restore the profile on save failure',profile.includes('constuser=req.user;constcurrent=profile(user.name);constupdates={}')&&profile.indexOf('constprevious={...current};Object.assign(current,updates)')>profile.indexOf('if(req.body.displayName!==undefined)')&&profile.includes('catch(error){for(constkeyofObject.keys(current))deletecurrent[key];Object.assign(current,previous)')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('likes gifts profile and wall transaction checks',error.message); }


// Member-card moderation actions persist bans, mutes, likes, VIP and gifts before side effects.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const route=memberActionRoutesSource;
  const globalBan=route.slice(route.indexOf("if(action==='global-ban')"),route.indexOf("\n  const target="));
  const grant=route.slice(route.indexOf("if(action==='grant-like')"),route.indexOf("if(action==='reset-likes')"));
  const reset=route.slice(route.indexOf("if(action==='reset-likes')"),route.indexOf("if(action==='grant-vip')"));
  const vip=route.slice(route.indexOf("if(action==='grant-vip')"),route.indexOf("if(action==='gift')"));
  const gift=route.slice(route.indexOf("if(action==='gift')"),route.indexOf("if(action==='kick')"));
  const ban=route.slice(route.indexOf("if(action==='ban')"),route.indexOf("if(action==='mute')"));
  const mute=route.slice(route.indexOf("if(action==='mute')"));
  const checks=[
    ['global ban restores both name/IP ban maps and notifies only after save',globalBan.includes('previousGlobalBans=db.globalBans,previousGlobalIpBans=db.globalIpBans')&&globalBan.includes('catch(error){if(previousGlobalBans===undefined)delete db.globalBans')&&globalBan.includes('withChatPersistenceTransaction(async()=>')&&globalBan.includes('await saveAsync()')&&globalBan.indexOf('await saveAsync()')<globalBan.indexOf("emitToUser(n,'admin-action-notice'")],
    ['member-card like and reset actions restore the old count after failed save',grant.includes('catch(error){target.likes=previous')&&reset.includes('catch(error){target.likes=previous')],
    ['member-card VIP grants preserve existing gifts and catalogue gifts preserve independent VIP membership',vip.includes('withChatPersistenceTransaction(async()=>')&&vip.includes('await saveAsync()')&&vip.includes('p.vipManualUntil=until')&&!vip.includes('p.gifts=[]')&&vip.includes('catch(error){if(hadVipUntil)p.vipManualUntil=previousVipUntil')&&gift.includes('withChatPersistenceTransaction(async()=>')&&gift.includes('await saveAsync()')&&gift.includes('previousGifts=p.gifts')&&!gift.includes('delete p.vipManualUntil')&&gift.includes('catch(error){if(hadGifts)p.gifts=previousGifts')],
    ['member-card room ban/mute restore room lists and notify only after save',ban.includes('catch(error){if(hadRoom)db.roomBans[room]=previousRoom')&&ban.includes('withChatPersistenceTransaction(async()=>')&&ban.includes('await saveAsync()')&&ban.indexOf('await saveAsync()')<ban.indexOf("emitToUser(n,'admin-action-notice'")&&mute.includes('withChatPersistenceTransaction(async()=>')&&mute.includes('await saveAsync()')&&mute.includes('catch(error){if(hadRoom)db.roomMutes[room]=previousRoom')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('member-card moderation transaction checks',error.message); }


// Upload replacement/deletion must not unlink a file while another database record still references it.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const roomRoutes=fs.readFileSync(path.join(root,'lib/admin/room-administration-routes.js'),'utf8');
  const personalBannerRoutes=fs.readFileSync(path.join(root,'lib/profile/personal-banner-routes.js'),'utf8');
  const selfProfileRoutes=fs.readFileSync(path.join(root,'lib/profile/self-profile-routes.js'),'utf8');
  const wallRoutes=fs.readFileSync(path.join(root,'lib/chat/wall-routes.js'),'utf8');
  const adRoutes=fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8');
  const controlCenterRoutes=fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8');
  const announcementRoutes=fs.readFileSync(path.join(root,'lib/admin/announcement-routes.js'),'utf8');
  const roomModeration=fs.readFileSync(path.join(root,'lib/admin/room-moderation-routes.js'),'utf8');
  const routes=[
    ["app.delete('/api/admin/avatar/:name'", "app.post('/api/admin/profile/status'"],
    ["app.delete('/api/admin/rank-art/:id'", "// Chat/rank banners"],
    ["app.post('/api/admin/chat-banners/:rank'", "app.put('/api/admin/member-decoration'"],
    ["app.delete('/api/admin/ads/:id'", "app.get('/api/public/ads'"],
    ["app.post('/api/admin/gifts/catalog/delete'", "app.post('/api/admin/gift-vip'"],
    ["app.post('/api/admin/room/:id/image'", "app.post('/api/rooms/:id/image'"],
    ["app.post('/api/rooms/:id/image'", "async function clearRoomImage"],
    ["async function clearRoomImage", "app.delete('/api/admin/room/:id/image'"],
    ["app.post('/api/profile/avatar'", "app.delete('/api/profile/avatar'"],
    ["app.delete('/api/profile/avatar'", "module.exports"],
    ["app.post('/api/profile/banner'", "app.delete('/api/profile/banner'"],
    ["app.delete('/api/profile/banner'", "module.exports"]
  ];
  const missing=routes.filter(([start,end])=>{let routeSource=source;if(start.includes('/api/admin/avatar'))routeSource=memberProfileRoutesSource;else if(start.includes('/api/admin/ads'))routeSource=adRoutes;else if(start.includes('/api/admin/gifts/catalog'))routeSource=giftRoutesSource;else if(start.includes('/api/profile/banner'))routeSource=personalBannerRoutes;else if(start.includes('/api/profile/avatar'))routeSource=selfProfileRoutes;else if(start.includes('/api/admin/room')||start.includes('/api/rooms/:id/image')||start.includes('clearRoomImage'))routeSource=roomRoutes;const a=routeSource.indexOf(start),b=routeSource.indexOf(end,a);return a<0||b<0||!routeSource.slice(a,b).includes('removePublicUploadIfUnreferenced(');});
  const chatBannerDeleteStart=source.indexOf("app.delete('/api/admin/chat-banners/:rank'");
  const chatBannerDelete=source.slice(chatBannerDeleteStart,source.indexOf("app.put('/api/admin/member-decoration'",chatBannerDeleteStart));
  const helper=source.slice(source.indexOf('function removePublicUploadIfUnreferenced('),source.indexOf('\n}',source.indexOf('function removePublicUploadIfUnreferenced('))+2);
  const wallStart=wallRoutes.indexOf("app.post('/api/admin/wall/control'");
  const wallEnd=wallRoutes.indexOf("\n  });",wallStart);
  const wallControl=wallRoutes.slice(wallStart,wallEnd);
  const chatTools=chatToolsRoutesSource;
  const ok=missing.length===0&&chatBannerDelete.includes('removePublicUploadIfUnreferenced(result.previous.url)')&&helper.includes("value.startsWith('/uploads/')")&&helper.includes('containsStoredUrl(db,value)')&&helper.includes('path.basename')&&wallControl.includes('removedPosts=previous.filter(post=>!db.wall.includes(post))')&&wallControl.indexOf('await saveAsync()')<wallControl.indexOf('removePublicUploadIfUnreferenced(post.media.url)')&&wallControl.split('removePublicUploadIfUnreferenced(post.media.url)').length===2&&chatTools.includes('for(const item of (result.oldM||[]))if(item?.icon?.startsWith(\'/uploads/\'))removePublicUploadIfUnreferenced(item.icon)')&&chatTools.includes('withChatPersistenceTransaction(async()=>')&&chatTools.indexOf('await saveAsync()')<chatTools.indexOf('removePublicUploadIfUnreferenced(item.icon)');
  if(ok)pass('media replacement/deletion uses reference-aware upload cleanup and protects shared files');
  else fail('reference-aware upload cleanup',JSON.stringify({missing,helper}));
} catch(error) { fail('reference-aware upload cleanup checks',error.message); }


// Authentication session creation is asynchronous; notification writes keep their rollback contract while expired bans defer cleanup.
;(async()=>{
 try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  // Session rollback is exercised against the extracted service below.
  const notifyFn=source.match(/function notify\(name,item\)\{[\s\S]*?\n\}/)?.[0];
  const roomFn=source.match(/function roomBanned\(name,room\)\{[\s\S]*?\n\}/)?.[0];
  const globalFn=source.match(/function globalBanStatus\(name,ip,now=Date\.now\(\)\)\{[\s\S]*?\n\}/)?.[0];
  if(!notifyFn||!roomFn||!globalFn)throw new Error('transaction helper source missing: '+JSON.stringify({notify:!!notifyFn,room:!!roomFn,global:!!globalFn}));
  const { createSessionCreator }=require(path.join(root,'lib/auth/session-creator'));
  const sessionState={sessions:new Map(),db:{sessions:{}},cleanupScheduled:false};
  const sessionCreator=createSessionCreator({
    sessions:sessionState.sessions,getDatabase:()=>sessionState.db,
    randomBytes:()=>({toString:()=> 'sid-1'}),getMemberNumber:()=>7,now:()=>100,
    cancelPrivateConversationCleanup:()=>{},
    schedulePrivateConversationCleanup:()=>{sessionState.cleanupScheduled=true;},
    saveAsync:async()=>{throw new Error('disk failure');},logger:{error:()=>{}}
  });
  let sessionThrew=false;try{await sessionCreator.createSession('member','member');}catch{sessionThrew=true;}
  const sessionRollback=sessionThrew&&sessionState.sessions.size===0&&!Object.hasOwn(sessionState.db.sessions,'sid-1')&&sessionState.cleanupScheduled;
  const notifications={member:[{id:'old'}]},previousNotifications=notifications.member;
  const notifyContext={db:{notifications,profiles:{member:{notificationsOpen:true}}},accountKey:x=>x,profile:name=>notifyContext.db.profiles[name]||{},isMemberNotificationsEnabled:(p,options)=>options?.force===true||p?.notificationsOpen!==false,crypto:{randomUUID:()=> 'new'},Date,withChatPersistenceTransaction:work=>Promise.resolve().then(work),saveAsync:async()=>{throw new Error('disk failure');},save:()=>{throw new Error('sync disk failure');},console:{error:()=>{},warn:()=>{}}};
  vm.createContext(notifyContext);vm.runInContext(notifyFn+';globalThis.run=notify;',notifyContext);
  const notifyRollback=await notifyContext.run('member',{text:'new'})===false&&notifyContext.db.notifications.member===previousNotifications;
  const roomList=[{name:'member',until:1}],roomContext={db:{roomBans:{public:roomList}},Date:{now:()=>100},keyName:x=>x,scheduleDeferredMaintenanceSave:()=>{roomContext.scheduled=true;},save:()=>{throw new Error('must not synchronously save');},console:{error:()=>{},warn:()=>{}}};
  vm.createContext(roomContext);vm.runInContext(roomFn+';globalThis.run=roomBanned;',roomContext);
  const roomDeferred=roomContext.run('member','public')===false&&roomContext.db.roomBans.public.length===0&&roomContext.scheduled===true;
  const nameBan={until:1},ipBan={until:1},globalContext={db:{globalBans:{member:nameBan},globalIpBans:{'1.2.3.4':ipBan}},keyName:x=>x,normalizeIp:x=>x,scheduleDeferredMaintenanceSave:()=>{globalContext.scheduled=true;},save:()=>{throw new Error('must not synchronously save');},console:{error:()=>{},warn:()=>{}}};
  vm.createContext(globalContext);vm.runInContext(globalFn+';globalThis.run=globalBanStatus;',globalContext);
  const globalDeferred=globalContext.run('member','1.2.3.4',100)===null&&!Object.hasOwn(globalContext.db.globalBans,'member')&&!Object.hasOwn(globalContext.db.globalIpBans,'1.2.3.4')&&globalContext.scheduled===true;
  if(sessionRollback&&notifyRollback&&roomDeferred&&globalDeferred)pass('session creation and notification rollback remain safe while expired bans defer persistence outside request paths');
  else fail('auth/notification/ban deferred-maintenance fixture',JSON.stringify({sessionRollback,notifyRollback,roomDeferred,globalDeferred}));
 } catch(error) { fail('auth/notification/ban transaction checks',error.stack||error.message);process.exitCode=1; }
})();
 
// Profile expiry must never perform a durable write from a read/projection path.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const profileFn=source.match(/function profile\(name\)\{[\s\S]*?\n\}/)?.[0];
  if(!profileFn)throw new Error('profile accessor was not found');
  const context={
    db:{profiles:{member:{displayName:'member',rank:'super-red',rankUntil:50,rankPreviousRole:'member',rankDurationDays:1}}},
    cleanName:value=>String(value||'').trim(),
    defaultStatus:()=> 'عضو',
    rankDefinition:()=>null,
    scheduleDeferredMaintenanceSave:reason=>{context.scheduled=(context.scheduled||[]).concat(reason);},
    Date:{now:()=>100},String
  };
  vm.createContext(context);
  vm.runInContext(profileFn+';globalThis.readProfile=profile;',context);
  const result=context.readProfile('member');
  const ok=result.rank==='none'&&!Object.hasOwn(result,'rankUntil')&&!Object.hasOwn(result,'rankPreviousRole')
    &&context.scheduled?.length===1&&context.scheduled[0]==='expired profile rank'&&!profileFn.includes('save()');
  if(ok)pass('expired rank cleanup is deferred and batched instead of synchronously saving during profile reads');
  else fail('profile expiry deferred-persistence fixture',JSON.stringify({rank:result.rank,rankUntil:result.rankUntil,scheduled:context.scheduled,hasSyncSave:profileFn.includes('save()')}));
}catch(error){fail('profile expiry deferred-persistence fixture',error.message);}

// Central admin route permissions and audit history must remain fail-closed and rollback-safe.
try {
  const permissionRouteMapSource=fs.readFileSync(path.join(root,'lib/admin/permission-route-map.js'),'utf8');
  const source=(fs.readFileSync(server,'utf8')+'\n'+permissionRouteMapSource+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const permissionRoutes=fs.readFileSync(path.join(root,'lib/admin/rank-permission-routes.js'),'utf8');
  const subscriptionRoutes=fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8');
  const adRoutes=fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8');
  const controlCenterRoutes=fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8');
  const roomModeration=fs.readFileSync(path.join(root,'lib/admin/room-moderation-routes.js'),'utf8');
  const roomModerationCompact=roomModeration.replace(/\s+/g,'');
  const mapping=source.match(/function permissionForAdminPath\(req,ALL_PERMISSION_KEYS=\[\]\)\{[\s\S]*?\n\}/)?.[0]||'';
  const guard=source.match(/function requireAdmin\(req,res,next\)\{[\s\S]*?\n\}/)?.[0]||'';
  const checks=[
    ['admin route permission map separates message deletion, announcement deletion, profile, avatar, and room operations',mapping.includes("if(p.startsWith('/api/admin/message/'))return 'messages_delete'")&&mapping.includes("if(p.startsWith('/api/admin/announcement/'))return 'announcement_delete'")&&mapping.includes("if(p.startsWith('/api/admin/profile/'))return 'profile_edit'")&&mapping.includes("if(p.startsWith('/api/admin/avatar/'))return 'avatar_delete'")&&mapping.includes("return 'room_delete'")&&mapping.includes("return 'room_lock'")],
    ['admin guard rejects missing route permission before calling the handler',guard.includes('acceptedPermissions.some(key=>hasPermission(req.user,key))')&&guard.includes('return next();')],
    ['room kick, mute, ban, unmute and unban resolve their exact permission through the central guard',mapping.includes("if(p==='/api/admin/kick')return 'kick_room'")&&mapping.includes("if(p==='/api/admin/mute')return 'mute_room'")&&mapping.includes("if(p==='/api/admin/ban')return 'ban_room'")&&roomModerationCompact.includes("app.post('/api/admin/kick',requireAdmin,")&&roomModerationCompact.includes("app.post('/api/admin/mute',requireAdmin,")&&roomModerationCompact.includes("app.post('/api/admin/ban',requireAdmin,")&&roomModerationCompact.includes("app.post('/api/admin/unmute',requireAdmin,")&&roomModerationCompact.includes("app.post('/api/admin/unban',requireAdmin,")],
    ['member-card action route selects the exact permission by action and uses the audited admin guard',mapping.includes("if(p==='/api/admin/member-action')return ({'global-kick':'global_kick'")&&mapping.includes("'grant-vip':'vip',gift:'gifts'")&&source.includes("registerMemberActionRoutes(app,")&&memberActionRoutesSource.includes("app.post('/api/admin/member-action',requireAdmin,")],
    ['smiley upload uses the central permission map and audited admin guard',mapping.includes("if(p==='/api/admin/chat-tools/smiley-upload')return 'smileys_manage'")&&source.includes("app.post('/api/admin/chat-tools/smiley-upload',requireAdmin,")&&!source.includes("app.post('/api/admin/chat-tools/smiley-upload',requirePermission(")],
    ['member likes and points edits use audited field-specific permissions',mapping.includes("if(p.startsWith('/api/admin/member-stats/'))return req.body?.field==='likes'?'grant_likes':(req.body?.field==='points'?'member_points_manage'")&&memberProfileRoutesCompact.includes("if(field==='likes'&&!hasPermission(req.user,'grant_likes'))")&&memberProfileRoutesCompact.includes("if(field==='points'&&!hasPermission(req.user,'member_points_manage'))")],
    ['member IP inspection uses the audited member_ip guard',mapping.includes("if(p.startsWith('/api/admin/member-ip/'))return 'member_ip'")&&source.includes("app.get('/api/admin/member-ip/:name' ,requireAdmin,(req,res)=>{")],
    ['direct rank assignment uses the audited rank_assign route guard',mapping.includes("if(p==='/api/admin/rank')return 'rank_assign'")&&source.includes("app.post('/api/admin/rank',requireAdmin,async(req,res)=>{")&&!source.includes("app.post('/api/admin/rank',(req,res)=>{requireAuth(req,res,()=>{")],
    ['reset-likes, gift and VIP award routes use the audited route guard',fs.readFileSync(path.join(root,'lib/profile/like-routes.js'),'utf8').includes("app.post('/api/admin/reset-likes', requireAdmin")&&giftRoutesSource.includes("app.post('/api/admin/gift',requireAdmin,")&&giftRoutesSource.includes("app.post('/api/admin/gift-vip',requireAdmin,")],
    ['member transfer and rank-permission management use audited guards',source.includes("app.post('/api/admin/move-member',requireAdmin,")&&permissionRoutes.includes("app.get('/api/admin/permissions',requireAdmin,")&&permissionRoutes.includes("app.put('/api/admin/permissions',requireAdmin,")],
    ['welcome message reads and writes use the audited welcome_manage guard',mapping.includes("if(p==='/api/admin/welcome-messages')return 'welcome_manage'")&&fs.readFileSync(path.join(root,'lib/admin/welcome-message-routes.js'),'utf8').includes("app.get('/api/admin/welcome-messages', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/welcome-message-routes.js'),'utf8').includes("app.put('/api/admin/welcome-messages', requireAdmin,")],
    ['subscription management endpoints use the audited subscriptions_manage guard',mapping.includes("if(p.startsWith('/api/admin/subscriptions'))return 'subscriptions_manage'")&&subscriptionRoutes.includes("app.get('/api/admin/subscriptions', requireAdmin,")&&subscriptionRoutes.includes("app.post('/api/admin/subscriptions/plans', requireAdmin,")&&subscriptionRoutes.includes("app.delete('/api/admin/subscriptions/plans/:id', requireAdmin,")&&subscriptionRoutes.includes("app.post('/api/admin/subscriptions/assign', requireAdmin,")&&subscriptionRoutes.includes("app.post('/api/admin/subscriptions/cancel', requireAdmin,")],
    ['ad campaign endpoints use the audited ads_manage guard',mapping.includes("if(p.startsWith('/api/admin/ads'))return 'ads_manage'")&&adRoutes.includes("app.get('/api/admin/ads', requireAdmin,")&&adRoutes.includes("app.post('/api/admin/ads', requireAdmin,")&&adRoutes.includes("app.patch('/api/admin/ads/:id', requireAdmin,")&&adRoutes.includes("app.delete('/api/admin/ads/:id', requireAdmin,")],
    ['control center endpoints use the audited control_center_manage guard',mapping.includes("if(p.startsWith('/api/admin/control-center'))return 'control_center_manage'")&&controlCenterRoutes.includes("app.get('/api/admin/control-center', requireAdmin,")&&controlCenterRoutes.includes("app.put('/api/admin/control-center', requireAdmin,")],
    ['announcement route registration injects the central hasPermission service and validates it as a function',/registerAnnouncementRoutes\(app,\s*\{[^}]*\bhasPermission\b/.test(source)&&announcementRoutesSource.includes("typeof hasPermission !== 'function'")],
    ['site settings route registration injects the central hasPermission service',/registerSiteSettingsRoutes\(app,\s*\{[^}]*\bhasPermission\b/.test(source)],
    ['central admin guard accepts any one of an explicitly mapped permission set',source.includes('const acceptedPermissions=Array.isArray(permission)?permission:[permission]')&&source.includes('acceptedPermissions.some(key=>hasPermission(req.user,key))')],
    ['rank artwork and rank-list reads preserve their distinct OR permissions under audited guards',mapping.includes("if(p==='/api/admin/rank-art')return ['rank_art_manage','member_decoration_manage']")&&mapping.includes("if(p==='/api/admin/ranks')return ['rank_assign','rank_art_manage','member_decoration_manage']")&&source.includes("app.get('/api/admin/rank-art',requireAdmin,")&&source.includes("app.get('/api/admin/ranks' ,requireAdmin,")],
    ['rank artwork writes and chat-banner routes use their exact audited permissions',mapping.includes("if(p.startsWith('/api/admin/rank-art/'))return 'rank_art_manage'")&&mapping.includes("if(p.startsWith('/api/admin/chat-banners'))return 'chat_banners_manage'")&&source.includes("app.post('/api/admin/rank-art/upload',requireAdmin,")&&source.includes("app.put('/api/admin/rank-art/assign',requireAdmin,")&&source.includes("app.delete('/api/admin/rank-art/:id',requireAdmin,")&&source.includes("app.get('/api/admin/chat-banners',requireAdmin,")&&source.includes("app.post('/api/admin/chat-banners/:rank',requireAdmin,")&&source.includes("app.delete('/api/admin/chat-banners/:rank',requireAdmin,")],
    ['member decoration and bot settings use their exact audited permissions',mapping.includes("if(p==='/api/admin/member-decoration')return 'member_decoration_manage'")&&mapping.includes("if(p.startsWith('/api/admin/bots'))return 'bots_manage'")&&source.includes("app.put('/api/admin/member-decoration',requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/bot-routes.js'),'utf8').includes("app.get('/api/admin/bots', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/bot-routes.js'),'utf8').includes("app.put('/api/admin/bots', requireAdmin,")],
    ['account permissions and site security settings use audited exact permission guards',mapping.includes("if(p.startsWith('/api/admin/account-permissions/'))return 'permission_manage'")&&mapping.includes("if(p==='/api/admin/site-settings'||p==='/api/admin/login-history'||p==='/api/admin/client-access')return 'site_admin'")&&permissionRoutes.includes("app.get('/api/admin/account-permissions/:name',requireAdmin,")&&permissionRoutes.includes("app.put('/api/admin/account-permissions/:name',requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("app.get('/api/admin/site-settings', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("app.put('/api/admin/site-settings', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/login-history-routes.js'),'utf8').includes("app.get('/api/admin/login-history', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/login-history-routes.js'),'utf8').includes("app.delete('/api/admin/login-history', requireAdmin,")],
    ['health, backup and restore routes use audited single/alternative site permissions',mapping.includes("if(p==='/api/admin/health'||p==='/api/admin/media-integrity')return ['health_view','site_admin']")&&mapping.includes("if(p.startsWith('/api/admin/backup/'))return 'site_admin'")&&mapping.includes("if(p.startsWith('/api/admin/restore/database/'))return 'site_admin'")&&source.includes("app.get('/api/admin/health',requireAdmin,")&&source.includes("app.get('/api/admin/media-integrity',requireAdmin,")&&source.includes('memoryHistory:memorySampler.snapshot(60)')&&source.includes("app.get('/api/admin/backup/database',requireAdmin,")&&source.includes("app.get('/api/admin/backup/full',requireAdmin,")&&source.includes("app.post('/api/admin/restore/database/preview',requireAdmin,")&&source.includes("app.post('/api/admin/restore/database/confirm',requireAdmin,")],
    ['gift deletion and catalogue upload/deletion use audited gifts permissions',mapping.includes("if(p==='/api/admin/gift/delete')return 'gifts'")&&mapping.includes("if(p.startsWith('/api/admin/gifts/catalog/'))return 'gift_catalog_manage'")&&giftRoutesSource.includes("app.post('/api/admin/gift/delete',requireAdmin,")&&giftRoutesSource.includes("app.post('/api/admin/gifts/catalog/upload',requireAdmin,")&&giftRoutesSource.includes("app.post('/api/admin/gifts/catalog/delete',requireAdmin,")],
    ['chat tools require either management permission centrally while retaining per-section change checks',mapping.includes("if(p==='/api/admin/chat-tools')return req.method==='GET'?'shortcuts_manage':['shortcuts_manage','smileys_manage']")&&source.includes("app.put('/api/admin/chat-tools',requireAdmin,")&&source.includes("!same(shortcuts,db.chatShortcuts||[])&&!hasPermission(req.user,'shortcuts_manage')")&&source.includes("!same(smileys,db.customSmileys||[])&&!hasPermission(req.user,'smileys_manage')")],
    ['admin data read uses the same any-permission rule as its payload filter',mapping.includes("if(p==='/api/admin/data')return ALL_PERMISSION_KEYS")&&source.includes("app.get('/api/admin/data',requireAdmin,")&&source.includes('Object.keys(PERMISSION_CATALOG).some(p=>hasPermission(req.user,p))')],
    ['admin data permission mapping is reachable before other route mappings, with no shadowing conditional',mapping.indexOf("if(p==='/api/admin/data')return ALL_PERMISSION_KEYS;")>=0&&mapping.indexOf("if(p==='/api/admin/data')return ALL_PERMISSION_KEYS;")<mapping.indexOf("if(p==='/api/admin/audit-logs')")&&!mapping.includes("if(p==='/api/admin/data'){" )],
    ['admin audit entries append to the latest committed collection, preserve the clear marker, and roll back failed saves',source.includes("const { prependAdminAuditLog } = require('./lib/admin/audit-log-store')")&&source.includes("if(req.method==='DELETE'&&req.path==='/api/admin/audit-logs')return")&&source.includes('db.adminAuditLogs=prependAdminAuditLog(previous,entry)')&&source.includes("catch(error){if(previous===undefined)delete db.adminAuditLogs;else db.adminAuditLogs=previous")]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('admin route permission and audit tests',error.message); }


// Subscription, ad-campaign, and site-module administration must commit as one state change.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const subscriptionRoutes=fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8');
  const adRoutes=fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8');
  const controlCenterRoutes=fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8');
  const auditStart=source.indexOf('function subscriptionAudit('),auditEnd=source.indexOf("\nregisterSubscriptionRoutes(app",auditStart),auditFn=source.slice(auditStart,auditEnd);
  const plansStart=subscriptionRoutes.indexOf("app.post('/api/admin/subscriptions/plans'");
  const deletePlanStart=subscriptionRoutes.indexOf("app.delete('/api/admin/subscriptions/plans/:id'");
  const assignStart=subscriptionRoutes.indexOf("app.post('/api/admin/subscriptions/assign'");
  const cancelStart=subscriptionRoutes.indexOf("app.post('/api/admin/subscriptions/cancel'");
  const adsStart=adRoutes.indexOf("app.post('/api/admin/ads'");
  const adsPatchStart=adRoutes.indexOf("app.patch('/api/admin/ads/:id'");
  const adsDeleteStart=adRoutes.indexOf("app.delete('/api/admin/ads/:id'");
  const controlStart=controlCenterRoutes.indexOf("app.put('/api/admin/control-center'");
  const plans=subscriptionRoutes.slice(plansStart,deletePlanStart),deletePlan=subscriptionRoutes.slice(deletePlanStart,assignStart),assign=subscriptionRoutes.slice(assignStart,cancelStart),cancel=subscriptionRoutes.slice(cancelStart),adsCreate=adRoutes.slice(adsStart,adsPatchStart),adsPatch=adRoutes.slice(adsPatchStart,adsDeleteStart),adsDelete=adRoutes.slice(adsDeleteStart,adRoutes.indexOf("\n  app.get('/api/public/ads'",adsDeleteStart)),control=controlCenterRoutes.slice(controlStart);
  const checks=[
    ['subscription audit entries are immutable so failed business writes can restore the prior audit history',auditFn.includes('const previous=db.adminAuditLogs')&&auditFn.includes('db.adminAuditLogs=[{id:crypto.randomUUID()')&&auditFn.includes('...(Array.isArray(previous)?previous:[])')],
    ['subscription plan create/delete restore both plans and audit logs on failed save',plans.includes('previousPlans = db.subscriptionPlans, previousAudit = db.adminAuditLogs')&&plans.includes('db.subscriptionPlans = previousPlans')&&plans.includes('withChatPersistenceTransaction(async () =>')&&plans.includes('await saveAsync()')&&deletePlan.includes('db.subscriptionPlans = previousPlans')&&deletePlan.includes('db.adminAuditLogs = previousAudit')&&deletePlan.includes('withChatPersistenceTransaction(async () =>')&&deletePlan.includes('await saveAsync()')],
    ['subscription assign/cancel restore subscriptions, member profile and audit history',assign.includes('previousSubscriptions = db.subscriptions, previousAudit = db.adminAuditLogs')&&assign.includes('profileSnapshot = originalProfile ? { ...originalProfile } : null')&&assign.includes('db.subscriptions = previousSubscriptions')&&assign.includes('withChatPersistenceTransaction(async () =>')&&assign.includes('await saveAsync()')&&cancel.includes('db.subscriptions = previousSubscriptions')&&cancel.includes('db.adminAuditLogs = previousAudit')&&cancel.includes('withChatPersistenceTransaction(async () =>')&&cancel.includes('await saveAsync()')],
    ['subscription grant and cancellation histories are capped at 100 records',assign.includes('sub.history = sub.history.slice(0, 100)')&&cancel.includes('sub.history = sub.history.slice(0, 100)')],
    ['subscription reactivation reuses the latest prior account record instead of appending another row',subscriptionRoutes.includes('function prepareSubscriptionGrant(records, name, now, keyName, crypto)')&&assign.includes('prepareSubscriptionGrant(previousSubscriptions, name, now, keyName, crypto)')&&assign.includes('sub.startsAt = prepared.wasActive ? (sub.startsAt || now) : now;')],
    ['subscription grant preparation copies only the target history and preserves unrelated records',subscriptionRoutes.includes('subscription = { ...existing, history: Array.isArray(existing.history) ? existing.history.slice() : [] }')&&subscriptionRoutes.includes('const subscriptions = Array.isArray(records) ? records.slice() : []')],
    ['subscription grant preparation selects the latest prior cancelled or expired record when no active term exists',subscriptionRoutes.includes('let newestAt = -Infinity;')&&subscriptionRoutes.includes('if (updatedAt >= newestAt) { newestAt = updatedAt; index = i; }')],
    ['subscription cancellation clones only the target history rather than every account history',cancel.includes('index === selection.index ? { ...x, history: Array.isArray(x.history) ? x.history.slice() : [] } : x')&&!cancel.includes('.map(x => ({ ...x, history: Array.isArray(x.history) ? x.history.slice() : [] }))')],
    ['ad create/update/delete restore campaign and audit state on failed save',adsCreate.includes('previousCampaigns = db.adCampaigns, previousAudit = db.adminAuditLogs')&&adsCreate.includes('db.adCampaigns = previousCampaigns')&&adsPatch.includes('db.adCampaigns = previousCampaigns')&&adsDelete.includes('db.adCampaigns = previousCampaigns')&&adsDelete.includes('db.adminAuditLogs = previousAudit')&&adsCreate.includes('withChatPersistenceTransaction(async () =>')&&adsCreate.includes('await saveAsync()')&&adsPatch.includes('withChatPersistenceTransaction(async () =>')&&adsPatch.includes('await saveAsync()')&&adsDelete.includes('withChatPersistenceTransaction(async () =>')&&adsDelete.includes('await saveAsync()')],
    ['control-center module changes restore the previous settings and audit state on failed save',control.includes('previousSettings = db.siteSettings, previousAudit = db.adminAuditLogs')&&control.includes('db.siteSettings = previousSettings')&&control.includes('db.adminAuditLogs = previousAudit')&&control.includes('withChatPersistenceTransaction(async () =>')&&control.includes('await saveAsync()')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('subscription and ad transaction checks',error.message); }


// Execute the real ad route transaction bodies under concurrent writes and injected persistence failures.
;(async()=>{
 try{
  const adRoutes=fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8');
  const postStart=adRoutes.indexOf("app.post('/api/admin/ads'");
  const patchStart=adRoutes.indexOf("app.patch('/api/admin/ads/:id'");
  const deleteStart=adRoutes.indexOf("app.delete('/api/admin/ads/:id'");
  const publicStart=adRoutes.indexOf("app.get('/api/public/ads'");
  const extract=(start,end)=>{
    const route=adRoutes.slice(start,end),marker=/async\s*\(req,\s*res\)\s*=>\s*\{/;
    const match=route.match(marker),ends=[...route.matchAll(/\n\s*\}\);/g)];
    const handlerStart=match?match.index+match[0].length:-1,handlerEnd=ends.length?ends[ends.length-1].index:-1;
    if(start<0||end<=start||handlerStart<0||handlerEnd<=handlerStart)throw new Error('ad route handler boundaries were not found');
    return route.slice(handlerStart,handlerEnd);
  };
  const createBody=extract(postStart,patchStart),patchBody=extract(patchStart,deleteStart),deleteBody=extract(deleteStart,publicStart);
  const makeContext=(initial,savePlan)=>{
    let queue=Promise.resolve(),saveIndex=0;
    const events=[];
    const db={adCampaigns:initial.campaigns,adminAuditLogs:initial.audit};
    const context={db,crypto,Date,Math,Number,String,Object,Array,console:{error(){}},logger:{error(){}},
      isOwner:()=>false,hasPermission:()=>true,canManage:()=>true,
      withChatPersistenceTransaction(work){const operation=queue.then(work);queue=operation.catch(()=>{});return operation;},
      subscriptionAudit(actor,action,target,details,route){const previous=db.adminAuditLogs;db.adminAuditLogs=[{id:action,action,target,details,route},...(Array.isArray(previous)?previous:[])].slice(0,500);},
      saveAsync:async()=>{const current=saveIndex++;await new Promise(resolve=>setTimeout(resolve,2));events.push('save-'+current);if(savePlan(current))throw new Error('simulated disk failure');return true;},
      removeUploadedFile(file){events.push('remove-upload:'+file.filename);},
      removePublicUploadIfUnreferenced(url){events.push('remove-public:'+url);}
    };
    vm.createContext(context);
    vm.runInContext('globalThis.createAd=async function(req,res){'+createBody+'};globalThis.patchAd=async function(req,res){'+patchBody+'};globalThis.deleteAd=async function(req,res){'+deleteBody+'};',context);
    const response=()=>({code:200,payload:null,status(code){this.code=code;return this;},json(payload){this.payload=payload;return payload;}});
    return {context,db,events,response};
  };
  const originalCampaigns=[{id:'ad-1',title:'Original',enabled:false,image:'/uploads/ad-1.png'}],originalAudit=[{id:'existing-audit'}];
  const concurrent=makeContext({campaigns:originalCampaigns,audit:originalAudit},index=>index===0);
  const firstResponse=concurrent.response(),secondResponse=concurrent.response();
  await Promise.all([
    concurrent.context.patchAd({params:{id:'ad-1'},body:{title:'First update'},user:{name:'owner'}},firstResponse),
    concurrent.context.patchAd({params:{id:'ad-1'},body:{enabled:true},user:{name:'owner'}},secondResponse)
  ]);
  const concurrencySafe=firstResponse.code===500&&secondResponse.code===200&&concurrent.db.adCampaigns.length===1
    &&concurrent.db.adCampaigns[0].title==='Original'&&concurrent.db.adCampaigns[0].enabled===true
    &&concurrent.db.adminAuditLogs.length===2&&concurrent.db.adminAuditLogs[0].action==='تعديل حملة إعلانية';
  const create=makeContext({campaigns:originalCampaigns,audit:originalAudit},()=>true),createResponse=create.response();
  await create.context.createAd({body:{title:'New campaign',url:'https://example.com'},file:{filename:'new-ad.png'},user:{name:'owner'}},createResponse);
  const createRollback=createResponse.code===500&&create.db.adCampaigns===originalCampaigns&&create.db.adminAuditLogs===originalAudit&&create.events.includes('remove-upload:new-ad.png');
  const del=makeContext({campaigns:originalCampaigns,audit:originalAudit},()=>true),deleteResponse=del.response();
  await del.context.deleteAd({params:{id:'ad-1'},user:{name:'owner'}},deleteResponse);
  const deleteRollback=deleteResponse.code===500&&del.db.adCampaigns===originalCampaigns&&del.db.adminAuditLogs===originalAudit&&!del.events.some(event=>event.startsWith('remove-public:'));
  const delSuccess=makeContext({campaigns:originalCampaigns,audit:originalAudit},()=>false),deleteSuccessResponse=delSuccess.response();
  await delSuccess.context.deleteAd({params:{id:'ad-1'},user:{name:'owner'}},deleteSuccessResponse);
  const cleanupAfterCommit=deleteSuccessResponse.code===200&&delSuccess.events.indexOf('save-0')>=0&&delSuccess.events.indexOf('save-0')<delSuccess.events.indexOf('remove-public:/uploads/ad-1.png');
  if(concurrencySafe&&createRollback&&deleteRollback&&cleanupAfterCommit)
    pass('ad campaign writes serialize concurrent updates, roll back campaign/audit state on failed create/delete, and remove media only after a durable delete');
  else {fail('ad campaign runtime concurrency and rollback fixtures',JSON.stringify({concurrencySafe,createRollback,deleteRollback,cleanupAfterCommit,firstResponse,secondResponse,createResponse,deleteResponse,deleteSuccessResponse,concurrentCampaigns:concurrent.db.adCampaigns,concurrentAudit:concurrent.db.adminAuditLogs,events:{concurrent:concurrent.events,create:create.events,delete:del.events,deleteSuccess:delSuccess.events}}));process.exitCode=1;}
 }catch(error){fail('ad campaign runtime concurrency and rollback fixtures',error.stack||error.message);process.exitCode=1;}
})();
 
// Subscription lifecycle record selection must be deterministic and avoid per-renewal row growth.
try {
  const subscriptionRoutes=fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8');
  const start=subscriptionRoutes.indexOf('function prepareSubscriptionGrant(');
  const end=subscriptionRoutes.indexOf('\nfunction registerSubscriptionRoutes',start);
  const helper=subscriptionRoutes.slice(start,end);
  assert.ok(start>=0&&end>start,'subscription grant helper must be present');
  let generated=0;
  const context={keyName:value=>String(value||'').trim().toLowerCase(),crypto:{randomUUID:()=> 'generated-'+(++generated)}};
  vm.createContext(context);
  vm.runInContext(helper+';globalThis.run=prepareSubscriptionGrant;',context);
  const activeHistory=[{at:10,action:'grant-or-renew'}],active={id:'active-1',name:'Alice',status:'active',expiresAt:500,updatedAt:20,history:activeHistory},unrelated={id:'other-1',name:'Bob',status:'cancelled',updatedAt:30,history:[{at:30}]};
  const activeResult=context.run([active,unrelated],'ALICE',100,context.keyName,context.crypto);
  assert.equal(activeResult.subscriptions.length,2);
  assert.equal(activeResult.subscription.id,'active-1');
  assert.equal(activeResult.wasActive,true);
  assert.notEqual(activeResult.subscription.history,activeHistory);
  assert.equal(active.history.length,1);
  assert.equal(activeResult.subscriptions[1],unrelated);
  const old={id:'old-cancelled',name:'Alice',status:'cancelled',updatedAt:10,history:[{at:10}]},latest={id:'latest-expired',name:'alice',status:'active',expiresAt:50,updatedAt:20,history:[{at:20}]};
  const reactivated=context.run([old,latest],'Alice',100,context.keyName,context.crypto);
  assert.equal(reactivated.subscriptions.length,2);
  assert.equal(reactivated.subscription.id,'latest-expired');
  assert.equal(reactivated.wasActive,false);
  const created=context.run([], 'Charlie', 100, context.keyName, context.crypto);
  assert.equal(created.subscriptions.length,1);
  assert.equal(created.subscription.id,'generated-1');
  assert.equal(created.wasActive,false);
  pass('subscription grants reuse active or latest historical account records, preserve unrelated rows, and create only for new accounts');
  const diagnosticStart=subscriptionRoutes.indexOf('function summarizeActiveSubscriptionDuplicates(');
  const diagnosticEnd=subscriptionRoutes.indexOf('function selectActiveSubscriptionForCancellation(',diagnosticStart);
  assert.ok(diagnosticStart>=0&&diagnosticEnd>diagnosticStart,'active subscription duplicate diagnostic must be present');
  const diagnosticContext={keyName:value=>String(value||'').trim().toLowerCase()};
  vm.createContext(diagnosticContext);
  vm.runInContext(subscriptionRoutes.slice(diagnosticStart,diagnosticEnd)+';globalThis.run=summarizeActiveSubscriptionDuplicates;',diagnosticContext);
  const duplicates=diagnosticContext.run([
    {id:'a1',name:'Alice',status:'active',expiresAt:500},
    {id:'a2',name:' alice ',status:'active',expiresAt:600},
    {id:'a3',name:'ALICE',status:'cancelled',expiresAt:900},
    {id:'b1',name:'Bob',status:'active',expiresAt:50},
    {id:'c1',name:'Charlie',status:'active',expiresAt:500}
  ],100,diagnosticContext.keyName);
  assert.equal(duplicates.length,1);
  assert.equal(duplicates[0].name,'Alice');
  assert.equal(duplicates[0].count,2);
  assert.deepEqual(Array.from(duplicates[0].ids),['a1','a2']);
  pass('subscription duplicate diagnostics report only overlapping active records and never mutate source data');
} catch(error) { fail('subscription lifecycle record selection',error.message); }



// Subscription cancellation must select one exact, finite, active account record.
try {
  const subscriptionRoutes=fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8');
  const start=subscriptionRoutes.indexOf('function selectActiveSubscriptionForCancellation(');
  const end=subscriptionRoutes.indexOf('\nfunction prepareSubscriptionGrant',start);
  assert.ok(start>=0&&end>start,'subscription cancellation selector must be present');
  const context={keyName:value=>String(value||'').trim().toLowerCase()};
  vm.createContext(context);
  vm.runInContext(subscriptionRoutes.slice(start,end)+';globalThis.run=selectActiveSubscriptionForCancellation;',context);
  const records=[
    {id:'alice-old',name:'Alice',status:'active',expiresAt:500},
    {id:'alice-new',name:' alice ',status:'active',expiresAt:700},
    {id:'alice-expired',name:'ALICE',status:'active',expiresAt:50},
    {id:'alice-cancelled',name:'Alice',status:'cancelled',expiresAt:900},
    {id:'bob-active',name:'Bob',status:'active',expiresAt:900},
    {id:'alice-infinite',name:'Alice',status:'active',expiresAt:'Infinity'}
  ];
  const before=JSON.stringify(records);
  assert.equal(context.run(records,'Alice','',100,context.keyName).status,'ambiguous','multiple active terms require an explicit ID');
  const selected=context.run(records,'ALICE','alice-new',100,context.keyName);
  assert.equal(selected.status,'ok');
  assert.equal(selected.index,1);
  assert.equal(selected.subscription.id,'alice-new');
  assert.equal(context.run(records,'Alice','missing-id',100,context.keyName).status,'not-found','an ID from another or nonexistent term cannot be substituted');
  const unique=context.run(records,'Bob','',100,context.keyName);
  assert.equal(unique.status,'ok');
  assert.equal(unique.index,4);
  assert.equal(context.run(records,'Nobody','',100,context.keyName).status,'not-found');
  assert.equal(context.run(records,'Alice','',800,context.keyName).status,'not-found','expired records are not cancellable');
  assert.equal(JSON.stringify(records),before,'selection must not mutate subscription history or records');
  pass('subscription cancellation selector requires exact IDs for duplicates and ignores expired, cancelled, and non-finite terms');
  const routeStart=subscriptionRoutes.indexOf("app.post('/api/admin/subscriptions/cancel'");
  const route=subscriptionRoutes.slice(routeStart);
  assert.ok(route.includes('selectActiveSubscriptionForCancellation(db.subscriptions, name, subscriptionId, Date.now(), keyName)'));
  assert.ok(route.includes('index === selection.index')&&route.includes('db.subscriptions[selection.index]'));
  assert.ok(!route.includes('x.id===subExists.id'));
  pass('subscription cancellation updates only the selected array record, even if corrupt duplicate IDs exist');
} catch(error) { fail('subscription cancellation exact-record selection',error.message); }

// VIP entitlement resolution combines manual grants with every valid VIP subscription.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('let vipSubscriptionIndexSource=null;');
  const end=source.indexOf('\nfunction defaultStatus',start);
  assert.ok(start>=0&&end>start,'vipActive helper must be present');
  let now=1000,keyNameCalls=0;
  const context={
    Date:{now:()=>now},
    keyName:value=>{keyNameCalls++;return String(value||'').trim().toLowerCase();},
    db:{subscriptions:[]},
    profile:name=>context.profiles[String(name).toLowerCase()]||{},
    profiles:{alice:{}}
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start,end)+';globalThis.run=vipActive;',context);
  const run=()=>context.run('ALICE');
  assert.equal(run(),false);
  context.profiles.alice.vipManualUntil=2000;
  assert.equal(run(),true,'manual VIP grant remains active');
  context.profiles.alice.vipManualUntil=500;
  assert.equal(run(),false,'expired manual grant is inactive');
  context.profiles.alice.vipUntil=1800;
  delete context.profiles.alice.vipSubscriptionId;
  assert.equal(run(),true,'legacy manual VIP without a subscription link remains compatible');
  context.profiles.alice.vipSubscriptionId='legacy-sub';
  context.db.subscriptions=[
    {id:'legacy-sub',name:'Alice',status:'active',expiresAt:1800},
    {id:'other-sub',name:' alice ',status:'active',expiresAt:2200,grantsVip:true},
    {id:'expired-sub',name:'Alice',status:'active',expiresAt:900,grantsVip:true},
    {id:'cancelled-sub',name:'Alice',status:'cancelled',expiresAt:2500,grantsVip:true}
  ];
  assert.equal(run(),true,'another active VIP subscription preserves entitlement');
  context.db.subscriptions=[{id:'legacy-sub',name:'Alice',status:'active',expiresAt:1800,grantsVip:false}];
  assert.equal(run(),false,'an explicitly non-VIP linked subscription never grants VIP');
  context.db.subscriptions=[{id:'legacy-sub',name:'Alice',status:'active',expiresAt:1800}];
  assert.equal(run(),true,'legacy linked subscriptions without grantsVip remain compatible');
  context.db.subscriptions=context.db.subscriptions.filter(x=>x.id!=='other-sub'&&x.id!=='legacy-sub');
  assert.equal(run(),false,'a stale linked subscription does not grant VIP');
  context.db.subscriptions=[
    {id:'missing-expiry',name:'Alice',status:'active',grantsVip:true},
    {id:'invalid-expiry',name:'Alice',status:'active',expiresAt:'not-a-date',grantsVip:true},
    {id:'infinite-expiry',name:'Alice',status:'active',expiresAt:'Infinity',grantsVip:true}
  ];
  assert.equal(run(),false,'missing, malformed, and non-finite expiry values never grant VIP');
  assert.equal(context.profiles.alice.vipSubscriptionId,'legacy-sub','read-only VIP resolution does not mutate profile data');
  const bulkSubscriptions=Array.from({length:300},(_,index)=>({id:'bulk-'+index,name:'member-'+index,status:'active',expiresAt:5000,grantsVip:true}));
  bulkSubscriptions.push({id:'alice-bulk',name:'Alice',status:'active',expiresAt:1800,grantsVip:true});
  context.db.subscriptions=bulkSubscriptions;
  const callsBeforeBulk=keyNameCalls;
  for(let i=0;i<8;i++)assert.equal(run(),true);
  const bulkIndexCost=keyNameCalls-callsBeforeBulk===bulkSubscriptions.length+8;
  now=2000;
  assert.equal(run(),false,'cached subscription candidates still expire against the current clock');
  context.db.subscriptions=[{id:'replacement',name:'Alice',status:'active',expiresAt:3000,grantsVip:true}];
  now=2000;
  const replacementWorks=run()===true;
  const replacementIndexCost=keyNameCalls-callsBeforeBulk===bulkSubscriptions.length+8+1+2;
  assert.ok(bulkIndexCost&&replacementWorks&&replacementIndexCost,'subscription scan should happen once per array generation, with expiry checked on every lookup');
  pass('VIP resolution preserves manual grants, indexes active subscriptions once per database generation, refreshes on replacement, checks live expiry, and never mutates profile data');
} catch(error) { fail('VIP entitlement resolution',error.message); }

// Private chat read cursors and hide lists must be durable, bounded, and rollback-safe.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const permissionRoutes=fs.readFileSync(path.join(root,'lib/admin/rank-permission-routes.js'),'utf8');
  const privateConversationRoutes=fs.readFileSync(path.join(root,'lib/chat/private-conversation-routes.js'),'utf8');
  const readStart=privateConversationRoutes.indexOf("app.post('/api/private/read'");
  const readAllStart=privateConversationRoutes.indexOf("app.post('/api/private/read-all'");
  const hideStart=privateConversationRoutes.indexOf("app.post('/api/private/hide'");
  const contactsStart=privateConversationRoutes.indexOf("app.get('/api/private/contacts'");
  const read=privateConversationRoutes.slice(readStart,readAllStart),readAll=privateConversationRoutes.slice(readAllStart,hideStart),hide=privateConversationRoutes.slice(hideStart,contactsStart);
  const checks=[
    ['private read cursor writes are persisted and restore the prior cursor map on failure',read.includes('withChatPersistenceTransaction')&&read.includes('await saveAsync()')&&read.includes('const previous = db.privateRead')&&read.includes("restoreRoot('privateRead', previous)")&&read.includes('.slice(0, 500)')],
    ['private read-all persists a bounded 500-contact cursor map and rolls back on failure',readAll.includes('withChatPersistenceTransaction')&&readAll.includes('await saveAsync()')&&readAll.includes('Object.fromEntries(')&&readAll.includes('Object.entries(mine).sort')&&readAll.includes('.slice(0, 500)')&&readAll.includes('const me = keyName(req.user.name), previous = db.privateRead')&&readAll.includes("restoreRoot('privateRead', previous)")],
    ['private hide clones nested state before mutation and restores whole roots if save fails',hide.includes('const previousHidden = db.privateHidden')&&hide.includes('const previousRead = db.privateRead')&&hide.includes('hiddenRoot[me] = hiddenList')&&hide.includes("restoreRoot('privateHidden', previousHidden)")&&hide.includes("restoreRoot('privateRead', previousRead)")],
    ['private hide caps stored contacts, persists before reference-aware media cleanup, and never unlinks media directly',hide.includes('withChatPersistenceTransaction')&&hide.includes('hiddenList.length >= 500')&&hide.indexOf('await saveAsync()')<hide.indexOf('removePrivateMediaIfUnreferenced(mediaUrl)')&&hide.includes('removePrivateMediaIfUnreferenced(mediaUrl)')&&!hide.includes('fs.unlinkSync(path.join(PRIVATE_MEDIA_DIR,filename))')],
    ['disconnect cleanup uses shared reference-aware private media deletion after durable save',source.includes('for(const message of removed)removePrivateMediaIfUnreferenced(message?.media?.url);')&&source.includes("async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){")&&!source.slice(source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){'),source.indexOf('function schedulePrivateConversationCleanup',source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){'))).includes('fs.unlinkSync(path.join(PRIVATE_MEDIA_DIR,filename))')],
    ['rank assignment clones audit history before mutation and rank permission rollback restores updatedAt',source.includes('db.rankAudit=Array.isArray(db.rankAudit)?db.rankAudit.slice():[]')&&permissionRoutes.includes('if(hadUpdatedAt)currentDefinition.updatedAt=previousUpdatedAt;else delete currentDefinition.updatedAt')&&source.includes("app.post('/api/admin/rank',requireAdmin,async(req,res)=>{")&&source.includes('withChatPersistenceTransaction(async()=>')&&source.includes('await saveAsync()')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('private chat read/hide and rank transaction checks',error.message); }


// All member-targeting admin endpoints must respect hierarchy; VIP/status writes roll back.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const ipStart=source.indexOf("app.get('/api/admin/member-ip/:name'");
  const artStart=source.indexOf("app.get('/api/admin/rank-art'");
  const decorStart=source.indexOf("app.put('/api/admin/member-decoration'");
  const botStart=source.indexOf('registerBotRoutes(app,');
  const vipStart=giftRoutesSource.indexOf("app.post('/api/admin/gift-vip'");
  const revokeStart=giftRoutesSource.indexOf("app.post('/api/admin/vip/:name/revoke'");
  const moveStart=giftRoutesSource.indexOf("module.exports");
  const ip=source.slice(ipStart,artStart),decor=memberDecorationRoutesSource,vip=giftRoutesSource.slice(vipStart,revokeStart),revoke=giftRoutesSource.slice(revokeStart,moveStart),status=memberProfileRoutesSource;
  const checks=[
    ['member IP disclosure blocks lower-ranked staff from inspecting higher-ranked accounts',ip.includes('if(denyHigherRankTarget(req.user,n,res))return')],
    ['per-member decoration changes enforce higher-rank protection',decor.includes('if(denyHigherRankTarget(req.user,n,res))return')],
    ['direct VIP grant/revoke restore the previous profile when persistence fails',vip.includes('catch(error){if(hadProfile){for(const key of Object.keys(p))delete p[key];Object.assign(p,previous);}else delete db.profiles[n]')&&revoke.includes('catch(error){if(hadProfile){for(const key of Object.keys(p))delete p[key];Object.assign(p,previous);}else delete db.profiles[n]')],
    ['admin profile-status updates restore the prior profile when save fails',status.includes('Object.prototype.hasOwnProperty.call(dbProfiles(), name)')&&status.includes('if (hadProfile)')&&status.includes('Object.assign(current, previous)')&&status.includes('delete dbProfiles()[name]')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('member-target hierarchy and VIP transaction checks',error.message); }

// Announcement publication/deletion must persist before emitting, and roll back on disk failure.
;(async()=>{
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('async function publishAnnouncement(item,{register=false}={}){');
  const end=source.indexOf('function scheduleAllPermanentAnnouncements(){',start);
  if(start<0||end<0)throw new Error('announcement transaction helpers not found');
  const block=source.slice(start,end);
  const makeContext=(failSave=false)=>{
    const events=[],item={id:'a1',duration:'15m',at:1,text:'hello'};
    const db={announcements:[item],messages:[{id:'a1-message',announcementId:'a1',media:{url:'/uploads/announcement-media.jpg'}}]};
    const context={db,Date,Set,Map,Object,Number,String,Math,ANNOUNCEMENT_INTERVAL_MS:900000,
      announcementExpiryTimers:new Map(),permanentAnnouncementTimers:new Map(),
      announcementMessage:(x,at,id)=>({id,announcementId:x.id,type:'announcement',at,text:x.text}),
      io:{emit:(...args)=>events.push(['emit',...args])},
      removePublicUploadIfUnreferenced:url=>events.push(['unlink',url]),
      withChatPersistenceTransaction:work=>work(),
      saveAsync:async()=>{events.push(['save']);if(failSave)throw new Error('disk failure');},
      scheduleAllPermanentAnnouncements:()=>events.push(['reschedule']),
      console:{error:(...args)=>events.push(['error',...args])},
      setTimeout:(fn,ms)=>({fn,ms,unref(){}}),clearTimeout:()=>{},
    };
    vm.createContext(context);
    vm.runInContext(block+';globalThis.publish=publishAnnouncement;globalThis.remove=removeAnnouncement;',context);
    return {context,events,item,db};
  };
  const success=makeContext(false);await success.context.publish(success.item);
  const publishOk=success.events[0]?.[0]==='save'&&success.events[1]?.[0]==='emit'&&success.db.messages.length===2;
  const registered=makeContext(false);registered.db.announcements=[];await registered.context.publish(registered.item,{register:true});
  const registerAtomic=registered.db.announcements.length===1&&registered.db.announcements[0]===registered.item&&registered.events[0]?.[0]==='save';
  const registerFailed=makeContext(true);registerFailed.db.announcements=[];let registerThrew=false;
  try{await registerFailed.context.publish(registerFailed.item,{register:true});}catch{registerThrew=true;}
  const registerRollback=registerThrew&&registerFailed.db.announcements.length===0&&registerFailed.db.messages.length===1&&registerFailed.events.every(x=>x[0]!=='emit');
  const failed=makeContext(true),oldMessages=failed.db.messages;
  let publishThrew=false;try{await failed.context.publish(failed.item);}catch{publishThrew=true;}
  const publishRollback=publishThrew&&failed.db.messages===oldMessages&&failed.item.lastPublishedAt===undefined&&failed.events.every(x=>x[0]!=='emit');
  const overflow=makeContext(false);
  overflow.db.messages=Array.from({length:1000},(_,index)=>({id:'old-'+index,...(index===0?{media:{url:'/uploads/announcement-evicted.jpg'}}:{})}));
  await overflow.context.publish(overflow.item);
  const cleanupAfterCommit=overflow.db.messages.length===1000&&overflow.db.messages[0].id==='old-1'&&overflow.events.findIndex(x=>x[0]==='save')<overflow.events.findIndex(x=>x[0]==='unlink')&&overflow.events.findIndex(x=>x[0]==='unlink')<overflow.events.findIndex(x=>x[0]==='emit')&&overflow.events.some(x=>x[0]==='unlink'&&x[1]==='/uploads/announcement-evicted.jpg');
  const failedOverflow=makeContext(true);
  failedOverflow.db.messages=Array.from({length:1000},(_,index)=>({id:'old-'+index,...(index===0?{media:{url:'/uploads/announcement-evicted.jpg'}}:{})}));
  const failedOverflowMessages=failedOverflow.db.messages;
  let overflowThrew=false;try{await failedOverflow.context.publish(failedOverflow.item);}catch{overflowThrew=true;}
  const failedOverflowSafe=overflowThrew&&failedOverflow.db.messages===failedOverflowMessages&&!failedOverflow.events.some(x=>x[0]==='unlink');
  const delSuccess=makeContext(false);await delSuccess.context.remove('a1');
  const deleteOk=delSuccess.events[0]?.[0]==='save'&&delSuccess.events.findIndex(x=>x[0]==='unlink')>delSuccess.events.findIndex(x=>x[0]==='save')&&delSuccess.events.findIndex(x=>x[0]==='unlink')<delSuccess.events.findIndex(x=>x[0]==='emit')&&delSuccess.events.some(x=>x[0]==='unlink'&&x[1]==='/uploads/announcement-media.jpg')&&delSuccess.db.announcements.length===0;
  const delFail=makeContext(true),delMessages=delFail.db.messages,delAnnouncements=delFail.db.announcements;
  let deleteThrew=false;try{await delFail.context.remove('a1');}catch{deleteThrew=true;}
  const deleteRollback=deleteThrew&&delFail.db.messages===delMessages&&delFail.db.announcements===delAnnouncements&&delFail.events.every(x=>x[0]!=='emit'&&x[0]!=='unlink');
  if(publishOk&&publishRollback&&registerAtomic&&registerRollback&&cleanupAfterCommit&&failedOverflowSafe&&deleteOk&&deleteRollback)pass('announcement record and publication commit atomically before socket events, clean evicted media only after commit, and restore memory on persistence failure');
  else fail('announcement publish/delete transaction safety',JSON.stringify({publishOk,publishRollback,registerAtomic,registerRollback,cleanupAfterCommit,failedOverflowSafe,deleteOk,deleteRollback}));
} catch(error) { fail('announcement publish/delete transaction safety',error.message); }

// Timed announcement expiry retries after a failed save rather than silently losing its only timer.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('async function publishAnnouncement(item,{register=false}={}){');
  const end=source.indexOf('function scheduleAllPermanentAnnouncements(){',start);
  const block=source.slice(start,end),timers=[],item={id:'timed-1',duration:'15m',at:1};
  const db={announcements:[item],messages:[{id:'announcement-old',announcementId:'timed-1'}]};
  let saveAttempts=0;
  const context={db,Date,Set,Map,Object,Number,String,Math,ANNOUNCEMENT_INTERVAL_MS:900000,
    announcementMessage:(x,at,id)=>({id,announcementId:x.id,type:'announcement',at}),
    io:{emit:()=>{}},withChatPersistenceTransaction:work=>work(),saveAsync:async()=>{saveAttempts++;if(saveAttempts===1)throw new Error('disk failure');},
    scheduleAllPermanentAnnouncements:()=>{},console:{error:()=>{},warn:()=>{}},
    setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimeout:()=>{},
  };
  vm.createContext(context);
  vm.runInContext(block+';globalThis.remove=removeAnnouncement;globalThis.expiry=scheduleAnnouncementExpiry;',context);
  context.expiry(item);await timers[0].fn();
  const retryScheduled=timers.length===2&&timers[1].ms>=1000&&db.announcements.length===1;
  await timers[1].fn();
  const retryCommitted=saveAttempts===2&&db.announcements.length===0&&db.messages.length===0;
  if(retryScheduled&&retryCommitted)pass('timed announcement expiry retries durable deletion after transient save failure');
  else fail('timed announcement expiry retry',JSON.stringify({retryScheduled,retryCommitted,saveAttempts,timerCount:timers.length,db}));
} catch(error) { fail('timed announcement expiry retry',error.message); }
})().catch(error=>{fail('asynchronous announcement persistence regression',error.message);process.exitCode=1;});

// Scheduled announcements must not replay alongside welcome cards on room entry.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const historyFn = source.match(/function roomHistoryWithAnnouncements\([\s\S]*?\n}\nasync function publishAnnouncement/);
  const scheduler = source.match(/function schedulePermanentAnnouncement\([\s\S]*?\n}\nfunction scheduleAllPermanentAnnouncements\([\s\S]*?\n}/);
  if (historyFn && historyFn[0].includes("m.type==='presence'") && !historyFn[0].includes('db.announcements')) pass('room entry history excludes scheduled announcements and keeps presence notices');
  else fail('room entry does not replay announcements with welcome cards');
  if (scheduler && scheduler[0].includes('ANNOUNCEMENT_INTERVAL_MS') && scheduler[0].includes('lastPublishedAt') && scheduler[0].includes('publishAnnouncement(current)')) pass('permanent announcements repeat 15 minutes after their last publication');
  else fail('permanent announcement 15-minute repeat scheduler');
  const publish = source.match(/async function publishAnnouncement\([\s\S]*?\n}/);
  if (publish && source.includes("room:'__broadcast__'") && publish[0].includes("io.emit('message',message)") && !publish[0].includes('io.to(')) pass('announcements are broadcast once to all connected users regardless of room');
  else fail('announcements reach users outside rooms without duplicate room fan-out');
  if (announcementRoutesSource.replace(/\s+/g,'').includes('constpublished=awaitpublishAnnouncement(item,{register:true});if(!published.length)thrownewError')) pass('both temporary and administrative announcements publish immediately after durable commit');
  else fail('both announcement types publish immediately on creation');
  if (html.includes("socket.on('message',async m=>") && html.includes('await ensureChatToolsLoaded()') && !html.includes("m.role==='owner'?'صاحب الموقع'")) pass('clients display global announcements and omit redundant owner/admin role text');
  else fail('client global announcement display and concise author identity');
} catch (error) { fail('announcement timing regression checks', error.message); }

// v46.80.8: return to the login form with locally remembered credentials; never auto-enter chat.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  if (html.includes("let sid='',me=null") && html.includes('// Always show the entry screen on a fresh page load.') && html.includes('login();') && !html.includes('if(sid)boot();')) pass('fresh page loads always show the login screen instead of auto-entering chat');
  else fail('fresh page loads must require an explicit login tap');
  if (html.includes("localStorage.setItem('rimaz_saved_username'") && html.includes("localStorage.removeItem('rimaz_saved_password')") && !html.includes("localStorage.setItem('rimaz_saved_password'") && !html.includes("localStorage.getItem('rimaz_saved_password'") && !html.includes('remembered.password') && html.includes('autocomplete="current-password"')) pass('username is remembered while browser password manager handles passwords and legacy plaintext is cleared');
  else fail('secure remembered-login behavior');
  if (!html.includes("localStorage.setItem('rimaz_sid',sid)") && html.includes("sessionStorage.setItem('rimaz_sid',sid)") && html.includes("localStorage.removeItem('rimaz_sid')")) pass('authenticated session is tab-scoped and legacy persistent session tokens are cleared');
  else fail('session token must not persistently bypass the login screen');
} catch (error) { fail('v46.80.8 remembered credentials regression checks', error.message); }

// A room-microphone user sees the incoming call but cannot accept until lowering it.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const accept = html.match(/async function acceptIncomingCall\(\)\{[\s\S]*?\n?function rejectIncomingCall/);
  if (html.includes('function handleOffer(d)') && accept && accept[0].includes('if(micRaised||voiceRequestPending)') && accept[0].includes('لا تستطيع الرد على المكالمة لأنك تتحدث باستخدام مايك الغرفة') && accept[0].indexOf('if(micRaised||voiceRequestPending)') < accept[0].indexOf('pendingIncomingCall=null')) pass('incoming call stays pending and acceptance is blocked while room mic is raised');
  else fail('room microphone blocks private-call acceptance without hiding incoming call');
} catch (error) { fail('room mic/private call regression checks', error.message); }

// The server keeps an incoming call pending while its recipient is on a room mic and rejects premature answers.
try {
  const source = fs.readFileSync(path.join(root, 'lib/chat/private-call-signaling.js'), 'utf8');
  const html = fs.readFileSync(mainPath, 'utf8');
  if (source.includes('const timeoutCall = () =>') && source.includes('const callee = socketUsers.get(target[0]);') && source.includes('waitingOnRoomMic') && source.includes('if (!state || state.callee !== sid || state.caller !== target[0]) return;') && source.includes('if (!canMedia(target[1]))')) pass('incoming call stays pending during room-mic use but is hard-expired after its maximum lifetime');
  else fail('incoming call remains pending during room-mic use');
  if (source.includes("if (voiceSpeakers.get(u.room)?.has(sid))") && html.includes("socket.on('call-answer-denied'") && html.includes('acceptedIncomingCallForRetry')) pass('server blocks call answers during room-mic use and restores the incoming card');
  else fail('server-side room-mic call-answer guard');
  if (html.includes("socket.on('voice-mic-granted',d=>{voiceRequestPending=false;micRaised=true;startVoiceMesh(d)})")) pass('client marks the room mic active immediately when the server grants it');
  else fail('room mic state is updated immediately on grant');
} catch (error) { fail('incoming call persistence checks', error.message); }

// Completed private calls must release their timeout handles and captured socket closures immediately.
try {
  const source=fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8');
  const serverSource=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const disconnectSource=fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8');
  const {createPrivateCallState}=require('./lib/chat/private-call-state');
  const cleared=[],events=[],activeCallPairs=new Map();
  const socketBySession=sid=>({emit:(...args)=>events.push([sid,...args])});
  const callState=createPrivateCallState({activeCallPairs,socketBySession,clearTimeoutFn:timer=>cleared.push(timer)});
  const timer={id:'call-timeout'};
  const state={caller:'a',callee:'b',timeout:timer};
  activeCallPairs.set('a::b',state);
  assert.equal(callState.clearPair('a::b'),true);
  assert.deepEqual(cleared,[timer]);
  assert.equal(state.timeout,null);
  assert.equal(activeCallPairs.size,0);
  assert.equal(callState.clearPair('missing'),false);
  activeCallPairs.set('c::d',{caller:'c',callee:'d',timeout:null});
  assert.equal(callState.clearForSession('c','Carol'),1);
  assert.deepEqual(events,[['d','call-ended',{from:'Carol'}]]);
const offerStart=source.indexOf("socket.on('call-offer'");
  const answerStart=source.indexOf("socket.on('call-answer'");
  const rejectStart=source.indexOf("socket.on('call-reject'");
  const offerHandler=source.slice(offerStart,answerStart);
  const answerHandler=source.slice(answerStart,rejectStart);
  const timeoutStart=offerHandler.indexOf('const timeoutCall = () =>');
  assert.ok(offerHandler.includes('state.timeout = scheduleTimeout(timeoutCall, 60000)'));
  assert.ok(offerHandler.indexOf('now() - state.created > 120000',timeoutStart)<offerHandler.indexOf('voiceSpeakers.get(callee.room)',timeoutStart),'room microphone must not extend pending call retention beyond the negotiation TTL');
  assert.ok(answerHandler.includes('cancelTimeout(state.timeout)')&&answerHandler.includes('state.timeout = null'));
  for(const line of source.split('\\n').filter(line=>line.includes("socket.on('call-reject'")||line.includes("socket.on('call-end'")||line.includes("socket.on('disconnect'")))assert.ok(!line.includes('activeCallPairs.delete('));
  assert.ok(disconnectSource.includes("clearActiveCallPairsForSession(sid, user?.name || '')"));
  assert.ok(fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('if (replacingSocket) clearActiveCallPairsForSession(sid, user.name)'));
  assert.ok(serverSource.includes('for(const pair of activeCallPairs.keys())clearActiveCallPair(pair);'));
  pass('private-call timeout handles and peer state are cleared on answer, rejection, end, disconnect, replacement, expiry, and database restore');
} catch(error) { fail('private-call timer memory cleanup',error.message); }

// Exit-room control matches the supplied door-arrow reference and keeps its action.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  if (html.includes('class="exitComposer" type="button" onclick="exitRoom()"') && html.includes('<svg viewBox="0 0 24 24"') && html.includes('M10.5 9.5H15V6.8L21 12l-6 5.2v-2.7h-4.5z') && html.includes('grid-template-columns:54px minmax(0,1fr) 48px 54px!important') && html.includes('linear-gradient(145deg,#183f5d,#0a2036)')) pass('exit-room button icon is updated while size, color and action remain unchanged');
  else fail('exit-room button reference redesign');
} catch (error) { fail('exit-room button regression checks', error.message); }

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (pkg.main === 'server.js' && pkg.scripts?.start === 'node server.js') pass('package entrypoint and start command');
  else fail('package entrypoint/start command');
  const dataPath=path.join(root,'data.json');
  if(fs.existsSync(dataPath)){JSON.parse(fs.readFileSync(dataPath,'utf8'));pass('data.json is valid JSON');}
  else pass('data.json intentionally omitted from update archive to preserve live site data; server creates defaults on a fresh install');
} catch (error) { fail('package/data JSON validation', error.message); }


// Persistence safety: atomic replacement and fail-closed handling of damaged JSON.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const saveFn = source.match(/function save\(\)\s*\{[\s\S]*?\n\}/);
  const loadBlock = source.match(/let db;[\s\S]*?\nfor \(const \[k,v\] of Object\.entries\(defaults\(\)\)/);
  if (saveFn && ['.tmp', "fs.openSync(tempFile, 'wx'", 'writeJsonSync(fd, snapshot)', 'privateMessages: []', 'fs.fsyncSync(fd)', 'fs.renameSync(tempFile, DB_FILE)'].every(x => saveFn[0].includes(x))) pass('database writes use fsynced atomic replacement and never persist private messages');
  else fail('database writes use compact atomic replacement and never persist private messages');
  if (loadBlock && loadBlock[0].includes("error.code === 'ENOENT'") && loadBlock[0].includes('fs.copyFileSync(DB_FILE, recoveryCopy') && loadBlock[0].includes('Refusing to start with an invalid database')) pass('corrupt database is preserved and startup fails closed');
  else fail('corrupt database is preserved and startup fails closed');
} catch (error) { fail('persistence safety checks', error.message); }


// Execute the production save() implementation in an isolated temporary directory.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const saveFn = source.match(/function save\(\)\s*\{[\s\S]*?\n\}/);
  if (!saveFn) throw new Error('save() implementation not found');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-atomic-save-'));
  try {
    const context = { fs, crypto, writeJsonSync, validateJsonFile, databaseSyncSaveGeneration:0, refreshLastKnownGoodDatabase:()=>{}, DATA_DIR: tempDir, DB_FILE: path.join(tempDir, 'data.json'), db: { users: { test: { likes: 7 } }, messages: [], privateMessages: [{text:'secret'}] }, process: { pid: process.pid } };
    vm.createContext(context);
    vm.runInContext(`${saveFn[0]}\nglobalThis.performSave = save;`, context);
    context.performSave();
    const saved = JSON.parse(fs.readFileSync(context.DB_FILE, 'utf8'));
    const remaining = fs.readdirSync(tempDir);
    if (saved.users.test.likes === 7 && Array.isArray(saved.privateMessages) && saved.privateMessages.length === 0 && remaining.length === 1 && remaining[0] === 'data.json') pass('atomic save writes compact valid JSON, excludes private history, and leaves no temporary files');
    else fail('atomic save writes valid JSON and leaves no temporary files');
  } finally { fs.rmSync(tempDir, { recursive: true, force: true }); }
} catch (error) { fail('atomic save runtime fixture', error.message); }

// A malformed serialized candidate must never replace the committed database or rotate recovery state.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const saveFn=source.match(/function save\(\)\s*\{[\s\S]*?\n\}/);
  if(!saveFn)throw new Error('save() implementation not found');
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-invalid-save-'));
  try{
    const databaseFile=path.join(tempDir,'data.json');
    const committed='{"generation":1}';
    fs.writeFileSync(databaseFile,committed);
    let recoveryRotations=0;
    const context={
      fs,crypto,validateJsonFile,databaseSyncSaveGeneration:0,
      writeJsonSync:fd=>fs.writeSync(fd,'{broken'),
      refreshLastKnownGoodDatabase:()=>{recoveryRotations++;},
      DATA_DIR:tempDir,DB_FILE:databaseFile,
      db:{users:{member:{likes:2}},messages:[],privateMessages:[]},
      process:{pid:process.pid}
    };
    vm.createContext(context);
    vm.runInContext(saveFn[0]+'\nglobalThis.performSave=save;',context);
    assert.throws(()=>context.performSave());
    assert.equal(fs.readFileSync(databaseFile,'utf8'),committed);
    assert.equal(recoveryRotations,0);
    assert.deepEqual(fs.readdirSync(tempDir),['data.json']);
    pass('database save rejects malformed candidates before recovery rotation or atomic replacement and removes the temp file');
  }finally{fs.rmSync(tempDir,{recursive:true,force:true});}
}catch(error){fail('invalid database candidate atomic-save fixture',error.message);}

// Exercise the real uploaded-signature function against small byte fixtures.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const fn = source.match(/function uploadedSignatureMatches\(file, category='any'\)\s*\{[\s\S]*?\n\}/);
  if (!fn) throw new Error('signature function not found');
  const vmContext = { Buffer, fs: {
    openSync: () => 7,
    readSync: (_fd, target, offset, length) => { const count = Math.min(length, fixture.length); fixture.copy(target, offset, 0, count); return count; },
    closeSync: () => {}
  }};
  let fixture = Buffer.alloc(0);
  vm.createContext(vmContext);
  vm.runInContext(`${fn[0]}\nglobalThis.checkSignature = uploadedSignatureMatches;`, vmContext);
  const run = (bytes, mime, category='media') => { fixture = Buffer.from(bytes); return vmContext.checkSignature({path:'/virtual/upload',mimetype:mime},category); };
  const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  const html = Buffer.from('<!doctype html><html>');
  const mp4 = Buffer.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,0,0]);
  const webm = Buffer.from([0x1a,0x45,0xdf,0xa3,0x93,0x42,0x86,0x81]);
  const ok = run(png,'image/png','image') && !run(html,'image/png','image') && run(mp4,'video/mp4') && run(webm,'video/webm') && !run(html,'video/mp4');
  if (ok) pass('upload signature validator accepts valid containers and rejects MIME spoofing');
  else fail('upload signature validator accepts valid containers and rejects MIME spoofing');
} catch (error) { fail('upload signature fixture tests', error.message); }



// Deleting from a missing catalog must not initialize or mutate catalog state.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const routeStart = giftRoutesSource.indexOf("app.post('/api/admin/gifts/catalog/delete'");
  const routeEnd = giftRoutesSource.indexOf("  app.post('/api/admin/gift-vip'", routeStart + 8);
  const route = routeStart >= 0 ? giftRoutesSource.slice(routeStart, routeEnd > routeStart ? routeEnd : routeStart + 1800) : '';
  if (route.includes('const catalog=db[catalogKey];if(!Array.isArray(catalog))return {missing:true}') && !route.includes('db.giftCatalog=Array.isArray') && !route.includes('db.vipGiftCatalog=Array.isArray')) pass('missing gift catalog deletion does not initialize catalog state');
  else fail('missing gift catalog deletion does not initialize catalog state');
} catch (error) { fail('gift catalog deletion no-mutation regression', error.message); }



// Failed admin gift send must remove a profile that the route created only for this attempted mutation.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const routeStart = giftRoutesSource.indexOf("app.post('/api/admin/gift',requireAdmin,requireAuth,async(req,res)=>{");
  const routeEnd = giftRoutesSource.indexOf("app.post('/api/admin/gift/delete'", routeStart);
  const route = routeStart >= 0 && routeEnd > routeStart ? giftRoutesSource.slice(routeStart, routeEnd) : '';
  if (route.includes('const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles,n),p=profile(n)') && route.includes("if(!hadProfile)delete db.profiles[n];")) pass('failed admin gift send removes newly created profile');
  else fail('failed admin gift send removes newly created profile');
} catch (error) { fail('admin gift-send profile rollback regression', error.message); }

// Failed gift-catalog upload must roll back a newly initialized catalog property as well as the item/file.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const routeStart = giftRoutesSource.indexOf("app.post('/api/admin/gifts/catalog/upload'");
  const routeEnd = giftRoutesSource.indexOf("app.post('/api/admin/gifts/catalog/delete'", routeStart);
  const route = routeStart >= 0 && routeEnd > routeStart ? giftRoutesSource.slice(routeStart, routeEnd) : '';
  if (route.includes("catalogKey=category==='vip'?'vipGiftCatalog':'giftCatalog'") && route.includes('const previous=db[catalogKey],target=Array.isArray(previous)?previous:[]') && route.includes('db[catalogKey]=[...target,item]') && route.includes('if(previous===undefined)delete db[catalogKey];else db[catalogKey]=previous;')) pass('failed gift-catalog upload restores absent catalog state');
  else fail('failed gift-catalog upload restores absent catalog state');
} catch (error) { fail('gift-catalog upload rollback regression', error.message); }

// Deleting a nonexistent gift must not create a profile or trigger profile() expiry mutations.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const routeStart = giftRoutesSource.indexOf("app.post('/api/admin/gift/delete'");
  const routeEnd = giftRoutesSource.indexOf("  app.post('/api/admin/gifts/catalog/upload'", routeStart);
  const route = routeStart >= 0 && routeEnd > routeStart ? giftRoutesSource.slice(routeStart, routeEnd) : '';
  if (route.includes('const p=db.profiles[n];if(!p||!Array.isArray(p.gifts)||!p.gifts.length)return {missing:true}') && !route.includes('const p=profile(n)')) pass('deleting a missing gift does not create or mutate a profile');
  else fail('deleting a missing gift does not create or mutate a profile');
} catch (error) { fail('gift deletion no-mutation regression', error.message); }

// Socket.IO session ownership: a superseded socket must not reclaim a session by emitting join again.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const joinHandler = fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8');
  if (joinHandler.includes('socket.data.sid && (socket.data.sid !== requestedSid || !isCurrentSessionSocket(socket))') && joinHandler.includes('sessionUser(requestedSid)')) pass('superseded Socket.IO sessions cannot reclaim ownership through join');
  else fail('superseded Socket.IO sessions cannot reclaim ownership through join');
} catch (error) { fail('Socket.IO session ownership guard', error.message); }

// All upload routes must validate actual file bytes, and room-message HTTP fallback
// must prove that the same session joined the requested Socket.IO room.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + mediaUploadRoutesSource);
  const roomRoutes = fs.readFileSync(path.join(root, 'lib/admin/room-administration-routes.js'), 'utf8');
  const personalBannerRoutes = fs.readFileSync(path.join(root, 'lib/profile/personal-banner-routes.js'), 'utf8');
  const selfProfileRoutes = fs.readFileSync(path.join(root, 'lib/profile/self-profile-routes.js'), 'utf8');
  const uploadSources = [source, roomRoutes, personalBannerRoutes, selfProfileRoutes];
  const uploadCount = uploadSources.reduce((total, content) => total + (content.match(/uploadImage\.single\('file'\)/g) || []).length, 0);
  const validationCount = uploadSources.reduce((total, content) => total + (content.match(/validateUploadedContent\(/g) || []).length, 0);
  if (uploadCount >= 5 && validationCount >= uploadCount) pass(`all ${uploadCount} upload routes validate file content`);
  else fail('all upload routes validate file content', `validated ${validationCount}/${uploadCount}`);
  const publicMessageHandlers = fs.readFileSync(path.join(root, 'lib/chat/public-message-handlers.js'), 'utf8');
  const messageRouteStart = publicMessageHandlers.indexOf("app.post('/api/message'");
  const messageRouteEnd = publicMessageHandlers.indexOf('return { routes: 1 }', messageRouteStart);
  const messageRoute = messageRouteStart >= 0 && messageRouteEnd > messageRouteStart ? publicMessageHandlers.slice(messageRouteStart, messageRouteEnd) : '';
  if (messageRoute.includes('socket.data?.sid === sessionId') && messageRoute.includes('socket.rooms.has(room)')) pass('HTTP messages require active membership in the requested room');
  else fail('HTTP messages require active membership in the requested room');
  if (mediaUploadRoutesSource.includes('db.privateMessages = [...previousMessages, message].slice(-5000)') && mediaUploadRoutesSource.includes('removePrivateMediaIfUnreferenced(oldMessage.media.url)') && mediaUploadRoutesSource.includes('await saveAsync()') && source.includes('privateMessages: []') && source.includes('db.wall=previousWall')) pass('private media stays in memory, evicted media is removed only when unreferenced, and wall posts retain rollback protection');
  else fail('private media stays in memory while wall posts retain rollback protection');
} catch (error) { fail('upload/message authorization checks', error.message); }



// Private conversation hiding must use the shared all-database reference guard before deleting media.
try {
  const source = fs.readFileSync(path.join(root, 'lib/chat/private-conversation-routes.js'), 'utf8');
  const start = source.indexOf("app.post('/api/private/hide'");
  const end = source.indexOf("app.get('/api/private/contacts'", start);
  const route = start >= 0 && end > start ? source.slice(start, end) : '';
  if (route.includes('removePrivateMediaIfUnreferenced(mediaUrl)') &&
      !route.includes('fs.unlinkSync(path.join(PRIVATE_MEDIA_DIR')) pass('hiding a private conversation preserves media referenced outside retained private messages');
  else fail('hiding a private conversation preserves media referenced outside retained private messages');
} catch (error) { fail('private conversation media reference guard', error.message); }

// VIP membership, catalogue gifts, and visual ranks are independent member distinctions.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const giftStart=giftRoutesSource.indexOf("app.post('/api/admin/gift',"),giftEnd=giftRoutesSource.indexOf("app.post('/api/admin/gift/delete'",giftStart);const gift=giftStart>=0&&giftEnd>giftStart?giftRoutesSource.slice(giftStart,giftEnd):'';
  const vipStart=giftRoutesSource.indexOf("app.post('/api/admin/gift-vip',"),vipEnd=giftRoutesSource.indexOf("app.post('/api/admin/vip/:name/revoke'",vipStart);const vip=vipStart>=0&&vipEnd>vipStart?giftRoutesSource.slice(vipStart,vipEnd):'';
  const rank = source.match(/app\.post\('\/api\/admin\/rank',[\s\S]*?\n\}\);/);
  const css = fs.readFileSync(mainPath, 'utf8');
  if (gift && gift.includes('p.gifts=[record]') && !gift.includes('denyBadgeForRank') && !gift.includes('delete p.vipManualUntil')) pass('catalogue gifts preserve independent VIP membership and do not block active ranks');
  else fail('catalogue gifts preserve independent VIP membership and do not block active ranks');
  if (vip && vip.includes('p.vipManualUntil=') && !vip.includes('denyBadgeForRank') && !vip.includes('p.gifts=[]')) pass('VIP membership is granted independently and preserves both super rank and existing gifts');
  else fail('VIP membership is granted independently and preserves both super rank and existing gifts');
  if (css.includes('Number(x?.profile?.vipManualUntil)>Date.now()') && css.includes('!x?.profile?.vipSubscriptionId&&Number(x?.profile?.vipUntil)>Date.now()')) pass('member VIP badge uses manual expiry and never treats a stale linked subscription expiry as manual VIP');
  else fail('member VIP badge uses manual expiry and never treats a stale linked subscription expiry as manual VIP');
  if (rank && rank[0].includes('delete p.rankSubscriptionId') && !rank[0].includes('p.gifts=[]') && !rank[0].includes('delete p.vipManualUntil')) pass('manual rank changes preserve independent VIP membership and received gifts');
  else fail('manual rank changes preserve independent VIP membership and received gifts');
  if (css.includes('rimaz-identity-layout-canonical-v469314') && css.includes('function personalBannerIdentity') && css.includes('onlineIdentity') && css.includes('.memberNameLine') && css.includes('.memberSub')) pass('online-members panel uses one layout with name and status beside rank');
  else fail('online-members status/name/rank unified layout');
} catch (error) { fail('badge exclusivity and online layout checks', error.message); }

// Rank hierarchy is enforced centrally for every member-targeted administrative action.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const permissionRoutes = fs.readFileSync(path.join(root, 'lib/admin/rank-permission-routes.js'), 'utf8');
  const roomModeration = fs.readFileSync(path.join(root, 'lib/admin/room-moderation-routes.js'), 'utf8');
  const roomModerationCompact = roomModeration.replace(/\s+/g, '');
  const wallRoutes = fs.readFileSync(path.join(root, 'lib/chat/wall-routes.js'), 'utf8');
  const expectedLevels = ["id:'super-red',name:'السوبر الأحمر',level:400","id:'super-white',name:'السوبر الأبيض',level:500","id:'super-black',name:'السوبر الأسود',level:600","id:'crown-silver',name:'البنر الفضي',level:700","id:'crown-gold',name:'البنر الذهبي',level:800","id:'admin-shield',name:'الإداري',level:900","id:'admin-full',name:'ADMIN كامل الصلاحيات',level:1000"];
  const checks = [
    ['seven built-in ranks retain safe ascending default levels and saved levels drive hierarchy', expectedLevels.every(x => source.includes(x)) && source.includes('const definition=rankDefinition(rank),level=Number(definition?.level)') && source.includes('Number.isSafeInteger(savedLevel)')],
    ['only strictly higher ranked targets are protected', source.includes('targetLevel>actorLevel')],
    ['legacy member-action VIP and gift handlers allow independent VIP/rank state', memberActionRoutesSource.includes("if(action==='grant-vip')") && memberActionRoutesSource.includes("if(action==='gift')") && !memberActionRoutesSource.includes('denyBadgeForRank') && !memberActionRoutesSource.includes('p.gifts=[]')],
    ['ordinary members/guests and the site owner are excluded from the new rank comparison', source.includes('if(!actor||isOwner(actor)||!targetName||isOwnerName(targetName))return false')],
    ['permission_manage does not bypass hierarchy for ordinary moderation or profile actions', !source.includes("if(hasPermission(actor,'permission_manage'))return false;")],
    ['delegated permission editing is the only explicit higher-rank exception and cannot grant permissions the actor lacks', !source.includes("if(hasPermission(actor,'permission_manage'))return false;") && permissionRoutes.includes("if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))") && permissionRoutes.includes('requested.some(p=>!own.has(p))')],
    ['rank guard returns the requested Arabic permission message', source.includes('صلاحية هذه الرتبة أعلى منك') && source.includes('HIGHER_RANK_PROTECTED')],
    ['central member actions enforce hierarchy before moderation and global bans', source.includes('registerMemberActionRoutes(app,') && memberActionRoutesSource.includes('denyHigherRankTarget(actor,n,res)')],
    ['room ban/mute helper enforces hierarchy server-side and commits asynchronously', roomModerationCompact.includes('asyncfunctionroomAction(type,req,res)') && roomModerationCompact.includes('denyHigherRankTarget(req.user,name,res)') && roomModerationCompact.includes('awaitsaveAsync()')],
    ['profile name/color edits and avatar deletion enforce hierarchy after owner-protection handling', memberProfileRoutesCompact.includes("app.patch('/api/admin/profile/:name',requireAdmin,async(req,res)=>{") && memberProfileRoutesCompact.includes("app.delete('/api/admin/avatar/:name',requireAdmin,async(req,res)=>{") && memberProfileRoutesCompact.includes('notifyOwnerProtectedAttempt(req.user,action)') && memberProfileRoutesCompact.includes('if(denyHigherRankTarget(req.user,name,res))return')],
    ['direct rank assignment enforces hierarchy and generic role route is retired', source.includes("app.post('/api/admin/rank'") && source.includes('if(denyHigherRankTarget(actor,n,res))return') && !source.includes("app.post('/api/admin/role'") && !source.includes('role_assign')],
    ['additional member edits and removals enforce hierarchy', memberProfileRoutesCompact.includes("app.patch('/api/admin/member-stats/:name',requireAdmin,async(req,res)=>{") && permissionRoutes.includes("app.put('/api/admin/account-permissions/:name'") && wallRoutes.includes("if(action==='clear'||action==='delete-user')") && roomModerationCompact.includes("app.post('/api/admin/unban'") && roomModerationCompact.includes('if(denyHigherRankTarget(req.user,name,res))return')],
    ['VIP, gifts, and ranks have no mutual-exclusion guard', !source.includes('function denyBadgeForRank(name,p,res)') && !memberActionRoutesSource.includes('denyBadgeForRank') && !giftRoutesSource.includes('denyBadgeForRank')],
    ['member-action gifts replace rather than accumulate', memberActionRoutesSource.includes("if(action==='gift')") && memberActionRoutesSource.includes('p.gifts=[record]') && !memberActionRoutesSource.includes('p.gifts.unshift(record)')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  const levels = { 'super-red':400, 'super-white':500, 'super-black':600, 'crown-silver':700, 'crown-gold':800, 'admin-shield':900, 'admin-full':1000 };
  const simulate = new Function('levels', `const isOwner = user => !!user?.owner; const isOwnerName = name => name === 'site-owner'; const hasPermission = (user,p) => p==='permission_manage' && !!user?.fullAdmin; const coreRankLevelForName = name => levels[name] ?? null; ${source.match(/function higherRankTargetError\(actor,targetName\)\{[\s\S]*?\n\}/)[0]}; return higherRankTargetError;`)(levels);
  const scenarios = [
    ['lower super cannot act on admin', simulate({name:'super-red'}, 'admin-shield') === true],
    ['admin can act on lower super', simulate({name:'admin-shield'}, 'super-red') === false],
    ['highest admin can act on lower admin tier', simulate({name:'admin-full'}, 'admin-shield') === false],
    ['equal ranks can act on each other', simulate({name:'super-white'}, 'super-white') === false],
    ['ordinary member target is not added to rank protection', simulate({name:'super-red'}, 'ordinary-member') === false],
    ['site owner remains outside the new rank guard', simulate({name:'super-red',owner:true}, 'admin-full') === false],
    ['delegated permission manager cannot bypass higher-rank protection for moderation', simulate({name:'super-red',fullAdmin:true}, 'admin-shield') === true]
  ];
  for (const [label, ok] of scenarios) ok ? pass(label) : fail(label);
} catch (error) { fail('rank hierarchy regression checks', error.message); }

// Chat messages must remain queued until durable storage commits them; retries are bounded and admission is explicit.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const add=source.match(/function addMessage\(m\)\s*\{[\s\S]*?\n\}/);
  const batch=source.match(/function scheduleMessageSave\(delay=100\)\s*\{[\s\S]*?\n\}/);
  const flush=source.match(/async function flushMessageWritesTransaction\(\)\s*\{[\s\S]*?\n\}/);
  if(add&&batch&&flush&&add[0].includes('pendingMessageWrites.push({message:m,resolve,reject,enqueuedAt:Date.now()})')
    &&add[0].includes('MAX_PENDING_MESSAGE_WRITES')&&add[0].includes('shutdownStarted')
    &&batch[0].includes('flushMessageWrites()')&&batch[0].includes('shutdownStarted')
    &&flush[0].includes('saveAsync()')&&flush[0].includes('db.messages=previousMessages')
    &&flush[0].includes('pendingMessageWrites.splice(0,batch.length)')
    &&flush[0].includes('scheduleMessageSave(retryDelay)')
    &&flush[0].includes('const evictedMessages=nextMessages.slice(0,Math.max(0,nextMessages.length-1000))')
    &&flush[0].includes('for(const evicted of evictedMessages)if(evicted?.media?.url)removePublicUploadIfUnreferenced(evicted.media.url)')
    &&flush[0].indexOf('saveAsync();')<flush[0].indexOf('removePublicUploadIfUnreferenced(evicted.media.url)')
    &&!flush[0].includes('pendingMessageWrites.splice(0)')
    &&!flush[0].includes('entry.reject(error)')
    &&source.includes('const MAX_PENDING_MESSAGE_WRITES=1000')
    &&fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8').includes('res.status(queueFull ? 503 : 500)')
    &&fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8').includes('الخادم مشغول بحفظ الرسائل، حاول بعد قليل')
    &&source.includes('function gracefulShutdown(signal)'))
    pass('chat message writes retain the pending queue across repeated save failures, use capped backoff and a bounded admission limit, and flush during graceful shutdown');
  else fail('chat message write batching, durable retry queue, and shutdown flush');
  if(source.includes('const processBootId=crypto.randomUUID()')&&source.includes('boot=${processBootId}')&&source.includes('Rimaz server listening on ${PORT}; ${processLifecycleMemorySummary()}')&&source.includes("process.on('uncaughtExceptionMonitor'")&&source.includes("process.once('exit'")&&source.includes('Rimaz graceful shutdown requested')&&source.includes('Rimaz fatal-process diagnostics'))
    pass('process lifecycle diagnostics record fatal exceptions, exit status, uptime, and memory without intercepting Node termination');
  else fail('process lifecycle diagnostics preserve default fatal-exception behavior');
} catch(error){fail('chat write batching checks',error.message);}

// Exercise the real queue functions with transient and persistent storage failures.
(async()=>{
  try{
    const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
    const start=source.indexOf('let shutdownStarted=false;');
    const end=source.indexOf('\nfunction notify(name,item)',start);
    if(start<0||end<0)throw new Error('chat persistence queue block was not found');
    const block=source.slice(start,end);
    let failures=2,saved=[];
    const delays=[];
    const context={
      createDailyMessageScheduler,
      withChatPersistenceTransaction:work=>Promise.resolve().then(work),
      setTimeout:(fn,delay)=>{delays.push(delay);return {fn,unref(){}};},
      clearTimeout:()=>{},
      console:{error:()=>{},warn:()=>{}},
      db:{messages:[{id:'existing'}]},
      saveAsync:async()=>{if(failures-->0)throw new Error('simulated disk failure');saved=context.db.messages.map(item=>item.id);}
    };
    vm.createContext(context);
    vm.runInContext(block+';globalThis.enqueue=addMessage;globalThis.flush=flushMessageWrites;',context);
    const committed=context.enqueue({id:'queued'});
    const overflow=await context.enqueue({id:'overflow'}).then(()=>false,error=>/queue is full/.test(error.message));
    const first=await context.flush();
    const retainedAfterFirst=first===false&&context.pendingMessageWrites.length===1&&context.db.messages.length===1;
    const second=await context.flush();
    const retainedAfterSecond=second===false&&context.pendingMessageWrites.length===1&&context.db.messages.length===1;
    const third=await context.flush();
    await committed;
    const retryWorks=overflow&&retainedAfterFirst&&retainedAfterSecond&&third===true
      &&context.pendingMessageWrites.length===0&&saved.join(',')==='existing,queued'
      &&delays.includes(100)&&delays.includes(1000)&&delays.includes(2000);
    context.shutdownStarted=true;
    const rejectsDuringShutdown=await context.enqueue({id:'late'}).then(()=>false,error=>/shutting down/.test(error.message));
    if(retryWorks&&rejectsDuringShutdown)pass('chat queue retains messages through repeated disk failures, retries with increasing delays, rejects overflow clearly, and blocks writes during shutdown');
    else fail('chat queue runtime retry and admission behavior',JSON.stringify({overflow,retainedAfterFirst,retainedAfterSecond,third,retryWorks,rejectsDuringShutdown,delays,saved}));
  }catch(error){fail('chat queue runtime retry and admission behavior',error.message);process.exitCode=1;}
})();

// Public room and wall content have a 12-hour retention policy with media cleanup.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const retentionSource=fs.readFileSync(path.join(root,'lib/chat/public-retention.js'),'utf8');
  const ok = source.includes('const PUBLIC_RETENTION_MS=12*60*60*1000')
    && source.includes('async function cleanupExpiredPublicContent(now=Date.now())')
    && retentionSource.includes("message?.room === 'public'")
    && retentionSource.includes('const expiredWallIds = new Set()')
    && retentionSource.includes('removeMedia(url)')
    && source.includes('cleanupExpiredPublicContent().catch(error=>console.error(') && source.includes('},60*1000)');
  if (ok) pass('public room messages and wall posts expire after 12 hours with orphan media cleanup and a one-minute sweep');
  else fail('12-hour public and wall retention policy');
} catch (error) { fail('12-hour retention checks', error.message); }

// Exercise the extracted asynchronous retention service with public, wall, room, and avatar data.
;(async()=>{
 try{
  const {createPublicRetentionService}=require('./lib/chat/public-retention');
  const now=2000000000000,removedFiles=[],events=[];
  const old=now-12*60*60*1000-1000,fresh=now-60000;
  const oldMedia='/uploads/old-wall.jpg';
  const db={
   messages:[
    {id:'old-public',room:'public',at:old,text:'expired'},
    {id:'new-public',room:'public',at:fresh,text:'keep'},
    {id:'old-other-room',room:'friends',at:old,text:'keep'},
    {id:'old-announcement',room:'public',at:old,type:'announcement',text:'keep'}
   ],
   wall:[{id:'old-post',at:old,media:{url:oldMedia}},{id:'new-post',at:fresh,text:'keep'}],
   wallLikes:{'old-post':['a'],'new-post':['b']},
   wallComments:{'old-post':['old'],'new-post':['new']},
   profiles:{a:{avatar:oldMedia}},users:{a:{likes:10}}
  };
  const service=createPublicRetentionService({
   db,retentionMs:12*60*60*1000,
   save:async()=>{events.push('saved');},
   emit:(...args)=>events.push(args),
   removeMedia:url=>{const referenced=Object.values(db.profiles||{}).some(profile=>profile.avatar===url);if(!referenced)removedFiles.push(url);},
   logger:{log:()=>{},error:()=>{}}
  });
  await service.cleanup(now);
  const msgIds=db.messages.map(x=>x.id).join(','),wallIds=db.wall.map(x=>x.id).join(',');
  const ok=msgIds==='new-public,old-other-room,old-announcement'&&wallIds==='new-post'
   &&!Object.hasOwn(db.wallLikes,'old-post')&&!Object.hasOwn(db.wallComments,'old-post')
   &&removedFiles.length===0&&db.users.a.likes===10&&events[0]==='saved';
  if(ok)pass('retention runtime fixture removes only expired public/wall content and preserves referenced avatar/account data');
  else fail('retention runtime fixture',JSON.stringify({msgIds,wallIds,removedFiles,events}));
 }catch(error){fail('retention runtime fixture',error.message);process.exitCode=1;}
})();// Announcement fan-out is one transaction: do not leave a partial broadcast
// across rooms if the database write fails.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource + '\n' + announcementRoutesSource);
  const routeStart=source.indexOf("app.post('/api/admin/broadcast'");
  const routeEnd=source.indexOf("\n  });",routeStart);
  const route=routeStart>=0&&routeEnd>=0?source.slice(routeStart,routeEnd+6):'';
  if (route && route.replace(/\s+/g,'').includes('publishAnnouncement(item,{register:true})') && route.includes('Announcement publication transaction failed') && route.includes('scheduleAnnouncementExpiry(item)') && route.includes('schedulePermanentAnnouncement(item)') && source.includes("const ANNOUNCEMENT_INTERVAL_MS=15*60*1000") && source.includes("room:'__broadcast__'") && source.includes("io.emit('message',message)") && source.includes('function roomHistoryWithAnnouncements(roomId,viewer,createdAt=0)') && fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('roomHistoryWithAnnouncements(room, user, Number(user.created) || 0)') && source.includes("title:item.title||'إعلان إداري'")) pass('site-wide announcement publication commits its record, message and schedule metadata before broadcasting');
  else fail('site-wide announcement delivery is persisted atomically and timed correctly');
} catch(error){fail('unified permission persistence checks',error.message)}

// WebRTC signaling must be tied to a server-authorized offer, validate payloads,
// and rate-limit relay events to prevent arbitrary signaling abuse.
try {
  const source = fs.readFileSync(path.join(root, 'lib/chat/private-call-signaling.js'), 'utf8');
  const serverSource = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
const offerStart=source.indexOf("socket.on('call-offer'"), answerStart=source.indexOf("socket.on('call-answer'"), rejectStart=source.indexOf("socket.on('call-reject'"), iceStart=source.indexOf("socket.on('ice'");
  const offer=offerStart>=0&&answerStart>offerStart?source.slice(offerStart,answerStart):'';
  const answer=answerStart>=0&&rejectStart>answerStart?source.slice(answerStart,rejectStart):'';
  const ice=iceStart>=0?source.slice(iceStart):'';
  const disconnectSource = fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8');
  const disconnect = disconnectSource.includes("socket.on('disconnect'") && disconnectSource.includes("clearActiveCallPairsForSession(sid, user?.name || '')");
  const ok = serverSource.includes('const activeCallPairs = new Map()') && serverSource.includes('function allowCallSignal(') && serverSource.includes('function validSessionDescription(') && serverSource.includes('function validIceCandidate(')
    && offer.includes("validSessionDescription(d.offer, 'offer')") && offer.includes('allowCallSignal(sid)')
    && answer.includes("validSessionDescription(d.answer, 'answer')") && answer.includes('state.callee !== sid')
    && ice.includes('validIceCandidate(d.candidate)') && ice.includes('activeCallPairs.get(')
    && disconnect;
  if (ok) pass('WebRTC signaling validates offers/answers/candidates, requires an active peer pair, rate-limits, and cleans up on disconnect');
  else fail('WebRTC signaling authorization and validation');
} catch (error) { fail('WebRTC signaling checks', error.message); }

// Room administration must roll back every in-memory mutation when persistence fails.
try {
  const source = fs.readFileSync(path.join(root, 'lib/admin/room-administration-routes.js'), 'utf8');
  const compact = source.replace(/\s+/g, '');
  const checks = [
    ['admin room creation rolls back after a failed durable save', compact.includes('Adminroomcreationsavefailed:') && compact.includes('db.rooms=db.rooms.filter(item=>item.id!==id)')],
    ['room password lock restores the prior hash after a failed save', compact.includes('Roomlocksavefailed:') && compact.includes('awaitsaveAsync()') && compact.includes('room.passwordHash=previous')],
    ['room unlock restores the prior hash after a failed save', compact.includes('Roomunlocksavefailed:') && compact.includes('awaitsaveAsync()') && compact.includes('room.passwordHash=previous')],
    ['room edits validate unique names and restore the previous record after a failed save', compact.includes('Roomupdatesavefailed:') && compact.includes('Object.assign(room,previous)') && compact.includes('item.id!==room.id')],
    ['room deletion restores the room and moderation metadata after a failed save', compact.includes('Roomdeletionsavefailed:') && compact.includes('db.rooms.splice(index,0,removed)') && compact.includes('oldBans') && compact.includes('oldMutes')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('room administration integrity checks', error.message); }


// v46.26 granular rank-permission regression checks
try {
  const permissionServer = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const permissionMap = fs.readFileSync(path.join(root, 'lib/admin/permission-route-map.js'), 'utf8');
  const permissionHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const key of ['audit_view','stats_view','chat_filter_manage','member_status_manage']) {
    if (!permissionServer.includes(key) || !permissionHtml.includes(key)) throw new Error(`missing ${key}`);
  }
  if (!permissionMap.includes("if(p==='/api/admin/audit-logs')return req.method==='DELETE'?'audit_clear':'audit_view'")) throw new Error('audit read/clear endpoints are not independently permission-gated');
  if (!permissionMap.includes("if(p==='/api/admin/chat-filter'||p==='/api/admin/chat-filter/monitor-log')return 'chat_filter_manage'")) throw new Error('filter settings and monitor-log endpoints are not permission-gated');
  if (!permissionMap.includes("if(p==='/api/admin/profile/status')return 'member_status_manage'")) throw new Error('status endpoint is not permission-gated');
  if (permissionServer.includes('إدارة الصلاحيات مخصصة لرتبة ADMIN الكاملة')) throw new Error('rank permission assignment remains locked');
  pass('v46.26 granular permissions are present in rank editor and server routes');
} catch (error) { fail('v46.26 granular permission checks', error.message); }


// v46.28 admin panel visibility and gift-notice regression checks
try {
  const permissionHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const permissionServer = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  if (!permissionHtml.includes("document.querySelectorAll('.overlay.admin .tabs button')")) throw new Error('admin tab filter does not target the actual tab container');
  if (permissionHtml.includes("document.querySelectorAll('.overlay.adminPanel .tabs button')")) throw new Error('stale incorrect admin tab selector remains');
  for (const key of ['users_view','grant_likes','reset_likes','room_create','announcement_post','announcement_delete','member_status_manage','wall_delete_user']) {
    if (!permissionHtml.includes(key)) throw new Error(`missing client permission ${key}`);
  }
  if (!permissionHtml.includes("welcome:can('welcome_manage')")) throw new Error('welcome tab is not aligned with its permission');
  if (!permissionHtml.includes("can('profile_edit')") || !permissionHtml.includes("can('member_ip')")) throw new Error('member action buttons are not individually filtered');
  if (!giftRoutesSource.includes('fromDisplayName:displayName(req.user.name)') || !giftRoutesSource.includes('fromProfile:profile(req.user.name)')) throw new Error('gift sender identity is incomplete');
  if (permissionServer.includes("req.user.name+' (admin) هدية:")) throw new Error('gift sender name can still be duplicated');
  if (!permissionHtml.includes('rimaz-gift-alert-title') || !permissionHtml.includes('rimaz-gift-sender')) throw new Error('reference gift alert layout is missing');
  pass('v46.28 role-specific admin buttons and reference gift notice');
} catch (error) { fail('v46.28 admin visibility and gift notice checks', error.message); }


// v46.74: one seven-rank permission model + exact per-account overrides.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource),html=fs.readFileSync(mainPath,'utf8');
 const block=src.match(/function hasPermission\(user,permission\)\{[^}]*\}/)?.[0]||'';
 const api=fs.readFileSync(path.join(root,'lib/admin/rank-permission-routes.js'),'utf8');
 const ui=html.slice(html.indexOf('async function adminRankPermissionEditor'),html.indexOf('function filterAdminTabs'));
 if(!src.includes("const RANK_PERMISSION_PROFILES=['admin-full','admin-shield','crown-gold','crown-silver','super-black','super-white','super-red'];"))throw new Error('the canonical seven ranks are not defined');
 if(ui.includes('المنصب الإداري العام (admin)')||ui.includes('منصب السوبر العام (super)')||ui.includes('منصب البنر العام (banner)'))throw new Error('obsolete generic role selectors remain');
 if(!api.includes("if(!RANK_PERMISSION_PROFILES.includes(rank))"))throw new Error('rank permissions API still accepts generic roles');
 if(!block.includes('effectivePermissionsForUser(user).has(permission)'))throw new Error('permission resolver is not using a single effective set');
 if(!src.includes('if(Array.isArray(accountSet))return new Set(accountSet.filter(p=>Object.hasOwn(PERMISSION_CATALOG,p)))'))throw new Error('per-account exact permission set missing');
 if(!ui.includes('هذا التخصيص يستبدل صلاحيات الرتبة لهذا الحساب وحده'))throw new Error('per-account exact override is not explained in the UI');
 if(!ui.includes('resetAccountPermissions'))throw new Error('reset-to-rank control missing');
 if(!api.includes("else nextMap[key]=[...new Set(requested)];"))throw new Error('member permissions are not saved as an exact replacement');
 if(src.includes("if(p==='/api/admin/role')return 'role_assign'")||src.includes("role_assign:'تغيير المناصب الإدارية'"))throw new Error('obsolete generic role assignment still exists');
 pass('v46.74 seven-rank-only model and exact account-level permission overrides');
} catch(error) { fail('v46.74 permission architecture regression',error.message); }

// Runtime behavior: same rank inherits shared defaults; account override replaces them exactly.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
 const fn=(src.match(/function effectivePermissionsForUser\(user\)\{[\s\S]*?\n\}/)?.[0]||'')+'\n'+(src.match(/function hasPermission\(user,permission\)\{[^}]*\}/)?.[0]||'');
 const db={accountPermissions:{second:['panel_access','kick_room']}};
 const profiles={first:{rank:'admin-full'},second:{rank:'admin-full'},limited:{rank:'super-red'},lowerFull:{rank:'super-red'}};
 const defs={'admin-full':{permissions:['panel_access','users_view','kick_room','permission_manage','site_admin']},'super-red':{permissions:['panel_access']}};
 const context={db,ALL_PERMISSION_KEYS:['panel_access','users_view','kick_room','permission_manage','site_admin'],PERMISSION_CATALOG:{panel_access:1,users_view:1,kick_room:1,permission_manage:1,site_admin:1},isOwner:u=>!!u.owner,profile:n=>profiles[n]||{},rankDefinition:id=>defs[id]||null,keyName:n=>String(n||'').toLowerCase(),Object};
 vm.runInNewContext(fn,context);const check=vm.runInNewContext('hasPermission',context);
 const first={name:'first'},second={name:'second'},limited={name:'limited'},owner={name:'owner',owner:true};
 if(!check(first,'site_admin')||!check(first,'permission_manage'))throw new Error('full rank does not inherit full permissions');
 if(check(second,'site_admin')||check(second,'permission_manage')||!check(second,'kick_room'))throw new Error('account override does not replace inherited permissions exactly');
 if(check(limited,'site_admin')||!check(limited,'panel_access'))throw new Error('lower rank baseline is incorrect');
 defs['super-red'].permissions=['panel_access','users_view','kick_room','permission_manage','site_admin'];const lowerFull={name:'lowerFull'};if(!check(lowerFull,'site_admin')||!check(lowerFull,'permission_manage'))throw new Error('a lower visual rank cannot receive the complete permission set');
 if(!check(owner,'site_admin'))throw new Error('owner unconditional permission boundary failed');
 pass('v46.74 runtime tests verify per-account restriction without affecting same-rank peers');
} catch(error) { fail('v46.74 runtime permission behavior',error.message); }

// Startup migration collapses generic roles into the seven-rank model and retires old stores.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
 const start=src.indexOf('function migrateLegacyPermissionModel(){'),end=src.indexOf('migrateLegacyPermissionModel();',start)+'migrateLegacyPermissionModel();'.length;
 if(start<0||end<0)throw new Error('startup rank migration block not found');
 const normStart=src.indexOf('function normalizePermissionList('),normEnd=src.indexOf('const DEFAULT_RANK_PERMISSIONS',normStart);
 const migration=src.slice(normStart,normEnd)+'\n'+src.slice(start,end);
 const catalog={panel_access:1,users_view:1,site_admin:1,permission_manage:1,shortcuts_manage:1,smileys_manage:1,kick_room:1,room_create:1,room_edit:1,room_delete:1,room_lock:1,room_image_manage:1,gift_catalog_manage:1};
 const db={permissionModelVersion:0,users:{primary:{role:'admin'},second:{role:'admin'},oldSuper:{role:'super'},manual:{role:'member'}},guests:{},profiles:{primary:{rank:'admin-full'},second:{rank:'admin-full'},oldSuper:{rank:'none'},manual:{rank:'super-red'}},rankDefinitions:[{id:'admin-full',permissions:['panel_access'],updatedAt:1000},{id:'super-red',permissions:['panel_access'],updatedAt:1000}],rolePermissions:{admin:['panel_access','users_view','site_admin','permission_manage','rooms_manage','chat_tools_manage'],super:['panel_access','users_view','shortcuts_manage','smileys_manage']},rolePermissionMeta:{customized:{admin:true},updatedAt:{admin:2000}},permissionOverrides:{manual:['kick_room']},accountPermissions:{}};
 const profiles=db.profiles;const context={db,ALL_PERMISSION_KEYS:Object.keys(catalog),PERMISSION_CATALOG:catalog,RANK_PERMISSION_PROFILES:['admin-full','admin-shield','crown-gold','crown-silver','super-black','super-white','super-red'],profile:n=>profiles[n]||(profiles[n]={rank:'none'}),rankDefinition:id=>db.rankDefinitions.find(r=>r.id===id)||null,keyName:n=>String(n||'').toLowerCase(),save:()=>{context.saved=true},Date,Object,console};
 vm.runInNewContext(migration,context);
 if(db.users.primary.role!=='member'||db.users.second.role!=='member'||profiles.oldSuper.rank!=='super-red')throw new Error('legacy account roles were not folded into rank records');
 const migratedAdmin=db.rankDefinitions.find(r=>r.id==='admin-full').permissions;if(!migratedAdmin.includes('site_admin')||!migratedAdmin.includes('room_create')||!migratedAdmin.includes('shortcuts_manage')||!migratedAdmin.includes('smileys_manage'))throw new Error('generic role and umbrella permissions were not folded into rank 1');
 if(!Array.isArray(db.accountPermissions.manual)||!db.accountPermissions.manual.includes('kick_room'))throw new Error('legacy additive account permissions were not migrated to exact account permissions');
 if(db.rolePermissions!==undefined||db.rolePermissionMeta!==undefined||db.permissionOverrides!==undefined)throw new Error('legacy generic permission stores were not retired');
 pass('startup migration preserves existing access while retiring generic roles and permission stores');
} catch(error) { fail('startup seven-rank migration behavior',error.message); }

// v46.69 administration tools: persistent login history, owner-only settings and safe DB backup.
try {
  const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const authSrc=fs.readFileSync(path.join(root,'lib/auth/entry-routes.js'),'utf8');
  const auditSrc=fs.readFileSync(path.join(root,'lib/auth/login-audit-recorder.js'),'utf8');
  const html=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['v46.69 stores bounded login history without raw full IP addresses',auditSrc.includes('database.loginHistory = [{')&&auditSrc.includes('].slice(0, 1000)')&&auditSrc.includes("split('.').slice(0, 3).join('.') + '.0'")&&authSrc.includes('async function createTrackedSession')&&authSrc.includes('await recordLoginEvent(req, name, type, eventKind)')&&authSrc.includes('await revokeSession(sessionId, name)')],
    ['v46.69 site settings are owner/delegated-site-admin protected and registration/guest gates are server-enforced',fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("app.put('/api/admin/site-settings', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("hasPermission(req.user, 'site_admin')")&&authSrc.includes('allowRegistration === false')&&authSrc.includes('allowGuests === false')],
    ['v46.69 site-settings rollback restores audit-log root on persistence failure',fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('const previousSettings = db.siteSettings')&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('if (previousAudit === undefined) delete db.adminAuditLogs')&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("app.put('/api/admin/site-settings', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('withChatPersistenceTransaction(async () =>')&&fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('await saveAsync()')],
    ['v46.69 database backup is protected and excludes active sessions',src.includes("app.get('/api/admin/backup/database',requireAdmin")&&src.includes('database:{...db,sessions:{},privateMessages:[]}')&&fs.readFileSync(path.join(root,'lib/admin/login-history-routes.js'),'utf8').includes("app.get('/api/admin/login-history', requireAdmin,")&&fs.readFileSync(path.join(root,'lib/admin/login-history-routes.js'),'utf8').includes("app.delete('/api/admin/login-history', requireAdmin,")],
    ['v46.69 delegated health diagnostics report database and uploads sizes without destructive actions',src.includes("app.get('/api/admin/health',requireAdmin")&&src.includes('const uploads=walk(UP_DIR)')&&src.includes('heapUsed:memory.heapUsed')],
    ['v46.69 VIP grants support bounded durations and explicit revocation',giftRoutesSource.includes('days<1||days>365')&&giftRoutesSource.includes("app.post('/api/admin/vip/:name/revoke',requireAdmin")&&giftRoutesSource.includes('delete p.vipGrantedAt')],
    ['v46.69 owner admin UI includes settings, login history export and database backup',html.includes("adminTab('site')")&&html.includes('saveSiteSettings()')&&html.includes('exportLoginHistory()')&&html.includes('downloadDatabaseBackup()')&&html.includes('loadPublicSiteSettings()')],
  ];
  for(const [label,ok] of checks) ok?pass(label):fail(label);
  if(html===fs.readFileSync(publicPath,'utf8'))pass('v46.69 browser entry files remain identical');else fail('v46.69 browser entry files remain identical');
} catch(error){fail('v46.69 admin tools verification',error.message)}




// v46.27 permission-editor localization and client/server compatibility checks
try {
  const permissionServer = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const permissionHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const key of ['audit_view','stats_view','chat_filter_manage','member_status_manage']) {
    if (!permissionServer.includes(key) || !permissionHtml.includes(key)) throw new Error(`missing ${key}`);
  }
  for (const label of ['عرض سجل العمليات وتصديره','عرض إحصائيات الموقع','إدارة فلتر الكلمات','إدارة حالات الأعضاء']) {
    if (!permissionHtml.includes(label)) throw new Error(`missing Arabic label ${label}`);
  }
  if (!permissionHtml.includes('عدم توافق نسخة الواجهة والسيرفر')) throw new Error('client compatibility preflight missing');
  const permissionRoutes = fs.readFileSync(path.join(root, 'lib/admin/rank-permission-routes.js'), 'utf8');
  if (!(permissionServer + permissionRoutes).includes('permissionSchemaVersion:21') || !(permissionServer + permissionRoutes).includes('permissionKeys:ALL_PERMISSION_KEYS')) throw new Error('server permission schema metadata missing');
  if (!permissionHtml.includes("['الأدوات والإضافات الجديدة',['audit_view','audit_clear','stats_view','health_view','chat_filter_manage','member_status_manage','private_chat_override','presence_hidden_view','hidden_login','ghost_login']]")) throw new Error('custom rank editor missing new permission group');
  pass('v46.27 Arabic permission labels and client/server schema compatibility');
} catch (error) { fail('v46.27 permission compatibility checks', error.message); }

// v46.29 regression checks: online row status placement, duplicate legacy identities,
// and rank-based welcome-message permissions must agree across client and server.
try {
  const repairServer = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const repairHtml = fs.readFileSync(mainPath, 'utf8');
  const membersRoute = fs.readFileSync(path.join(root, 'lib/profile/member-read-routes.js'), 'utf8');
  const adminDataRoute = repairServer.match(/app\.get\('\/api\/admin\/data',[\s\S]*?\n\}\);/);
  if (!repairHtml.includes('rimaz-member-layout-single-source-v46937') || repairHtml.includes('rimaz-final-online-presence-and-permission-repair-v46-29') || repairHtml.includes('rimaz-chat-members-rank-alignment-fix-v1') || repairHtml.includes('rimaz-online-members-status-final-v2')) throw new Error('legacy online layout rules remain or unified layout is missing');
  if (!membersRoute.includes('registeredKeys.has(normalized)') || !membersRoute.includes('seenMemberKeys.has(normalized)')) throw new Error('member directory does not suppress legacy guest/registered duplicates');
  if (!repairServer.includes('const registeredAccountKeys=new Set(Object.keys(db.users||{}).map(keyName))') || !repairServer.includes('registeredAccountKeys.has(k)||seenAdminAccountKeys.has(k)')) throw new Error('admin data does not suppress duplicate account identities');
  if (!fs.readFileSync(path.join(root,'lib/admin/welcome-message-routes.js'),'utf8').includes("if (!hasPermission(req.user, 'welcome_manage'))")) throw new Error('welcome-message GET route still blocks rank permission');
  if (!repairHtml.includes("welcome:can('welcome_manage')") || !repairHtml.includes("if(!canAccessAdminTab(t))")) throw new Error('welcome editor is not gated by the exact welcome_manage permission');
  pass('online-members CSS cleanup, legacy duplicate identity suppression, and rank-based welcome permissions');
} catch (error) { fail('v46.29 regression checks', error.message); }


// v46.35: rank grants persist their inbox item atomically and deliver the same live card as gifts.
try {
  const rankServer = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const rankHtml = fs.readFileSync(mainPath, 'utf8');
  const rankRoute = rankServer.match(/app\.post\('\/api\/admin\/rank',[\s\S]*?\n\}\);/);
  if (!rankRoute || !rankRoute[0].includes("emitMemberNotification(n,'rank-granted'") || rankRoute[0].includes("emitToUser(n,'admin-action-notice',{title:'🏅 تم منحك رتبة'")) throw new Error('rank assignment still uses the generic duplicate notice path');
  if (!rankRoute[0].includes('fromProfile:{...profile(actor.name)}') || !rankRoute[0].includes('fromRole:roleOf(actor)') || !rankRoute[0].includes('rankName:definition.name')) throw new Error('rank event is missing sender identity or rank details');
  const saveAt=rankRoute[0].indexOf('await saveAsync()');
  const profileEmitAt=rankRoute[0].indexOf("io.emit('profile-changed'");
  const cardEmitAt=rankRoute[0].indexOf("emitMemberNotification(n,'rank-granted'");
  if (!rankRoute[0].includes('db.notifications[n]=[inboxItem') || !rankRoute[0].includes('withChatPersistenceTransaction(async()=>') || !(saveAt>0 && profileEmitAt>saveAt && cardEmitAt>profileEmitAt) || !rankRoute[0].includes('cardQueued:!!definition')) throw new Error('rank notification is not saved atomically before profile/card events');
  if (!rankHtml.includes('function showAwardNoticeCard(') || !rankHtml.includes('function showGiftAnimation(') || !rankHtml.includes('function showRankGrantCard(')) throw new Error('gift/rank cards do not share one renderer');
  if (!rankHtml.includes("socket.on('rank-granted'") || !rankHtml.includes('rimaz-rank-reference') || !rankHtml.includes('rimaz-rank-duration')) throw new Error('rank card listener or rank-specific content styles are missing');
  if (!rankHtml.includes("senderCaption:'أرسل لك هدية'") || !rankHtml.includes("senderCaption:'منحك رتبة جديدة'")) throw new Error('gift or rank sender caption is missing');
  if(rankServer.includes("app.post('/api/admin/role'") || rankServer.includes("grant-admin") || rankServer.includes("grant-super") || rankServer.includes("grant-banner")) throw new Error('obsolete generic role promotion path remains');
  if(rankHtml.includes('.rimaz-rank-reference .rimaz-gift-alert-title{')) throw new Error('rank card overrides the agreed shared header sizing');
  if (rankHtml.includes('.rimaz-gift-ribbon') || rankHtml.includes('.rimaz-gift-burst') || rankHtml.includes('@keyframes rgGiftFloat') || rankHtml.includes('@keyframes rgRibbon')) throw new Error('unused legacy gift-animation rules remain');
  pass('v46.35 rank-grant notice is durably queued before the same gift-card renderer is triggered');
} catch (error) { fail('v46.34 rank-grant card checks', error.message); }

// v46.36: cancellable, real upload progress is scoped to private chat and wall only.
try {
  const mediaHtml = fs.readFileSync(mainPath, 'utf8');
  if (!mediaHtml.includes('xhr.upload.onprogress') || !mediaHtml.includes('function uploadMediaWithProgress(')) throw new Error('real upload progress handler is missing');
  if (!mediaHtml.includes('function cancelMediaUpload(') || !mediaHtml.includes('item.xhr?.abort()')) throw new Error('cancel button does not abort active upload');
  if (!mediaHtml.includes('function sharePrivate()') || !mediaHtml.includes('function wallMedia(kind)')) throw new Error('private or wall media upload entrypoint is missing');
  if (!mediaHtml.includes('onclick="revealWallMedia(this)"') || !mediaHtml.includes('function revealWallMedia(')) throw new Error('wall media reveal button is missing');
  if (!mediaHtml.includes('عرض الصورة') || !mediaHtml.includes('عرض الفيديو') || !mediaHtml.includes('onclick="revealPrivateMedia(this)"')) throw new Error('private image/video explicit reveal buttons are missing');
  const wallCardSource=(mediaHtml.match(/function wallCard\([\s\S]*?function postWall\(/)||[])[0]||'';
  const privateMediaSource=(mediaHtml.match(/async function addPrivateMedia\([\s\S]*?function revealPrivateMedia\(/)||[])[0]||'';
  if (/<(?:img|video)[^>]*class="(?:privateMediaPreview|wallMediaPreview)/i.test(wallCardSource+privateMediaSource)) throw new Error('private/wall renderer still embeds media previews that display immediately');
  if (!wallCardSource.includes('wallMediaView') || !privateMediaSource.includes('privateMediaView')) throw new Error('private/wall media explicit view controls are missing');
  if (!mediaHtml.includes('id="rimaz-wall-media-left-final"') || !mediaHtml.includes('margin:0 auto 0 0!important')) throw new Error('wall media view button is not pinned to the left edge');
  const wallOpenSource=(mediaHtml.match(/async function openWall\([\s\S]*?function wallCard\(/)||[])[0]||'';
  if (!wallOpenSource.includes('class="overlay wallOverlay"')) throw new Error('wall overlay root is missing the wallOverlay class required by the left-alignment CSS');
  if (mediaHtml.includes('class="privateMediaPreview') || mediaHtml.includes('class="wallMediaPreview')) throw new Error('obsolete automatic private/wall media preview elements remain');
  if (mediaHtml.includes('class="privateMediaThumb') || mediaHtml.includes('class="wallMedia wallMediaOpen')) throw new Error('legacy click-anywhere media controls remain');
  if (!mediaHtml.includes('rimazUploadCancel') || !mediaHtml.includes('rimazUploadFill') || !mediaHtml.includes('wallMediaCard')) throw new Error('red progress strip or wall card is missing');
  pass('v46.38 private and wall media remain closed until explicit view button; no auto-preview elements');
} catch (error) { fail('v46.37 media view-card checks', error.message); }


// v46.44: a narrow blue marker follows each viewer's currently active room only.
try {
  const roomHtml = fs.readFileSync(mainPath, 'utf8');
  const roomRender = roomHtml.match(/async function openRooms\(\)[\s\S]*?function [A-Za-z_$][\w$]*\(/);
  if (!roomRender || !roomRender[0].includes("r.id===currentRoom?'room-current':''")) throw new Error('room list does not mark the viewer current room');
  if (!roomHtml.includes('id="rimaz-current-room-indicator-v1"') || !roomHtml.includes('.room.room-current::before')) throw new Error('slim current-room marker CSS is missing');
  if (!roomHtml.includes('left:0!important;top:0!important;bottom:0!important;width:4px!important')) throw new Error('current-room marker is not a slim full-height left-edge strip');
  if (!roomHtml.includes("aria-current=\"${r.id===currentRoom?'true':'false'}\"")) throw new Error('current-room state is not exposed accessibly');
  const deployedHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  if (roomHtml !== deployedHtml) throw new Error('public/index.html differs from index.html');
  pass('v46.44 current-room marker is per-viewer, slim, left-aligned, and layout-neutral');
} catch (error) { fail('v46.44 current-room marker checks', error.message); }

// v46.49: the member profile's room label is a single direct-navigation control.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const checks = [
    ['member profile room control navigates using the member room ID', html.includes('onclick="openMemberRoom(${jsq(u.room)})"')],
    ['direct room navigation refreshes room data and resolves by exact room ID', html.includes("async function openMemberRoom(roomId)") && html.includes("api('/api/state')") && html.includes('String(r.id)===target') && html.includes('reenterRoom(room.id)')],
    ['member profile room badge is rebuilt as a black RTL strip with white room title and room image', html.includes('memberProfileRoomBadge') && html.includes('memberProfileRoomBadgeText') && html.includes('memberProfileRoomBadgeImage') && html.includes('background:#080808') && html.includes('color:#fff') && html.includes('profileRoom?.image')],
    ['users without an active room do not get a clickable room control', html.includes('memberProfileRoomUnavailable') && html.includes('غير موجود في غرفة') && html.includes('memberProfileRoomBadgeText')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('v46.49 member profile room navigation', error.message); }

// v46.58: incoming calls require explicit acceptance; room audio listeners remain receive-only until speaking;
// voice-room media remains on its own independent stream/peer graph.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const callChecks = [
    ['private call remote stream is retained until audio/video element is ready', html.includes('let pc=null,localStream=null,callMode=\'voice\',callRemoteStream=null') && html.includes('function attachCallRemoteTrack(track)') && html.includes('if(callRemoteStream)attachCallRemote(callRemoteStream)')],
    ['private call ICE candidates are queued until remote description is installed', html.includes('const pendingCallIce=[]') && html.includes('async function flushCallIce()') && html.includes('if(!pc.remoteDescription){pendingCallIce.push(d.candidate);return}')],
    ['private calls separate remote audio from muted video to satisfy mobile autoplay', html.includes('id="remoteAudio"') && html.includes('video.muted=true') && html.includes('callRemoteVideoStream=new MediaStream()') && html.includes('callRemoteAudioStream=new MediaStream()') && html.includes('pc.ontrack=e=>')],
    ['incoming private calls show caller identity and explicit accept/reject before requesting device access', html.includes('function incomingCallCard(d)') && html.includes('function acceptIncomingCall()') && html.includes('function rejectIncomingCall()') && html.includes('fromProfile:d')===false && html.includes('pendingIncomingCall=d') && html.includes('await navigator.mediaDevices.getUserMedia') && html.includes('فتح الاتصال') && html.includes('إغلاق الاتصال')],
    ['private-call cleanup stops only private-call tracks and clears private-call ICE', html.includes('function endCall(showToast=true,notifyPeer=true)') && html.includes('pendingCallIce.length=0') && html.includes('pendingOutgoingCallIce.length=0')],
    ['voice room keeps independent local stream and peer map', html.includes('voiceLocalStream=null') && html.includes('const voicePeers=new Map()') && html.includes('function voicePeerConnection(peerSid)') && html.includes('async function receiveVoiceOffer(d){if(!d||d.room!==currentRoom)return;')],
    ['voice-room ICE candidates are buffered independently by peer and room', html.includes('const voicePeers=new Map(),pendingVoiceIce=new Map()') && html.includes('async function receiveVoiceIce(d)') && html.includes('pendingVoiceIce.set(peerSid,q)')],
    ['private call and room mic signaling do not share peer connections or local stream variables', html.includes('let pc=null,localStream=null') && html.includes('let micRaised=false,voiceMuted=false,voiceLocalStream=null') && html.includes('const voicePeers=new Map()')],
  ];
  for (const [label, ok] of callChecks) ok ? pass(label) : fail(label);
  const incomingHandler=html.match(/function handleOffer\(d\)\{[\s\S]*?\n/);
  const voiceOfferHandler=html.match(/async function receiveVoiceOffer\(d\)\{[\s\S]*?\n/);
  const serverVoiceOffer=fs.readFileSync(path.join(root,'lib/chat/voice-peer-signaling.js'),'utf8');
  const extraChecks=[
    ['incoming-call offer handler does not request microphone/camera before acceptance',!!incomingHandler&&!incomingHandler[0].includes('getUserMedia')&&incomingHandler[0].includes('pendingIncomingCall=d')],
    ['room listeners can negotiate receive-only WebRTC without opening their microphone',!!voiceOfferHandler&&!voiceOfferHandler[0].includes('!voiceLocalStream')&&voiceOfferHandler[0].includes('voiceOfferSent.add(d.from)')&&html.includes('audio.play().catch')],
    ['room voice signaling authorizes active speaker to send to any room member',serverVoiceOffer.includes('speakers?.has(sid)')&&serverVoiceOffer.includes('members?.has(d.to)')],
    ['incoming call rejection and call termination are server-relayed',fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8').includes("socket.on('call-reject', d =>")&&fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8').includes("socket.on('call-end', d =>")],
    ['room audio output mute control is retained independently from microphone mute',html.includes('function toggleRoomSpeaker()')&&html.includes('function toggleVoiceMute()')&&html.includes('roomOutputMuted')],
    ['incoming call header places call type left and close control right',html.includes('direction:ltr;align-items:center;justify-content:space-between') && html.includes('.incomingCallTop{height:36px')],
    ['incoming call identity is avatar, rank, name, then caller status',html.includes('class=\"incomingCallTitleLine\"><span class=\"incomingCallRank\">${memberBadge(member)}</span><strong class=\"incomingCallName\">') && html.includes('<small class=\"incomingCallStatus\">يتصل بك الآن</small>')],
    ['incoming-call accept button is on the left and reject button is on the right',html.includes('.incomingCallActions{direction:ltr}')],
    ['private audio/video call panels are centered and medium-sized on mobile',html.includes('.call{inset:auto;left:50%;top:50%;transform:translate(-50%,-50%)') && html.includes('.call.cameraCall{width:min(390px,calc(100% - 36px));height:min(560px,calc(100% - 110px))}') && html.includes('.call.voiceCall{width:min(360px,calc(100% - 44px));height:min(340px,calc(100% - 140px))}')]
  ];
  for (const [label, ok] of extraChecks) ok ? pass(label) : fail(label);
  const deployedHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  if (html === deployedHtml) pass('v46.59 browser entry files remain identical');
  else fail('v46.59 browser entry files remain identical');
} catch (error) { fail('v46.58 private call and voice-room media isolation checks', error.message); }

// v46.61: private video calls have two-way media, local preview, camera switching and optional TURN.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const videoChecks = [
    ['private video call renders live local and remote video elements', html.includes('id=\"remoteVideo\"') && html.includes('id=\"localVideo\"') && html.includes('function attachCallLocal(stream)')],
    ['private video call releases the current camera before acquiring the opposite lens and replaces the same sender', html.includes('function switchCallCamera()') && html.includes('await sender.replaceTrack(null)') && html.includes('oldTrack.stop();oldReleased=true') && html.includes('facingMode:{exact:direction}') && html.includes('facingMode:{ideal:direction}') && html.includes('await sender.replaceTrack(nextTrack)') && html.includes('switchCallCameraButton')],
    ['incoming video call installs remote offer before adding local tracks and creating answer', html.includes('await pc.setRemoteDescription(incoming.offer);await flushCallIce();addPrivateCallTracks(localStream);const answer=await pc.createAnswer()')],
    ['outgoing video call adds local tracks before creating offer', html.includes('addPrivateCallTracks(localStream);const offer=await pc.createOffer()')],
    ['private call obtains server ICE configuration and preserves STUN fallback', html.includes("api('/api/rtc-config')") && html.includes('function configureCallPeer(peerName,iceServers)')],
    ['server supports authenticated optional TURN configuration', runtimeInfoRoutesSource.includes("app.get('/api/rtc-config', requireAuth") && runtimeInfoRoutesSource.includes('env.TURN_URLS') && runtimeInfoRoutesSource.includes('env.TURN_USERNAME') && runtimeInfoRoutesSource.includes('env.TURN_CREDENTIAL')],
    ['camera-call dimensions remain at the previously approved medium size', html.includes('.call.cameraCall{width:min(390px,calc(100% - 36px));height:min(560px,calc(100% - 110px))}')],
    ['video call window remains absolutely positioned and centered', html.includes('.call.cameraCall{position:absolute;background:#080808}') && html.includes('.call{inset:auto;left:50%;top:50%;transform:translate(-50%,-50%)')],
    ['camera opens facing front and switch button initially targets rear camera', html.includes("callFacingMode='user'") && html.includes("video:{facingMode:{ideal:'user'}}") && html.includes('title="تبديل الكاميرا" aria-label="تبديل الكاميرا"') && html.includes('>⇄ الكاميرا الخلفية</button>')],
    ['camera switch button uses the arrow-swap glyph, not a circular glyph', html.includes("callFacingMode==='environment'?'⇄ الكاميرا الأمامية':'⇄ الكاميرا الخلفية'") && !html.includes('🔄 الكاميرا')],
  ];
  for (const [label, ok] of videoChecks) ok ? pass(label) : fail(label);
  const deployedHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  if (html === deployedHtml) pass('v46.61 browser entry files remain identical'); else fail('v46.61 browser entry files remain identical');
} catch (error) { fail('v46.61 private video-call repair checks', error.message); }


// v46.93.36: release-first cross-device camera switching and connected-call duration/audio routing.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const fn = (html.match(/async function switchCallCamera\(\)\{[\s\S]*?\n\}/)||[])[0]||'';
  const checks = [
    ['camera switch derives the opposite direction from active track settings', fn.includes("oldSettings.facingMode||callFacingMode||'user'") && fn.includes("oldFacing==='environment'?'user':'environment'")],
    ['camera hardware is detached and released before requesting the next lens', fn.includes('await sender.replaceTrack(null)') && fn.indexOf('await sender.replaceTrack(null)') < fn.indexOf('freshStream=await acquireFacing(nextFacing)') && fn.includes('activeStream.removeTrack(oldTrack);oldTrack.stop();oldReleased=true')],
    ['camera candidates are checked for device identity and facing direction', fn.includes('settings.deviceId===avoidId') && fn.includes('settings.facingMode!==direction') && fn.includes('enumerateDevices()')],
    ['failed camera switching attempts to restore the previous device and reattach it to the same sender', fn.includes('const restorePreviousCamera=async()=>') && fn.includes('acquireFacing(oldFacing,oldDeviceId)') && fn.includes('await sender.replaceTrack(track)') && fn.includes('activeStream.addTrack(track)')],
    ['camera switching aborts safely if the call changes during asynchronous acquisition', fn.includes('const activePeer=pc,activeStream=localStream') && fn.includes('const isSameCall=()=>pc===activePeer&&localStream===activeStream') && fn.includes('CALL_ENDED_DURING_CAMERA_SWITCH')],
    ['successful camera switch keeps the same peer connection and updates the local preview', fn.includes('await sender.replaceTrack(nextTrack)') && fn.includes('activeStream.addTrack(nextTrack)') && fn.includes('attachCallLocal(activeStream)')],
    ['call duration begins only after RTCPeerConnection reaches connected', html.includes("activePeer.connectionState==='connected')startPrivateCallDuration()") && html.includes('function startPrivateCallDuration()')],
    ['call duration uses elapsed wall-clock time and is cleared on end', html.includes('Date.now()-callConnectedAt') && html.includes("resetPrivateCallDuration();setPrivateCallAudioSession(\'auto\')")],
    ['outgoing call remains waiting until actual connection', html.includes("const initialStatus=outgoing?'بانتظار الرد':'جارٍ الاتصال…'") && html.includes("updatePrivateCallStatus('متصل')")],
    ['audio communication session is requested before microphone capture where supported', html.includes("setPrivateCallAudioSession('play-and-record')") && html.includes("session.type=type")],
    ['speaker output control uses real browser output routing capability and reports unsupported browsers', html.includes('togglePrivateCallSpeaker()') && html.includes("typeof audio.setSinkId!=='function'") && html.includes('await audio.setSinkId(target.deviceId)')],
    ['both browser entry files remain identical', html === fs.readFileSync(publicPath, 'utf8')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('v46.93.36 private call reliability checks', error.message); }

// v46.67: independently managed animated gift catalogue and GIF delivery pipeline.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const giftDir = path.join(root, 'public', 'gifts');
  const giftFiles = fs.readdirSync(giftDir).filter(x => /^[a-z0-9_-]+\.(?:gif|png|jpe?g|webp)$/i.test(x));
  const checks = [
    ['v46.81 ships all 115 supplied gift images as individual disk assets', giftFiles.length === 115],
    ['gift disk assets match their image signatures', giftFiles.every(x => { const b=fs.readFileSync(path.join(giftDir,x)); return /\.gif$/i.test(x)?b.subarray(0,6).toString('ascii').startsWith('GIF8'):/\.png$/i.test(x)?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):/\.jpe?g$/i.test(x)?b[0]===255&&b[1]===216&&b[2]===255:/\.webp$/i.test(x)?b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WEBP':false; })],
    ['v46.67 replaces old built-in gift arrays with server-managed catalogue', html.includes('const RIMAZ_GIFTS=[];const RIMAZ_EXTRA_GIFTS=[];const RIMAZ_NEW_GIFTS=[];') && html.includes('function giftCatalogAll(extra=[])')],
    ['v46.67 admin panel supports GIF upload and catalogue deletion', html.includes('uploadGiftToCatalog()') && html.includes('/api/admin/gifts/catalog/upload') && html.includes('deleteCatalogGift(${jsq(g.id)})')],
    ['built-in gifts and smileys are streamed from disk and no packed JSON remains', serverText.includes('BUILTIN_GIFT_FILES') && serverText.includes('BUILTIN_SMILEY_FILES') && fs.existsSync(path.join(root,'public','gifts')) && !fs.existsSync(path.join(root,'public','gifts-pack.json'))],
    ['v46.67 server accepts only animated GIF gift uploads and validates frame count', giftRoutesSource.includes("req.file.mimetype!=='image/gif'") && giftRoutesSource.includes('gifFrames<2')],
    ['v46.67 sent gifts resolve image path from trusted server catalogue', giftRoutesSource.includes("find(x=>String(x.id||'')===giftId)") && giftRoutesSource.includes('giftImage')],
    ['v46.67 gift receipt animation renders the GIF image', html.includes('function showGiftAnimation(') && html.includes('giftArtLarge') && html.includes('d.giftImage||\'\'')],
    ['v46.81 manual gift uploads send the active session token', html.includes("fetch('/api/admin/gifts/catalog/upload',{method:'POST',headers:{'x-session':sid},body:form})")],
    ['v46.81 VIP gift pack is served independently and has an authenticated manual upload/delete UI', fs.readFileSync(path.join(root, 'lib/http/static-asset-routes.js'), 'utf8').includes("url==='vipGifts'?'/vip-gifts'") && html.includes('uploadVipGiftToCatalog()') && html.includes('deleteVipCatalogGift(') && html.includes("category:'vip'")],
    ['v46.81 one-time migration replaces old catalogues with supplied standard and VIP packs', serverText.includes('db.giftCatalogV4Initialized!==true') && serverText.includes('db.giftCatalogV4Initialized=true') && serverText.includes('db.vipGiftCatalog=')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  if (html === fs.readFileSync(publicPath, 'utf8')) pass('v46.67 browser entry files remain identical'); else fail('v46.67 browser entry files remain identical');
} catch (error) { fail('v46.67 animated gift catalogue checks', error.message); }



// v46.93: health diagnostics have a standalone granular rank permission.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource), html=fs.readFileSync(mainPath,'utf8');
 const bannerRoutes=fs.readFileSync(path.join(root,'lib/profile/personal-banner-routes.js'),'utf8');
 const bannerSource=bannerRoutes.replace(/\s+/g,'');
 const checks=[
  ['health_view is a distinct permission in the server catalogue',src.includes("health_view:'مراقبة صحة الخادم واستهلاك الذاكرة'")],
  ['health API allows only owner, site_admin or health_view',src.includes("!hasPermission(req.user,'health_view')&&!hasPermission(req.user,'site_admin')")],
  ['health monitor is nested under additions and remains owner/health_view protected',html.includes("const healthShortcut=(me?.owner||hasClientPermission('health_view'))?`<button onclick=\"adminTab('health')\">🩺 صحة الخادم</button>`:''")&&html.includes("health:can('health_view')")&&html.includes("if(!canAccessAdminTab(t))")],
  ['health monitor displays RSS, heap, external and Buffer metrics',html.includes('RAM الفعلية (RSS)')&&html.includes('Heap المستخدم')&&html.includes('ذاكرة خارج Heap')&&html.includes('Buffers')],
  ['health monitor permission is grouped in rank editor',html.includes("'stats_view','health_view','chat_filter_manage'")],
  ['health permission is removed from automatic full-admin grants and requires opt-in',src.includes('healthViewPermissionMigrationVersion||0)<2')&&src.includes("filter(permission=>permission!=='health_view')")&&src.includes("filter(key=>key!=='health_view'")&&src.includes('db.healthViewPermissionMigrationVersion=2')],
  ['health diagnostics expose V8 heap and external memory metrics',src.includes('heapTotal:memory.heapTotal,external:memory.external,arrayBuffers:memory.arrayBuffers||0')],
  ['health diagnostics expose wall/media, retained admin collections, and transient timer/cache counts',src.includes('wallPosts:(db.wall||[]).length')&&src.includes('wallMediaPosts:(db.wall||[]).filter(post=>!!post?.media?.url).length')&&src.includes('adCampaigns:(db.adCampaigns||[]).length')&&src.includes('subscriptions:(db.subscriptions||[]).length')&&src.includes('permanentAnnouncementTimers:permanentAnnouncementTimers.size')&&src.includes('privateMessageWindows:messageWindowCounts.private')],
 ]; for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error){fail('v46.93 health monitor permission checks',error.message)}

// v46.70: owner-managed built-in modules are persisted and enforced server-side.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const wallRoutes = fs.readFileSync(path.join(root, 'lib/chat/wall-routes.js'), 'utf8');
  const voicePeerRoutes = fs.readFileSync(path.join(root, 'lib/chat/voice-peer-signaling.js'), 'utf8');
  const micControlSource = fs.readFileSync(path.join(root, 'lib/chat/room-microphone-controls.js'), 'utf8');
  const htmlText = fs.readFileSync(mainPath, 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const checks = [
    ['v46.93.76 package version is current', pkg.version === '46.93.76'],
    ['no dangling async-only lines remain in the browser entry script', !/^\s*async\s*$/m.test(html)],
    ['v46.93.23 name background is applied only to intrinsic name text, not the full message header', html.includes('background:transparent;--rimaz-name-highlight:') && html.includes('#msgs .msg .msghead .rimazIdentityName{display:inline-block!important;flex:0 0 auto!important;width:max-content!important') && html.includes('background:var(--rimaz-name-highlight,transparent)!important')],
    ['site module defaults preserve all existing features as enabled', serverText.includes("DEFAULT_SITE_MODULES={wall:true,privateChat:true,voiceRooms:true,videoCalls:true,gifts:true}") && serverText.includes('db.siteSettings.modules[key]=db.siteSettings.modules[key]!==false')],
    ['site settings API is owner/delegated-site-admin protected and persists only known module switches', fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes("!isOwner(req.user) && !hasPermission(req.user, 'site_admin')") && fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('Object.keys(DEFAULT_SITE_MODULES)') && fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('modules[key] = body.modules[key] === true')],
    ['wall module is enforced on read, write, and like endpoints', wallRoutes.includes("app.get('/api/wall',requireAuth,(req,res)=>{if(!siteModuleEnabled('wall'))") && wallRoutes.includes("app.post('/api/wall',requireAuth,async(req,res)=>{if(!siteModuleEnabled('wall'))") && wallRoutes.includes("if(!siteModuleEnabled('wall'))return res.status(403)")],
    ['private chat module is enforced on history, contacts, media, and Socket.IO send', fs.readFileSync(path.join(root,'lib/chat/private-conversation-routes.js'),'utf8').includes("app.get('/api/private/history', requireAuth") && fs.readFileSync(path.join(root,'lib/chat/private-conversation-routes.js'),'utf8').includes("app.get('/api/private/contacts', requireAuth") && fs.readFileSync(path.join(root,'lib/chat/private-media-routes.js'),'utf8').includes("siteModuleEnabled('privateChat')") && fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes("socket.on('private-message'") && fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes("siteModuleEnabled('privateChat')")],
    ['voice room module is enforced on mic-enabled rooms, mic requests, and peer signaling', fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes("(targetRoom.kind === 'voice' || targetRoom.micEnabled === true) && !siteModuleEnabled('voiceRooms')") && micControlSource.includes("socket.on('request-mic', ({ room, raised, seatIndex } = {}) => {") && micControlSource.includes("if (!siteModuleEnabled('voiceRooms'))") && micControlSource.includes("roomRecord.kind !== 'voice' && roomRecord.micEnabled !== true") && voicePeerRoutes.includes("socket.on('voice-peer-offer',d=>{\n    if(!isCurrentSessionSocket(socket)||!siteModuleEnabled('voiceRooms'))")],
    ['video-call module is enforced on call offer and answer', fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8').includes("socket.on('call-offer', d => {\n    if (!isCurrentSessionSocket(socket)) return;\n    if (!siteModuleEnabled('videoCalls'))") && fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8').includes("socket.on('call-answer', d => {\n    if (!isCurrentSessionSocket(socket)) return;\n    if (!siteModuleEnabled('videoCalls')) return")],
    ['gift module is enforced on send, upload, and catalogue deletion', giftRoutesSource.includes("app.post('/api/admin/gift',requireAdmin,requireAuth,async(req,res)=>{") && giftRoutesSource.includes("app.post('/api/admin/gifts/catalog/upload',requireAdmin,(req,res,next)=>requireAuth(req,res,()=>{if(!siteModuleEnabled('gifts'))") && giftRoutesSource.includes("if(!hasPermission(req.user,'gift_catalog_manage'))return res.status(403)") && giftRoutesSource.includes("}),uploadSmallImage.single('file'),validateUploadedContent('image')") && giftRoutesSource.includes("app.post('/api/admin/gifts/catalog/delete',requireAdmin,async(req,res)=>{")],
    ['admin UI exposes all five module switches and saves them', ['moduleWall','modulePrivateChat','moduleVoiceRooms','moduleVideoCalls','moduleGifts'].every(id=>htmlText.includes(id)) && htmlText.includes('saveSiteSettings()') && htmlText.includes('إدارة الإضافات والوحدات المدمجة')],
    ['mobile admin navigation matches the reference single-row sidebar, bounded scrolling, and larger touch targets', htmlText.includes('.overlay.admin{position:fixed!important;display:grid!important;grid-template-columns:minmax(120px,min(39%,230px)) minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important') && htmlText.includes('width:100%!important;max-width:100vw!important') && htmlText.includes('@keyframes rimazAdminPanelEnterFromLeft') && htmlText.includes('animation:rimazAdminPanelEnterFromLeft') && htmlText.includes('.admin>.tabs{grid-column:1!important;grid-row:1!important;display:flex!important;flex-direction:column!important') && htmlText.includes('.admin>.tabs{') && htmlText.includes('background:#fff!important;border-right:1px solid #8c969e!important') && htmlText.includes('min-height:46px!important') && htmlText.includes('font-size:14px!important') && htmlText.includes('overflow-y:auto') && htmlText.includes('<div class="overlay admin"><div class="tabs">')],
    ['module flags are included in public settings and server health diagnostics', fs.readFileSync(path.join(root,'lib/admin/site-settings-routes.js'),'utf8').includes('modules: { ...(settings.modules || {}) }') && serverText.includes('modules:{...DEFAULT_SITE_MODULES,...(db.siteSettings?.modules||{})}')],
    ['external executable plugin loading is intentionally not introduced', !serverText.includes('eval(') && !serverText.includes('new Function(')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  if (htmlText === fs.readFileSync(publicPath, 'utf8')) pass('v46.70 browser entry files remain identical');
  else fail('v46.70 browser entry files remain identical');
} catch (error) { fail('v46.70 module administration checks', error.message); }


// v46.70.1: room operations and gift catalogue permissions are independently enforceable.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + fs.readFileSync(path.join(root, 'lib/admin/permission-route-map.js'), 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const htmlText = fs.readFileSync(mainPath, 'utf8');
  const checks = [
    ['room create, edit, delete, lock, and image permissions are separate catalog entries', ['room_create','room_edit','room_delete','room_lock','room_image_manage'].every(k=>serverText.includes(k+':'))],
    ['legacy room umbrella migrates to all individual room permissions', serverText.includes("if(set.has('rooms_manage')){for(const key of ['room_create','room_edit','room_delete','room_lock','room_image_manage','room_pin'])set.add(key);set.delete('rooms_manage');}")],
    ['room route permission resolver distinguishes each operation', serverText.includes("if(p==='/api/admin/room'&&req.method==='POST')return 'room_create'") && serverText.includes("if(/\\/lock$/.test(p))return 'room_lock'") && serverText.includes("if(req.method==='PATCH')return 'room_edit'") && serverText.includes("return 'room_delete'")],
    ['gift catalogue upload and deletion require gift_catalog_manage separately from gift sending', giftRoutesSource.includes("hasPermission(req.user,'gift_catalog_manage')") && giftRoutesSource.includes("if(!hasPermission(req.user,'gifts'))return res.status(403)")],
    ['legacy gift permission migrates to preserve catalogue management access', serverText.includes("if(set.has('gifts'))set.add('gift_catalog_manage')")],
    ['room UI hides create/edit/delete/lock/image actions without their matching permissions', htmlText.includes("hasClientPermission('room_create')") && htmlText.includes("hasClientPermission('room_image_manage')") && htmlText.includes("hasClientPermission('room_lock')") && htmlText.includes("hasClientPermission('room_edit')") && htmlText.includes("hasClientPermission('room_delete')")],
    ['gift catalogue UI visibility uses its own permission', htmlText.includes("hasClientPermission('gift_catalog_manage')")],
    ['role permission editor exposes all room sub-permissions and separate gift catalogue control', ['room_create','room_edit','room_delete','room_lock','room_access_restricted','room_image_manage','gift_catalog_manage'].every(k=>htmlText.includes(k)) && htmlText.includes("['الغرف والرسائل والنقل',['room_create','room_edit','room_delete','room_lock','room_access_restricted','room_image_manage','room_pin','messages_delete','room_move']]")],
    ['admin navigation filters the real tab buttons and recognizes granular room/gift access', htmlText.includes("document.querySelectorAll('.overlay.admin .tabs button')") && htmlText.includes("rooms:['room_create','room_edit','room_delete','room_lock','room_image_manage','room_pin'].some(can)") && htmlText.includes("gifts:can('gifts')||can('gift_catalog_manage')||can('vip')")],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('v46.70.1 granular permission checks', error.message); }



// v46.70.2: full owner-only backup streams database and private media in USTAR/GZIP.
// v46.71.0: database restore is owner-only, two-phase, bounded, and rollback-protected.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const htmlText = fs.readFileSync(mainPath, 'utf8');
  const checks = [
    ['restore preview and confirm routes support delegated site_admin while preserving owner in backup', serverText.includes("app.post('/api/admin/restore/database/preview',requireAdmin") && serverText.includes("app.post('/api/admin/restore/database/confirm',requireAdmin") && (serverText.match(/hasPermission\(req\.user,'site_admin'\)/g)||[]).length>=2 && serverText.includes("protectedOwnerName=process.env.OWNER_NAME||\'owner\'")],
    ['restore upload is disk-backed in a private staging directory and capped at 20MB', serverText.includes('multer.diskStorage({destination:RESTORE_TMP_DIR') && serverText.includes('mode:0o700') && serverText.includes('fileSize:20*1024*1024') && !serverText.includes('multer.memoryStorage()')],
    ['pending restore previews retain only staged-file metadata, not a parsed database object', serverText.includes('filePath:uploadedFile.path,summary,') && !serverText.includes('pendingDatabaseRestores.set(token,{database:checked.clean') && serverText.includes('MAX_PENDING_DATABASE_RESTORES=2')],
    ['expired restore previews delete their staged files on a recurring unref timer', serverText.includes('function discardDatabaseRestorePreview') && serverText.includes('removeRestoreStagedFile(item.filePath)') && serverText.includes('setInterval(purgeExpiredDatabaseRestores,30*1000)') && serverText.includes('databaseRestoreCleanupTimer.unref?.()')],
    ['restore accepts only known versioned Rimaz JSON formats and validates schema', serverText.includes("['rimaz-database-backup','rimaz-full-backup']") && serverText.includes('function validateDatabaseRestoreData') && serverText.includes('inspectDatabaseRestoreFile(uploadedFile.path') && serverText.includes('validateDatabaseRestoreData(readJsonFile(pending.filePath,{maxBytes:20*1024*1024}))') && serverText.includes('db = readJsonFile(DB_FILE);') && serverText.includes('النسخة لا تحتوي البنية الأساسية لقاعدة بيانات ريماز') && serverText.includes('function restoreContainsOwner') && serverText.includes('النسخة لا تحتوي حساب صاحب الموقع')],
    ['restore preview uses a short-lived random token bound to the requesting admin', serverText.includes('crypto.randomBytes(32).toString(\'hex\')') && serverText.includes('expiresAt:Date.now()+5*60*1000') && serverText.includes('pending.owner!==keyName(req.user.name)')],
    ['restore failure rollback keeps the pre-restore file-state flag in scope across the catch path', (()=>{const start=serverText.indexOf("app.post('/api/admin/restore/database/confirm',requireAdmin");const end=serverText.indexOf("\\napp.get('/api/admin/data'",start);const block=serverText.slice(start,end);const declaration=block.indexOf('let hadDatabaseFile=false;');const assignment=block.indexOf('hadDatabaseFile=fs.existsSync(DB_FILE);');const save=block.indexOf('if(await saveAsyncRaw()===false)');const rollback=block.indexOf('if(!hadDatabaseFile&&databasePersisted)');return declaration>=0&&save>declaration&&assignment>save&&rollback>assignment&&!block.includes('const hadDatabaseFile=');})()],
    ['restore confirmation revalidates the staged file and commits the audited replacement before disconnecting sessions', serverText.includes("confirmation!=='استعادة ريماز'") && serverText.includes(".pre-restore-") && serverText.includes('validateDatabaseRestoreData(readJsonFile(pending.filePath,{maxBytes:20*1024*1024}))') && serverText.includes("fs.copyFileSync(DB_FILE,recoveryFile,fs.constants.COPYFILE_EXCL)") && serverText.includes("fs.chmodSync(recoveryFile,0o600)") && serverText.includes("fs.openSync(recoveryFile,'r+')") && !serverText.includes('const recoveryData=fs.readFileSync(DB_FILE)') && serverText.includes('fs.fsyncSync(recoveryFd)') && serverText.includes('recoveryReady=true') && serverText.includes('if(recoveryFile&&!recoveryReady)') && serverText.includes('db=checked.clean') && serverText.includes('db=previous') && serverText.includes('await withChatPersistenceTransaction(async()=>{') && serverText.includes('await saveAsyncRaw()') && serverText.includes('previousPrivateMessages=previous.privateMessages;') && serverText.includes('previous=null;') && serverText.includes('db=null;') && serverText.includes('if(databasePersisted)restoreDatabaseFileFromRecovery(recoveryFile);') && serverText.includes('db=readJsonFile(recoveryFile);') && serverText.includes('db.privateMessages=previousPrivateMessages||[];') && (()=>{const start=serverText.indexOf("app.post('/api/admin/restore/database/confirm',requireAdmin");const end=serverText.indexOf("\\napp.get('/api/admin/data'",start);const block=serverText.slice(start,end);return block.indexOf('await saveAsyncRaw()')>=0&&block.indexOf('await saveAsyncRaw()')<block.indexOf('fs.copyFileSync(DB_FILE,recoveryFile,fs.constants.COPYFILE_EXCL')&&!block.includes('databaseAsyncSaveQueue')&&block.includes('if(await saveAsyncRaw()===false)');})()],
    ['restore clears sessions and disconnects active sockets', serverText.includes('db.sessions={};db.privateMessages=[];') && serverText.includes('io.disconnectSockets(true)')],
    ['restore invalidates in-memory sessions, room membership, and pending cleanup timers before disconnect callbacks', (()=>{const start=serverText.indexOf("app.post('/api/admin/restore/database/confirm',requireAdmin");const end=serverText.indexOf("\napp.get('/api/admin/data'",start);const block=serverText.slice(start,end);const invalidate=block.indexOf('sessions.clear();');const disconnect=block.indexOf('io.disconnectSockets(true)');return invalidate>=0&&disconnect>invalidate&&block.includes('socketUsers.clear();')&&block.includes('roomSockets.clear();')&&block.includes('for(const pair of activeCallPairs.keys())clearActiveCallPair(pair);')&&block.includes('activeVoicePairs.clear();')&&block.includes('privateDisconnectTimers.clear();')&&block.includes('chatMessagePolicy.clearWindows();')&&block.includes('sessionDisconnectTimers.clear();')&&block.includes('voiceSpeakers.clear();')&&block.includes('privateMediaPlaybackTickets.clear();');})()],
    ['admin UI previews counts and requires typed confirmation before restore', htmlText.includes('previewDatabaseRestore()') && htmlText.includes('confirmDatabaseRestore()') && htmlText.includes('استعادة ريماز') && htmlText.includes('accept=".json,application/json"')],
    ['browser entry files remain identical after restore UI update', fs.readFileSync(mainPath,'utf8')===fs.readFileSync(publicPath,'utf8')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  const helperStart=serverText.indexOf('function validateDatabaseRestoreData(parsed){');
  const helperEnd=serverText.indexOf('function restoreContainsOwner(',helperStart);
  let runtimeRestoreChecks=false;
  try{
    const helperSource=serverText.slice(helperStart,helperEnd);
    const defaultsFixture=()=>({users:{},guests:{},sessions:{old:'session'},messages:[],wall:[],wallEnabled:true,notifications:{},announcements:[],adminAuditLogs:[],loginHistory:[],ownerSetupCompleted:false,giftCatalogV3Initialized:false,smileysSeedVersion:0,smileysSeeded:false,rankDefinitions:[],siteSettings:{},chatFilter:{},welcomeMessages:[],profiles:{},lastLike:{},accountPermissions:{},rankAudit:[],giftCatalog:[],chatShortcuts:[],customSmileys:[],rooms:[],roomBans:{},roomMutes:{},roomKicks:{},globalBans:{},globalIpBans:{},wallLikes:{},wallComments:{},privateMessages:[{text:'ephemeral'}],privateHidden:{},privateRead:{},ignored:{}});
    const validate=vm.runInNewContext(helperSource+';validateDatabaseRestoreData;',{defaults:defaultsFixture});
    const database=defaultsFixture();database.users={Ali:{role:'owner'}};database.guests={Guest:{}};database.rooms=[{id:'public'}];database.messages=[{text:'hello'}];database.sessions={secret:'must-not-restore'};database.privateMessages=[{text:'not-persisted'}];
    const valid=validate({format:'rimaz-database-backup',version:1,createdAt:'2026-01-01T00:00:00Z',appVersion:'test',database});
    const badFormat=(()=>{try{validate({format:'unknown',version:1,database});return false;}catch(_){return true;}})();
    const badSchema=(()=>{try{validate({format:'rimaz-database-backup',version:1,database:{users:[],guests:{},rooms:[],messages:[]}});return false;}catch(_){return true;}})();
    runtimeRestoreChecks=valid.summary.members===1&&valid.summary.guests===1&&valid.summary.rooms===1&&valid.summary.messages===1&&Object.keys(valid.clean.sessions).length===0&&valid.clean.privateMessages.length===0&&badFormat&&badSchema;
  }catch(_){runtimeRestoreChecks=false;}
  runtimeRestoreChecks?pass('restore validator runtime fixtures accept valid backup, clear sessions, and reject bad format/schema'):fail('restore validator runtime fixtures');
} catch (error) { fail('v46.71.0 database restore checks', error.message); }

// Disk rollback must restore the previous database atomically without retaining its old object graph.
try {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-restore-rollback-'));
  try {
    const liveFile = path.join(tempDir, 'live.json');
    const recoveryFile = path.join(tempDir, 'recovery.json');
    fs.writeFileSync(liveFile, '{"state":"new"}');
    fs.writeFileSync(recoveryFile, '{"state":"previous"}', { mode: 0o600 });
    const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
    const helperStart = serverText.indexOf('function restoreDatabaseFileFromRecovery(recoveryFile){');
    const helperEnd = serverText.indexOf('\n}\n', helperStart);
    if (helperStart < 0 || helperEnd < 0) throw new Error('rollback helper not found');
    const helperSource = serverText.slice(helperStart, helperEnd + 2);
    const restore = vm.runInNewContext(helperSource + ';restoreDatabaseFileFromRecovery;', { fs, crypto, process, DB_FILE: liveFile, DATA_DIR: tempDir });
    restore(recoveryFile);
    assert.equal(fs.readFileSync(liveFile, 'utf8'), '{"state":"previous"}');
    assert.equal(fs.readFileSync(recoveryFile, 'utf8'), '{"state":"previous"}');
    assert.equal(fs.statSync(liveFile).mode & 0o777, 0o600);
    pass('restore rollback atomically reinstates the preserved file with restrictive permissions');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
} catch (error) { fail('restore disk rollback runtime fixture', error.message); }

// Restore upload gate: serialize expensive uploads/parsing and release on every terminal request event.
try {
  const serverText=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const checks=[
    ['restore preview is guarded before Multer receives the upload',serverText.includes("app.post('/api/admin/restore/database/preview',requireAdmin,restoreUploadGate,(req,res)=>{")],
    ['restore upload gate caps in-flight uploads at one and releases on finish, close, or abort',serverText.includes('const restoreUploadGate=createRestoreUploadGate(1)')&&serverText.includes("res.once('finish',release)")&&serverText.includes("res.once('close',release)")&&serverText.includes("req.once('aborted',release)")]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
  const start=serverText.indexOf('function createRestoreUploadGate(maxConcurrent){');
  const end=serverText.indexOf('const restoreUploadGate=createRestoreUploadGate(1);',start);
  let runtime=false;
  try{
    const create=vm.runInNewContext(serverText.slice(start,end)+';createRestoreUploadGate;');
    const gate=create(1);
    const response=()=>{const events={};return {events,statusCode:200,payload:null,once(name,fn){events[name]=fn;},status(code){this.statusCode=code;return this;},json(payload){this.payload=payload;return this;},emit(name){events[name]?.();}};};
    const request=()=>({events:{},once(name,fn){this.events[name]=fn;},emit(name){this.events[name]?.();}});
    const req1=request(),res1=response();let next1=0;gate(req1,res1,()=>next1++);
    const req2=request(),res2=response();let next2=0;gate(req2,res2,()=>next2++);
    const blocked=next1===1&&next2===0&&res2.statusCode===429&&!!res2.payload;
    res1.emit('finish');
    const req3=request(),res3=response();let next3=0;gate(req3,res3,()=>next3++);
    res3.emit('close');res3.emit('finish');
    const req4=request(),res4=response();let next4=0;gate(req4,res4,()=>next4++);
    runtime=blocked&&next3===1&&next4===1;
  }catch(_){runtime=false;}
  runtime?pass('restore upload gate runtime fixture serializes uploads and safely releases exactly once'):fail('restore upload gate runtime fixture');
}catch(error){fail('restore upload gate checks',error.message);}
 
// Restore preview must use the streaming inspector, not materialize the replacement database graph.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start = serverText.indexOf("app.post('/api/admin/restore/database/preview'");
  const end = serverText.indexOf("\napp.post('/api/admin/restore/database/confirm'", start);
  const route = start >= 0 && end > start ? serverText.slice(start, end) : '';
  const usesInspector = route.includes('inspectDatabaseRestoreFile(uploadedFile.path') &&
    route.includes('template:defaults()') && !route.includes('readJsonFile(uploadedFile.path');
  usesInspector ? pass('restore preview validates backup without materializing the replacement database') : fail('restore preview streaming inspection route');
} catch (error) { fail('restore preview streaming inspection route', error.message); }

// Rejected restore uploads must be removed from their private staging directory, not public uploads.
try {
  const serverText=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const helperStart=serverText.indexOf('function removeRestoreStagedFile(filePath){');
  const helperEnd=serverText.indexOf('\nfunction discardDatabaseRestorePreview',helperStart);
  if(helperStart<0||helperEnd<0)throw new Error('restore staging cleanup helper not found');
  const helperSource=serverText.slice(helperStart,helperEnd);
  const deleted=[],warnings=[];
  const root=path.resolve('/tmp/rimaz-restore-staging');
  const valid=path.join(root,'restore-123-'+('a'.repeat(32))+'.json');
  const symlink=path.join(root,'restore-124-'+('b'.repeat(32))+'.json');
  const context={
    path,RESTORE_TMP_DIR:root,
    fs:{
      lstatSync(file){
        if(file===symlink)return {isFile:()=>false,isSymbolicLink:()=>true};
        return {isFile:()=>true,isSymbolicLink:()=>false};
      },
      unlinkSync(file){deleted.push(file);}
    },
    console:{warn(...args){warnings.push(args);}}
  };
  vm.runInNewContext(helperSource+'\nthis.removeRestoreStagedFile=removeRestoreStagedFile;',context);
  const removed=context.removeRestoreStagedFile(valid);
  const rejectedOutside=context.removeRestoreStagedFile('/tmp/outside/restore-125-'+('c'.repeat(32))+'.json');
  const rejectedName=context.removeRestoreStagedFile(path.join(root,'other.json'));
  const rejectedSymlink=context.removeRestoreStagedFile(symlink);
  const routeStart=serverText.indexOf("app.post('/api/admin/restore/database/preview'");
  const routeEnd=serverText.indexOf("\napp.post('/api/admin/restore/database/confirm'",routeStart);
  const route=routeStart>=0&&routeEnd>routeStart?serverText.slice(routeStart,routeEnd):'';
  const discardStart=serverText.indexOf('function discardDatabaseRestorePreview(');
  const discardEnd=serverText.indexOf('function purgeExpiredDatabaseRestores()',discardStart);
  const discard=serverText.slice(discardStart,discardEnd);
  const ok=removed===true&&rejectedOutside===false&&rejectedName===false&&rejectedSymlink===false&&
    deleted.length===1&&deleted[0]===valid&&warnings.length===3&&
    route.includes('removeRestoreStagedFile(uploadedFile.path)')&&!route.includes('removeUploadedFile(uploadedFile)')&&
    discard.includes('removeRestoreStagedFile(item.filePath)');
  ok?pass('rejected restore uploads and expired previews clean only regular files owned by the private restore staging directory'):fail('restore staging cleanup safety and rejected-upload regression');
}catch(error){fail('restore staging cleanup safety and rejected-upload regression',error.message);}

// Restore preview admission: reject full queues before Multer writes or JSON parsing.
try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const helperStart = serverText.indexOf('function restorePreviewCapacityAvailable(ownerName){');
  const helperEnd = serverText.indexOf('\nconst databaseRestoreCleanupTimer', helperStart);
  const helperSource = helperStart >= 0 && helperEnd > helperStart ? serverText.slice(helperStart, helperEnd) : '';
  let runtimeCapacityChecks = false;
  try {
    const fixture = vm.runInNewContext(
      'const MAX_PENDING_DATABASE_RESTORES=2; const pendingDatabaseRestores=new Map(); const keyName=x=>String(x||"").trim().toLowerCase();' +
      helperSource + '; ({capacity:restorePreviewCapacityAvailable, queue:pendingDatabaseRestores});'
    );
    const capacity = fixture.capacity;
    const queue = fixture.queue;
    queue.set('a', {owner:'admin'});
    queue.set('b', {owner:'other'});
    const sameOwnerCanReplace = capacity('admin') === true;
    queue.set('c', {owner:'third'});
    const fullForNewOwner = capacity('admin') === false;
    queue.clear();
    queue.set('a', {owner:'admin'});
    queue.set('b', {owner:'admin'});
    const sameOwnerDuplicatesCanBeReplaced = capacity('admin') === true;
    runtimeCapacityChecks = sameOwnerCanReplace && fullForNewOwner && sameOwnerDuplicatesCanBeReplaced;
  } catch (_) { runtimeCapacityChecks = false; }
  runtimeCapacityChecks ? pass('restore preview capacity preserves same-owner replacement and blocks a full queue') : fail('restore preview capacity runtime fixture');
  const routeStart = serverText.indexOf("app.post('/api/admin/restore/database/preview',requireAdmin,restoreUploadGate");
  const routeEnd = serverText.indexOf("\napp.post('/api/admin/restore/database/confirm'", routeStart);
  const route = routeStart >= 0 && routeEnd > routeStart ? serverText.slice(routeStart, routeEnd) : '';
  const preflightBeforeMulter = route.indexOf('restorePreviewCapacityAvailable(req.user.name)') >= 0 &&
    route.indexOf('restorePreviewCapacityAvailable(req.user.name)') < route.indexOf("restoreUpload.single('backup')");
  preflightBeforeMulter ? pass('restore queue capacity is checked before Multer upload and JSON parsing') : fail('restore queue capacity preflight ordering');
} catch (error) { fail('restore preview capacity preflight checks', error.message); }

// v46.93.72: bound transient session state, disk-stage restore previews, and index room presence.
try {
  const serverText = fs.readFileSync(server, 'utf8') + '\n' + presenceServiceSource;
  const checks = [
    ['anti-spam state is deleted when a disconnected session is finally removed', serverText.includes('clearSessionTransientState(sid);') && serverText.includes('function clearSessionTransientState(sid){return sessionTransientState.clearSession(sid);}')],
    ['orphaned anti-spam windows are pruned by the injected session policy while reconnect grace is preserved', serverText.includes('function pruneOrphanedSessionState(){return sessionTransientState.pruneOrphanedSessions();}') && serverText.includes('setInterval(pruneOrphanedSessionState,5*60*1000)')],
    ['logout and successful database restore clear transient session state', logoutRouteSource.includes('clearSessionTransientState(sid);') && logoutRouteSource.includes('socket.disconnect(true)') && serverText.includes('chatMessagePolicy.clearWindows();') && serverText.includes('callSignalWindows.clear();') && serverText.includes('voiceSignalWindows.clear();') && serverText.includes('welcomeSentSessions.clear();') && serverText.includes('voiceSpeakers.clear();') && serverText.includes('privateMediaPlaybackTickets.clear();')],
    ['presence context indexes active sessions by room and room counts use that index', presenceServiceCompact.includes('constactiveByRoom=newMap()') && presenceServiceCompact.includes('activeByRoom.set(roomKey,roomEntries=[])') && presenceServiceCompact.includes('context.activeByRoom?.get(String(room))')],
    ['live presence projection resolves profile and likes once per visible session', (()=>{const start=presenceServiceSource.indexOf('function getOnlineUsers(');const end=presenceServiceSource.indexOf('function emitState(',start);const block=presenceServiceSource.slice(start,end);return block.includes('const userProfile = profile(user.name);')&&block.includes('const likes = userLikes(user);')&&block.includes('level: level(likes)')&&block.includes('profile: userProfile')&&!block.includes('userLikes(user), level: level(userLikes(user))');})()],
    ['restore confirmation is transactional before active sockets are disconnected', (()=>{const start=serverText.indexOf("app.post('/api/admin/restore/database/confirm'");const end=serverText.indexOf("\\napp.get('/api/admin/data'",start);const block=serverText.slice(start,end);const audit=block.indexOf('db.adminAuditLogs.unshift');const save=block.indexOf('await saveAsyncRaw()',audit);const disconnect=block.indexOf('io.disconnectSockets(true)');return audit>=0&&save>audit&&disconnect>save&&block.includes('withChatPersistenceTransaction(async()=>')&&!/\bsave\s*\(/.test(block);})()]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  let transientRuntime=false;
  try{
    const {createChatMessagePolicy}=require('./lib/chat/message-policy');
    const policy=createChatMessagePolicy({getChatFilter:()=>({}),getAntiSpamConfig:()=>({enabled:true})});
    for(const sid of ['gone','grace','live']){policy.roomMessageRateLimitError(sid,'x',1000);policy.allowPrivateMessage(sid,'x',1000);}
    policy.pruneOrphanedSessions(new Map([['gone',{}],['grace',{}],['live',{}]]),new Map([['live',{}]]),new Map([['grace',{}]]));
    const pruned=!policy.windows.bot.has('gone')&&!policy.windows.private.has('gone')&&policy.windows.bot.has('grace')&&policy.windows.private.has('grace')&&policy.windows.bot.has('live');
    policy.clearSession('grace');
    transientRuntime=pruned&&!policy.windows.bot.has('grace')&&!policy.windows.private.has('grace')&&policy.windows.bot.has('live');
  }catch(_){transientRuntime=false;}
  transientRuntime?pass('session message-policy cleanup preserves live/reconnect-grace sessions and removes expired state'):fail('session message-policy cleanup runtime fixture');
} catch (error) { fail('v46.93.72 resource lifecycle checks', error.message); }


try {
  const serverText = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const htmlText = fs.readFileSync(mainPath, 'utf8');
  const checks = [
    ['full backup route supports delegated site_admin and uses pipeline to cancel streams on response close', serverText.includes("app.get('/api/admin/backup/full',requireAdmin") && serverText.includes('return sendFullBackupResponse(res)') && serverText.includes('source=Readable.from(fullBackupTar(prepared.entries,prepared.firstEntry))') && serverText.includes('pipeline(source,archive,res') && serverText.includes("const { Readable, pipeline } = require('stream')")],
    ['full backup snapshots referenced public uploads before streaming and omits private media with excluded private conversations', serverText.includes("name:'database/rimaz-database.json'") && serverText.includes('createBackupMediaSnapshot({database:snapshot.database,uploadDirectory:UP_DIR,dataDirectory:DATA_DIR})') && serverText.includes('for(const entry of mediaSnapshot.entries)yield entry') && !serverText.includes("['uploads',UP_DIR],['private-media',PRIVATE_MEDIA_DIR]") && (serverText.match(/database:\{\.\.\.db,sessions:\{\},privateMessages:\[\]\}/g)||[]).length===2],
     ['database-only backup excludes transient private conversations', serverText.includes("app.get('/api/admin/backup/database',requireAdmin") && serverText.includes('database:{...db,sessions:{},privateMessages:[]}')],
    ['backup streams immutable hard-link snapshots and rejects symlink media sources', serverText.includes('fs.createReadStream(entry.disk)') && serverText.includes('mediaSnapshot.cleanup()') && fs.readFileSync(path.join(root,'lib','backup-media-snapshot.js'),'utf8').includes('fs.linkSync(source, target)') && fs.readFileSync(path.join(root,'lib','backup-media-snapshot.js'),'utf8').includes('sourceStat.isSymbolicLink()')],
    ['admin page offers both database-only and full media backup downloads', htmlText.includes("downloadFullBackup()") && htmlText.includes("fetch('/api/admin/backup/full-ticket'") && htmlText.includes('نسخة كاملة مع الصور والوسائط') && htmlText.includes('لا تتضمن وسائط المحادثات الخاصة') && !htmlText.includes('مجلدي uploads و private-media')],
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  const start = serverText.indexOf('function tarOctal('), end = serverText.indexOf('// Owner-only site controls', start);
  if (start < 0 || end < 0) throw new Error('tar helper not found');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-backup-test-'));
  try {
    fs.mkdirSync(path.join(temp, 'uploads')); fs.mkdirSync(path.join(temp, 'private-media'));
    fs.writeFileSync(path.join(temp, 'uploads', 'sample.txt'), 'rimaz backup sample');
    fs.writeFileSync(path.join(temp, 'private-media', 'private.mp4'), 'private chat media must not be included');
    const context = {Buffer,fs,path,crypto,Date,writeJsonSync,createBackupMediaSnapshot,DB_FILE:path.join(temp,'data.json'),DATA_DIR:temp,process:{pid:process.pid},db:{users:{sample:{name:'sample'}},sessions:{secret:'must-not-export'},messages:[{media:{url:'/uploads/sample.txt'}}],privateMessages:[{media:{url:'/api/private/media/private.mp4'}}]},UP_DIR:path.join(temp,'uploads'),PRIVATE_MEDIA_DIR:path.join(temp,'private-media'),require:(id)=>id==='./package.json'?{version:'test'}:require(id)};
    vm.runInNewContext(serverText.slice(start,end)+"\nthis.make=async()=>{const parts=[];for await(const part of fullBackupTar())parts.push(part);return Buffer.concat(parts)};",context);
    context.make().then(buf=>{
      const ok=buf.length%512===0&&buf.subarray(257,263).toString()==='ustar\0'&&buf.includes(Buffer.from('database/rimaz-database.json'))&&buf.includes(Buffer.from('uploads/sample.txt'))&&buf.includes(Buffer.from('rimaz backup sample'))&&!buf.includes(Buffer.from('private-media/private.mp4'))&&!buf.includes(Buffer.from('private chat media must not be included'))&&!buf.includes(Buffer.from('must-not-export'));
      ok?pass('full backup USTAR stream includes referenced public uploads and excludes private-chat media and active session tokens'):fail('full backup USTAR stream content and alignment');
      let restoreDrillOk=false,restoreDrillDetail='';
      try{
        const archivePath=path.join(temp,'full-backup.tar.gz'),extractDir=path.join(temp,'restore-drill');
        fs.mkdirSync(extractDir);
        fs.writeFileSync(archivePath,require('node:zlib').gzipSync(buf));
        const listing=spawnSync('tar',['-tzf',archivePath],{encoding:'utf8'});
        if(listing.error||listing.status!==0)throw new Error('tar listing failed: '+(listing.error?.message||listing.stderr||listing.status));
        if(!listing.stdout.includes('database/rimaz-database.json')||!listing.stdout.includes('uploads/sample.txt'))throw new Error('archive entry listing is incomplete: '+listing.stdout);
        const extracted=spawnSync('tar',['-xzf',archivePath,'-C',extractDir],{encoding:'utf8'});
        if(extracted.error||extracted.status!==0)throw new Error('tar extraction failed: '+(extracted.error?.message||extracted.stderr||extracted.status));
        const restored=JSON.parse(fs.readFileSync(path.join(extractDir,'database','rimaz-database.json'),'utf8'));
        if(restored.database.users.sample.name!=='sample')throw new Error('restored database content mismatch');
        if(Object.keys(restored.database.sessions||{}).length!==0||(restored.database.privateMessages||[]).length!==0)throw new Error('transient sessions/private messages were not excluded');
        if(fs.readFileSync(path.join(extractDir,'uploads','sample.txt'),'utf8')!=='rimaz backup sample')throw new Error('restored media content mismatch');
        restoreDrillOk=true;
      }catch(error){restoreDrillDetail=error.message;}
      if(restoreDrillOk)pass('isolated full-backup restore drill extracts the archive and verifies database plus referenced media parity');else fail('isolated full-backup restore drill',restoreDrillDetail);
      fs.rmSync(temp,{recursive:true,force:true});
      if(failures.length){console.error(`\n${failures.length} verification check(s) failed.`);process.exitCode=1;}else console.log('\nAll local static and archive checks passed. Live-server testing is still required.');
    }).catch(error=>{fail('full backup USTAR stream test',error.message);fs.rmSync(temp,{recursive:true,force:true});process.exitCode=1;});
  } catch(error) { fs.rmSync(temp,{recursive:true,force:true}); throw error; }
} catch (error) { fail('v46.70.2 full backup checks', error.message); }


// v46.77.0: startup latency, private media memory, and voice-bar flash regressions.
try {
  const htmlText=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['v46.77.0 Socket.IO starts before optional chat-tools request',(()=>{const start=htmlText.indexOf('async function connect(){');const socketStart=htmlText.indexOf('socket=io();',start);const toolsStart=htmlText.indexOf('ensureChatToolsLoaded(true).catch',start);return start>=0&&socketStart>start&&toolsStart>socketStart;})()],
    ['v46.77.0 independent boot requests run concurrently and login polling stops after authentication',htmlText.includes("Promise.all([api('/api/notifications'),api('/api/private/contacts'),api('/api/wall/unread')])")&&htmlText.includes('clearInterval(window.rimazOnlineTimer)')],
    ['v46.77.0 private read receipt no longer refreshes the entire contacts list per message',htmlText.includes('async function markPrivateRead(name){')&&htmlText.slice(htmlText.indexOf('async function markPrivateRead(name){'),htmlText.indexOf('function countryName',htmlText.indexOf('async function markPrivateRead(name){'))).includes("api('/api/private/read'")&&!htmlText.slice(htmlText.indexOf('async function markPrivateRead(name){'),htmlText.indexOf('function countryName',htmlText.indexOf('async function markPrivateRead(name){'))).includes("api('/api/private/contacts'")],
    ['private media object URLs are tracked and revoked on panel exit',htmlText.includes('const privateMediaObjectUrls=new Set()')&&htmlText.includes('URL.revokeObjectURL(url)')&&htmlText.includes('privateMediaObjectUrls.add(blobUrl)')],
    ['private media reveal checks that the message still exists before rendering',htmlText.includes('!document.contains(card)||!privateOpen')&&htmlText.includes('URL.revokeObjectURL(blobUrl)')],
    ['v46.77.0 voice speaker strip starts hidden and cannot flash before room initialization',htmlText.includes('<div class="roombar" style="display:none" aria-hidden="true">')&&htmlText.includes('.chat .roombar[aria-hidden="true"]{display:none!important')],
    ['v46.77.0 trailing stylesheet is inside head and document has no content after html close',htmlText.indexOf('rimaz-media-two-stage')<htmlText.indexOf('</head>')&&htmlText.slice(htmlText.indexOf('</html>')+7).trim()===''],
    ['v46.77.0 obsolete inline.js duplicate is removed and not referenced',!fs.existsSync(path.join(root,'inline.js'))&&!htmlText.includes('inline.js')],
    ['v46.77.0 browser entry files remain byte-identical',htmlText===fs.readFileSync(path.join(root,'public','index.html'),'utf8')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
}catch(error){fail('v46.77.0 performance and memory cleanup',error.message)}

// v46.73.1: explicitly delegated all-permissions ranks must expose all admin sections.
try {
  const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource); const html=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['permission_manage is grantable only through an explicit rank permission',!src.includes("if(permission==='permission_manage') return false;")&&(src+fs.readFileSync(path.join(root,'lib/admin/rank-permission-routes.js'),'utf8')).includes("hasPermission(req.user,'permission_manage')")],
    ['legacy generic role profiles are migrated then removed',src.includes('const legacyRankMap={admin:\'admin-full\',super:\'super-red\',banner:\'crown-silver\'}')&&src.includes('delete db.rolePermissions;delete db.rolePermissionMeta;')],
    ['delegated permission editors cannot grant permissions they do not hold',fs.readFileSync(path.join(root,'lib/admin/rank-permission-routes.js'),'utf8').includes('requested.some(p=>!own.has(p))')],
    ['site administration is a separate explicit permission',src.includes("site_admin:'إدارة الموقع الكاملة")&&html.includes("site:can('site_admin')")],
    ['site settings, login history, health, backups and restore honor site_admin', (src.match(/hasPermission\(req.user,'site_admin'\)/g)||[]).length>=6],
    ['permission editor exposes site_admin and permission_manage toggles',html.includes("['إدارة الموقع',['site_admin','site_identity_manage']]")&&html.includes("['الرتب والإدارة',['rank_assign','rank_art_manage','member_decoration_manage','permission_manage']]")],
    ['permission editor offers select-all and clear-all controls',html.includes('setAllRankPermissions(true)')&&html.includes('setAllRankPermissions(false)')],
    ['delegated permission editor is available to ranks explicitly granted permission_manage',html.includes("hasClientPermission('permission_manage')")&&html.includes("rankpermissions:canManageRolePermissions()")&&html.includes("rankpermissions:canManageRolePermissions()")],
    ['site tab is shown to ranks explicitly granted site_admin',html.includes("hasClientPermission('site_admin')")],
    ['browser entry files remain identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(path.join(root,'public','index.html'),'utf8')]
  ];
  for(const [label,ok] of checks) ok?pass(label):fail(label);
}catch(error){fail('v46.73.1 delegated permissions regression',error.message)}

// v46.75.0: rank art and member decoration are managed only through explicit permissions.
try {
  const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource),html=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['rank artwork manager can read rank labels without rank-assignment permission and does not receive permission arrays',src.includes('const canAssign=isOwner(req.user)||hasPermission(req.user,\'rank_assign\');const canArt=canManageRankArt(req.user);if(!canAssign&&!canArt)')&&src.includes('if(!canAssign)delete item.permissions;')],
    ['rank art and per-member decoration are independent permission keys',src.includes("rank_art_manage:'إدارة مكتبة أشكال الرتب وربطها بالرتب'")&&src.includes("member_decoration_manage:'تخصيص وإزالة زخرفة عضو محدد'")],
    ['rank art library upload validates supported image types and stores metadata',src.includes("/api/admin/rank-art/upload")&&src.includes("['image/gif','image/png','image/jpeg','image/webp']")&&src.includes('db.rankArtCatalog=[...(previous||[]),item]')],
    ['rank artwork assignment is permission-gated and restricted to the seven ranks',src.includes("/api/admin/rank-art/assign")&&src.includes("hasPermission(req.user,'rank_art_manage')")&&src.includes('RANK_PERMISSION_PROFILES.includes(rank)')],
    ['rank art deletion clears references without deleting ranks or members',src.includes("app.delete('/api/admin/rank-art/:id'")&&src.includes('delete profileData.customDecorationImage')&&src.includes('delete rank.artUrl')],
    ['individual member decoration assignment is permission-gated and protects the owner',src.includes("/api/admin/member-decoration")&&src.includes("hasPermission(req.user,'member_decoration_manage')")&&src.includes('isOwnerName(n)')],
    ['rank and member artwork render beside names',html.includes('x.profile.rankArt')&&html.includes('x.profile.customDecorationImage')],
    ['rank artwork controls live in ranks tab while permission keys only gate access',html.includes('const artworkPanel=(canArt||canMemberDecor)?await adminRankArtManager():')&&html.includes("roles:can('rank_assign')||can('rank_art_manage')||can('member_decoration_manage')")&&html.includes("rankpermissions:canManageRolePermissions()")&&html.includes("roles:can('rank_assign')||can('rank_art_manage')||can('member_decoration_manage')")&&html.includes("rankpermissions:canManageRolePermissions()")&&!html.slice(html.indexOf('async function adminRankPermissionEditor'),html.indexOf('function setAllRankPermissions')).includes('adminRankArtManager()')],
    ['member profile exposes individual decoration picker only with its permission',html.includes("can('member_decoration_manage')")&&html.includes('openMemberDecorationPicker')],
    ['entry HTML files remain identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(path.join(root,'public','index.html'),'utf8')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
}catch(error){fail('v46.75.0 rank artwork checks',error.message)}


// v46.76.0: subscription plans, ad campaigns, control center and granular permission wiring.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource), html=fs.readFileSync(mainPath,'utf8'), pkgNow=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 const checks=[
  ['v46.76.0 one-time migration adds new permissions only to previously full-permission admin rank/accounts',src.includes('adminFeaturePermissionMigrationVersion')&&src.includes('previous.every(key=>(adminFull.permissions||[]).includes(key))')&&src.includes('previous.every(key=>permissions.includes(key))')],
  ['v46.76.0 subscription endpoints require subscriptions_manage',src.includes("subscriptions_manage:'إدارة خطط")&&fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes("app.get('/api/admin/subscriptions'")&&fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes("app.post('/api/admin/subscriptions/assign'")&&fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes("app.post('/api/admin/subscriptions/cancel'")],
  ['subscription renewal extends from the later of now or current expiry',fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes('start = Math.max(now, Number(sub.expiresAt) || now)')],
  ['subscription plan VIP expiry is linked to the subscription and removed on cancellation',fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes('memberProfile.vipSubscriptionId = sub.id')&&fs.readFileSync(path.join(root,'lib/admin/subscription-routes.js'),'utf8').includes('memberProfile.vipSubscriptionId === sub.id')],
  ['ad campaign management validates image and URL and supports scheduling',fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8').includes("app.post('/api/admin/ads'")&&fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8').includes('endsAt <= startsAt')&&fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8').includes("app.get('/api/public/ads'")],
  ['control center has independent permission-gated read/write routes',fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8').includes("app.get('/api/admin/control-center'")&&fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8').includes("app.put('/api/admin/control-center'")&&fs.readFileSync(path.join(root,'lib/admin/control-center-routes.js'),'utf8').includes("hasPermission(user, 'control_center_manage')")],
  ['new administration capabilities appear in rank permission editor',html.includes("'ads_manage'")&&html.includes("'subscriptions_manage'")&&html.includes("'control_center_manage'")],
  ['secondary admin tools are nested under additions and retain matching permission gates',html.includes("siteActions.push(`<button type=\"button\" onclick=\"adminTab('ads')\">الحملات الإعلانية</button>`)")&&html.includes("siteActions.push(`<button type=\"button\" onclick=\"adminTab('controlcenter')\">مركز التحكم بوحدات الدردشة</button>`)")&&html.includes("<button onclick=\"adminTab('subscriptions')\">الاشتراكات</button>")&&html.includes("subscriptions:can('subscriptions_manage')")&&html.includes("if(!me?.owner&&!hasClientPermission('subscriptions_manage'))")],
  ['both browser entry files are identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(path.join(root,'index.html'),'utf8')],
  ['v46.76.1 Arabic welcome editor has add/delete/enable/save controls and uses existing permission-gated API',html.includes('async function welcomeMessagesEditor()')&&html.includes('function addWelcomeMessageRow()')&&html.includes('function removeWelcomeMessageRow(')&&html.includes('async function saveWelcomeMessages()')&&html.includes("else if(t==='welcome'){b.innerHTML=await welcomeMessagesEditor()}")&&fs.readFileSync(path.join(root,'lib/admin/welcome-message-routes.js'),'utf8').includes("app.put('/api/admin/welcome-messages', requireAdmin,")],
  ['both browser entry files are identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(path.join(root,'public','index.html'),'utf8')],
  ['v46.93.76 package version',pkgNow.version==='46.93.76'],
  ['hero image uses the public static root without a broken /public fallback',!html.includes("this.src='/public/rimaz-hero.jpg") && html.includes('src=\"rimaz-hero.jpg?v=3\"')],
  ['v46.82 standard gift catalogue keeps the generic unnumbered label',src.includes("name:'هدية'")],
  ['v46.84 VIP catalogue is reset with a new migration version and the supplied asset',src.includes('vipGiftCatalogV7Initialized')&&src.includes("image:'/vip-gifts/vip-special.gif'")],
  ['smiley gallery seed migration preserves member-added entries after version 9',src.includes("if(Number(db.smileysSeedVersion||0)<9){" )&&!src.includes('db.customSmileys.length!==desiredCount')],
  ['v46.83 member-card gift picker loads both catalogues from the member-authorized endpoint',html.slice(html.indexOf('async function sendGift(n)'),html.indexOf('function renderGiftPicker()')).includes("d=await api('/api/chat-tools')")&&html.slice(html.indexOf('async function sendGift(n)'),html.indexOf('function renderGiftPicker()')).includes('d.vipGifts')&&!html.slice(html.indexOf('async function sendGift(n)'),html.indexOf('function renderGiftPicker()')).includes("/api/admin/data")&&src.includes("vipGifts:siteModuleEnabled('gifts')&&hasPermission(req.user,'gifts')?(db.vipGiftCatalog||[]):[]")],
  ['v46.83 member-card and admin gift send paths preserve gift category',html.includes("jsq(g.category||'gift')")&&html.includes("g.category||'gift')")&&html.includes("category:g.category||'gift'")],
  ['v46.84 obsolete VIP gift assignments are removed while VIP membership remains intact',src.includes('vipGiftCatalogV7Initialized')&&src.includes("String(g?.category||'')!=='vip'")&&src.includes("startsWith('/vip-gifts/')")&&!src.includes('delete profileData.vipUntil')],
  ['v46.87 default avatar uses the shared branded image and preserves custom avatars', html.includes("let DEFAULT_AVATAR_URL='/rimaz-default-avatar.png?v=46.93.19'") && html.includes("DEFAULT_AVATAR_URL=String(s.defaultAvatarUrl||'/rimaz-default-avatar.png?v=46.93.19')") && html.includes('return custom||DEFAULT_AVATAR_URL') && !html.includes('data:image/svg+xml;charset=utf-8,' )],
  ['v46.87 obsolete text default-avatar markup and selectors are removed', !html.includes('defaultAvatarText') && !html.includes('defaultAvatarFallback') && html.includes('function avatarLabel(profile){return `<img class="avatarThumb" src="${esc(avatarFor(profile))}"')],
  ['v46.90 one shared 20px gift badge size covers online, private, message, presence and wall surfaces', html.includes('rimaz-v46-90-unified-gift-badge-size') && html.includes('flex:0 0 20px!important;width:20px!important;height:20px!important') && html.includes('max-width:20px!important;max-height:20px!important') && html.includes('#layer .membersOverlay .member>.memberBadges .memberBadge.giftArtBadge{flex:0 0 20px!important;width:20px!important;height:20px!important;}')],
  ['v46.88 default avatar image is protected from cropping while custom avatar fallback remains intact', html.includes('img[src*="rimaz-default-avatar.png"]{object-fit:contain!important') && html.includes('return custom||DEFAULT_AVATAR_URL')],
  ['v46.93.19 default profile avatar uses its square intrinsic ratio with no side gutters and leaves custom avatars unchanged', html.includes('#layer .profileOverlay .profilePhoto[src*="rimaz-default-avatar.png"]{width:100%!important;height:auto!important;min-height:0!important;max-height:none!important;aspect-ratio:1/1!important;object-fit:cover!important;object-position:center center!important;padding:0!important;box-sizing:border-box!important;}') && html.includes('return custom||DEFAULT_AVATAR_URL') && !html.includes('profilePhoto[src*="rimaz-default-avatar.png"]{object-fit:contain')],
  ['v46.84 VIP badge uses the supplied VIP artwork instead of the legacy crown-and-text badge',html.includes('class=\"vipRankArt\" src=\"/vip-gifts/vip-special.gif\"')&&!html.includes('class=\"vipCrown\" aria-hidden=\"true\">👑</span><b>VIP</b>')],
  ['v46.83 VIP gift disk asset has a valid GIF signature',(()=>{const file=path.join(root,'public/vip-gifts','vip-special.gif');return fs.existsSync(file)&&fs.readFileSync(file).subarray(0,6).toString('ascii').startsWith('GIF8')})()],
  ['v46.83 server validates gift IDs against the selected standard or VIP catalogue',giftRoutesSource.includes("const sourceCatalog=category==='vip'?(db.vipGiftCatalog||[]):(db.giftCatalog||[])")],
  ['v46.84 member badge frames are removed across online, private, chat, wall and profile surfaces',html.includes('rimaz-v46-84-flat-badges-everywhere')&&html.includes('.memberBadge,.memberBadges .memberBadge')&&html.includes('.wallPost .memberBadge')&&html.includes('border:0!important')],

  ['v46.80.6 member spacing has one final shared rule',html.includes('rimaz-member-avatar-rank-name-spacing-final-v1')],
  ['v46.80.6 obsolete private contact name override removed',!html.includes('rimaz-private-contact-name-next-to-badge')],
  ['v46.80.7 room creation button is compact and physically left aligned',html.includes('margin:4px auto 4px 4px;width:max-content')&&html.includes('font-size:15px')],
  ['v46.80.7 member avatar, badge and name use top alignment and a clear gap',html.includes('grid-template-columns:5px 54px 30px minmax(0,1fr) 58px!important')&&html.includes('column-gap:5px!important')&&html.includes('align-self:start!important;margin:0!important')],
  ['v46.80.8 login form is always shown on page load and no old session token auto-boots chat',html.includes('// Always show the entry screen on a fresh page load.')&&!html.includes('if(sid)boot();')&&html.includes("let sid='',me=null")],
  ['secure login remembers username, clears legacy plaintext password, and delegates password autofill to the browser',html.includes("localStorage.setItem('rimaz_saved_username'")&&html.includes("localStorage.removeItem('rimaz_saved_password')")&&!html.includes("localStorage.setItem('rimaz_saved_password'")&&!html.includes("localStorage.getItem('rimaz_saved_password'")&&!html.includes('remembered.password')&&html.includes('autocomplete="current-password"')],
  ['v46.80.8 session token is tab-only and old persistent tokens are cleared',!html.includes("localStorage.setItem('rimaz_sid',sid)")&&html.includes("sessionStorage.setItem('rimaz_sid',sid)")&&html.includes("localStorage.removeItem('rimaz_sid')")],
  ['online-members rank art is inline with the name and banner has its own compact column',html.includes('rimaz-member-layout-single-source-v46937')&&html.includes('.memberNameLine .memberBadges')&&html.includes('grid-template-columns:3px 42px minmax(0,1fr) 23px 27px!important')]
 ]; for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error){fail('v46.76.0 feature checks',error.message)}


// v46.93.16: one shared typography source mirrors the approved welcome-card title/body sizes.
{
  const html=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['v46.93.42 has exactly one canonical typography source', (html.match(/id="rimaz-chat-typography-single-source-v2"/g)||[]).length===1 && !html.includes('rimaz-chat-typography-single-source-v1')],
    ['v46.93.42 canonical tokens are 15px names and 14px body text', html.includes('--rimaz-chat-name-size:15px')&&html.includes('--rimaz-chat-body-size:14px')&&!html.includes('--rimaz-chat-name-size:17px')&&!html.includes('--rimaz-chat-body-size:16px')],
    ['v46.93.42 all member identity names use the canonical token', html.includes('.rimazIdentityName')&&html.includes('.member .memberName')&&html.includes('.presence .presenceName')&&html.includes('.privateHeadTitle')&&html.includes('.pmsgTitle')&&html.includes('.rimazUnifiedName')&&html.includes('.incomingCallName')],
    ['v46.93.42 all chat body surfaces use the canonical token', html.includes('.msg .msgtext')&&html.includes('.member .memberSub')&&html.includes('.presence .presenceText')&&html.includes('.privateLastMessage')&&html.includes('.pmsg .pmsgText')&&html.includes('.wallPost .wallPostBody')],
    ['v46.93.42 temporary and permanent announcements share 15px/14px typography', html.includes('.rimazChatNotice .noticeContent>b')&&html.includes('.rimazChatNotice .noticeMessageText')&&html.includes('.rimazWelcomeNotice .noticeContent>b')&&html.includes('.rimazWelcomeNotice .noticeMessageText')&&html.includes('.announcementAdminTitle')],
    ['v46.93.42 campaign ad title and meta use the shared name/body classes', html.includes('class="rimazPublicAdTitle"')&&html.includes('class="rimazPublicAdMeta"')],
    ['v46.93.42 wall text has a semantic body class and no mixed name/body selector', html.includes('class="wallPostBody"')&&!html.includes('.wallPost .wallText>div:not(.rimazUnifiedName)')],
    ['v46.93.42 announcement and transient notice markup uses semantic typography classes', html.includes('class="noticeMessageText"')&&html.includes('class="noticeContent"')],
    ['v46.93.42 presence text has no inline font-size or font-weight override', !/class="presenceText"[^>]*style=/.test(html)],
    ['v46.93.42 entry and online-member rank badges retain their layout alignment', html.includes('.presence .presenceBody{grid-column:2!important;grid-row:1!important;')&&html.includes('.member .memberMain{grid-column:4!important;grid-row:1!important;')&&html.includes('.msg .msghead{align-items:flex-start!important;')],
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
}

// v46.93.6: the personal banner is structurally placed inside the dark profile identity bar.
try {
  const htmlText = fs.readFileSync(mainPath, 'utf8');
  const memberProfileHeader = htmlText.includes('personalBannerIdentity(p,dn') && htmlText.includes('profileIdentity');
  const cardOrder = htmlText.includes('class=\"rimazPersonalBanner\"') && htmlText.includes('class=\"rimazProfileMiniAvatar\"') && htmlText.includes('order:1!important') && htmlText.includes('order:2!important');
  const coherentLayout = htmlText.includes('rimaz-identity-layout-canonical-v469314') && htmlText.includes('max-width:100%!important') && htmlText.includes('direction:rtl!important') && htmlText.includes('pmsgIdentity');
  const noSupersededLayout = !htmlText.includes('rimaz-reference-member-components-v4696') && !htmlText.includes('rimaz-profile-and-banner-layout-v4695');
  const ok = memberProfileHeader && cardOrder && coherentLayout && noSupersededLayout;
  if (ok) pass('v46.93.9 banner-first member card and unclipped identity layout are present');
  else fail('v46.93.9 banner-first member card and unclipped identity layout are present');
} catch (error) { fail('v46.93.9 profile structure checks', error.message); }


// v46.93.2: personal banners are independent and permission-gated.
try {
 const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource), html=fs.readFileSync(mainPath,'utf8');
 const bannerRoutes=fs.readFileSync(path.join(root,'lib/profile/personal-banner-routes.js'),'utf8');
 const bannerSource=bannerRoutes.replace(/\s+/g,'');
 const checks=[
  ['v46.93.33 personal banner has its own permission section and explicit label',html.includes("['البنر الشخصي',['personal_banner']]")&&src.includes("personal_banner:'إدارة البنر الشخصي — رفع وحذف بنر الحساب نفسه'")],
  ['v46.93.33 disabling personal_banner hides settings controls and server rejects direct changes',html.includes("hasClientPermission('personal_banner')||me.owner")&&bannerSource.includes("if(!hasPermission(req.user,'personal_banner')){returnres.status(403)")],
  ['v46.93.32 personal and chat banner permissions are separate server capabilities',src.includes("personal_banner:'إدارة البنر الشخصي — رفع وحذف بنر الحساب نفسه'")&&src.includes("chat_banners_manage:'إدارة بنرات الدردشة للرتب السبع'")],
  ['v46.93.32 personal banner upload and deletion are restricted to personal_banner server-side',bannerSource.includes("app.post('/api/profile/banner',requireAuth,(req,res,next)=>{if(!hasPermission(req.user,'personal_banner'))")&&bannerSource.includes("app.delete('/api/profile/banner',requireAuth,async(req,res)=>{")&&bannerSource.includes("if(!hasPermission(req.user,'personal_banner')){returnres.status(403)")],
  ['v46.93.2 banner images use validated image-only upload middleware',bannerSource.includes("uploadImage.single('file'),validateUploadedContent('image')")],
  ['v46.93.2 banners are separate from rank art and member decorations',bannerRoutes.includes('Personal banners remain separate from rank artwork and member decorations')&&bannerSource.includes('current.banner=')],
  ['v46.93.32 permission editor separates personal banners and chat banners',html.includes("['الملف الشخصي',['nickname_change','profile_edit','avatar_delete']]")&&html.includes("['البنر الشخصي',['personal_banner']]")&&html.includes("['بنرات الدردشة',['chat_banners_manage']]")],
  ['v46.93.2 authorized members can manage their personal banner and oversized images are compressed',html.includes('choosePersonalBanner')&&html.includes("canvas.toBlob(resolve,'image/webp',0.84)")&&html.includes('deletePersonalBanner')],
  ['v46.93.2 member information panel renders the personal banner',html.includes('personalBannerIdentity(p,dn')&&html.includes('rimazProfileMiniAvatar')&&html.includes('profileTop')],
  ['v46.93.32 legacy banner permission migrates to personal only and full-admin migration is bounded',src.includes("set.add('personal_banner');set.delete('banner_upload')")&&src.includes('bannerPermissionsSplitMigrationVersion')&&src.includes("previous.every(key=>(adminFull.permissions||[]).includes(key))")],
  ['v46.93.32 rank banner endpoints require chat_banners_manage and are restricted to seven ranks',src.includes("app.get('/api/admin/chat-banners',requireAdmin")&&src.includes("hasPermission(user,'chat_banners_manage')")&&src.includes('canManageChatBanners(req.user)')&&src.includes("app.post('/api/admin/chat-banners/:rank'")&&src.includes("app.delete('/api/admin/chat-banners/:rank'")],
  ['v46.93.32 rank banner display is inherited by rank and personal banner takes precedence',src.includes('p.rankBanner=visualRank?.bannerUrl||')&&html.includes('banner=p.banner||p.rankBanner||')&&html.includes('personal=!!p.banner')],
  ['v46.93.32 login waits for an explicit login-button submit even when credentials autofill',html.includes("mode==='new'?'submit':'button'")&&html.includes("mode==='in'?'onclick=\"doLogin()\"':''")&&html.includes("'current-password'")],
  ['v46.93.32 admin banner tab and controls are gated by chat_banners_manage',html.includes("adminTab('chatbanners')")&&html.includes("chatbanners:can('chat_banners_manage')")&&html.includes("if(!canAccessAdminTab(t))")],
  ['v46.93.2 browser entry files remain identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(path.join(root,'public','index.html'),'utf8')]
 ]; for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error){fail('v46.93.2 personal banner checks',error.message)}

// v46.93.12 private conversation banner and header regression checks.
try {
 const html=fs.readFileSync(mainPath,'utf8');
 const checks=[
  ['v46.93.11 shared identity component uses one intrinsic-size flex layout',html.includes('id="rimaz-identity-layout-canonical-v469314"')&&html.includes('.rimazPersonalIdentity{')&&html.includes('flex-flow:row nowrap!important')&&html.includes('object-fit:contain!important')],
  ['v46.93.13 private-message identity column follows the wall-style flexible width',html.includes('#layer .privateOverlay .pmsgIdentity{')&&html.includes('grid-template-columns:44px minmax(0,1fr)!important')],
  ['v46.93.11 member-card order remains banner, photo, rank, name',html.includes('.profileIdentity .rimazPersonalBanner{order:1!important')&&html.includes('.profileIdentity .rimazProfileMiniAvatar{order:2!important')&&html.includes('.profileIdentity .rimazIdentityName{order:4!important')],
  ['v46.93.11 banner height remains unchanged across chat surfaces',html.includes('height:14px!important;min-width:0!important;min-height:14px!important')&&html.includes('height:22px!important;min-height:22px!important;max-height:22px!important')&&html.includes('height:26px!important;min-height:26px!important;max-height:26px!important;padding:0!important')],
  ['v46.93.12 private conversation header renders the shared banner identity',html.includes('class=\"privateHeadTitle\" data-from=')&&html.includes("personalBannerIdentity(u.profile,dn,memberBadge(u),false,'privateHeadBanner')")],
  ['v46.93.13 obsolete private sender override layers are removed',!html.includes('rimaz-private-message-sender-badge-v13')&&!html.includes('rimaz-v14-private-sender-alignment-final')&&!html.includes('rimaz-private-banner-final-targeted-fix')],
  ['v46.93.13 long private banner fits proportionally without clipping',html.includes('.pmsgTitle .rimazPersonalBanner')&&html.includes('object-fit:contain!important')&&html.includes('max-width:100%!important;max-height:14px!important')&&!html.includes('pmsgTitle .rimazPersonalIdentity{display:inline-flex!important;flex:0 0 auto!important;width:max-content!important')],
  ['v46.93.14 private contacts use the actual four-column row structure',html.includes('grid-template-columns:5px 54px minmax(0,1fr) 58px!important')&&html.includes('.privateListOverlay .member>.memberMain{grid-column:3!important')&&html.includes('.privateListOverlay .member>.privateContactDelete{grid-column:4!important')],
  ['v46.93.14 old private-contact row selectors are removed',!html.slice(0,html.indexOf('rimaz-identity-layout-canonical-v469314')).match(/\.privateListOverlay\s+\.member[^{}]*\{/)],
  ['v46.93.14 member-card black strip and banner are compact and padding-free',html.includes('#layer .profileOverlay .profileTop{height:26px!important;min-height:26px!important;max-height:26px!important;padding:0!important')&&html.includes('.profileIdentity .rimazPersonalBanner{order:1!important;display:block!important;flex:0 1 auto!important;width:auto!important;height:22px!important') ]
 ]; for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error){fail('v46.93.10 shared banner identity checks',error.message)}


// v46.93.21 — one canonical sender-side likes policy for notices, room mics, media and calls.
try {
  const client = fs.readFileSync(mainPath, 'utf8');
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const callSource = fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8');
const offerStart=callSource.indexOf("socket.on('call-offer'"), answerStart=callSource.indexOf("socket.on('call-answer'"), rejectStart=callSource.indexOf("socket.on('call-reject'");
  const offerLine=callSource.slice(offerStart,answerStart);
  const answerLine=callSource.slice(answerStart,rejectStart);
  const micControlSource = fs.readFileSync(path.join(root,'lib/chat/room-microphone-controls.js'),'utf8');
  const micLine = micControlSource.split('\n').find(line => line.includes("socket.on('request-mic'")) || '';
  const roomRouteSource = fs.readFileSync(path.join(root,'lib/admin/room-administration-routes.js'),'utf8');
  const roomCreateRoutes = roomRouteSource.split('\n').filter(line => line.includes("app.post('/api/rooms'") || line.includes("app.post('/api/admin/room'"));
  const checks = [
    ['public, private, and wall composer inputs align left while preserving RTL direction', client.includes('font-size:14px!important;direction:ltr;text-align:left;unicode-bidi:plaintext}') && client.includes('font:inherit;line-height:1.25;text-align:left;direction:rtl;unicode-bidi:plaintext}') && ['msgInput','privateText','wallText'].every(id => client.includes(`id="${id}"`))],
    ['public composer left alignment is scoped and does not override private or wall composers', client.includes('font-size:14px!important;direction:ltr;text-align:left;unicode-bidi:plaintext}') && !client.includes('.composerRichInput{text-align:left!important;direction:ltr!important')],
    ['private media UI uses the configured sender threshold and full-admin exemption', client.includes('function sharePrivate(){const required=Number(window.siteLikeThresholds?.privateMedia??90000);if(me.likes<required&&!me.fullAdmin)')],
    ['private calls use the configured media threshold and full-admin exemption', client.includes('async function startCall(camera){const requiredLikes=Number(window.siteLikeThresholds?.privateMedia??90000);if(Number(me.likes||0)<requiredLikes&&!me.fullAdmin)')],
    ['session payload exposes a distinct full-permission admin flag', source.includes('fullAdmin:isFullPermissionAdmin(s)')],
    ['private media endpoint uses the configured sender-side threshold', mediaUploadRoutesSource.includes('if (scope === \'private\' && !canMedia(user))') && source.includes("privateMediaLikesRequired: () => getLikeThreshold('privateMedia')") && !source.includes('canSendPrivateMedia')],
    ['notices use the configured sender-side threshold only', source.includes("getNoticeLikesRequired: () => getLikeThreshold('notice')") && source.includes("function canNotice(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('notice')); }")],
    ['voice-room mic uses the configured threshold on the server', source.includes("roomMicLikesRequired: () => getLikeThreshold('roomMic')") && micControlSource.includes('if (!canRaiseRoomMic(user))') && micControlSource.includes('roomMicLikesRequired') && !micLine.includes('micLikesRequired') && source.includes("function canRaiseRoomMic(u){ return !!u&&(isFullPermissionAdmin(u)||userLikes(u)>=getLikeThreshold('roomMic')); }") && !source.includes('voice_mic_override')],
    ['voice-room client blocks zero-like users before requesting microphone access', client.includes("const requiredLikes=Number(window.siteLikeThresholds?.roomMic??5000);if(Number(me.likes||0)<requiredLikes&&!me.fullAdmin)return toast('رفع المايك في الغرف الصوتية يفتح عند '+requiredLikes+' إعجاب')") && client.indexOf("if(Number(me.likes||0)<30&&!me.fullAdmin)") < client.indexOf('navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false})')],
    ['old per-room mic threshold controls and payloads are removed from the client', !client.includes('publicRoomLikes') && !client.includes('rmlikes') && !client.includes('micLikesRequired')],
    ['new room creation no longer stores a custom mic-like threshold', roomCreateRoutes.length===2 && roomCreateRoutes.every(line=>!line.includes('micLikesRequired'))],
    ['old persisted room mic threshold is removed at startup', source.includes('delete r.micLikesRequired')],
    ['call offer gates the caller only and does not inspect recipient likes', offerLine.includes('if (!canMedia(u))') && !offerLine.includes('canMedia(target[1])') && !offerLine.includes('500 إعجاب للطرفين')],
    ['call answer exempts the recipient and revalidates only the original caller', answerLine.includes('if (!canMedia(target[1]))') && !answerLine.includes('!canMedia(u)') && answerLine.includes('state.callee !== sid')],
    ['retired staff/media/mic bypass permissions are absent from catalog and UI', !source.includes("staff_notice:'") && !source.includes("staff_media:'") && !source.includes("voice_mic_override:'") && !client.includes("'staff_notice'") && !client.includes("'staff_media'") && !client.includes("'voice_mic_override'")],
    ['permission schema version reflects the retired bypass capabilities', source.includes('permissionSchemaVersion:21') && client.includes('permissionSchemaVersion:compatibility.permissionSchemaVersion||21')],
    ['private text messages remain independent of likes restrictions', fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes("socket.on('private-message'") && !fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes('canMedia(')]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);

  const helperNames = ['isFullPermissionAdmin','userLikes','canNotice','canMedia','canRaiseRoomMic'];
  const extracted = [
    'const getLikeThreshold = key => getLikeThresholds(db.siteSettings)[key];',
    ...helperNames.map(name => {
      const match = source.match(new RegExp(`function ${name}\\([^)]*\\)\\s*\\{[^\\n]*\\}`));
      if (!match) throw new Error(`missing ${name}`);
      return match[0];
    })
  ].join('\n');
  const permissionKeys = ['panel_access','users_view','grant_likes','site_admin','personal_banner','chat_banners_manage','permission_manage','health_view'];
  const accountPermissions = new Map();
  const owners = new Set(['Owner']);
  const context = {
    ALL_PERMISSION_KEYS: permissionKeys,
    db: { siteSettings: { likeThresholds: { profile:0, privateChat:0, avatar:10, roomMic:30, notice:400, privateMedia:500 } } },
    getLikeThresholds,
    isOwner: user => owners.has(user.name),
    effectivePermissionsForUser: user => new Set(accountPermissions.get(user.name) || []),
    getUser: name => context.accounts[name] || null,
    getGuest: () => null,
    accounts: {}
  };
  vm.createContext(context);
  vm.runInContext(`${extracted}\nglobalThis.checks={isFullPermissionAdmin,canNotice,canMedia,canRaiseRoomMic};`, context);
  const full = {name:'FullAdmin'}, partial = {name:'Moderator'}, zero = {name:'MemberZero'}, member30={name:'Member30'}, member400={name:'Member400'}, member500={name:'Member500'}, owner={name:'Owner'};
  accountPermissions.set(full.name, permissionKeys.filter(key => key !== 'health_view'));
  accountPermissions.set(partial.name, ['panel_access','staff_notice','staff_media','voice_mic_override']);
  context.accounts[full.name] = {likes:0};
  context.accounts[partial.name] = {likes:0};
  context.accounts[zero.name] = {likes:0};
  context.accounts[member30.name] = {likes:30};
  context.accounts[member400.name] = {likes:400};
  context.accounts[member500.name] = {likes:500};
  const runtime = context.checks;
  const runtimeOk = runtime.isFullPermissionAdmin(owner) && runtime.canNotice(owner) && runtime.canMedia(owner) && runtime.canRaiseRoomMic(owner) &&
    runtime.isFullPermissionAdmin(full) && runtime.canNotice(full) && runtime.canMedia(full) && runtime.canRaiseRoomMic(full) &&
    !runtime.isFullPermissionAdmin(partial) && !runtime.canNotice(partial) && !runtime.canMedia(partial) && !runtime.canRaiseRoomMic(partial) &&
    !runtime.canNotice(zero) && !runtime.canMedia(zero) && !runtime.canRaiseRoomMic(zero) &&
    runtime.canNotice(member400) && !runtime.canMedia(member400) && runtime.canRaiseRoomMic(member400) && runtime.canRaiseRoomMic(member30) &&
    runtime.canNotice(member500) && runtime.canMedia(member500) && runtime.canRaiseRoomMic(member500);
  if (runtimeOk) pass('likes runtime matrix: owner/full admin exempt; 0 blocked; 30 room mic; 400 notices; 500 all sender actions');
  else fail('likes runtime matrix');
  context.db.siteSettings.likeThresholds = { notice:25, privateMedia:35, roomMic:5 };
  if (runtime.canNotice({name:'Configured25',likes:25}) && !runtime.canMedia({name:'Configured25',likes:25}) && runtime.canRaiseRoomMic({name:'Configured25',likes:25}) && runtime.canMedia({name:'Configured35',likes:35})) pass('likes runtime matrix follows live site-configured thresholds');
  else fail('likes runtime matrix follows live site-configured thresholds');
} catch (error) { fail('v46.93.21 unified likes-policy regression checks', error.message); }


// v46.93.26: profile color selection is a deterministic in-page palette, not the browser-native color dialog.
try {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const publicHtml = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
  const settingsStart = html.indexOf('function openSettings()');
  const settingsEnd = html.indexOf('async function saveSettings()', settingsStart);
  const settings = html.slice(settingsStart, settingsEnd);
  const paletteStart = html.indexOf('const PROFILE_EXTRA_COLORS=');
  const paletteEnd = html.indexOf(';', paletteStart);
  const paletteText = html.slice(paletteStart, paletteEnd + 1);
  const palette = [...paletteText.matchAll(/"#[0-9a-f]{6}"/gi)];
  const cssStart = html.indexOf('.settingsProfileFields{');
  const cssEnd = html.indexOf('\\n.danger{', cssStart);
  const css = html.slice(cssStart, cssEnd);
  const checks = [
    ['browser entry files are identical', html === publicHtml],
    ['settings color controls no longer invoke the native color picker', settings.includes('type="hidden"') && !settings.includes('type="color"')],
    ['each color swatch opens its own in-page palette', ['nameColor','fontColor','bgColor'].every(id => settings.includes('data-for="'+id+'"') && settings.includes('id="'+id+'Trigger"'))],
    ['palette contains more than 100 distinct colors', palette.length >= 100 && new Set(palette.map(x => x[0].toLowerCase())).size === palette.length],
    ['palette grid is a direct child of each color row and opens as a grid', css.includes('>.colorPickerList{display:none;grid-column:1/-1') && css.includes('>.colorPickerList.open{display:grid}')],
    ['palette swatches update the retained profile values and visible trigger', html.includes('input.value=color;trigger.style.backgroundColor=color;')],
    ['decoration and status inputs are explicitly left-aligned', css.includes('text-align:left') && css.includes('direction:ltr')],
    ['obsolete nested palette and native-input click handler are gone', settings.includes('</button></div><div class="colorPickerList" data-for="nameColor"></div></div>') && !html.includes("input.addEventListener('click',()=>toggleProfileColorList")]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('v46.93.26 profile settings regression checks', error.message); }


// v46.93.27: center only the dark label text, restore green save, suppress success strips, and notify the owner of blocked admin attempts.
try {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const publicHtml = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource;
  const roomModeration = fs.readFileSync(path.join(__dirname, 'lib/admin/room-moderation-routes.js'), 'utf8');
  const selfProfileRoutes = fs.readFileSync(path.join(__dirname, 'lib/profile/self-profile-routes.js'), 'utf8');
  const roomModerationCompact = roomModeration.replace(/\s+/g, '');
  const checks = [
    ['settings label text is centered while the dark label background remains intact', html.includes('justify-content:center;width:45%;height:23px') && html.includes('background:#101820;color:#fff;text-align:center') && html.includes('colorField>.slabel{grid-column:1;grid-row:1;display:flex;align-items:center;justify-content:center')],
    ['settings save button is restored to the original green without changing its action', html.includes('.settings .save{background:#58bf61;color:#fff;border:0') && html.includes('onclick="saveSettings()"')],
    ['routine success confirmations are hidden while the shared toast element and error path remain', html.includes('function toast(t,duration)') && html.includes('const routineSuccess=') && html.includes("x.style.display='none';x.textContent='';return") && html.includes("x.style.display='block'") && html.includes('id="toast" class="toast"')],
    ['private-window close still performs cleanup but no longer relies on a success toast', html.includes("function closePrivateConversation(){") && html.includes('clearPrivateMediaObjectUrls();closeLayer();toast(')],
    ['admin action notice uses the incoming notice without a redundant top toast', html.includes("socket.on('admin-action-notice',d=>{const title=d?.title||'تنبيه من الإدارة',text=d?.text||'';showIncomingNotice(title,text);});")],
    ['owner protection attempts are persisted, delivered live, and surfaced once after a later login', source.includes('function protectedOwnerAccountName()') && source.includes('function notifyOwnerProtectedAttempt(actor,action)') && source.includes("notify(ownerName,{type:'admin-protected-attempt',title,from:actorName,text,forceDelivery:true})") && source.includes("emitMemberNotification(ownerName,'admin-action-notice',{title,text},{force:true})") && html.includes("notifications.find(item=>item?.type==='admin-protected-attempt'") && html.includes('rimaz_owner_alert_seen_')],
    ['owner avatar deletion, kick/ban, profile colors/name and member decoration attempts trigger owner alerts', memberProfileRoutesSource.includes("notifyOwnerProtectedAttempt(req.user, 'حذف صورتك الشخصية')") && roomModerationCompact.includes("notifyOwnerProtectedAttempt(req.user,'طردكمنالغرفة')") && roomModerationCompact.includes("type==='roomBans'?'حظركفيالغرفة':'كتمكفيالغرفة'") && memberProfileRoutesSource.includes("'تغيير زخرفة اسمك'") && memberProfileRoutesSource.includes("'تغيير ألوان ملفك'") && source.includes("'تغيير زخرفة/شعار حسابك'")],
    ['both browser entry files remain identical', html === publicHtml]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
  const toastSource = html.match(/function toast\(t,duration\)\{[^\n]*\}/)?.[0];
  if (!toastSource) throw new Error('toast function not found');
  const toastNode = {style:{display:'none'},textContent:'',_t:null};
  const toastContext = {document:{getElementById:id=>id==='toast'?toastNode:null},clearTimeout(){},setTimeout(){return 1;}};
  vm.createContext(toastContext);
  vm.runInContext(`${toastSource}\nglobalThis.runToast=toast;`,toastContext);
  toastContext.runToast('تم الحفظ');
  const saveHidden = toastNode.style.display==='none';
  toastContext.runToast('تم النشر');
  const publishHidden = toastNode.style.display==='none';
  toastContext.runToast('تم إغلاق النافذة');
  const closeHidden = toastNode.style.display==='none';
  toastContext.runToast('تعذر حفظ الإعدادات');
  const errorVisible = toastNode.style.display==='block' && toastNode.textContent==='تعذر حفظ الإعدادات';
  if(saveHidden&&publishHidden&&closeHidden&&errorVisible)pass('toast runtime hides save/publish/close success only and preserves visible errors');
  else fail('toast runtime success/error behavior');
} catch (error) { fail('v46.93.27 owner-protection and settings feedback checks', error.message); }


// v46.93.52: private video streams progressively with short-lived, participant-bound authorization.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const privateMediaRoutes=fs.readFileSync(path.join(root,'lib/chat/private-media-routes.js'),'utf8');
  const html=fs.readFileSync(mainPath,'utf8');
  const pkgNow=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const checks=[
    ['v46.93.76 package version is current',pkgNow.version==='46.93.76'],
  ['private text is nested under sender identity, not avatar row',html.includes('pmsgTitle') && html.includes('pmsgIdentity') && /<div class=\"pmsgIdentity\"><div class=\"pmsgTitle\"[\s\S]*?<div class=\"pmsgText\">/.test(html)],
  ['wall post shortcut resolver does not mutate composer and postWall does not call expansion mutator',html.includes('async function wallTextForSend(input)') && /async function postWall\(\)\{[^}]*wallTextForSend\(input\)[^}]*\}/.test(html) && !/async function postWall\(\)\{[^}]*expandChatShortcut\(input,true\)[^}]*\}/.test(html)],
    ['public and private chat resolve shortcuts from a send snapshot without mutating the composer',html.includes('async function resolveChatTextForSend(input,sourceText)')&&html.includes('const composerSnapshot=readComposer(input).trim()')&&html.includes('await resolveChatTextForSend(input,composerSnapshot)')&&!html.includes('expandChatShortcut(input,true)')],
    ['shortcut expansion is a pure outgoing-text transformation and never edits contenteditable nodes',html.includes('async function resolveChatTextForSend(input,sourceText)')&&html.includes('const original=String(sourceText??readComposer(input)).trim()')&&html.includes("return isSmileyImageIcon(icon)?'[[smiley:'+smiley.id+']]':icon")&&!/async function resolveChatTextForSend[\\s\\S]*?lastText\\.nodeValue=/.test(html)],
    ['public and private send clear the composer only when it still matches the exact pre-send snapshot',html.includes('readComposer(input).trim()===composerSnapshot')&&html.includes('privateOpen&&key(privateTo)===key(recipient)&&readComposer(input).trim()===composerSnapshot')],
    ['private video obtains a short-lived authorized stream URL instead of buffering the full file into a Blob',html.includes("fetch('/api/private/media-ticket'")&&html.includes("if(type==='video')")&&html.includes('src=\"${esc(streamUrl)}\"')],
     ['private playback tickets are random, expire, and are bound to the requesting account and exact filename',fs.readFileSync(path.join(root,'lib/chat/private-media-tickets.js'),'utf8').includes('randomBytes(32)')&&fs.readFileSync(path.join(root,'lib/chat/private-media-tickets.js'),'utf8').includes('expiresAt: at + ttlMs')&&privateMediaRoutes.includes('privateMediaTicketStore.issue(filename, account, now())')&&source.includes('MAX_PRIVATE_MEDIA_TICKETS=4096')&&source.includes('MAX_PRIVATE_MEDIA_TICKETS_PER_ACCOUNT=32')],
    ['stream endpoint rechecks participant authorization and serves byte ranges without exposing the private media directory',privateMediaRoutes.includes("app.get('/api/private/media-stream/:filename'")&&privateMediaRoutes.includes("'Accept-Ranges': 'bytes'")&&privateMediaRoutes.includes('keyName(message.from) === account || keyName(message.to) === account')],
    ['private and wall inline media share the same 320px width and 210px height limits',html.includes('width:min(100%,320px)!important;max-width:320px!important;max-height:210px!important')&&html.includes('@media(max-width:600px){.privateInlineMedia,.wallInlineMedia{width:min(100%,320px)!important;max-width:320px!important;max-height:210px!important}}')],
    ['private media is structurally nested below sender identity, not below the full avatar row',html.includes('</div><div class=\"privateMediaArea\" id=\"${placeholderId}\">')&&html.includes('.pmsgIdentity>.privateMediaArea{margin-top:2px!important;margin-left:0!important;}')],
    ['private ticket route no longer references an undefined ticket before creation',source.includes('registerPrivateMediaRoutes(app,')&&!privateMediaRoutes.includes('ticket.expiresAt=Date.now()+15*60*1000;')],
    ['both browser entry files remain identical',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(publicPath,'utf8')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('v46.93.52 private media streaming/layout checks',error.message); }

// Private-media playback ticket store is exercised through its exported contract.
try {
  const {createPrivateMediaTicketStore}=require('./lib/chat/private-media-tickets');
  let randomCounter=0;
  const store=createPrivateMediaTicketStore({randomBytes:()=>Buffer.alloc(32,++randomCounter)});
  const first=store.issue('video.mp4','alice',1000);
  assert.equal(first.reused,false);assert.match(first.token,/^[a-f0-9]{64}$/);assert.equal(first.ticket.account,'alice');assert.equal(first.ticket.filename,'video.mp4');assert.equal(first.ticket.expiresAt,901000);
  const reused=store.issue('video.mp4','alice',2000);assert.equal(reused.token,first.token);assert.equal(reused.reused,true);assert.equal(reused.ticket.expiresAt,902000);
  assert.notEqual(store.issue('video.mp4','bob',2000).token,first.token);
  for(let n=1;n<32;n++)store.issue('file-'+n,'alice',3000);
  assert.equal(store.issue('overflow','alice',3000).error,'account-limit');
  store.issue('expired','stale-account',0);
  const expiredToken=[...store.tickets.entries()].find(([,ticket])=>ticket.account==='stale-account')[0];
  store.issue('new','fresh-account',15*60*1000+1);assert.equal(store.get(expiredToken),undefined);
  store.clear();for(let n=0;n<4096;n++)store.tickets.set('t'+n,{filename:'f'+n,account:'account-'+n,expiresAt:999999999});
  assert.equal(store.issue('global-overflow','another-account',1).error,'global-limit');
  pass('private-media tickets enforce account/global caps, reuse, expiry, random tokens, and account binding');
} catch(error) { fail('private-media playback ticket behavioural regression checks',error.message); }

// v46.93.38: private media delivery must fan out to every active recipient session.
try {
  const source=(fs.readFileSync(server,'utf8')+'\\n'+memberDecorationRoutesSource+'\\n'+chatToolsRoutesSource + '\\n' + memberProfileRoutesSource + '\\n' + mediaUploadRoutesSource);
  const pkgNow=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const route=mediaUploadRoutesSource;
  const privateMessageSource=fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8');
  const checks=[
    ['v46.93.76 package version is current (private-media regression suite)',pkgNow.version==='46.93.76'],
    ['private media verifies an active recipient account and fans out to all its active sessions',route.includes('hasConnectedSessionForUser(to)')&&route.includes("emitToUser(to, 'private-media', message)")&&!route.includes('targetSocket[0]')],
    ['private media fan-out uses the same account-wide helper as private text delivery',source.includes('function emitToUser(name,event,payload)')&&privateMessageSource.includes("emitToUser(to, 'private-message', message)")&&route.includes("emitToUser(to, 'private-media', message)")],
    ['private media upload enforces the private-chat module switch and removes rejected uploads',route.includes("if (scope === 'private' && !siteModuleEnabled('privateChat'))")&&route.indexOf("if (scope === 'private' && !siteModuleEnabled('privateChat'))")<route.indexOf('db.privateMessages =')],
    ['failed private-media moves clean up both upload and protected paths through guarded helpers',route.includes('removeUploadedFile(req.file);')&&route.includes("removePrivateMediaIfUnreferenced('/api/private/media/' + privateFilename);")&&route.includes('Private media durable move failed:')],
    ['wall media upload enforces the wall module switch and uses the shared bounded wall commit',route.includes("if (scope === 'wall' && !siteModuleEnabled('wall'))")&&route.indexOf("if (scope === 'wall' && !siteModuleEnabled('wall'))")<route.indexOf('appendWallPost(post)')&&route.includes('appendWallPost(post)')&&!route.includes('db.wall.push(post)')],
    ['private media stays transient while hidden-state changes commit before delivery',route.includes('withChatPersistenceTransaction(async () =>')&&route.includes('if (hiddenChanged) await saveAsync()')&&route.includes('db.privateMessages = [...previousMessages, message].slice(-5000)')&&route.includes('db.privateHidden = nextHidden')&&route.indexOf('await saveAsync()')<route.indexOf("emitToUser(to, 'private-media', message)")&&route.includes('removePrivateMediaIfUnreferenced(media.url)')&&source.includes('privateMessages: []')],
    ['QuickTime MOV uploads have a safe extension and require a valid ISO-BMFF signature',source.includes("'video/quicktime':'.mov'")&&source.includes("['video/mp4','video/quicktime'].includes(mime) && actual==='mp4'")],
    ['private conversation media remains transient and is not persisted by save()',source.includes('const snapshot = { ...db, privateMessages: [] }')&&source.includes('purgePrivateHistoryAtStartup()')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('v46.93.38 media-delivery regression checks',error.message); }

// Private conversation retention is pair-scoped: an online peer keeps the conversation alive.
;(async()=>{
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){');
  const end=source.indexOf('\nfunction schedulePrivateConversationCleanup',start);
  if(start<0||end<0)throw new Error('private conversation cleanup function not found');
  const runtimeSource=source.slice(start,end);
  const db={
    privateMessages:[
      {id:'ab-1',from:'Alice',to:'Bob',text:'keep'},
      {id:'ac-1',from:'Alice',to:'Cara',text:'remove',media:{url:'/api/private/media/cara.jpg'}},
      {id:'da-1',from:'Dan',to:'Alice',text:'remove'}
    ],
    privateRead:{alice:{bob:10,cara:20,dan:30},bob:{alice:11},cara:{alice:21},dan:{alice:31}},
    privateHidden:{alice:['Bob','Cara','Dan'],bob:['Alice'],cara:['Alice'],dan:['Alice']},
    notifications:{
      alice:[{type:'private-message',from:'Bob'},{type:'private-message',from:'Cara'}],
      bob:[{type:'private-message',from:'Alice'}],
      cara:[{type:'private-message',from:'Alice'}],
      dan:[{type:'private-message',from:'Alice'}],
      eve:[{type:'private-message',from:'Cara'}]
    }
  };
  const online=new Set(['bob']),removedMedia=[],ended=[],saves=[];
  const ctx={db,keyName:value=>String(value||'').trim().toLowerCase(),
    hasConnectedSessionForUser:name=>online.has(String(name||'').toLowerCase()),
    withChatPersistenceTransaction:work=>work(),saveAsyncRaw:async()=>{saves.push('save');return true;},removePrivateMediaIfUnreferenced:url=>{if(url)removedMedia.push(url);},
    emitToUser:(peer,event,payload)=>ended.push({peer,event,payload}),
    console:{error:()=>{}}
  };
  vm.createContext(ctx);
  vm.runInContext(runtimeSource+';globalThis.cleanup=test=>clearPrivateConversationForUser(test);',ctx);
  assert.equal(await ctx.cleanup('Alice'),true);
  assert.equal(JSON.stringify(db.privateMessages.map(item=>item.id)),JSON.stringify(['ab-1']));
  assert.equal(JSON.stringify(db.privateRead.alice),JSON.stringify({bob:10}));
  assert.equal(JSON.stringify(db.privateRead.bob),JSON.stringify({alice:11}));
  assert.equal(JSON.stringify(db.privateHidden.alice),JSON.stringify(['Bob']));
  assert.equal(JSON.stringify(db.privateHidden.bob),JSON.stringify(['Alice']));
  assert.equal(JSON.stringify(db.notifications.alice.map(item=>item.from)),JSON.stringify(['Bob']));
  assert.equal(JSON.stringify(db.notifications.bob.map(item=>item.from)),JSON.stringify(['Alice']));
  assert.equal(db.notifications.eve.length,1);
  assert.deepEqual(removedMedia,['/api/private/media/cara.jpg']);
  assert.deepEqual(ended.map(item=>item.peer).sort(),['cara','dan']);
  assert.equal(saves.length,1);
  online.clear();
  assert.equal(await ctx.cleanup('Alice'),true);
  assert.equal(db.privateMessages.length,0);
  assert.equal(Object.keys(db.privateRead).length,0);
  assert.equal(Object.keys(db.privateHidden).length,0);
  assert.equal(db.notifications.eve.length,1);
  assert.equal(saves.length,2);
  const failureDb={privateMessages:[{id:'fail-1',from:'Alice',to:'Cara',text:'retain'}],privateRead:{alice:{cara:1}},privateHidden:{alice:['Cara']},notifications:{alice:[{type:'private-message',from:'Cara'}]}};
  const previous={messages:failureDb.privateMessages,read:failureDb.privateRead,hidden:failureDb.privateHidden,notifications:failureDb.notifications};
  const failureEvents=[];
  const failureCtx={db:failureDb,keyName:value=>String(value||'').trim().toLowerCase(),hasConnectedSessionForUser:()=>false,
    withChatPersistenceTransaction:work=>work(),saveAsyncRaw:async()=>{throw new Error('disk failure');},
    removePrivateMediaIfUnreferenced:url=>failureEvents.push(['unlink',url]),emitToUser:(...args)=>failureEvents.push(['emit',...args]),console:{error:()=>{}}
  };
  vm.createContext(failureCtx);vm.runInContext(runtimeSource+';globalThis.cleanup=test=>clearPrivateConversationForUser(test);',failureCtx);
  assert.equal(await failureCtx.cleanup('Alice'),false);
  assert.equal(failureDb.privateMessages,previous.messages);
  assert.equal(failureDb.privateRead,previous.read);
  assert.equal(failureDb.privateHidden,previous.hidden);
  assert.equal(failureDb.notifications,previous.notifications);
  assert.equal(failureEvents.length,0);

  const reconnectDb={privateMessages:[{id:'race-1',from:'Alice',to:'Cara',text:'must survive'}],privateRead:{alice:{cara:5}},privateHidden:{alice:['Cara']},notifications:{alice:[{type:'private-message',from:'Cara'}]}};
  const originalRaceMessages=reconnectDb.privateMessages;
  let aliceOnline=false,saveCalls=0;
  const raceEvents=[];
  const raceCtx={db:reconnectDb,keyName:value=>String(value||'').trim().toLowerCase(),
    hasConnectedSessionForUser:name=>String(name||'').toLowerCase()==='alice'&&aliceOnline,
    withChatPersistenceTransaction:work=>work(),
    saveAsyncRaw:async()=>{saveCalls++;if(saveCalls===1)aliceOnline=true;return true;},
    removePrivateMediaIfUnreferenced:url=>raceEvents.push(['unlink',url]),
    emitToUser:(...args)=>raceEvents.push(['emit',...args]),console:{error:()=>{}}
  };
  vm.createContext(raceCtx);vm.runInContext(runtimeSource+';globalThis.cleanup=test=>clearPrivateConversationForUser(test);',raceCtx);
  assert.equal(await raceCtx.cleanup('Alice'),true);
  assert.equal(reconnectDb.privateMessages,originalRaceMessages);
  assert.equal(reconnectDb.privateMessages.length,1);
  assert.equal(reconnectDb.privateRead.alice.cara,5);
  assert.equal(reconnectDb.privateHidden.alice[0],'Cara');
  assert.equal(saveCalls,2,'the tentative deletion is durably rolled back after reconnect');
  assert.equal(raceEvents.length,0,'no media cleanup or end event occurs after reconnect wins');

  const staleDb={privateMessages:[{id:'stale-1',from:'Alice',to:'Cara',text:'must survive'}],privateRead:{alice:{cara:7}},privateHidden:{alice:['Cara']},notifications:{alice:[{type:'private-message',from:'Cara'}]}};
  const staleMessages=staleDb.privateMessages,staleEvents=[];
  let staleAsyncCalls=0,staleSyncCalls=0;
  const staleCtx={db:staleDb,keyName:value=>String(value||'').trim().toLowerCase(),hasConnectedSessionForUser:()=>false,
    withChatPersistenceTransaction:work=>work(),
    saveAsyncRaw:async()=>{staleAsyncCalls++;return staleAsyncCalls!==1;},
    save:()=>{staleSyncCalls++;},
    removePrivateMediaIfUnreferenced:url=>staleEvents.push(['unlink',url]),
    emitToUser:(...args)=>staleEvents.push(['emit',...args]),console:{error:()=>{}}
  };
  vm.createContext(staleCtx);vm.runInContext(runtimeSource+';globalThis.cleanup=test=>clearPrivateConversationForUser(test);',staleCtx);
  assert.equal(await staleCtx.cleanup('Alice'),false,'a superseded deletion is not reported as committed');
  assert.equal(staleDb.privateMessages,staleMessages,'the original private messages root is restored');
  assert.equal(staleDb.privateRead.alice.cara,7);
  assert.equal(staleDb.privateHidden.alice[0],'Cara');
  assert.equal(staleAsyncCalls,2,'rollback retries through the current async save generation');
  assert.equal(staleSyncCalls,0,'synchronous fallback is not needed when the fresh async save succeeds');
  assert.equal(staleEvents.length,0,'no media deletion or conversation-ended event follows a stale save');

  pass('private cleanup durably restores the exact conversation state when reconnect occurs during persistence');
  pass('private cleanup preserves conversations with online peers and removes only fully offline pairs');
  pass('failed asynchronous private cleanup restores all memory roots and emits no deletion side effects');
} catch(error) { fail('private conversation pair-retention regression',error.message); }
})().catch(error=>{fail('async private conversation retention regression',error.message);process.exitCode=1;});

// Private text and media share the existing hard 5,000-message RAM bound; uploads are disk-backed.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const checks=[
    ['private text history remains globally capped at 5,000 messages',fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes('previousPrivateMessages.length + 1 - 5000')&&fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes('db.privateMessages = [...previousPrivateMessages, message].slice(-5000)')],
    ['private media history uses the same 5,000-message cap',mediaUploadRoutesSource.includes('db.privateMessages = [...previousMessages, message].slice(-5000)')],
    ['private uploads are disk-backed rather than Multer memory buffers',source.includes('const uploadStorage = multer.diskStorage')&&source.includes('storage:uploadStorage')&&!source.includes('multer.memoryStorage()')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('private memory-bound regression checks',error.message); }

// v46.93.37: authoritative presence ownership and reliable private/wall unread counters.
try {
  const source=fs.readFileSync(server,'utf8')+'\n'+presenceServiceSource+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource;
  const disconnectSource=fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8');
  const wallRoutes=fs.readFileSync(path.join(root,'lib/chat/wall-routes.js'),'utf8');
  const html=fs.readFileSync(mainPath,'utf8');
  const publicHtml=fs.readFileSync(publicPath,'utf8');
  const checks=[
    ['presence only counts the socket that currently owns a login session',source.includes('function isCurrentSessionSocket(socket)')&&source.includes('active?.socketId===socket.id')&&disconnectSource.includes('if (!sid || !active || active.socketId !== socket.id) return;')],
    ['late disconnect events cannot remove a newer socket for the same session',disconnectSource.includes('A late disconnect from a superseded socket must never evict the new live session')&&disconnectSource.includes('active.socketId !== socket.id) return;')],
    ['session and private conversation cleanup both use a five-minute grace, and private cleanup waits for both participants to be offline',source.includes('SESSION_DISCONNECT_GRACE_MS=5*60*1000')&&source.includes('PRIVATE_DISCONNECT_GRACE_MS=5*60*1000')&&source.includes('eligiblePeers=new Set([...peers].filter(peer=>!hasConnectedSessionForUser(peer)))')&&disconnectSource.includes('scheduleSessionDisconnectCleanup(sid, user)')&&logoutRouteSource.includes('cancelSessionDisconnectCleanup(sid)')&&logoutRouteSource.includes('previousGuestWallReadAt')],
    ['online projection ignores disconnected or superseded sockets',presenceServiceSource.includes('if (!socket?.connected || socket.data?.sid !== sid || !user || socket.id !== active.socketId) continue;')],
    ['online count and per-room count deduplicate multiple sessions before building the public projection',presenceServiceCompact.includes('constresult=[],seen=newSet();')&&presenceServiceCompact.includes('for(const[sid,user]ofcontext.activeEntries)')&&presenceServiceCompact.includes('constseen=newSet();')&&presenceServiceCompact.includes('returnseen.size;')],
    ['room capacity is enforced server-side using distinct accounts',fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('const roomAccounts = new Set(')&&fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('roomAccounts.size >= capacity')],
    ['duplicate tabs do not emit duplicate room join/leave presence notices',fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('alreadyInTargetRoom = previousRoom === room')&&fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('!user.ghost && !alreadyInTargetRoom')&&fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('!user.ghost && !alreadyInPreviousRoom')&&fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('!user.ghost && !accountStillInRoom')],
    ['private contacts use the same canonical online projection as the member list',fs.readFileSync(path.join(root,'lib/chat/private-conversation-routes.js'),'utf8').includes('new Map(getOnlineUsers(req.user).map(user => [keyName(user.name), user]))')],
    ['opening the private list preserves unread counts instead of marking every conversation read',html.includes('privateUnread={};a.forEach(item=>{privateUnread[key(item.name)]=Math.max(0,Number(item.unread)||0)})')&&!html.slice(html.indexOf('async function openPrivateList()'),html.indexOf('function showBlockModal')).includes('/api/private/read-all')],
    ['private list displays per-conversation unread counts and updates while open without stale list responses',html.includes('unread?`<span class="unreadBadge">${unread}</span>')&&html.includes('class="privateLastText"')&&html.includes("if(activeOverlay==='privateList')openPrivateList()")&&html.includes('const requestId=++privateListRequest')&&html.includes('if(requestId!==privateListRequest)return;')],
    ['wall unread count is calculated from a persisted per-account read cursor',source.includes('wallReadAt:{')&&wallRoutes.includes("app.get('/api/wall/unread',requireAuth")&&wallRoutes.includes("app.post('/api/wall/read',requireAuth")&&wallRoutes.includes('Number(p.at||0)>readAt')],
    ['wall opens mark only the latest post actually loaded as read and ignore stale async responses',html.includes('const throughAt=posts.reduce((max,post)=>Math.max(max,Number(post.at)||0),0)')&&html.includes("api('/api/wall/read'")&&html.includes('const requestId=++wallOpenRequest')&&html.includes('if(requestId!==wallOpenRequest)return;')],
    ['wall unread count initializes after reload and ignores the member own posts',html.includes("api('/api/wall/unread')")&&html.includes("key(post.from)!==key(me?.name||'')")],
    ['country flags are based on available country metadata rather than a hard-coded Iraqi flag',html.includes("countryFlag(x.countryCode||x.profile?.countryCode||x.profile?.country||'')")&&!html.includes("x.type==='guest'?'👤':'🇮🇶'")&&source.includes('function countryCodeFromSocket(so)')],
    ['browser entry files remain identical after the presence and unread-counter changes',html===publicHtml]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
  const { createPresenceService } = require('./lib/chat/presence-service');
  const sessions = new Map([
    ['session-a',{name:'Ahmed',type:'member'}],['session-b',{name:'Ahmed',type:'member'}],
    ['session-c',{name:'Other',type:'guest'}],['session-ghost',{name:'Shared',type:'member',ghost:true}],
    ['session-normal',{name:'Shared',type:'member'}]
  ]);
  const socketUsers=new Map(),sockets=new Map(),roomSockets=new Map();
  const makeSocket=(sid,country='')=>({id:sid,connected:true,data:{sid},handshake:{headers:country?{'cf-ipcountry':country}:{}},emit(){}});
  for(const [sid,room,joinedAt,country] of [['session-a','public',100,'IQ'],['session-b','public',200,'US'],['session-c','friends',150,''],['session-ghost','public',400,''],['session-normal','public',300,'']]){
    const socket=makeSocket(sid,country);sockets.set(sid,socket);socketUsers.set(sid,{name:sessions.get(sid).name,room,socketId:sid,joinedAt});
  }
  const db={rooms:[{id:'public',name:'العام',passwordHash:'secret'},{id:'friends',name:'الأصدقاء'}],memberNumbers:{}};
  let profileCalls=0,likesCalls=0;
  const presence=createPresenceService({
    socketUsers,sessions,roomSockets,io:{sockets:{sockets}},getRooms:()=>db.rooms,getDatabase:()=>db,
    keyName:value=>String(value||'').trim().toLowerCase(),isOwner:()=>false,hasPermission:()=>false,
    roleOf:()=> 'member',sessionUser:sid=>sessions.get(sid),profile:()=>{profileCalls++;return {};},
    userLikes:()=>{likesCalls++;return 0;},memberNumberIdentity:()=>'',level:()=>1,socketBySession:sid=>sockets.get(sid)||null
  });
  const context=presence.buildPresenceContext(),online=presence.getOnlineUsers(null,context);
  const publicCount=presence.onlineInRoom('public',null,context),friendsCount=presence.onlineInRoom('friends',null,context);
  const ahmed=online.find(user=>user.name==='Ahmed');
  const runtimeOk=context.activeEntries.length===5&&online.length===2&&ahmed?.room==='public'&&ahmed?.countryCode==='US'&&publicCount===1&&friendsCount===1&&profileCalls===2&&likesCalls===2;
  if(runtimeOk)pass('presence service runtime fixture: current sockets, duplicate accounts, room indexes and latest session metadata');
  else fail('presence service runtime fixture',JSON.stringify({active:context.activeEntries.length,online:online.map(user=>({name:user.name,room:user.room,countryCode:user.countryCode})),publicCount,friendsCount,profileCalls,likesCalls}));
  const ghostVisibleToOther=presence.getOnlineUsers({name:'Observer'}).some(user=>user.name==='Shared');
  const ghostVisibleToSelf=presence.getOnlineUsers({name:'Shared',ghost:true}).some(user=>user.name==='Shared');
  if(context.ghostAccounts.has('shared')&&!ghostVisibleToOther&&ghostVisibleToSelf)pass('presence service ghost-account index preserves cross-tab invisibility and self visibility');
  else fail('presence service ghost-account visibility');
  const lockedRooms=presence.visibleRooms({name:'Ahmed'});
  if(!Object.hasOwn(lockedRooms[0],'passwordHash')&&lockedRooms[0].locked===true)pass('presence service never exposes room password hashes');
  else fail('presence service room password projection');
} catch(error) { fail('v46.93.37 presence and unread-counter regression suite',error.message); }


// v46.93.43: public chat input and sent messages start from the left; private/wall defaults stay scoped.
try {
  const html=fs.readFileSync(mainPath,'utf8');
  const publicInputs=[...html.matchAll(/\.chat \.composer>\.composerRichInput\{([^}]*)\}/g)];
  const publicMessage=html.match(/\.msgtext\{display:block;[^}]*\}/);
  const finalMessage=html.match(/\.msgtext\{text-align:left;direction:ltr;\}/);
  const checks=[
    ['public composer uses left alignment and LTR caret origin',publicInputs.some(m=>/text-align:left/.test(m[1])&&/direction:ltr/.test(m[1]))],
    ['public sent-message text uses left alignment at its base rule',!!publicMessage&&/text-align:left/.test(publicMessage[0])&&/direction:ltr/.test(publicMessage[0])],
    ['final public-message rule no longer restores RTL/right alignment',!!finalMessage],
    ['private and wall composer inputs share the left-aligned entry origin while retaining RTL direction',/\.composerRichInput\{[^}]*text-align:left;direction:rtl;unicode-bidi:plaintext\}/.test(html)],
    ['public input keeps its existing grid slot and compact dimensions',/\.chat \.composer>\.composerRichInput\{[^}]*grid-column:2!important;[^}]*height:34px!important/.test(html)]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('v46.93.43 public alignment regression checks',error.message); }


// Private playback ticket capacity is covered by the dedicated store module tests.
try {
  const {createPrivateMediaTicketStore}=require('./lib/chat/private-media-tickets');
  const store=createPrivateMediaTicketStore({randomBytes:()=>Buffer.alloc(32,7),maxTickets:2,maxPerAccount:1});
  const first=store.issue('a.mp4','alice',1000);
  const limited=store.issue('b.mp4','alice',1000);
  const global=store.issue('c.mp4','bob',1000);
  if(first.token&&limited.error==='account-limit'&&!global.error)pass('private playback ticket store enforces per-account and global bounds');
  else fail('private playback ticket cache bounds',JSON.stringify({first:!!first.token,limited:limited.error,global:global.error}));
} catch(error) { fail('private playback ticket cache bounds',error.message); }


// Startup recovery: persisted sessions from a prior process receive the reconnect grace,
// then are removed in one durable batch unless a socket reconnects or a disconnect timer owns them.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('const startupSessionDatabase=db;');
  const end=source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){',start);
  if(start<0||end<0)throw new Error('startup session cleanup block was not found');
  const block=source.slice(start,end);
  const stale={name:'stale-guest',type:'guest'};
  const active={name:'active-member',type:'member'};
  const pending={name:'pending-member',type:'member'};
  const sessions=new Map([['stale',stale],['active',active],['pending',pending]]);
  const db={sessions:{stale,active,pending},guests:{'stale-guest':{name:'stale-guest'}},profiles:{'stale-guest':{status:'guest'}},wallReadAt:{'stale-guest':7}};
  const socketUsers=new Map([['active',{name:'active-member'}]]);
  const sessionDisconnectTimers=new Map([['pending',{}]]);
  const callbacks=[],cleared=[];
  let saves=0,emits=0;
  const context={db,sessions,socketUsers,sessionDisconnectTimers,SESSION_DISCONNECT_GRACE_MS:5*60*1000,
    hasConnectedSessionForUser:name=>[...socketUsers.values()].some(x=>x.name===name),
    save:()=>{saves++;},clearSessionTransientState:sid=>cleared.push(sid),emitState:()=>{emits++;},
    keyName:x=>String(x||'').toLowerCase(),console:{log(){},error(){}},
    setTimeout:(fn,ms)=>{callbacks.push({fn,ms});return {unref(){}};}
  };
  vm.createContext(context);
  vm.runInContext(block+';globalThis.runStartupCleanup=cleanupOrphanedStartupSessions;',context);
  const grace=callbacks[0]?.ms===5*60*1000;
  callbacks[0]?.fn();
  const ok=grace&&!sessions.has('stale')&&sessions.has('active')&&sessions.has('pending')&&!Object.hasOwn(db.sessions,'stale')&&Object.hasOwn(db.sessions,'active')&&Object.hasOwn(db.sessions,'pending')&&!db.guests['stale-guest']&&!db.profiles['stale-guest']&&!Object.hasOwn(db.wallReadAt,'stale-guest')&&saves===1&&emits===1&&cleared.length===1&&cleared[0]==='stale'&&vm.runInContext('startupSessionEntries.length',context)===0;
  if(ok)pass('startup removes orphaned persisted sessions after the five-minute reconnect grace in one save while preserving reconnected and already-disconnecting sessions');
  else fail('startup orphaned-session cleanup',JSON.stringify({grace,sessionKeys:[...sessions.keys()],dbSessionKeys:Object.keys(db.sessions),guest:!!db.guests['stale-guest'],wallReadAt:db.wallReadAt,saves,emits,cleared}));
} catch(error) { fail('startup orphaned-session cleanup',error.message); }

// Disconnect timer orchestration is covered at its extracted dependency-injected boundary.
try {
  const schedulerSource=fs.readFileSync(path.join(root,'lib/chat/disconnect-cleanup-scheduler.js'),'utf8');
  const serverSource=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const checks=[
    ['session disconnect grace remains five minutes',schedulerSource.includes('sessionGraceMs = 5 * 60 * 1000')],
    ['reconnect cancellation clears the owned session timer',schedulerSource.includes('function cancelSession(sessionId)')&&schedulerSource.includes('clearTimeoutFn(timer)')],
    ['server delegates reconnect scheduling to the isolated lifecycle service',serverSource.includes('disconnectCleanupScheduler.scheduleSession(sid,user)')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('disconnect cleanup scheduler boundary',error.message); }

// Startup snapshot references are released even when every session reconnects or restore replaces the database.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('const startupSessionDatabase=db;');
  const end=source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){',start);
  const block=source.slice(start,end);
  const user={name:'reconnected',type:'member'};
  const sessions=new Map([['reconnected-sid',user]]);
  const db={sessions:{'reconnected-sid':user}};
  const callbacks=[];
  const context={db,sessions,socketUsers:new Map([['reconnected-sid',{name:'reconnected'}]]),sessionDisconnectTimers:new Map(),SESSION_DISCONNECT_GRACE_MS:5*60*1000,
    hasConnectedSessionForUser:()=>true,save:()=>{},clearSessionTransientState:()=>{},emitState:()=>{},keyName:x=>String(x||'').toLowerCase(),
    console:{log(){},error(){}},setTimeout:(fn,ms)=>{callbacks.push({fn,ms});return {unref(){}};}
  };
  vm.createContext(context);
  vm.runInContext(block+';globalThis.runStartupCleanup=cleanupOrphanedStartupSessions;',context);
  callbacks[0]?.fn();
  const reconnectedReleased=vm.runInContext('startupSessionEntries.length',context)===0&&sessions.has('reconnected-sid');

  const replacedUser={name:'replaced-db-session',type:'member'};
  const replacedSessions=new Map([['old-sid',replacedUser]]);
  const replacedContext={db:{sessions:{'old-sid':replacedUser}},sessions:replacedSessions,socketUsers:new Map(),sessionDisconnectTimers:new Map(),SESSION_DISCONNECT_GRACE_MS:5*60*1000,
    hasConnectedSessionForUser:()=>false,save:()=>{},clearSessionTransientState:()=>{},emitState:()=>{},keyName:x=>String(x||'').toLowerCase(),
    console:{log(){},error(){}},setTimeout:(fn,ms)=>({unref(){}})};
  vm.createContext(replacedContext);
  vm.runInContext(block+';globalThis.runStartupCleanup=cleanupOrphanedStartupSessions;',replacedContext);
  replacedContext.db={sessions:{}};
  replacedContext.runStartupCleanup();
  const replacedDbReleased=vm.runInContext('startupSessionEntries.length',replacedContext)===0;
  if(reconnectedReleased&&replacedDbReleased)pass('startup session snapshot releases references after reconnect-only cleanup and database replacement');
  else fail('startup session snapshot release on no-op paths',JSON.stringify({reconnectedReleased,replacedDbReleased}));
} catch(error) { fail('startup session snapshot release on no-op paths',error.message); }

// A failed batch save must restore session and guest state and schedule a bounded retry.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('const startupSessionDatabase=db;');
  const end=source.indexOf('async function clearPrivateConversationForUser(name,isCleanupCurrent=()=>true){',start);
  const block=source.slice(start,end);
  const guest={name:'rollback-guest',type:'guest'};
  const sessions=new Map([['guest-session',guest]]);
  const db={sessions:{'guest-session':guest},guests:{'rollback-guest':{name:'rollback-guest'}},profiles:{'rollback-guest':{status:'guest'}},wallReadAt:{'rollback-guest':3}};
  const callbacks=[];
  const context={db,sessions,socketUsers:new Map(),sessionDisconnectTimers:new Map(),SESSION_DISCONNECT_GRACE_MS:5*60*1000,
    hasConnectedSessionForUser:()=>false,save:()=>{throw new Error('simulated disk failure');},
    clearSessionTransientState:()=>{},emitState:()=>{},keyName:x=>String(x||'').toLowerCase(),
    console:{log(){},error(){}},setTimeout:(fn,ms)=>{callbacks.push({fn,ms});return {unref(){}};}
  };
  vm.createContext(context);
  vm.runInContext(block+';globalThis.runStartupCleanup=cleanupOrphanedStartupSessions;',context);
  callbacks[0]?.fn();
  const ok=sessions.get('guest-session')===guest&&db.sessions['guest-session']===guest&&!!db.guests['rollback-guest']&&!!db.profiles['rollback-guest']&&db.wallReadAt['rollback-guest']===3&&callbacks.length===2&&callbacks[1].ms===30000&&vm.runInContext('startupSessionEntries.length',context)===1;
  if(ok)pass('startup orphaned-session cleanup rolls back atomically and retries after a save failure');
  else fail('startup orphaned-session rollback',JSON.stringify({session:!!sessions.get('guest-session'),dbSession:!!db.sessions['guest-session'],guest:!!db.guests['rollback-guest'],profile:!!db.profiles['rollback-guest'],wallReadAt:db.wallReadAt,callbacks:callbacks.map(x=>x.ms)}));
} catch(error) { fail('startup orphaned-session rollback',error.message); }


// Room runtime behavior is covered by focused tests against the extracted dependency-injected service.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const runtime=fs.readFileSync(path.join(root,'lib/chat/room-runtime.js'),'utf8');
  const ok=source.includes("const { createRoomRuntime } = require('./lib/chat/room-runtime');")
    &&source.includes('roomRuntime.removeSessionFromRoom(sid,room)')
    &&source.includes('roomRuntime.clearDeletedRoom(room)')
    &&runtime.includes("socketBySession(peerSessionId)?.emit('voice-peer-left'")
    &&runtime.includes("emitRoom(room, 'voice-state'")
    &&runtime.includes("socket?.emit('kicked', { room, deleted: true })");
  if(ok)pass('room runtime service owns voice speaker, peer notification, and deleted-room cleanup behavior');
  else fail('room runtime service extraction contract');
} catch(error) { fail('room runtime service extraction contract',error.message); }

// All server-side removal paths must use the same room cleanup routine.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const roomModeration=fs.readFileSync(path.join(root,'lib/admin/room-moderation-routes.js'),'utf8');
  const roomModerationCompact=roomModeration.replace(/\s+/g,'');
  const checks=[
    ['global kick/ban clears room runtime state',source.includes("so.leave(oldRoom);removeSessionFromRoomRuntime(sid2,oldRoom)")],
    ['member-card kick/ban clears room runtime state',memberActionRoutesSource.includes("so?.leave(room);removeSessionFromRoomRuntime(sid2,room)")],
    ['room ban clears runtime state and active room metadata',roomModerationCompact.includes("socket?.leave(room);removeSessionFromRoomRuntime(sid,room);")&&roomModerationCompact.includes("socket.data.user.room=''")],
    ['admin kick clears runtime state and active room metadata',roomModerationCompact.includes("socket?.leave(room);removeSessionFromRoomRuntime(sid,room);")&&roomModerationCompact.includes("socket.data.user.room=''")],
    ['room move and replacement clear prior room runtime state',fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('removeSessionFromRoomRuntime(sid, previousRoom)')],
    ['explicit leave and disconnect clear room runtime state',fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes('socket.leave(room);\n    removeSessionFromRoomRuntime(sid, room);')&&fs.readFileSync(path.join(root,'lib/chat/session-disconnect.js'),'utf8').includes('removeSessionFromRoomRuntime(sid, room)')],
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('room cleanup call-site regression',error.message); }


// Room-deletion runtime behavior is exercised by tests/room-runtime.test.js.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const roomRoutes=fs.readFileSync(path.join(root,'lib/admin/room-administration-routes.js'),'utf8');
  const ok=source.includes('function clearDeletedRoomRuntime(room){return roomRuntime.clearDeletedRoom(room);}')
    &&source.includes('clearDeletedRoomRuntime,')&&roomRoutes.includes('clearDeletedRoomRuntime(roomId)');
  if(ok)pass('room deletion delegates to the tested room runtime service');
  else fail('deleted-room runtime delegation');
} catch(error) { fail('deleted-room runtime delegation',error.message); }

try {
  const source=fs.readFileSync(path.join(root,'lib/admin/room-administration-routes.js'),'utf8');
  const start=source.indexOf("app.delete('/api/admin/room/:id'");
  const end=source.indexOf("\n  });",start);
  const route=start>=0&&end>start?source.slice(start,end):'';
  const ok=route.includes('clearDeletedRoomRuntime(roomId)')&&route.indexOf('clearDeletedRoomRuntime(roomId)')>route.indexOf('await saveAsync()')&&route.includes("result.removed.image&&String(result.removed.image).startsWith('/uploads/')")&&route.indexOf('removePublicUploadIfUnreferenced(result.removed.image)')>route.indexOf('await saveAsync()');
  if(ok)pass('room deletion invokes runtime cleanup only after the database save succeeds');
  else fail('room deletion cleanup ordering');
} catch(error) { fail('room deletion cleanup ordering',error.message); }


  
// Public-retention cleanup must commit database changes before emitting deletions or unlinking media.
;(async()=>{
 try{
  const {createPublicRetentionService}=require('./lib/chat/public-retention');
  const oldMessage={id:'old-message',room:'public',at:1,type:'text',media:{url:'/uploads/old-message.mp4'}};
  const announcement={id:'old-announcement',room:'public',at:1,type:'announcement'};
  const recentMessage={id:'recent-message',room:'public',at:99999000,type:'text'};
  const oldPrivate={id:'old-private',room:'private',at:1,type:'text'};
  const oldPost={id:'old-post',at:1,media:{url:'/uploads/old-wall.mp4'}};
  const recentPost={id:'recent-post',at:99999000};
  const db={messages:[oldMessage,announcement,recentMessage,oldPrivate],wall:[oldPost,recentPost],wallLikes:{'old-post':['x'],'recent-post':['y']},wallComments:{'old-post':['z']}};
  const events=[];
  const service=createPublicRetentionService({db,retentionMs:43200000,save:async()=>events.push(['save',db.messages.map(x=>x.id),db.wall.map(x=>x.id)]),emit:(name,payload)=>events.push(['emit',name,payload]),removeMedia:url=>events.push(['unlink',url]),logger:{log:()=>events.push(['log']),error:()=>events.push(['error'])}});
  await service.cleanup(100000000);
  const savedFirst=events[0]?.[0]==='save';
  const removedCorrectly=db.messages.length===3&&!db.messages.some(x=>x.id==='old-message')&&db.messages.some(x=>x.id==='old-announcement')&&db.messages.some(x=>x.id==='old-private')&&db.wall.length===1&&db.wall[0].id==='recent-post'&&!Object.hasOwn(db.wallLikes,'old-post')&&!Object.hasOwn(db.wallComments,'old-post');
  const emittedAfterSave=events.filter(x=>x[0]==='emit').every(x=>events.indexOf(x)>0);
  const filesRemovedAfterSave=events.filter(x=>x[0]==='unlink').length===2&&events.findIndex(x=>x[0]==='unlink')>0;
  if(savedFirst&&removedCorrectly&&emittedAfterSave&&filesRemovedAfterSave)pass('public retention saves database removals before broadcasting deletions and unlinking expired media');
  else fail('public retention save-before-delete',JSON.stringify({savedFirst,removedCorrectly,emittedAfterSave,filesRemovedAfterSave,events,db}));
 }catch(error){fail('public retention save-before-delete',error.message);process.exitCode=1;}
})();

// If the asynchronous durable retention save fails, restore the exact prior collections and keep files/client state untouched.
;(async()=>{
 try{
  const {createPublicRetentionService}=require('./lib/chat/public-retention');
  const oldMessage={id:'old-message',room:'public',at:1,type:'text',media:{url:'/uploads/old-message.mp4'}};
  const oldPost={id:'old-post',at:1,media:{url:'/uploads/old-wall.mp4'}};
  const messages=[oldMessage],wall=[oldPost],wallLikes={'old-post':['x']},wallComments={'old-post':['y']};
  const db={messages,wall,wallLikes,wallComments},events=[];
  const service=createPublicRetentionService({db,retentionMs:43200000,save:async()=>{throw new Error('simulated disk failure');},emit:(...args)=>events.push(['emit',...args]),removeMedia:url=>events.push(['unlink',url]),logger:{log:()=>{},error:()=>events.push(['error'])}});
  await service.cleanup(100000000);
  const ok=db.messages===messages&&db.wall===wall&&db.wallLikes['old-post'][0]==='x'&&db.wallComments['old-post'][0]==='y'&&events.length===1&&events[0][0]==='error';
  if(ok)pass('public retention rolls back memory and preserves media when the asynchronous durable save fails');
  else fail('public retention rollback',JSON.stringify({sameMessages:db.messages===messages,sameWall:db.wall===wall,likes:db.wallLikes,comments:db.wallComments,events}));
 }catch(error){fail('public retention rollback',error.message);process.exitCode=1;}
})();

// Wall text and media posts must share the same bounded, asynchronous durable commit path.
;(async()=>{
 try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('const MAX_WALL_POSTS=300;');
  const end=source.indexOf('const publicRetentionService=createPublicRetentionService({',start);
  if(start<0||end<0)throw new Error('bounded wall commit helper was not found');
  const helper=source.slice(start,end);
  const wall=Array.from({length:300},(_,index)=>({id:'post-'+(index+1),media:index===0?{url:'/uploads/evicted-wall.mp4'}:null}));
  const db={wall,wallLikes:{'post-1':['member-a'],'post-2':['member-b']},wallComments:{'post-1':['old-comment'],'post-2':['keep-comment']}};
  const events=[];
  const context={db,keyName:value=>String(value||'').trim().toLowerCase(),getWallPostCooldown,withChatPersistenceTransaction:work=>Promise.resolve().then(work),saveAsync:async()=>events.push(['save',db.wall.length]),removePublicUploadIfUnreferenced:url=>events.push(['unlink',url])};
  vm.createContext(context);
  vm.runInContext(helper+';globalThis.appendTestWallPost=appendWallPost;',context);
  const removed=await context.appendTestWallPost({id:'post-301',media:null});
  const ok=db.wall.length===300&&db.wall[0].id==='post-2'&&db.wall[299].id==='post-301'
   &&removed.length===1&&removed[0].id==='post-1'
   &&!Object.hasOwn(db.wallLikes,'post-1')&&!Object.hasOwn(db.wallComments,'post-1')
   &&db.wallLikes['post-2'][0]==='member-b'&&db.wallComments['post-2'][0]==='keep-comment'
   &&events[0]?.[0]==='save'&&events[1]?.[0]==='unlink'&&events[1]?.[1]==='/uploads/evicted-wall.mp4';
  if(ok)pass('wall text/media async commit bounds posts at 300 and cleans evicted metadata/media only after durable save');
  else fail('bounded wall commit runtime fixture',JSON.stringify({length:db.wall.length,first:db.wall[0]?.id,last:db.wall.at(-1)?.id,removed:removed.map(x=>x.id),likes:db.wallLikes,comments:db.wallComments,events}));
 }catch(error){fail('bounded wall commit runtime fixture',error.message);process.exitCode=1;}
})();

// A failed asynchronous bounded wall save must restore the exact prior collections and preserve evicted media.
;(async()=>{
 try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('const MAX_WALL_POSTS=300;');
  const end=source.indexOf('const publicRetentionService=createPublicRetentionService({',start);
  if(start<0||end<0)throw new Error('bounded wall commit helper was not found');
  const helper=source.slice(start,end);
  const wall=Array.from({length:300},(_,index)=>({id:'post-'+(index+1),media:index===0?{url:'/uploads/keep-on-failure.mp4'}:null}));
  const likes={'post-1':['member-a']},comments={'post-1':['comment']};
  const db={wall,wallLikes:likes,wallComments:comments};
  const events=[];
  const context={db,keyName:value=>String(value||'').trim().toLowerCase(),getWallPostCooldown,withChatPersistenceTransaction:work=>Promise.resolve().then(work),saveAsync:async()=>{events.push('save');throw new Error('simulated disk failure');},removePublicUploadIfUnreferenced:url=>events.push('unlink:'+url)};
  vm.createContext(context);
  vm.runInContext(helper+';globalThis.appendTestWallPost=appendWallPost;',context);
  let rejected=false;
  try{await context.appendTestWallPost({id:'post-301',media:null});}catch(error){rejected=/simulated disk failure/.test(error.message);}
  const ok=rejected&&db.wall===wall&&db.wallLikes===likes&&db.wallComments===comments
   &&db.wall.length===300&&db.wall[0].id==='post-1'&&events.length===1&&events[0]==='save';
  if(ok)pass('failed async wall post save rolls back exact wall metadata and never unlinks evicted media');
  else fail('bounded wall commit rollback fixture',JSON.stringify({rejected,sameWall:db.wall===wall,sameLikes:db.wallLikes===likes,sameComments:db.wallComments===comments,events}));
 }catch(error){fail('bounded wall commit rollback fixture',error.message);process.exitCode=1;}
})();
 
// Permanent member-number lookups must use a rebuilt-once index, not rescan the registry for every account.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('function memberNumberIdentity(name,type)');
  const end=source.indexOf('function getMemberNumber(name,type)',start);
  if(start<0||end<0)throw new Error('member-number allocator block not found');
  const allocator=source.slice(start,end);
  const registry={'member:alice':5,'member:bob':5,'guest:former-visitor':9};
  const db={memberNumbers:registry,nextMemberNumber:10};
  let valuesCalls=0;
  const objectApi={values:value=>{valuesCalls++;return Object.values(value);}};
  const context={db,Object:objectApi,Map,Number,Math,String,keyName:value=>String(value||'').trim().toLowerCase()};
  vm.createContext(context);
  vm.runInContext(allocator+';globalThis.allocate=allocateMemberNumber;globalThis.getIndexSource=()=>memberNumberIndexSource;',context);
  const alice=context.allocate('alice','member',{});
  const bob=context.allocate('bob','member',{});
  const charlie=context.allocate('charlie','member',{});
  const charlieAgain=context.allocate('charlie','member',{memberNumber:charlie});
  const duplicateRepair=alice===10&&bob===5&&new Set([alice,bob,charlie]).size===3;
  const orphanReservation=db.memberNumbers['guest:former-visitor']===9&&charlie!==9;
  const fastRepeatedLookup=charlieAgain===charlie&&valuesCalls===1&&context.getIndexSource()===registry;
  db.memberNumbers={'member:restored':12};db.nextMemberNumber=13;
  const restored=context.allocate('restored','member',{});
  const afterRestore=context.allocate('new-account','member',{});
  const indexRebuilt=restored===12&&afterRestore===13&&valuesCalls===2;
  if(duplicateRepair&&orphanReservation&&fastRepeatedLookup&&indexRebuilt)
    pass('member-number index avoids per-account registry scans, repairs duplicate IDs once, preserves orphan reservations, and rebuilds after database replacement');
  else fail('indexed member-number allocation',JSON.stringify({alice,bob,charlie,charlieAgain,valuesCalls,orphanReservation,restored,afterRestore}));
} catch(error) { fail('indexed member-number allocation',error.message); }

// v46.93.55: permanent member/visitor numbers and number-first online-member search.
try {
    const source=(fs.readFileSync(server,'utf8')+'\n'+memberReadRoutesSource+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const authSrc=fs.readFileSync(path.join(root,'lib/auth/entry-routes.js'),'utf8');
  const html=fs.readFileSync(mainPath,'utf8');
  const checks=[
    ['v46.93.55 permanent identity-number registry exists and persists guest identities after guest records are removed',source.includes('memberNumbers: {}, nextMemberNumber: 1')&&source.includes('function memberNumberIdentity(name,type)')&&source.includes('db.memberNumbers[identity]=value')&&source.includes('function allocateMemberNumber(name,type,account)')],
    ['existing members and active visitors receive IDs on migration and IDs are attached to new accounts',source.includes('for(const [name,account] of Object.entries(db.users||{}))')&&source.includes('for(const [name,account] of Object.entries(db.guests||{}))')&&authSrc.includes("allocateMemberNumber(name, 'member', db.users[name])")&&authSrc.includes("allocateMemberNumber(name, 'guest', db.guests[name])")],
    ['online directory API exposes permanent member numbers for both member and guest entries',memberReadRoutesSource.includes("memberNumber: getMemberNumber(name, 'member')")&&memberReadRoutesSource.includes("memberNumber: getMemberNumber(name, 'guest')")&&runtimeInfoRoutesSource.includes('memberNumber: user.memberNumber')],
    ['member flag is raised and number is directly below it in a right-aligned compact column',html.includes('class=\"memberFlagIdentity\"')&&html.includes('class=\"memberNumber\"')&&html.includes('function formatMemberNumber(number)')&&html.includes('٠١٢٣٤٥٦٧٨٩')&&html.includes('align-items:flex-end!important;justify-content:flex-start!important')&&html.includes('margin-top:-2px!important')],
    ['member search supports Arabic and Persian digits and exact number matches before prefix fallback',html.includes('function normalizeMemberSearchNumber(value)')&&html.includes(/[٠-٩]/.source)&&html.includes(/[۰-۹]/.source)&&html.includes('const exact=rows.filter')&&html.includes('data-member-number=')],
    ['numeric member search caps duplicate matches at three without limiting name search',html.includes('const targets=new Set(matches.slice(0,3))')&&html.includes('targets.has(x)?')],
    ['member serial separates Arabic digits and hash into ordered RTL inline elements without changing the flag container',html.includes('<bdi dir="rtl"><span class="memberNumberDigits">')&&html.includes('<span class="memberNumberHash">#</span></bdi>')&&html.includes('formatMemberNumber(x.memberNumber).replace(/#$/')&&html.includes('.memberNumber bdi{display:inline-flex!important;flex-direction:row!important')&&html.includes('direction:rtl!important;unicode-bidi:isolate!important')&&html.includes('align-items:flex-end!important;justify-content:flex-start!important')],
  ['member search changes only the input text direction and left alignment',html.includes('id=\"memberSearch\" dir=\"ltr\"')&&html.includes('text-align:left')],
  ['private typing indicator is three animated dots in its own visible row with no text label',html.includes('id="privateTypingIndicator" class="privateTypingIndicator"')&&html.includes('class="privateTypingDots"')&&html.includes('width:5px;height:5px')&&!html.includes('privateTypingLabel')&&!html.includes('جاري الكتابة')&&html.includes('function showPrivateTyping(d){')&&html.includes("indicator.classList.toggle('is-typing'")],
  ['private typing indicator has a client and server relay with authenticated recipient checks and cleanup',html.includes("socket.on('private-typing',showPrivateTyping)")&&html.includes("socket.emit('private-typing',{to:target,typing:true})")&&fs.readFileSync(path.join(root,'lib/chat/private-typing.js'),'utf8').includes("socket.on('private-typing', d => {")&&fs.readFileSync(path.join(root,'lib/chat/private-typing.js'),'utf8').includes("emitToUser(recipient, 'private-typing', { from: user.name, typing: true })")&&(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource).includes("registerPrivateTyping(socket")&&fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes("socket.data.privateTypingTo")],
  ['private typing supports the reference self-chat test while preserving authenticated account routing',!fs.readFileSync(path.join(root,'lib/chat/private-typing.js'),'utf8').includes("keyName(recipient)===keyName(user.name))return")&&fs.readFileSync(path.join(root,'lib/chat/private-typing.js'),'utf8').includes("if (recipient) emitToUser(recipient, 'private-typing', { from: user.name, typing: false })")],
  ['incoming private text and media immediately hide the remote typing indicator',html.includes("if(!mine){const typingIndicator=document.getElementById('privateTypingIndicator');if(typingIndicator)typingIndicator.classList.remove('is-typing');}")&&html.includes('let privateTypingActive=false;function setPrivateTyping(active)')&&!html.includes('privateTypingTimer')&&!html.includes('onblur=\"stopPrivateTyping()\"')&&html.includes('width:5px;height:5px')&&html.includes("const targets=new Set(matches.slice(0,3))")],
  ['admin and rank like grants persist amount and sender in recipient notifications',fs.readFileSync(path.join(root,'lib/profile/like-routes.js'),'utf8').includes("notify(name, { type: 'like-received', from: req.user.name, text: likeText, amount, likes })")&&memberActionRoutesSource.includes("await notify(n,{type:'like-received',from:actor.name,text:likeText,amount,likes})")],
  ['private typing indicator is a dedicated sibling row between the message scroller and minimize button',html.includes('id="privateBody" class="privateBody"><div id="privateMessages" class="privateMessages"></div></div><div id="privateTypingIndicator" class="privateTypingIndicator"')&&html.includes('flex:0 0 20px')&&!html.includes('body.appendChild(el)')&&!html.includes('body.appendChild(typingIndicator)')],
  ['private minimize button remains right-aligned in RTL without covering the typing row',html.includes('privateMinimize{position:relative!important')&&html.includes('margin:0 5px 2px 0!important')&&html.includes('align-self:flex-start!important')&&html.includes('width:max-content!important')],
  ['private history refresh only replaces message nodes and cannot delete the sibling typing indicator',(()=>{const start=html.indexOf('function renderMergedPrivateHistory(');const end=html.indexOf('function privateSenderBadge',start);const renderer=html.slice(start,end);return start>=0&&end>start&&renderer.includes("const body=document.getElementById('privateMessages');if(!body)return;")&&renderer.includes('body.replaceChildren()')&&!renderer.includes("document.getElementById('privateBody')")&&html.includes('id="privateBody" class="privateBody"><div id="privateMessages"')&&html.includes('id="privateTypingIndicator" class="privateTypingIndicator"');})()],
  ['browser entry files remain synchronized',fs.readFileSync(mainPath,'utf8')===fs.readFileSync(publicPath,'utf8')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('v46.93.55 member-number regression checks',error.message); }
// Runtime-only room membership must never trigger a full database rewrite on disconnect.
try{
  const leave=fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8');
  if(leave.includes('roomSockets.delete(room)')&&!/\bsave(?:Async)?\s*\(/.test(leave))pass('leaving a room clears ephemeral socket indexes without rewriting the database');
  else fail('leaving a room clears ephemeral socket indexes without rewriting the database');
}catch(error){fail('room leave persistence regression',error.message);}

// Admin audit and guest-entry status writes are asynchronous and serialized.
try{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const adminStart=source.indexOf('function requireAdmin('),adminEnd=source.indexOf('// Presence visibility',adminStart),admin=source.slice(adminStart,adminEnd);
  const state=memberReadRoutesSource;
  if(admin.includes('withChatPersistenceTransaction(async()=>')&&admin.includes('await saveAsync()')&&!admin.includes('try{save();}'))pass('admin audit logging commits asynchronously after successful responses');
  else fail('admin audit logging commits asynchronously after successful responses');
  if(state.includes("app.get('/api/state', requireAuth, async")&&state.includes('withChatPersistenceTransaction(async () =>')&&state.includes('await saveAsync()')&&state.includes('if (hadProfile) current.status = previous;')&&state.includes('else delete db.profiles[user.name]'))pass('guest entry status commits asynchronously and restores absent profiles on failure');
  else fail('guest entry status commits asynchronously and restores absent profiles on failure');
}catch(error){fail('audit and guest entry persistence regression',error.message);}

// Socket leave-room requests must be bound to the authenticated socket's current room.
try {
  const handler=fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8');
  const ok=handler.includes('room !== user.room')&&handler.includes('!socket.rooms.has(room)')&&handler.includes('removeSessionFromRoomRuntime(sid, room)')&&handler.includes("socket.data.user.room = ''");
  if(ok)pass('leave-room handler verifies active room and Socket.IO membership before mutating room state');else fail('leave-room room-membership authorization',handler.slice(0,500));
} catch(error) { fail('leave-room room-membership authorization',error.message); }

// Room voice negotiation state must expire and remain bounded under abandoned peer negotiations.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const voicePeerSource=fs.readFileSync(path.join(root,'lib/chat/voice-peer-signaling.js'),'utf8');
  const ok=source.includes('const MAX_ACTIVE_VOICE_PAIRS=8192')&&source.includes('const VOICE_PAIR_TTL_MS=120000')&&source.includes('pruneActiveVoicePairs()')&&voicePeerSource.includes('activeVoicePairs.size>=maxActivePairs')&&voicePeerSource.includes('now()-state.created>pairTtlMs')&&voicePeerSource.includes('state.a!==sid&&state.b!==sid');
  if(ok)pass('voice negotiation pairs expire, are capacity-bounded, and ICE relays require the authorized pair');else fail('bounded voice negotiation lifecycle');
} catch(error) { fail('bounded voice negotiation lifecycle',error.message); }

// A pending private call cannot be answered after its negotiation window or after the caller socket disappears.
try {
  const source=fs.readFileSync(path.join(root,'lib/chat/private-call-signaling.js'),'utf8');
  const start=source.indexOf("socket.on('call-answer'");
  const end=source.indexOf("socket.on('call-reject'",start);
  const handler=source.slice(start,end);
  const ok=handler.includes('now() - state.created > 120000')&&handler.includes('clearActiveCallPair(pair)')&&handler.includes("socketBySession(state.caller)");
  if(ok)pass('private call answers reject expired pending offers and missing caller sockets');else fail('private call answer expiry enforcement');
} catch(error) { fail('private call answer expiry enforcement',error.message); }


// Authorization must run before multipart upload middleware to prevent unauthorized disk/CPU consumption.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const adRoutes=fs.readFileSync(path.join(root,'lib/admin/ad-campaign-routes.js'),'utf8');
  const giftStart=giftRoutesSource.indexOf("app.post('/api/admin/gifts/catalog/upload'");
  const giftEnd=giftRoutesSource.indexOf("app.post('/api/admin/gifts/catalog/delete'",giftStart);
  const adsStart=adRoutes.indexOf("app.post('/api/admin/ads'");
  const adsEnd=adRoutes.indexOf("app.patch('/api/admin/ads/:id'",adsStart);
  const gift=giftRoutesSource.slice(giftStart,giftEnd),ads=adRoutes.slice(adsStart,adsEnd);
  const giftUpload=gift.indexOf("uploadSmallImage.single('file')");
  const adsUpload=ads.indexOf("uploadImage.single('file')");
  const checks=[
    ['gift catalog upload authenticates, checks module and permission before parsing multipart data',giftStart>=0&&giftUpload>0&&gift.indexOf('requireAuth')<giftUpload&&gift.indexOf("siteModuleEnabled('gifts')")<giftUpload&&gift.indexOf("hasPermission(req.user,'gift_catalog_manage')")<giftUpload],
    ['ad campaign upload authenticates and checks campaign permission before parsing multipart data',adsStart>=0&&adsUpload>0&&ads.indexOf('requireAuth')<adsUpload&&ads.indexOf('canManage(req.user)')<adsUpload]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('upload authorization ordering checks',error.message); }


// Room-owner and avatar eligibility checks must also precede multipart file parsing.
try {
  const source=fs.readFileSync(path.join(root,'lib/admin/room-administration-routes.js'),'utf8');
  const selfProfileRoutes=fs.readFileSync(path.join(root,'lib/profile/self-profile-routes.js'),'utf8');
  const selfProfileCompact=selfProfileRoutes.replace(/\s+/g,'');
  const roomStart=source.indexOf("app.post('/api/rooms/:id/image'");
  const roomEnd=source.indexOf("async function clearRoomImage",roomStart);
  const avatarStart=selfProfileCompact.indexOf("app.post('/api/profile/avatar',requireAuth,");
  const avatarEnd=selfProfileCompact.indexOf("app.delete('/api/profile/avatar'",avatarStart);
  const room=source.slice(roomStart,roomEnd),avatar=selfProfileCompact.slice(avatarStart,avatarEnd);
  const roomUpload=room.indexOf("uploadImage.single('file')");
  const avatarUpload=avatar.indexOf("uploadImage.single('file')");
  const checks=[
    ['room image upload verifies room existence and owner/manager authorization before parsing multipart data',roomStart>=0&&roomUpload>0&&room.indexOf('requireAuth')<roomUpload&&room.includes('db.rooms.find(x=>x.id===req.params.id)')&&room.includes("hasPermission(req.user,'room_image_manage')")&&room.indexOf('db.rooms.find')<roomUpload],
    ['avatar upload checks the likes eligibility rule before parsing multipart data',avatarStart>=0&&avatarUpload>0&&avatar.indexOf('requireAuth')<avatarUpload&&avatar.indexOf('?.likes??getGuest(req.user.name)?.likes??0)<10')<avatarUpload]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('room/avatar upload authorization ordering checks',error.message); }


// Asynchronous JSON persistence helpers must preserve exact JSON bytes and reject corrupt candidates.
;(async()=>{
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-async-json-'));
  try{
    const value={name:'ريماز',items:Array.from({length:1500},(_,index)=>({id:index,text:'رسالة '+index})),omitted:undefined};
    const file=path.join(tempDir,'valid.json');
    const handle=await fs.promises.open(file,'wx',0o600);
    let bytes;
    try{bytes=await writeJsonAsync(handle,value,{space:0,chunkSize:1024});await handle.sync();}
    finally{await handle.close();}
    const actual=await fs.promises.readFile(file,'utf8');
    const expected=JSON.stringify(value);
    if(actual!==expected||bytes!==Buffer.byteLength(expected,'utf8'))throw new Error('async JSON writer differs from native JSON serialization');
    const validated=await validateJsonFileAsync(file);
    if(validated.bytes!==bytes)throw new Error('async validator reported a different byte count');
    const corrupt=path.join(tempDir,'corrupt.json');
    await fs.promises.writeFile(corrupt,'{"incomplete":', {mode:0o600});
    let rejected=false;
    try{await validateJsonFileAsync(corrupt);}catch(error){rejected=true;}
    if(!rejected)throw new Error('async validator accepted truncated JSON');
    pass('asynchronous streaming JSON writer and validator preserve exact bytes and reject truncated candidates');
  }catch(error){fail('asynchronous JSON persistence helpers',error.message);process.exitCode=1;}
  finally{fs.rmSync(tempDir,{recursive:true,force:true});}
})();

// Chat persistence transactions use the extracted FIFO queue and preserve special snapshot keys.
;(async()=>{
 try{
  const {createTransactionQueue}=require('./lib/persistence/transaction-queue');
  const {cloneDatabaseSnapshot}=require('./lib/persistence/database-snapshot');
  const queue=createTransactionQueue(),events=[];
  let releaseFirst;
  const first=queue.run(async()=>{events.push('first-start');await new Promise(resolve=>{releaseFirst=resolve;});events.push('first-end');});
  const second=queue.run(async()=>{events.push('second-start');events.push('second-end');});
  await Promise.resolve();await Promise.resolve();
  const stayedSerialized=events.join(',')==='first-start';
  releaseFirst();await Promise.all([first,second]);
  const sourceObject=Object.create(null);
  Object.defineProperty(sourceObject,'__proto__',{value:{role:'owner'},enumerable:true});
  const snapshot=cloneDatabaseSnapshot(sourceObject);
  const safeSpecialKey=Object.hasOwn(snapshot,'__proto__')&&snapshot.__proto__.role==='owner'&&Object.getPrototypeOf(snapshot)===null;
  if(stayedSerialized&&events.join(',')==='first-start,first-end,second-start,second-end'&&safeSpecialKey)
    pass('chat mutations use the extracted FIFO queue and database snapshots preserve special keys');
  else fail('chat transaction serialization and snapshot safety',JSON.stringify({events,stayedSerialized,safeSpecialKey}));
 }catch(error){fail('chat transaction serialization and snapshot safety',error.stack||error.message);process.exitCode=1;}
})();

// Shutdown must retry a previously failed batch and must not exit successfully with queued messages.
(async()=>{
  try{
    const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
    const helperStart=source.indexOf('async function persistPendingMessagesDuringShutdownTransaction(');
    const helperEnd=source.indexOf('\nfunction gracefulShutdown',helperStart);
    if(helperStart<0||helperEnd<0)throw new Error('shutdown persistence helper was not found');
    const helper=source.slice(helperStart,helperEnd);
    const makeContext=(failures)=>{
      let left=failures,saved=[],resolved=0,removed=[];
      const initialMessages=Array.from({length:1000},(_,index)=>({id:'existing-'+index,...(index===0?{media:{url:'/uploads/oldest.jpg'}}:{})}));
      const context={
        messageSaveTimer:null,pendingMessageWrites:[{message:{id:'queued'},resolve:()=>resolved++,reject:()=>{}}],
        messageSaveAttempts:1,db:{messages:initialMessages},withChatPersistenceTransaction:work=>Promise.resolve().then(work),
        clearTimeout:()=>{},setTimeout:(fn)=>setTimeout(fn,1),
        removePublicUploadIfUnreferenced(url){if(!saved.length)throw new Error('media cleanup ran before durable save');removed.push(url);},
        saveAsync:async()=>{if(left-->0)throw new Error('simulated transient disk failure');saved=context.db.messages.map(x=>x.id);},
        console:{error(){}}
      };
      vm.createContext(context);
      vm.runInContext(helper+';globalThis.flushAtShutdown=persistPendingMessagesDuringShutdown;',context);
      return {context,get saved(){return saved;},get resolved(){return resolved;},get removed(){return removed;}};
    };
    const transient=makeContext(1);
    const recovered=await transient.context.flushAtShutdown(3,1);
    const retryWorks=recovered===true&&transient.context.pendingMessageWrites.length===0&&transient.saved.length===1000&&transient.saved[0]==='existing-1'&&transient.saved[999]==='queued'&&transient.resolved===1;
    const cleanupAfterCommit=transient.removed.join(',')==='/uploads/oldest.jpg';
    const permanent=makeContext(5);
    const remainsPending=await permanent.context.flushAtShutdown(2,1)===false&&permanent.context.pendingMessageWrites.length===1&&permanent.context.db.messages.length===1000&&permanent.removed.length===0;
    if(retryWorks&&cleanupAfterCommit&&remainsPending)pass('shutdown retries message-save failures, cleans evicted media only after durable commit, and retains uncommitted messages on persistent failure');
    else fail('shutdown pending-message retry and media-retention fixture',JSON.stringify({retryWorks,cleanupAfterCommit,remainsPending}));
    const shutdownStart=source.indexOf('function gracefulShutdown(signal){');
    const shutdownEnd=source.indexOf("\nprocess.once('SIGTERM'",shutdownStart);
    const shutdown=source.slice(shutdownStart,shutdownEnd);
    if(shutdown.includes('shutdownStarted=true')&&shutdown.indexOf('io.close(')<shutdown.indexOf('persistPendingMessagesDuringShutdown')&&shutdown.includes('await withChatPersistenceTransaction(()=>saveAsync())')&&!/\bsave\s*\(/.test(shutdown)&&shutdown.includes('pendingMessageWrites.length===0?0:1'))pass('graceful shutdown stops new writes, closes transports, drains queued messages, and exits nonzero if any remain');
    else fail('graceful shutdown lifecycle ordering');
    const runShutdown=async failSave=>{
      const events=[];
      const context={
        shutdownStarted:false,memorySamplerTimer:null,messageSaveTimer:null,deferredMaintenanceSaveTimer:null,withChatPersistenceTransaction:work=>Promise.resolve().then(work),pendingMessageWrites:[],messageSaveAttempts:0,db:{messages:[]},
        processLifecycleMemorySummary:()=> 'test-uptime=0s',
        clearInterval:()=>{},clearTimeout:()=>{},setTimeout:()=>({}),
        saveAsync:async()=>{if(failSave)throw new Error('simulated final save failure');},
        io:{close:callback=>{events.push('transport-closed');callback();}},
        process:{exit:code=>events.push(['exit',code])},
        console:{error:()=>{},warn:()=>{}}
      };
      vm.createContext(context);
      vm.runInContext(helper+'\n'+shutdown+'\ngracefulShutdown("SIGTERM");',context);
      await new Promise(resolve=>setTimeout(resolve,0));
      return events;
    };
    const cleanExit=await runShutdown(false),failedExit=await runShutdown(true);
    const exitCodes=cleanExit.some(event=>Array.isArray(event)&&event[0]==='exit'&&event[1]===0)
      &&failedExit.some(event=>Array.isArray(event)&&event[0]==='exit'&&event[1]===1);
    if(exitCodes)pass('graceful shutdown reports success only after a successful final database save');
    else fail('graceful shutdown final-save exit status',JSON.stringify({cleanExit,failedExit}));
    const runInFlightShutdown=async failSave=>{
      const events=[];
      let closeCallback=null;
      const pendingEntry={
        message:{id:'in-flight-http-message'},
        resolve(){events.push('request-resolved');if(closeCallback)closeCallback();},
        reject(){events.push('request-rejected');if(closeCallback)closeCallback();}
      };
      const context={
        shutdownStarted:false,memorySamplerTimer:null,messageSaveTimer:null,deferredMaintenanceSaveTimer:null,withChatPersistenceTransaction:work=>Promise.resolve().then(work),pendingMessageWrites:[pendingEntry],messageSaveAttempts:0,db:{messages:[]},
        processLifecycleMemorySummary:()=> 'test-uptime=0s',
        clearInterval:()=>{},clearTimeout, setTimeout:(fn,delay)=>setTimeout(fn,delay===10000?10000:0),
        saveAsync:async()=>{events.push('save-attempt');if(failSave)throw new Error('simulated persistent disk failure');},
        saveAsync:async()=>{events.push('final-save-attempt');if(failSave)throw new Error('simulated final save failure');},
        io:{close:callback=>{events.push('transport-close-started');closeCallback=()=>{events.push('transport-closed');callback();};if(!context.pendingMessageWrites.length)closeCallback();}},
        process:{exit:code=>events.push(['exit',code])},
        console:{error:()=>{},warn:()=>{}}
      };
      vm.createContext(context);
      vm.runInContext(helper+'\n'+shutdown+'\ngracefulShutdown("SIGTERM");',context);
      await new Promise(resolve=>setTimeout(resolve,30));
      return events;
    };
    const inFlightSaved=await runInFlightShutdown(false);
    const inFlightFailed=await runInFlightShutdown(true);
    const savedExit=inFlightSaved.some(event=>Array.isArray(event)&&event[0]==='exit'&&event[1]===0)
      &&inFlightSaved.indexOf('request-resolved')<inFlightSaved.indexOf('transport-closed');
    const failedInFlightExit=inFlightFailed.some(event=>Array.isArray(event)&&event[0]==='exit'&&event[1]===1)
      &&inFlightFailed.includes('request-rejected')&&inFlightFailed.includes('transport-closed');
    if(savedExit&&failedInFlightExit)pass('shutdown drains an in-flight HTTP chat request before waiting for transport close, and releases it with nonzero exit when persistence remains unavailable');
    else fail('shutdown in-flight HTTP message deadlock regression',JSON.stringify({inFlightSaved,inFlightFailed}));
  }catch(error){fail('shutdown persistence regression checks',error.stack||error.message);process.exitCode=1;}
})();
 
// Repository hygiene and release-artifact regression checks.
try {
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  const dockerIgnore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
  const validateWorkflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'validate-project.yml'), 'utf8');
  const packageManifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lockManifest = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  const deplexoConfig = fs.readFileSync(path.join(root, 'deplexo.yaml'), 'utf8');
  const sortedDependencies = value => JSON.stringify(Object.entries(value || {}).sort(([a],[b]) => a.localeCompare(b)));
  const nestedLegacy = path.join(root, 'rimaz-chat-iraqi-main');
  const checks = [
    ['local dependencies and runtime directories are ignored by Git', ignore.includes('/node_modules/') && ignore.includes('/data/') && ignore.includes('/uploads/') && ignore.includes('/private-media/')],
    ['runtime temporary files and database recovery copies are ignored by Git', ignore.includes('*.tmp') && ignore.includes('*.corrupt-*') && ignore.includes('*.pre-restore-*') && ignore.includes('.npmrc') && ignore.includes('*.sqlite') && ignore.includes('*.db') && ignore.includes('*.pem') && ignore.includes('backups/')],
    ['the intentional root data placeholder remains tracked and documented', fs.existsSync(path.join(root, 'data.json')) && fs.readFileSync(path.join(root, 'data.json'), 'utf8').includes('Initial placeholder only')],
    ['root and public Google verification files remain present and byte-identical', fs.existsSync(path.join(root, 'google1a84d9d1dec7b85d.html')) && fs.existsSync(path.join(root, 'public', 'google1a84d9d1dec7b85d.html')) && fs.readFileSync(path.join(root, 'google1a84d9d1dec7b85d.html'), 'utf8') === fs.readFileSync(path.join(root, 'public', 'google1a84d9d1dec7b85d.html'), 'utf8')],
    ['the incomplete nested project duplicate is removed', !fs.existsSync(nestedLegacy)],
    ['the obsolete write-enabled ZIP self-sync workflow is removed', !fs.existsSync(path.join(root, '.github', 'workflows', 'unzip-upload.yml'))],
    ['the standalone tracked archive-audit workflow is removed after its checks moved into the artifact job', !fs.existsSync(path.join(root, '.github', 'workflows', 'audit-rootfix-archive.yml'))],
    ['release archive is not tracked in Git and is ignored locally', !fs.existsSync(path.join(root, 'rimaz-final-deep-audit-46.93.73.zip')) && ignore.includes('/rimaz-final-deep-audit-46.93.73.zip')],
    ['Docker build exclusions no longer reference the deleted nested project', !dockerIgnore.includes('rimaz-chat-iraqi-main/')],
    ['committed npm lockfile v3 matches package identity and dependency declarations', lockManifest.lockfileVersion === 3 && !!lockManifest.packages?.[''] && lockManifest.packages[''].name === packageManifest.name && lockManifest.packages[''].version === packageManifest.version && sortedDependencies(lockManifest.packages[''].dependencies) === sortedDependencies(packageManifest.dependencies) && sortedDependencies(lockManifest.packages[''].devDependencies) === sortedDependencies(packageManifest.devDependencies)],
    ['production Docker image installs only the locked production dependency graph', dockerfile.includes('RUN npm ci --omit=dev') && !dockerfile.includes('npm install --omit=dev')],
    ['Deplexo explicitly selects the root Dockerfile and web port 3000', deplexoConfig.includes('version: 1') && deplexoConfig.includes('type: web') && deplexoConfig.includes('framework: dockerfile') && deplexoConfig.includes('dockerfile: Dockerfile') && deplexoConfig.includes('port: 3000')],
    ['permanent CI requires npm ci and verifies the dependency tree', validateWorkflow.includes('npm ci --no-audit --no-fund') && validateWorkflow.includes('npm ls --depth=0')],
    ['release archive artifact is built only after validation on explicit dispatch for approved branches', (() => { const gate = validateWorkflow.match(/^\s*if:\s*(.+)$/m)?.[1] || ''; const allowed = [...gate.matchAll(/github\.ref == 'refs\/heads\/([^']+)'/g)].map(([, branch]) => branch); const required = ['main', 'safety/validate-and-backup-before-sync', 'review/rimaz-clean-integration-2026-11-27', 'fix/bound-private-media-ticket-cache', 'fix/persistent-data-symlink-boundary']; return validateWorkflow.includes('build-release-archive:') && validateWorkflow.includes('needs: validate') && gate.includes("github.event_name == 'workflow_dispatch'") && required.every(branch => allowed.includes(branch)); })()],
    ['release artifact upload is read-only and does not create bot commits', validateWorkflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9') && validateWorkflow.includes('retention-days: 30') && validateWorkflow.includes('contents: read') && !validateWorkflow.includes('contents: write') && !validateWorkflow.includes('git push') && !validateWorkflow.includes('git add rimaz-final-deep-audit-46.93.73.zip')],
    ['release artifact is extracted and independently tested before upload', validateWorkflow.includes('Extract and test release archive') && validateWorkflow.includes('npm ci --no-audit --no-fund') && validateWorkflow.includes('npm test') && validateWorkflow.includes('docker build --pull -t rimaz-chat-iraqi:release-archive .')],
    ['release archive builder checks exact tracked-file parity, safe paths, symlinks, CRC and expanded size', validateWorkflow.includes("git','ls-files','-z") && validateWorkflow.includes('z.testzip()') && validateWorkflow.includes('actual!=set(paths)') && validateWorkflow.includes('stat.S_IFLNK') && validateWorkflow.includes('Unsafe path:') && validateWorkflow.includes('total>500*1024*1024')],
    ['pull-request validation runs for repository configuration and documentation changes', validateWorkflow.includes("'lib/**'") && validateWorkflow.includes("'scripts/**'") && validateWorkflow.includes("'*.md'") && validateWorkflow.includes("'docs/**/*.md'") && validateWorkflow.includes("'.gitignore'") && validateWorkflow.includes("'.editorconfig'") && validateWorkflow.includes("'.gitattributes'") && validateWorkflow.includes("'.nvmrc'") && validateWorkflow.includes("'deplexo.yaml'") && validateWorkflow.includes('node-version-file: .nvmrc') && validateWorkflow.includes('cancel-in-progress: true') && validateWorkflow.includes("'.github/**'")],
    ['CI smoke-tests the production container HTTP page and Socket.IO handshake', validateWorkflow.includes('Smoke-test production container HTTP and Socket.IO') && validateWorkflow.includes('--read-only --tmpfs /tmp:rw,nosuid,nodev,noexec,size=100m') && validateWorkflow.includes('--volume /tmp/rimaz-smoke-data:/data/rimaz') && validateWorkflow.includes('curl --fail --silent http://127.0.0.1:3000/') && validateWorkflow.includes('transport=polling') && validateWorkflow.includes("grep -q '^0{'")]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) {
  fail('repository hygiene and release-artifact checks', error.message);
}


// Documentation layout: keep root focused and ensure every indexed document resolves.
try {
  const docsRoot = path.join(root, 'docs');
  const indexPath = path.join(docsRoot, 'README.md');
  const index = fs.readFileSync(indexPath, 'utf8');
  const requiredDocs = [
    'REPOSITORY-STRUCTURE.md',
    'project/CHECKPOINT-2026-11-25.md',
    'audits/CODE-AUDIT.md',
    'audits/FINAL-DEEP-AUDIT.md',
    'audits/AUDIT-FOLLOWUP-2026-11-24.md',
    'audits/RUNTIME-RESOURCE-AUDIT-2026-11-24.md',
    'audits/TRANSACTION-SAFETY-AUDIT-2026-11-24.md',
    'operations/DEPLOYMENT-46.93.72.md'
  ];
  const staleRootDocs = [
    'CHECKPOINT-2026-11-24.md','HANDOFF-2026-11-24.md','CODE-AUDIT.md',
    'FINAL-DEEP-AUDIT.md','AUDIT-FOLLOWUP-2026-11-24.md',
    'RUNTIME-RESOURCE-AUDIT-2026-11-24.md','TRANSACTION-SAFETY-AUDIT-2026-11-24.md',
    'DEPLOYMENT-46.93.72.md','REPAIR-NOTES-46.93.72.md'
  ];
  const markdownFiles = [
    'README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'docs/README.md',
    ...requiredDocs.map(file => path.join('docs', file))
  ];
  const brokenMarkdownLinks = [];
  for (const file of markdownFiles) {
    const markdown = fs.readFileSync(path.join(root, file), 'utf8');
    for (const match of markdown.matchAll(/\]\(([^)]+)\)/g)) {
      const link = match[1].trim();
      if (/^(https?:|mailto:|#)/i.test(link)) continue;
      const target = link.split('#')[0].split('?')[0];
      if (target && !fs.existsSync(path.resolve(root, path.dirname(file), target))) {
        brokenMarkdownLinks.push({file, link});
      }
    }
  }
  const missingDocs = requiredDocs.filter(file => !fs.existsSync(path.join(docsRoot, file)));
  const scatteredDocs = staleRootDocs.filter(file => fs.existsSync(path.join(root, file)));
  const allowedRootDocs = new Set(['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md']);
  const scatteredRootMarkdown = fs.readdirSync(root)
    .filter(file => file.toLowerCase().endsWith('.md') && !allowedRootDocs.has(file));
  const checks = [
    ['all project, audit, and operations documents are in their categorized docs folders', missingDocs.length === 0],
    ['all repository Markdown files contain only valid relative links', brokenMarkdownLinks.length === 0],
    ['categorized reports are not scattered in the repository root', scatteredDocs.length === 0],
    ['repository root keeps only its standard top-level Markdown guides', scatteredRootMarkdown.length === 0]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label, JSON.stringify({missingDocs,brokenMarkdownLinks,scatteredDocs,scatteredRootMarkdown}));
} catch (error) {
  fail('documentation structure regression checks', error.message);
}


// Repository guidance files are part of the supported contributor workflow.
try {
  const required = [
    'CONTRIBUTING.md',
    '.nvmrc',
    '.editorconfig',
    '.gitattributes',
    '.github/pull_request_template.md',
    '.github/dependabot.yml'
  ];
  const missing = required.filter(file => !fs.existsSync(path.join(root, file)));
  if (missing.length === 0) pass('repository contributor guidance and file-format policies are present');
  else fail('repository contributor guidance and file-format policies are present', missing.join(', '));
} catch (error) {
  fail('repository contributor guidance and file-format policies are present', error.message);
}


// Public room messages are not visible or acknowledged until their batched disk commit succeeds.
(async()=>{
  try {
    const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
    const queue=source.match(/let shutdownStarted=false;\nlet messageSaveTimer=null;\nlet pendingMessageWrites=\[\];[\s\S]*?function addMessage\(m\)\{[\s\S]*?\n\}/);
    if(!queue)throw new Error('message persistence queue not found');
    const makeContext=(initialFailures=0)=>{
      let failuresLeft=initialFailures, activeTimer=null, saved=[];
      let context;
      context={
        db:{messages:[{id:'committed'}]},
        withChatPersistenceTransaction:work=>Promise.resolve().then(work),
        console:{error(){}},
        saveAsync:async()=>{
          if(failuresLeft>0){failuresLeft--;throw new Error('simulated disk failure');}
          saved=context.db.messages.map(message=>message.id);
        },
        setTimeout(fn,delay){activeTimer={fn,delay,unref(){}};return activeTimer;},
        clearTimeout(timer){if(activeTimer===timer)activeTimer=null;}
      };
      vm.createContext(context);
      vm.runInContext(queue[0]+'\nglobalThis.enqueue=addMessage;globalThis.flush=flushMessageWritesTransaction;globalThis.state=()=>({pending:pendingMessageWrites.length,attempts:messageSaveAttempts});',context);
      return {context,getTimer:()=>activeTimer,getSaved:()=>saved};
    };
    const ok=makeContext();
    const committed=ok.context.enqueue({id:'new-message'});
    const hiddenBeforeCommit=ok.context.db.messages.length===1&&ok.context.state().pending===1;
    await ok.getTimer().fn();
    await committed;
    const commitBeforeResolve=ok.context.db.messages.map(x=>x.id).join(',')==='committed,new-message'&&ok.getSaved().join(',')==='committed,new-message';

    const retry=makeContext(1);
    const retried=retry.context.enqueue({id:'retry-message'});
    await retry.getTimer().fn();
    const rollbackOnFailure=retry.context.db.messages.length===1&&retry.context.state().pending===1&&retry.getTimer().delay===1000;
    await retry.getTimer().fn();
    await retried;
    const retryCommit=retry.context.db.messages.map(x=>x.id).join(',')==='committed,retry-message'&&retry.getSaved().join(',')==='committed,retry-message';

    if(hiddenBeforeCommit&&commitBeforeResolve&&rollbackOnFailure&&retryCommit)
      pass('chat message queue hides uncommitted messages, commits before resolving, and retries failed writes without memory leakage');
    else fail('chat message queue commit/rollback fixture',JSON.stringify({hiddenBeforeCommit,commitBeforeResolve,rollbackOnFailure,retryCommit}));
  } catch(error) { fail('chat message queue commit/rollback fixture',error.message); }
})();

// Both public transports must await durable persistence before acknowledging or broadcasting a message.
try {
  const publicHandlers=fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
  const httpStart=publicHandlers.indexOf("app.post('/api/message'");
  const httpEnd=publicHandlers.indexOf('return { routes: 1 }',httpStart);
  const socketStart=publicHandlers.indexOf("socket.on('send-message'");
  const socketEnd=publicHandlers.indexOf('return { registered: true }',socketStart);
  const http=httpStart>=0&&httpEnd>httpStart?publicHandlers.slice(httpStart,httpEnd):'';
  const socket=socketStart>=0&&socketEnd>socketStart?publicHandlers.slice(socketStart,socketEnd):'';
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const checks=[
    ['HTTP room messages await the disk commit before broadcast and success response',!!http&&http.indexOf('await addMessage(message)')<http.indexOf("io.to(room).emit('message', message)")&&http.indexOf('await addMessage(message)')<http.indexOf('res.json({ ok: true, message })')],
    ['Socket.IO room messages await the disk commit before broadcast',!!socket&&socket.indexOf('await addMessage(message)')<socket.indexOf("io.to(room).emit('message', message)")],
    ['room message enqueue does not expose pending writes through db.messages',source.includes('pendingMessageWrites.push({message:m,resolve,reject,enqueuedAt:Date.now()})')&&!source.includes('function addMessage(m){\n  db.messages.push(m)')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('chat durable-acknowledgement regression checks',error.message); }

// HTTP and Socket.IO must report identical built-in bot command failures.
try {
  const publicHandlers=fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
  const httpStart=publicHandlers.indexOf("app.post('/api/message'");
  const httpEnd=publicHandlers.indexOf('return { routes: 1 }',httpStart);
  const socketStart=publicHandlers.indexOf("socket.on('send-message'");
  const socketEnd=publicHandlers.indexOf('return { registered: true }',socketStart);
  const http=httpStart>=0&&httpEnd>httpStart?publicHandlers.slice(httpStart,httpEnd):'';
  const socket=socketStart>=0&&socketEnd>socketStart?publicHandlers.slice(socketStart,socketEnd):'';
  const command=fs.readFileSync(path.join(root,'lib/chat/bot-commands.js'),'utf8');
  const checks=[
    ['HTTP and Socket.IO both call the shared built-in bot command handler',http.includes('processBuiltInBotCommand(joinedSocket, user, room, text')&&socket.includes('processBuiltInBotCommand(socket, user, room, text')],
    ['HTTP bot command failures are returned as HTTP errors rather than false success',http.includes('botCommandError')&&http.includes('res.status(botCommandError.status).json')],
    ['the shared bot handler reports missing admin notice text as HTTP 400 and socket error',command.includes('onError(message, 400)')&&command.includes("socket.emit('error-msg', { error: message })")],
    ['the shared bot handler reports missing admin permission as HTTP 403 and socket error',command.includes('onError(message, 403)')&&command.includes("socket.emit('error-msg', { error: message })")],
    ['admin notice commands remain protected by canNotice authorization',command.includes('if (!canNotice(user))')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('HTTP and Socket.IO bot-command parity regression checks',error.message); }

// Logout must not cancel reconnect-grace cleanup until the durable session deletion succeeds.
try {
  const route = logoutRouteSource;
  const saveIndex = route.indexOf('await saveAsync()');
  const failureIndex = route.indexOf('تعذر حفظ تسجيل الخروج، حاول مرة أخرى');
  const cancelIndex = route.indexOf('cancelSessionDisconnectCleanup(sid);');
  const clearIndex = route.indexOf('clearSessionTransientState(sid);');
  const disconnectIndex = route.indexOf('socket.disconnect(true)');
  const saveBeforeFailure = saveIndex >= 0 && failureIndex > saveIndex;
  const rollbackRestoresSession = route.includes('sessions.set(sid, user);') && route.includes('db.sessions[sid] = user;');
  const checks = [
    ['logout keeps the reconnect-grace timer active until session deletion is durably saved', saveBeforeFailure && cancelIndex > failureIndex],
    ['failed logout restores the session and returns without clearing transient reconnect state', rollbackRestoresSession && failureIndex > 0 && clearIndex > failureIndex],
    ['successful logout cancels the grace timer before clearing transient state and disconnecting sockets', cancelIndex >= 0 && clearIndex > cancelIndex && disconnectIndex > clearIndex]
  ];
  for (const [label, ok] of checks) ok ? pass(label) : fail(label);
} catch (error) { fail('logout reconnect-grace rollback regression checks', error.message); }

// Disconnected-session persistence remains transactional; timer retries live in the scheduler service.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const scheduler=fs.readFileSync(path.join(root,'lib/chat/disconnect-cleanup-scheduler.js'),'utf8');
  const start=source.indexOf('async function performSessionDisconnectCleanup(sid,user){');
  const end=source.indexOf('const startupSessionDatabase=db;',start);
  const cleanup=start>=0&&end>start?source.slice(start,end):'';
  const checks=[
    ['disconnected-session cleanup restores the session and exact persisted guest/session roots after a failed durable save',cleanup.includes('sessions.set(sid,current);')&&cleanup.includes('if(hadDbSession){db.sessions=db.sessions||{};db.sessions[sid]=previousDbSession;}')&&cleanup.includes('return {error,current};')],
    ['failed disconnected-session cleanup schedules a bounded retry through the lifecycle service',scheduler.includes('if (result?.error)')&&scheduler.includes('scheduleSession(sessionId, result.current || user)')],
    ['transient state is cleared only after durable cleanup succeeds',scheduler.includes('if (result?.committed) onSessionCommitted(sessionId, result)')&&source.includes('onSessionCommitted:(sid)=>{clearSessionTransientState(sid);emitState();}')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('disconnected-session cleanup retry regression checks',error.message); }

// Rejected blocked terms must not consume the public-chat anti-spam quota in either transport.
try {
  const publicHandlers=fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
  const httpStart=publicHandlers.indexOf("app.post('/api/message'");
  const httpEnd=publicHandlers.indexOf('return { routes: 1 }',httpStart);
  const socketStart=publicHandlers.indexOf("socket.on('send-message'");
  const socketEnd=publicHandlers.indexOf('return { registered: true }',socketStart);
  const http=publicHandlers.slice(httpStart,httpEnd);
  const socket=publicHandlers.slice(socketStart,socketEnd);
  const checks=[
    ['HTTP rejects blocked public-chat terms before consuming the anti-spam quota',http.indexOf('blockedChatTerm(text)')>=0&&http.indexOf('blockedChatTerm(text)')<http.indexOf('roomMessageRateLimitError(sessionId, text)')],
    ['Socket.IO rejects blocked public-chat terms before consuming the anti-spam quota',socket.indexOf('blockedChatTerm(text)')>=0&&socket.indexOf('blockedChatTerm(text)')<socket.indexOf('roomMessageRateLimitError(sid, text)')],
    ['both transports retain anti-spam protection before processing built-in bot commands',http.indexOf('roomMessageRateLimitError(sessionId, text)')<http.indexOf('processBuiltInBotCommand(joinedSocket')&&socket.indexOf('roomMessageRateLimitError(sid, text)')<socket.indexOf('processBuiltInBotCommand(socket')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('blocked-term anti-spam quota ordering regression checks',error.message); }

// HTTP fallback and Socket.IO public messages must expose the same role/VIP metadata.
try {
  const publicHandlers=fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
  const messageFactory=publicHandlers.slice(publicHandlers.indexOf('function createPublicMessage'),publicHandlers.indexOf('function registerPublicMessageRoutes'));
  const checks=[
    ['HTTP and Socket.IO public messages both include effective role metadata',messageFactory.includes('role: dependencies.roleOf(user)')],
    ['HTTP and Socket.IO public messages both include effective VIP state',messageFactory.includes('vip: dependencies.vipActive(user.name)')],
    ['both transports retain the same likes and profile metadata',messageFactory.includes('likes: dependencies.userLikes(user)')&&messageFactory.includes('profile: dependencies.profile(user.name)')],
    ['HTTP and Socket.IO both identify ordinary public chat messages as text',messageFactory.includes("type: 'text'")]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('HTTP and Socket.IO public message payload parity checks',error.message); }

// Failed rank assignment must restore exact object/root existence, not leave migration-shaped defaults behind.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf("app.post('/api/admin/rank'");
  const end=source.indexOf("app.get('/api/admin/member-ip/",start);
  const route=start>=0&&end>start?source.slice(start,end):'';
  const checks=[
    ['rank assignment snapshots whether the target profile existed before mutation',route.includes('hadProfile=Object.prototype.hasOwnProperty.call(db.profiles||{},n)')],
    ['rank assignment removes a profile created only by a failed transaction',route.includes('if(hadProfile)db.profiles[n]=previousProfile;else delete db.profiles[n];')],
    ['rank assignment restores the original rank-audit root or removes the newly created root',route.includes("if(hadRankAudit)db.rankAudit=previousRankAudit;else delete db.rankAudit;")],
    ['rank assignment restores notification root existence and the target inbox exactly',route.includes('hadNotificationsRoot=Object.prototype.hasOwnProperty.call(db,\'notifications\')')&&route.includes('if(hadNotificationsRoot){if(hadMemberNotifications)db.notifications[n]=previousNotifications;else delete db.notifications[n];}else delete db.notifications;')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('rank assignment exact rollback regression checks',error.message); }


// Private-message rate limiting applies only after recipient and content eligibility checks.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const {createChatMessagePolicy}=require('./lib/chat/message-policy');
  const policy=createChatMessagePolicy({getChatFilter:()=>({}),getAntiSpamConfig:()=>({enabled:false})});
  const repeated=[policy.allowPrivateMessage('sid','same',1000),policy.allowPrivateMessage('sid','same',1001),policy.allowPrivateMessage('sid','same',1002),policy.allowPrivateMessage('sid','same',1003)];
  const distinct=[policy.allowPrivateMessage('sid','one',1004),policy.allowPrivateMessage('sid','two',1005),policy.allowPrivateMessage('sid','three',1006),policy.allowPrivateMessage('sid','four',1007)];
  const reset=policy.allowPrivateMessage('sid','after-window',6001);
  const empty=policy.allowPrivateMessage('sid','   ',6002);
  const route=fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8');
  const rate=route.indexOf('allowPrivateMessage(sid, text)');
  const checks=[
    ['private-message limiter allows three identical messages and rejects the fourth',repeated.join(',')==='true,true,true,false'],
    ['private-message limiter enforces seven messages per five-second window across distinct content',distinct.slice(0,3).every(Boolean)&&distinct[3]===false],
    ['private-message limiter resets after its five-second window and rejects empty messages',reset===true&&empty===false],
    ['private-message limiter runs after blocked-term, recipient, privacy, ignore, and online checks',rate>route.indexOf('blockedChatTerm(text)')&&rate>route.indexOf('getUser(to)')&&rate>route.indexOf('targetProfile.privateOpen === false')&&rate>route.indexOf('if (ignored)')&&rate>route.indexOf('hasConnectedSessionForUser(to)')],
    ['private-message limiter runs before the accepted message is appended and delivered',rate>=0&&rate<route.indexOf('db.privateMessages = [...')&&rate<route.indexOf("emitToUser(to, 'private-message', message)")]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('private-message rate-limit ordering regression checks',error.message); }

// Private-media playback tickets must remain bounded, reusable, expiring, and account-bound.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const privateMediaRoutes=fs.readFileSync(path.join(root,'lib/chat/private-media-routes.js'),'utf8');
  const {createPrivateMediaTicketStore}=require('./lib/chat/private-media-tickets');
  let randomCounter=0;
  const makeStore=()=>createPrivateMediaTicketStore({randomBytes:()=>Buffer.alloc(32,++randomCounter)});
  const store=makeStore(),first=store.issue('clip-a.mp4','alice',1000),reused=store.issue('clip-a.mp4','alice',2000),separate=store.issue('clip-b.mp4','alice',2100);
  const reuseOk=first.token===reused.token&&reused.reused===true&&separate.token!==first.token&&reused.ticket.expiresAt===2000+15*60*1000;
  const accountStore=makeStore();let accountResults;
  for(let i=0;i<32;i++)accountResults=accountStore.issue('file-'+i+'.mp4','alice',3000);
  const accountLimited=accountStore.issue('file-over.mp4','alice',3000),otherAccount=accountStore.issue('other.mp4','bob',3000);
  const accountOk=accountStore.tickets.size===33&&accountLimited.error==='account-limit'&&!otherAccount.error;
  const expiryStore=makeStore();expiryStore.tickets.set('expired',{filename:'old.mp4',account:'alice',expiresAt:999});
  const afterExpiry=expiryStore.issue('new.mp4','alice',1000),expiryOk=!expiryStore.get('expired')&&!afterExpiry.error&&expiryStore.tickets.size===1;
  const globalStore=createPrivateMediaTicketStore({randomBytes:()=>Buffer.alloc(32,8)});
  for(let i=0;i<4096;i++)globalStore.tickets.set('existing-'+i,{filename:'f-'+i,account:'user-'+i,expiresAt:999999});
  const globalLimited=globalStore.issue('overflow.mp4','new-user',1000);
  const route=privateMediaRoutes;
  const ticketDeclaration=route.indexOf('const ticket = privateMediaTicketStore.get(token)'),ticketUse=route.indexOf('ticket.expiresAt');
  const routeOk=source.includes('registerPrivateMediaRoutes(app,')&&ticketDeclaration>=0&&ticketUse>ticketDeclaration&&route.includes('ticket.filename !== filename')&&route.includes('keyName(message.from) === account || keyName(message.to) === account');
  const checks=[
    ['private-media playback tickets reuse same account/file tokens and refresh the 15-minute expiry',reuseOk],
    ['private-media playback tickets enforce 32 active tickets per account without blocking another account',accountOk],
    ['expired private-media tickets are pruned before issuing a replacement',expiryOk],
    ['private-media playback ticket cache rejects entries beyond the 4096 global cap',globalLimited.error==='global-limit'&&globalStore.tickets.size===4096],
    ['private-media stream route validates ticket and rechecks account ownership',routeOk]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('private-media playback ticket regression checks',error.message); }

 
try { const healthServerText=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource),healthHtmlText=fs.readFileSync(mainPath,'utf8');const health=healthServerText.slice(healthServerText.indexOf("app.get('/api/admin/health'"),healthServerText.indexOf("app.get('/api/admin/backup/database'")); if(health.includes('ipAttribution:{trustedProxyConfigured:!!process.env.TRUSTED_PROXY_CIDRS')&&healthHtmlText.includes('توثيق بروكسي IP')&&healthHtmlText.includes('نطاقات البروكسي الموثوقة غير مهيأة'))pass('admin health panel exposes trusted-proxy readiness without disclosing configured CIDRs');else fail('trusted-proxy readiness health indicator'); } catch(error){fail('trusted-proxy readiness health indicator',error.message);}

// Startup cleanup removes only old Rimaz backup temporaries and preserves unrelated/fresh paths.
try {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-backup-temp-cleanup-'));
  const staleAt=new Date(Date.now()-8*24*60*60*1000);
  const staleMedia=path.join(temp,'.rimaz-backup-media-stale');
  const freshMedia=path.join(temp,'.rimaz-backup-media-fresh');
  fs.mkdirSync(staleMedia);fs.writeFileSync(path.join(staleMedia,'upload.bin'),'stale');
  fs.mkdirSync(freshMedia);
  fs.utimesSync(staleMedia,staleAt,staleAt);
  const staleDb=path.join(temp,'data.json.123.full-backup.0123456789abcdef.tmp');
  const freshDb=path.join(temp,'data.json.123.database-backup.abcdef0123456789.tmp');
  const unrelated=path.join(temp,'data.json.123.other.0123456789abcdef.tmp');
  fs.writeFileSync(staleDb,'stale');fs.writeFileSync(freshDb,'fresh');fs.writeFileSync(unrelated,'keep');
  fs.utimesSync(staleDb,staleAt,staleAt);
  const linked=path.join(temp,'.rimaz-backup-media-link');
  fs.symlinkSync(staleMedia,linked);
  const cleaned=cleanupStaleBackupTemps(temp,path.join(temp,'data.json'));
  assert.equal(cleaned.removedDirectories,1);
  assert.equal(cleaned.removedFiles,1);
  assert.equal(fs.existsSync(staleMedia),false);
  assert.equal(fs.existsSync(staleDb),false);
  assert.equal(fs.existsSync(freshMedia),true);
  assert.equal(fs.existsSync(freshDb),true);
  assert.equal(fs.existsSync(unrelated),true);
  assert.equal(fs.lstatSync(linked).isSymbolicLink(),true);
  fs.rmSync(temp,{recursive:true,force:true});
  pass('startup cleanup removes only stale backup temp directories/files and preserves fresh or unrelated data');
} catch(error) { fail('stale backup temp cleanup regression checks',error.message); }

// Container health metrics must parse cgroup v2 counters without failing when the host does not expose them.
try {
  const fixture = {
    '/fake/memory.current':'67108864',
    '/fake/memory.peak':'94371840',
    '/fake/memory.max':'134217728',
    '/fake/memory.events':'low 0\nhigh 2\nmax 3\noom 1\noom_kill 1',
    '/fake/cpu.stat':'usage_usec 123456\nuser_usec 100000\nsystem_usec 23456\nnr_periods 20\nnr_throttled 4\nthrottled_usec 8000'
  };
  const metrics=readCgroupMetrics('/fake',file=>{if(!(file in fixture)){const error=new Error('missing');error.code='ENOENT';throw error;}return fixture[file];});
  assert.equal(metrics.available,true);
  assert.equal(metrics.memory.currentBytes,67108864);
  assert.equal(metrics.memory.limitBytes,134217728);
  assert.equal(metrics.memory.peakBytes,94371840);
  assert.equal(metrics.memory.oomKillEvents,1);
  assert.equal(metrics.cpu.throttledPeriods,4);
  const cpuOnly=readCgroupMetrics('/cpu-only',file=>{
    if(file==='/cpu-only/cpu.stat')return 'usage_usec 9000\nnr_periods 12\nnr_throttled 3';
    const error=new Error('missing');error.code='ENOENT';throw error;
  });
  assert.equal(cpuOnly.available,true);
  assert.equal(cpuOnly.memory.currentBytes,null);
  assert.equal(cpuOnly.cpu.usageMicros,9000);
  assert.equal(cpuOnly.cpu.throttledPeriods,3);
  const healthHtml=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.ok(healthHtml.includes("${cm.currentBytes!==null&&cm.currentBytes!==undefined?mb(cm.currentBytes):'غير متاح'}"));
  assert.ok(!healthHtml.includes("${cg.available?mb(cm.currentBytes):'غير متاح'}"));
  const unavailable=readCgroupMetrics('/missing',file=>{const error=new Error('missing');error.code='ENOENT';throw error;});
  assert.equal(unavailable.available,false);
  pass('cgroup health metrics report memory limits, peaks, OOM kills and CPU throttling, including CPU-only and unavailable environments');
} catch(error) { fail('cgroup health metrics regression checks',error.message); }

// Client IP attribution must ignore all forwarding headers unless the immediate peer is trusted.
try {
  const untrusted = createTrustedProxyTrust('');
  const trusted = createTrustedProxyTrust('127.0.0.1/32,::1/128');
  const spoofed = resolveClientIp({'cf-connecting-ip':'203.0.113.9','x-real-ip':'203.0.113.10','x-forwarded-for':'203.0.113.11'},'198.51.100.7',untrusted,'cf-connecting-ip');
  const noHeaderConfigured = resolveClientIp({'cf-connecting-ip':'203.0.113.9'},'127.0.0.1',trusted);
  const trustedCf = resolveClientIp({'cf-connecting-ip':'203.0.113.9','x-real-ip':'203.0.113.10'},'127.0.0.1',trusted,'cf-connecting-ip');
  const trustedReal = resolveClientIp({'cf-connecting-ip':'203.0.113.9','x-real-ip':'203.0.113.10'},'::1',trusted,'x-real-ip');
  const wrongHeaderOnly = resolveClientIp({'cf-connecting-ip':'203.0.113.9'},'127.0.0.1',trusted,'x-real-ip');
  const invalidTrusted = resolveClientIp({'cf-connecting-ip':'not-an-ip'},'127.0.0.1',trusted,'cf-connecting-ip');
  const multiValueTrusted = resolveClientIp({'cf-connecting-ip':'203.0.113.9, 203.0.113.10'},'127.0.0.1',trusted,'cf-connecting-ip');
  const forwardedChain = resolveClientIp({'x-forwarded-for':'203.0.113.9, 127.0.0.1'},'127.0.0.1',trusted,'x-forwarded-for');
  assert.equal(normalizeTrustedProxyHeader(' CF-Connecting-IP '),'cf-connecting-ip');
  assert.equal(normalizeTrustedProxyHeader('x-arbitrary-ip'),'');
  assert.equal(spoofed,'198.51.100.7');
  assert.equal(noHeaderConfigured,'127.0.0.1');
  assert.equal(trustedCf,'203.0.113.9');
  assert.equal(trustedReal,'203.0.113.10');
  assert.equal(wrongHeaderOnly,'127.0.0.1');
  assert.equal(invalidTrusted,'127.0.0.1');
  assert.equal(multiValueTrusted,'127.0.0.1');
  assert.equal(forwardedChain,'203.0.113.9');
  assert.equal(resolveClientIp({'cf-connecting-ip':'203.0.113.9'},'::ffff:198.51.100.7',untrusted,'cf-connecting-ip'),'198.51.100.7');
  pass('client IP resolution requires an explicit trusted proxy CIDR and one selected sanitized header, rejects ambiguous values, and safely resolves X-Forwarded-For chains');
} catch(error) { fail('trusted proxy client IP regression checks',error.message); }

// Full backup media must be captured with the database state and include only referenced public uploads.
try {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-backup-media-snapshot-'));
  const uploads=path.join(temp,'uploads');fs.mkdirSync(uploads);
  const publicFile=path.join(uploads,'public.png'),orphanFile=path.join(uploads,'orphan.png');
  fs.writeFileSync(publicFile,'public bytes');fs.writeFileSync(orphanFile,'orphan bytes');
  const snapshot=createBackupMediaSnapshot({database:{messages:[{media:{url:'/uploads/public.png'}}],privateMessages:[{media:{url:'/api/private/media/private.mp4'}}]},uploadDirectory:uploads,dataDirectory:temp});
  try {
    const entry=snapshot.entries.find(item=>item.name==='uploads/public.png');
    const orphanIncluded=snapshot.entries.some(item=>item.name==='uploads/orphan.png');
    const sameInode=!!entry&&fs.statSync(entry.disk).ino===fs.statSync(publicFile).ino;
    fs.unlinkSync(publicFile);
    const survivesOriginalRemoval=!!entry&&fs.existsSync(entry.disk)&&fs.readFileSync(entry.disk,'utf8')==='public bytes';
    if(entry&&!orphanIncluded&&sameInode&&survivesOriginalRemoval)pass('backup hard-links referenced public uploads and preserves them across later deletion');
    else fail('backup referenced public-media snapshot consistency');
  } finally { snapshot.cleanup(); }
  if(fs.readdirSync(temp).every(name=>name==='uploads'))pass('backup media snapshot cleanup removes its temporary directory');
  else fail('backup media snapshot cleanup');
  fs.rmSync(temp,{recursive:true,force:true});
} catch(error) { fail('backup media snapshot regression checks',error.message); }


// Media integrity diagnostics identify missing references without exposing account-map keys or file contents.
try {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-media-integrity-'));
  const uploads = path.join(temp, 'uploads');
  fs.mkdirSync(uploads);
  fs.writeFileSync(path.join(uploads, 'present.jpg'), 'private file bytes must not be returned');
  fs.symlinkSync(path.join(uploads, 'present.jpg'), path.join(uploads, 'linked.jpg'));
  const database = {
    messages: [{ media: { url: '/uploads/missing.jpg' } }],
    users: { 'sensitive-member-name': { profile: { avatar: '/uploads/linked.jpg' } } },
    wall: [{ media: { url: '/uploads/present.jpg' } }]
  };
  try {
    const refs = collectReferencedUploadReferences(database);
    const missingRef = refs.find(item => item.filename === 'missing.jpg');
    assert.equal(missingRef.referenceCount, 1);
    assert.deepEqual(missingRef.locations, ['root.messages[*].media.url']);
    const report = auditReferencedUploads({ database, uploadDirectory: uploads });
    assert.equal(report.referencedFileCount, 3);
    assert.equal(report.healthyFileCount, 1);
    assert.equal(report.missingCount, 1);
    assert.equal(report.invalidCount, 1);
    assert.equal(report.unreadableCount, 0);
    assert.equal(report.missing[0].filename, 'missing.jpg');
    assert.ok(!JSON.stringify(report).includes('sensitive-member-name'));
    assert.ok(!JSON.stringify(report).includes('private file bytes'));
    pass('media integrity audit distinguishes healthy, missing and non-regular uploads and reports privacy-safe structural locations');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
} catch (error) { fail('media integrity audit regression', error.message); }

// Every committed built-in smiley must have a file signature matching its extension.
try {
  const directory=path.join(root,'public','smileys');
  const files=fs.readdirSync(directory).filter(name=>/^smiley-\d+\.(?:gif|png|jpe?g|webp)$/i.test(name));
  assert.ok(files.length>0,'built-in smiley asset directory is empty');
  const mismatches=[];
  for(const name of files){
    const bytes=fs.readFileSync(path.join(directory,name));
    const actual=imageSignature(bytes);
    const extension=path.extname(name).toLowerCase();
    const expected=extension==='.jpeg'?'jpg':extension.slice(1);
    if(!actual||actual!==expected)mismatches.push({name,expected,actual});
  }
  assert.deepEqual(mismatches,[]);
  pass(`all ${files.length} committed built-in smiley assets have valid matching image signatures`);
} catch(error) { fail('built-in smiley asset signature audit',error.message); }

// Smiley catalogue diagnostics validate stored image references without changing them.
try {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-smiley-integrity-'));
  const builtin=path.join(temp,'smileys'),uploads=path.join(temp,'uploads');
  fs.mkdirSync(builtin);fs.mkdirSync(uploads);
  const gif=Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;','binary');
  const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  fs.writeFileSync(path.join(builtin,'smiley-001.gif'),gif);
  fs.writeFileSync(path.join(builtin,'smiley-002.png'),gif);
  fs.writeFileSync(path.join(uploads,'custom.gif'),gif);
  try {
    assert.equal(imageSignature(gif),'gif');
    const smileys=[
      {id:'builtin',name:'Built in',icon:'/smileys/smiley-001.gif'},
      {id:'legacy',name:'Legacy',icon:'/classic-smileys/smiley-old.gif'},
      {id:'upload',name:'Upload',icon:'/uploads/custom.gif'},
      {id:'missing',name:'Missing',icon:'/uploads/lost.gif'},
      {id:'bad',name:'Bad signature',icon:'/smileys/smiley-002.png'},
      {id:'external',name:'Remote',icon:'https://cdn.example.test/smiley.gif'},
      {id:'emoji',name:'Emoji',icon:'😂'}
    ];
    const report=inspectSmileyCatalog({
      smileys,builtinDirectory:builtin,uploadDirectory:uploads,
      builtinFiles:new Set(['smiley-001.gif','smiley-002.png']),
      aliases:{'smiley-old.gif':'smiley-001.gif'},maxResults:10
    });
    assert.equal(report.counts.total,7);
    assert.equal(report.counts.healthyBuiltin,2);
    assert.equal(report.counts.healthyUpload,1);
    assert.equal(report.counts.externalUrl,1);
    assert.equal(report.counts.textEmoji,1);
    assert.equal(report.counts.missing,1);
    assert.equal(report.counts.invalid,1);
    assert.equal(report.imageReferences.length,5);
    assert.ok(report.imageReferences.some(item=>item.id==='bad'&&item.reference==='/smileys/smiley-002.png'));
    assert.ok(report.imageReferences.some(item=>item.id==='missing'&&item.reference==='/uploads/lost.gif'));
    assert.equal(report.imageReferencesTruncated,false);
    assert.deepEqual(report.issues.map(item=>item.id).sort(),['bad','missing']);
    assert.equal(report.issues.find(item=>item.id==='missing').reference,'/uploads/lost.gif');
    assert.equal(report.issues.find(item=>item.id==='bad').reference,'/smileys/smiley-002.png');
    assert.ok(!JSON.stringify(report).includes('private file bytes'));
    const src=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
    const html=fs.readFileSync(path.join(root,'public','index.html'),'utf8');
    assert.ok(src.includes("app.get('/api/admin/smiley-integrity',requireAdmin,"));
    assert.ok(src.includes("hasPermission(req.user,'smileys_manage')"));
    assert.ok(html.includes('function runSmileyIntegrityCheck()'));
    assert.ok(html.includes("img.onload=()=>finish({status:img.naturalWidth>0&&img.naturalHeight>0?'loaded':'zero-dimensions'"));
    assert.ok(!html.includes('img.decode()'));
    assert.ok(html.includes("fetch(url,{method:'HEAD',credentials:'same-origin',cache:'no-store'"));
    assert.ok(html.includes("retryUrl.searchParams.set('_rimaz_audit'"));
    assert.ok(html.includes("status:'cache-bypass-loaded'"));
    assert.ok(html.includes("status='non-image-response'"));
    assert.ok(html.includes("status='browser-image-rejected'"));
    assert.ok(html.includes('const grouped=failed.reduce'));
    assert.ok(html.includes('<details><summary>'));
    assert.ok(html.includes('items.slice(0,12)'));
    assert.ok(html.includes('report.imageReferences'));
    assert.ok(html.includes('function isSmileyImageIcon(value)'));
    assert.ok(html.includes('isSmileyImageIcon(icon)'));
    assert.ok(html.includes('async function ensureChatToolsLoaded(force=false)'));
    assert.ok(html.includes("socket.on('history',async d=>"));
    assert.ok(html.includes("socket.on('message',async m=>"));
    assert.ok(html.includes('async function emojiPicker(target)'));
    assert.ok(html.includes('if(!Array.isArray(window.chatShortcutCache)||!Array.isArray(window.chatSmileyCache))await ensureChatToolsLoaded();'));
    assert.equal(fs.readFileSync(path.join(root,'index.html'),'utf8'),html);
    pass('smiley audit distinguishes healthy built-ins/uploads, legacy aliases, missing files, bad signatures, external URLs and text emoji');
    pass('chat picker, message rendering and composer share one image-reference classifier; root/public pages remain identical');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
} catch(error) { fail('smiley catalogue integrity regression',error.message); }

// Smiley seed reconciliation restores missing built-ins but never replaces member entries.
try {
  const defaults=[{id:'builtin-1',icon:'/smileys/a.gif'},{id:'emoji-1',icon:'😂'}];
  const custom={id:'member-1',icon:'/uploads/member.gif',name:'عضو'};
  const partial={id:'builtin-1',icon:'/smileys/a.gif',name:'اسم معدل'};
  const repaired=reconcileSmileyCatalog([custom,partial],[...defaults,{id:'builtin-2',icon:'/smileys/b.gif'}]);
  assert.equal(repaired.restoredCount,2);
  assert.deepEqual(repaired.smileys.map(x=>x.id),['emoji-1','builtin-2','member-1','builtin-1']);
  assert.equal(repaired.smileys.find(x=>x.id==='member-1'),custom);
  assert.equal(repaired.smileys.find(x=>x.id==='builtin-1'),partial);
  const empty=reconcileSmileyCatalog([],[...defaults]);
  assert.deepEqual(empty.smileys,defaults);
  assert.equal(empty.restoredCount,2);
  const source=fs.readFileSync(path.join(root,'server.js'),'utf8')+'\n'+chatToolsRoutesSource;
  assert.ok(source.includes('reconcileSmileyCatalog(db.customSmileys,[...artwork,...mobile])'));
  assert.ok(source.includes("db.smileysSeedVersion=10"));
  assert.ok(source.includes('confirmEmptySmileyCatalog!==true'));
  pass('smiley catalogue v10 restores an empty/partial default set and preserves existing member entries');
  pass('chat-tools API rejects accidental empty-catalogue replacement unless explicitly confirmed');
} catch(error) { fail('non-destructive smiley catalogue recovery',error.message); }

// Upload cleanup must never unlink a public file that remains referenced by committed database state.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const start=source.indexOf('function removeUploadedFile(file){');
  const end=source.indexOf('\nfunction restoreDatabaseFileFromRecovery',start);
  if(start<0||end<0)throw new Error('upload cleanup helper not found');
  const deleted=[];
  const warnings=[];
  const containsStoredUrl=(value,url,seen=new Set())=>{
    if(value===url)return true;
    if(!value||typeof value!=='object'||seen.has(value))return false;
    seen.add(value);
    return Object.values(value).some(child=>containsStoredUrl(child,url,seen));
  };
  const context={
    fs:{unlinkSync(file){deleted.push(file);}},
    path,
    UP_DIR:path.resolve('/tmp/rimaz-upload-guard/uploads'),
    db:{profiles:{alice:{avatar:'/uploads/keep.jpg'}}},
    containsStoredUrl,
    console:{warn(...args){warnings.push(args);}}
  };
  vm.runInNewContext(source.slice(start,end)+'\nthis.removeUploadedFile=removeUploadedFile;',context);
  context.removeUploadedFile({path:path.join(context.UP_DIR,'keep.jpg')});
  context.removeUploadedFile({path:path.join(context.UP_DIR,'orphan.jpg')});
  context.removeUploadedFile({path:'/tmp/rimaz-restore-preview.tmp'});
  assert.deepEqual(deleted,[path.join(context.UP_DIR,'orphan.jpg')]);
  assert.equal(warnings.length,2);
  pass('upload cleanup preserves referenced and out-of-directory files while removing only orphan files inside UP_DIR');
} catch(error) { fail('referenced public upload cleanup guard',error.message); }

// Backup snapshot collection must ignore chat text and fail closed for broken media references.
try {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-backup-media-integrity-'));
  const uploads=path.join(temp,'uploads');fs.mkdirSync(uploads);
  fs.writeFileSync(path.join(uploads,'present.png'),'ok');
  fs.writeFileSync(path.join(uploads,'gift.png'),'gift');
  fs.writeFileSync(path.join(uploads,'smiley.png'),'custom smiley');
  const sharedGift={giftImage:'/uploads/gift.png'};
  fs.writeFileSync(path.join(uploads,'rank-art.png'),'rank art');
  const rankDefinition={artUrl:'/uploads/rank-art.png'};
  for(const name of ['banner.png','banner-url.png','cover.png','background.png','decoration.png'])fs.writeFileSync(path.join(uploads,name),name);
  const refs=createBackupMediaSnapshot({database:{
    messages:[{text:'/uploads/not-a-file.png',media:{url:'/uploads/present.png'}}],
    profiles:{alice:{avatar:'/uploads/present.png',banner:'/uploads/banner.png',cover:'/uploads/cover.png',background:'/uploads/background.png',customDecorationImage:'/uploads/decoration.png',gifts:[sharedGift]}},
    rankDefinitions:[rankDefinition,{bannerUrl:'/uploads/banner-url.png'}],
    giftCatalog:[{image:'/uploads/gift.png'}],
    customSmileys:[{id:'custom-smiley',icon:'/uploads/smiley.png'}]
  },uploadDirectory:uploads,dataDirectory:temp});
  try { assert.deepEqual(refs.entries.map(entry=>entry.name),['uploads/background.png','uploads/banner-url.png','uploads/banner.png','uploads/cover.png','uploads/decoration.png','uploads/gift.png','uploads/present.png','uploads/rank-art.png','uploads/smiley.png']); } finally { refs.cleanup(); }
  assert.throws(()=>createBackupMediaSnapshot({database:{profiles:{alice:{avatar:'/uploads/missing.png'}}},uploadDirectory:uploads,dataDirectory:temp}),/Referenced public upload is missing/);
  assert.throws(
    ()=>createBackupMediaSnapshot({database:{profiles:{alice:{avatar:'/uploads/missing-a.png'},bob:{avatar:'/uploads/missing-b.png'}}},uploadDirectory:uploads,dataDirectory:temp}),
    error=>/missing-a\.png/.test(error.message)&&/missing-b\.png/.test(error.message)
  );
  fs.symlinkSync(path.join(uploads,'present.png'),path.join(uploads,'link.png'));
  assert.throws(()=>createBackupMediaSnapshot({database:{profiles:{alice:{avatar:'/uploads/link.png'}}},uploadDirectory:uploads,dataDirectory:temp}),/not a regular file/);
  assert.equal(fs.readdirSync(temp).filter(name=>name.startsWith('.rimaz-backup-media-')).length,0);
  pass('backup ignores ordinary chat text, rejects missing or symlinked referenced media, and cleans failed snapshots');
  fs.rmSync(temp,{recursive:true,force:true});
} catch(error) { fail('backup media integrity regression checks',error.message); }

// Database backups must serialize to a restrictive temporary file and stream from disk,
// never build a database-sized JSON string or Buffer in the live request path.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const helperStart=source.indexOf('function createDatabaseBackupTempFile(snapshot,purpose){');
  const helperEnd=source.indexOf('async function* fullBackupTarEntries(){',helperStart);
  if(helperStart<0||helperEnd<0)throw new Error('database backup temporary-file helper not found');
  const helper=source.slice(helperStart,helperEnd);
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-backup-stream-'));
  try{
    const context={fs,path,crypto,writeJsonSync,DB_FILE:path.join(tempDir,'rimaz.json'),process:{pid:process.pid}};
    vm.createContext(context);
    vm.runInContext(helper+';globalThis.createBackup=createDatabaseBackupTempFile;',context);
    const snapshot={format:'rimaz-database-backup',database:{members:[{name:'أحمد',message:'💚🌹'.repeat(5000)}],sessions:{},privateMessages:[]}};
    const file=context.createBackup(snapshot,'test');
    const actual=fs.readFileSync(file,'utf8');
    const expected=JSON.stringify(snapshot,null,2);
    const mode=fs.statSync(file).mode&0o777;
    const valid=actual===expected&&mode===0o600;
    fs.unlinkSync(file);
    const cycle={};cycle.self=cycle;
    let rejected=false;
    try{context.createBackup(cycle,'cycle');}catch(error){rejected=/circular/i.test(String(error.message));}
    const clean=fs.readdirSync(tempDir).length===0;
    if(valid)pass('database backup temp writer preserves pretty JSON byte-for-byte and creates mode-0600 disk files');else fail('database backup temp writer serialization or file permissions');
    if(rejected&&clean)pass('database backup temp writer rejects circular data and removes partial files');else fail('database backup temp writer failure cleanup');
  }finally{fs.rmSync(tempDir,{recursive:true,force:true});}
  const fullStart=source.indexOf('async function* fullBackupTarEntries(){');
  const fullEnd=source.indexOf('async function prepareFullBackupEntries(){',fullStart);
  const full=fullStart>=0&&fullEnd>fullStart?source.slice(fullStart,fullEnd):'';
  const fullOk=full.includes("createDatabaseBackupTempFile(snapshot,'full-backup')")&&full.includes("yield {name:'database/rimaz-database.json',disk:databaseBackupFile")&&full.includes('finally{')&&full.includes('fs.unlinkSync(databaseBackupFile)')&&!full.includes('JSON.stringify(snapshot')&&!full.includes('Buffer.from(');
  const databaseStart=source.indexOf("app.get('/api/admin/backup/database'");
  const databaseEnd=source.indexOf("app.get('/api/admin/backup/full'",databaseStart);
  const databaseRoute=databaseStart>=0&&databaseEnd>databaseStart?source.slice(databaseStart,databaseEnd):'';
  const databaseOk=databaseRoute.includes("createDatabaseBackupTempFile(snapshot,'database-backup')")&&databaseRoute.includes('fs.createReadStream(backupFile)')&&databaseRoute.includes("stream.once('close',cleanup)")&&databaseRoute.includes("res.once('close'")&&!databaseRoute.includes('JSON.stringify(snapshot')&&!databaseRoute.includes('res.send(body)');
  if(fullOk)pass('full tar backup streams the database temp file and removes it in generator finally');else fail('full tar backup must not materialize a full JSON string or Buffer');
  if(databaseOk)pass('database-only backup streams the restrictive temp file and cleans it after completion or disconnect');else fail('database-only backup must stream and clean its temporary file');
} catch(error) { fail('bounded-memory database backup regression checks',error.message); }


// The full-backup TAR entry generator must release its database snapshot file
// on normal exhaustion, explicit iterator cancellation, and downstream failure.
(async()=>{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const helperStart=source.indexOf('function createDatabaseBackupTempFile(snapshot,purpose){');
  const generatorStart=source.indexOf('async function* fullBackupTarEntries(){',helperStart);
  const generatorEnd=source.indexOf('async function prepareFullBackupEntries(){',generatorStart);
  if(helperStart<0||generatorStart<0||generatorEnd<0)throw new Error('backup helper/generator boundaries not found');
  const executable=source.slice(helperStart,generatorEnd);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rimaz-tar-generator-cleanup-'));
  const uploads=path.join(temp,'uploads'),privateMedia=path.join(temp,'private-media');
  fs.mkdirSync(uploads);fs.mkdirSync(privateMedia);
  fs.writeFileSync(path.join(uploads,'sample.txt'),'public snapshot content');
  fs.writeFileSync(path.join(privateMedia,'private.mp4'),'private media excluded');
  const context={
    fs,path,crypto,writeJsonSync,createBackupMediaSnapshot,DB_FILE:path.join(temp,'data.json'),DATA_DIR:temp,db:{users:{alice:{name:'أحمد'}},sessions:{old:{name:'stale'}},messages:[{media:{url:'/uploads/sample.txt'}}],privateMessages:[{media:{url:'/api/private/media/private.mp4'}}]},
    UP_DIR:uploads,PRIVATE_MEDIA_DIR:privateMedia,process:{pid:process.pid},
    require:(name)=>name==='./package.json'?{version:'test'}:require(name),console
  };
  vm.createContext(context);
  vm.runInContext(executable+';globalThis.createEntries=fullBackupTarEntries;',context);
  const checks=[];
  try{
    const cancelled=context.createEntries();
    const first=await cancelled.next();
    const cancelledFile=first.value?.disk;
    const cancelledValid=!first.done&&first.value?.name==='database/rimaz-database.json'&&cancelledFile&&fs.existsSync(cancelledFile)&&JSON.parse(fs.readFileSync(cancelledFile,'utf8')).database.users.alice.name==='أحمد';
    const snapshotDirectory=fs.readdirSync(temp).find(name=>name.startsWith('.rimaz-backup-media-'));
    await cancelled.return();
    checks.push(['full-backup TAR generator removes database and hard-link media snapshots when the consumer cancels',cancelledValid&&!fs.existsSync(cancelledFile)&&(!snapshotDirectory||!fs.existsSync(path.join(temp,snapshotDirectory)))]);

    const completed=context.createEntries();
    const normalFirst=await completed.next();
    const normalFile=normalFirst.value?.disk;
    const mediaEntry=await completed.next();
    const mediaFile=mediaEntry.value?.disk;
    let normalExhausted=false;
    while(!normalExhausted){const item=await completed.next();normalExhausted=item.done;}
    checks.push(['full-backup TAR generator snapshots referenced public media and cleans all files after normal exhaustion',!normalFirst.done&&normalFile&&mediaEntry.value?.name==='uploads/sample.txt'&&mediaFile&&normalExhausted&&!fs.existsSync(normalFile)&&!fs.existsSync(mediaFile)]);

    const blockedUploads=path.join(temp,'uploads-is-file');
    fs.writeFileSync(blockedUploads,'not a directory');
    context.UP_DIR=blockedUploads;
    const failed=context.createEntries();
    let rejected=false;
    try{await failed.next();}catch(error){rejected=error.message.includes('Referenced public upload is missing or unreadable')&&error.cause?.code==='ENOTDIR';}
    const leftover=fs.readdirSync(temp).filter(name=>name.startsWith('data.json.')||name.startsWith('.rimaz-backup-media-'));
    checks.push(['full-backup TAR generator cleans database and media snapshots when snapshot creation fails',rejected&&leftover.length===0]);
  }finally{
    fs.rmSync(temp,{recursive:true,force:true});
  }
  for(const [label,ok] of checks)ok?pass(label):fail(label);
})().catch(error=>{fail('full-backup TAR generator cleanup lifecycle tests',error.message);process.exitCode=1;});


// Full-backup preparation must complete integrity checks before HTTP archive headers are sent.
(async()=>{
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const prepareStart=source.indexOf('async function prepareFullBackupEntries(){');
  const prepareEnd=source.indexOf('\nasync function* fullBackupTar(',prepareStart);
  if(prepareStart<0||prepareEnd<0)throw new Error('full-backup preparation helper boundaries not found');
  const prepareSource=source.slice(prepareStart,prepareEnd);
  const goodContext={fullBackupTarEntries:()=>({next:async()=>({done:false,value:{name:'database/rimaz-database.json'}})})};
  vm.createContext(goodContext);
  vm.runInContext(prepareSource+';globalThis.prepare=prepareFullBackupEntries;',goodContext);
  const prepared=await goodContext.prepare();
  const preparationOk=prepared.firstEntry?.value?.name==='database/rimaz-database.json'&&typeof prepared.entries.next==='function';

  const sendStart=source.indexOf('async function sendFullBackupResponse(res){');
  const sendEnd=source.indexOf('\n\n// Owner-only site controls',sendStart);
  if(sendStart<0||sendEnd<0)throw new Error('full-backup response helper boundaries not found');
  const sendSource=source.slice(sendStart,sendEnd);
  const sendContext={prepareFullBackupEntries:async()=>{throw new Error('Backup media integrity check failed. Referenced public upload is missing');},console:{error(){}}};
  vm.createContext(sendContext);
  vm.runInContext(sendSource+';globalThis.send=sendFullBackupResponse;',sendContext);
  const response={statusCode:0,body:null,headers:0,status(code){this.statusCode=code;return this;},json(value){this.body=value;return this;},set(){this.headers++;return this;}};
  await sendContext.send(response);
  const responseOk=response.statusCode===409&&response.headers===0&&/وسائط مفقود/.test(response.body?.error||'');
  preparationOk?pass('full-backup integrity preflight captures the first database entry before streaming'):fail('full-backup integrity preflight preparation');
  responseOk?pass('missing referenced media returns a clear pre-stream HTTP conflict instead of a broken archive'):fail('full-backup missing-media response must be sent before archive headers');
})().catch(error=>{fail('full-backup preflight response regression tests',error.message);process.exitCode=1;});

 // Chat delivery protocol regression tests.
try {
 const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
 const publicHandlers=fs.readFileSync(path.join(root,'lib/chat/public-message-handlers.js'),'utf8');
 const client=fs.readFileSync(path.join(root,'public','index.html'),'utf8');
 const checks=[
  ['public Socket.IO acknowledgement follows durable save and broadcast',/await addMessage\(message\)[\s\S]*?io\.to\(room\)\.emit\('message', message\)[\s\S]*?return \{ ok: true, messageId: message\.id \}/.test(publicHandlers)],
  ['private Socket.IO acknowledgement follows accepted message delivery',/emitToUser\(to, 'private-message', message\)[\s\S]*?socket\.emit\('private-message', message\)[\s\S]*?return \{ ok: true, messageId: message\.id \}/.test(fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8'))],
  ['public and private requests use separate bounded idempotency scopes',publicHandlers.includes('data?.requestId')&&publicHandlers.includes("'public'")&&fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes('data?.requestId')&&fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes("'private'")&&source.includes('socketMessageRequestCache')],
   ['idempotency cache hard-caps pending entries and refuses admission when no settled entry can be evicted',source.includes('createSocketMessageRequestCache')&&source.includes('maxEntries:SOCKET_MESSAGE_REQUEST_LIMIT')&&fs.readFileSync(path.join(root,'lib/chat/socket-message-request-cache.js'),'utf8').includes('cache.size >= maxEntries')&&fs.readFileSync(path.join(root,'lib/chat/socket-message-request-cache.js'),'utf8').includes('if (evictableKey === null)')],
  ['shared public/private Socket.IO emitter forwards the composed message text with its idempotency key',client.includes('socket.timeout(15000).emit(event,{...payload,text,requestId},')&&client.includes("emitChatMessageWithAck('send-message',{room:currentRoom},input,text,currentRoom)")&&client.includes("emitChatMessageWithAck('private-message',{to:recipient},input,text,recipient)")],
  ['composers wait for acknowledgements and preserve drafts on timeout',client.includes('socket.timeout(15000).emit(event')&&client.includes('احتفظنا برسالتك')&&client.includes('احتفظنا برسالتك الخاصة')],
  ['private history merges live messages and rejects stale async results',client.includes('renderMergedPrivateHistory')&&client.includes('privateMessageBuffer.values()')&&client.includes('historyGeneration!==privateHistoryLoadGeneration')],
  ['locked-room password stays in page memory and is reused on reconnect',client.includes('currentRoomPassword')&&client.includes('joinRoom(currentRoom,currentRoomPassword)')],
  ['expired sessions are reported by server and handled by client',fs.readFileSync(path.join(root,'lib/chat/room-membership.js'),'utf8').includes("socket.emit('session-expired'")&&client.includes("socket.on('session-expired'")],
 ];
 for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('chat delivery protocol regression tests',error.message); }

;(async()=>{
 try{
  const {createSocketMessageRequestCache}=require('./lib/chat/socket-message-request-cache');
  const fixture={sessions:new Map([['session-test',{}]]),hashPayload:value=>require('node:crypto').createHash('sha256').update(String(value)).digest('hex'),logger:console};
  const requests=createSocketMessageRequestCache(fixture),resolvers=[],pending=[];
  for(let index=0;index<2048;index++)pending.push(requests.execute('session-test',`pending_${index}`,'public',()=>new Promise(resolve=>resolvers.push(resolve))));
  const overflow=await requests.execute('session-test','overflow_000','public',()=>({ok:true}));
  if(overflow?.ok!==false||requests.cache.size!==2048||resolvers.length!==2048)throw new Error('pending request admission exceeded its hard capacity instead of rejecting safely');
  for(const resolve of resolvers)resolve({ok:true});
  await Promise.all(pending);
  if(requests.cache.size!==2048)throw new Error('request cache capacity changed after pending requests settled');
  let conflictingTaskRan=false;
  const firstResult=await requests.execute('session-test','same_request_001','public',()=>({ok:true,value:'original'}),'payload-original');
  const conflictingResult=await requests.execute('session-test','same_request_001','public',()=>{conflictingTaskRan=true;return {ok:true,value:'conflict'};},'payload-conflict');
  if(firstResult?.value!=='original'||conflictingResult?.ok!==false||conflictingTaskRan)throw new Error('reusing a request ID with a different payload was not rejected');
  const retryResult=await requests.execute('session-test','same_request_001','public',()=>({ok:true,value:'unexpected'}),'payload-original');
  if(retryResult?.value!=='original')throw new Error('same-payload retry did not reuse the original result');
  fixture.sessions.set('cleanup-test',{});
  await requests.execute('cleanup-test','completed_request_01','public',()=>({ok:true}));
  fixture.sessions.delete('cleanup-test');requests.clearCompleted('cleanup-test');
  if([...requests.cache.keys()].some(key=>key.startsWith('cleanup-test:')))throw new Error('completed request entries survived permanent session cleanup');
  fixture.sessions.set('pending-cleanup',{});
  let finishPendingCleanup;
  const pendingCleanup=requests.execute('pending-cleanup','pending_request_01','public',()=>new Promise(resolve=>{finishPendingCleanup=resolve;}));
  await Promise.resolve();
  fixture.sessions.delete('pending-cleanup');requests.clearCompleted('pending-cleanup');
  const pendingKey=[...requests.cache.keys()].find(key=>key.startsWith('pending-cleanup:'));
  if(!pendingKey||!requests.cache.get(pendingKey).pending)throw new Error('in-flight idempotency request was evicted before it settled');
  finishPendingCleanup({ok:true});await pendingCleanup;
  if(requests.cache.has(pendingKey))throw new Error('in-flight request entry was retained after completion of a removed session');
  pass('idempotency request cache releases completed entries when their session is permanently removed');
  pass('idempotency request cache preserves in-flight deduplication and releases it after completion');
  pass('idempotency request cache binds each request ID to its payload fingerprint');
  pass('idempotency request cache enforces its hard cap under fully concurrent pending load');
 }catch(error){fail('idempotency request cache hard-cap runtime test',error.message);process.exitCode=1;}
})();


// Database restore must discard timers from the previous announcement set and rebuild from committed data.
try {
 const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
 const start=source.indexOf('function scheduleAnnouncementExpiry(item,retryDelay=null){');
 const end=source.indexOf('\nconst PUBLIC_RETENTION_MS',start);
 if(start<0||end<0)throw new Error('announcement scheduler block not found');
 const block=source.slice(start,end);
 const timers=[];
 const cleared=[];
 const db={announcements:[
  {id:'old-temporary',duration:'15m',at:Date.now()},
  {id:'old-permanent',duration:'permanent',at:Date.now()}
 ]};
 const context={
  db,Date,Map,Math,Number,String,ANNOUNCEMENT_INTERVAL_MS:900000,
  announcementExpiryTimers:new Map(),permanentAnnouncementTimers:new Map(),
  publishAnnouncement:()=>[],
  setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},
  clearTimeout:timer=>{if(timer){timer.cleared=true;cleared.push(timer);}},
  console:{error:()=>{},warn:()=>{}}
 };
 vm.createContext(context);
 vm.runInContext(block+';globalThis.rebuild=scheduleAllAnnouncements;',context);
 const oldTimers=[...timers];
 db.announcements=[
  {id:'restored-temporary',duration:'5m',at:Date.now()},
  {id:'restored-permanent',duration:'permanent',at:Date.now()}
 ];
 context.rebuild();
 const oldReleased=oldTimers.length===2&&oldTimers.every(timer=>timer.cleared);
 const expiryKeys=[...context.announcementExpiryTimers.keys()];
 const permanentKeys=[...context.permanentAnnouncementTimers.keys()];
 const rebuilt=expiryKeys.length===1&&expiryKeys[0]==='restored-temporary'&&permanentKeys.length===1&&permanentKeys[0]==='restored-permanent';
 const restoreRouteStart=source.indexOf("app.post('/api/admin/restore/database/confirm'");
 const restoreRouteEnd=source.indexOf("app.get('/api/admin/data'",restoreRouteStart);
 const restoreRoute=source.slice(restoreRouteStart,restoreRouteEnd);
 const durableCommit=restoreRoute.indexOf('databasePersisted=true;');
 const rebuildAfterCommit=restoreRoute.indexOf('scheduleAllAnnouncements();');
 const rebuildBeforeRollback=restoreRoute.indexOf('}catch(e){');
 if(!oldReleased||!rebuilt||durableCommit<0||rebuildAfterCommit<durableCommit||rebuildBeforeRollback<rebuildAfterCommit) {
  throw new Error(JSON.stringify({oldReleased,rebuilt,expiryKeys,permanentKeys,durableCommit,rebuildAfterCommit,rebuildBeforeRollback}));
 }
 pass('database restore clears previous announcement timers and rebuilds schedules only after durable commit');
} catch(error) {
 fail('database restore announcement timer lifecycle',error.message);
}


// Private-media retention removes only files whose last database reference was evicted.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const helper=source.match(/function removePrivateMediaIfUnreferenced\(url\)\{[\s\S]*?\n\}/)?.[0];
  if(!helper)throw new Error('private-media retention helper missing');
  const removed=[];
  const db={privateMessages:[],profiles:{sharedMedia:'/api/private/media/shared.mp4'}};
  const context={db,containsStoredUrl:(value,url)=>{const walk=(item,seen=new Set())=>{if(item===url)return true;if(!item||typeof item!=='object'||seen.has(item))return false;seen.add(item);return Object.values(item).some(child=>walk(child,seen));};return walk(value);},path:{basename:x=>x.split('/').pop(),resolve:(...x)=>x.join('/'),dirname:x=>x.slice(0,x.lastIndexOf('/'))},PRIVATE_MEDIA_DIR:'/private-media',fs:{unlinkSync:file=>removed.push(file)},console:{warn:()=>{}}};
  vm.createContext(context);vm.runInContext(helper+';globalThis.clean=removePrivateMediaIfUnreferenced;',context);
  context.clean('/api/private/media/shared.mp4');
  const sharedPreserved=removed.length===0;
  delete db.profiles.sharedMedia;
  context.clean('/api/private/media/orphan.mp4');
  const orphanRemoved=removed.length===1&&removed[0]==='/private-media/orphan.mp4';
  context.clean('/api/private/media/../outside.mp4');
  context.clean('/api/private/media/subdir/file.mp4');
  const invalidPreserved=removed.length===1;
  const checks=[
    ['private media shared elsewhere in database is preserved',sharedPreserved],
    ['unreferenced evicted private media is removed from protected storage',orphanRemoved],
    ['private media cleanup rejects traversal and nested paths',invalidPreserved],
    ['both private media and text message retention paths invoke reference-aware cleanup',fs.readFileSync(path.join(root,'lib/chat/private-message-handler.js'),'utf8').includes('removePrivateMediaIfUnreferenced(mediaUrl)')&&mediaUploadRoutesSource.includes('removePrivateMediaIfUnreferenced(oldMessage.media.url)')]
  ];
  for(const [label,ok] of checks)ok?pass(label):fail(label);
} catch(error) { fail('private-media retention cleanup regression checks',error.message); }


(async()=>{
// Chat-tools catalogue loading must not bypass a pending forced refresh or accept stale completions.
try {
  const html=fs.readFileSync(path.join(root,'public','index.html'),'utf8');
  const start=html.indexOf('let chatToolsLoadPromise=null;');
  const end=html.indexOf('\nasync function connect()',start);
  if(start<0||end<0)throw new Error('chat-tools loader boundaries not found');
  const loader=html.slice(start,end);
  const context={window:{chatToolsLoaded:true,chatShortcutCache:[{id:'old'}],chatSmileyCache:[{id:'old'}]},giftCatalogAll:x=>x,api:()=>{context.calls++;return context.response;},calls:0,response:null,Promise,Array};
  let resolveFetch;
  context.response=new Promise(resolve=>{resolveFetch=resolve;});
  vm.createContext(context);
  vm.runInContext(loader+';globalThis.load=ensureChatToolsLoaded;',context);
  const first=context.load(true);
  const second=context.load(false);
  if(context.calls!==1)throw new Error('a non-forced caller bypassed or duplicated the in-flight forced refresh');
  resolveFetch({shortcuts:[],smileys:[{id:'fresh',icon:'/smileys/fresh.gif'}],gifts:[],vipGifts:[]});
  await Promise.all([first,second]);
  if(context.window.chatSmileyCache?.[0]?.id!=='fresh'||context.window.chatToolsLoaded!==true)throw new Error('fresh catalogue was not committed after the forced refresh');
  let resolveOld,resolveNew;
  context.window.chatToolsLoaded=false;context.window.chatSmileyCache=null;context.chatToolsLoadPromise=null;
  context.response=new Promise(resolve=>{resolveOld=resolve;});
  const staleCaller=context.load();
  vm.runInContext('chatToolsLoadGeneration++;chatToolsLoadPromise=null;window.chatToolsLoaded=false;window.chatSmileyCache=null;',context);
  context.response=new Promise(resolve=>{resolveNew=resolve;});
  const freshCaller=context.load();
  resolveOld({shortcuts:[],smileys:[{id:'stale',icon:'/classic-smileys/old.gif'}],gifts:[],vipGifts:[]});
  await Promise.resolve();
  resolveNew({shortcuts:[],smileys:[{id:'current',icon:'/smileys/current.gif'}],gifts:[],vipGifts:[]});
  const [staleResult,freshResult]=await Promise.all([staleCaller,freshCaller]);
  if(staleResult.smileys?.[0]?.id!=='current'||freshResult.smileys?.[0]?.id!=='current'||context.window.chatSmileyCache?.[0]?.id!=='current')throw new Error('a stale in-flight catalogue response escaped after invalidation');
  if(!loader.includes('generation!==chatToolsLoadGeneration')||!html.includes("chatToolsLoadGeneration++;chatToolsLoadPromise=null;window.chatShortcutCache=null;window.chatSmileyCache=null;window.chatToolsLoaded=false"))throw new Error('catalogue invalidation does not fence stale requests');
  pass('chat-tools loader shares pending refreshes, fences stale responses, and refreshes after catalogue invalidation');
  const auditStart=html.indexOf('async function runSmileyIntegrityCheck()');const auditEnd=html.indexOf('async function saveChatTools',auditStart);const audit=html.slice(auditStart,auditEnd);if(!audit.includes("method:'HEAD'")||!audit.includes("status:'cache-bypass-loaded'")||!audit.includes("status='browser-image-rejected'")||audit.includes('img.decode()'))throw new Error('browser image audit does not distinguish cache, HTTP and browser image failures');
  pass('smiley browser audit separates cache-bypass, HTTP response and browser image failures');
} catch(error) { fail('chat-tools catalogue refresh concurrency regression',error.message); }


 // Shortcut resolution is a user-facing chat feature, not an administration capability.
 try {
  const html=fs.readFileSync(mainPath,'utf8'),publicHtml=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
  const normalize=html.match(/function normalizeSmileyShortcut\(value\)\{[^\n]*\}/)?.[0];
  const normalizeText=html.match(/function normalizeShortcutText\(value\)\{[^\n]*\}/)?.[0];
  const imageCheck=html.match(/function isSmileyImageIcon\(value\)\{[^\n]*\}/)?.[0];
  const resolver=html.match(/function resolveChatShortcutText\(sourceText,shortcuts,smileys\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(normalize&&normalizeText&&imageCheck&&resolver);
  const context={};vm.createContext(context);
  vm.runInContext([normalize,normalizeText,imageCheck,resolver,'globalThis.resolve=resolveChatShortcutText'].join('\n'),context);
  const shortcuts=[{id:'salam',title:'س١',text:'سلام عليكم'}];
  const smileys=[{id:'face-1',shortcut:'ض١',icon:'🙂'},{id:'face-2',shortcut:'صورة',icon:'/smileys/smiley-001.gif'}];
  assert.equal(context.resolve('س١',shortcuts,smileys),'سلام عليكم');
  assert.equal(context.resolve('ض١',shortcuts,smileys),'🙂');
  assert.equal(context.resolve('مرحبا س١',shortcuts,smileys),'مرحبا سلام عليكم');
  assert.equal(context.resolve('مرحبا ض١',shortcuts,smileys),'مرحبا 🙂');
  assert.equal(context.resolve('صورة',shortcuts,smileys),'[[smiley:face-2]]');
  assert.equal(context.resolve('س1',shortcuts,smileys),'سلام عليكم');
  assert.equal(context.resolve('نص عادي',shortcuts,smileys),'نص عادي');
  assert.equal(context.resolve('س١',[],[]),'س١');
  assert.equal(publicHtml,html);
  const sendResolver=html.match(/async function resolveChatTextForSend\(input,sourceText\)\{[\s\S]*?\n\}/)?.[0]||'';
  assert.match(sendResolver,/return resolveChatShortcutText/);
  assert.doesNotMatch(sendResolver,/canUseChatPermission\(['"]shortcuts_manage/);
  assert.match(html,/async function wallTextForSend\(input\)\{\s*return resolveChatTextForSend/);
  const serverSource=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  assert.match(serverSource,/app\.get\(['"]\/api\/chat-tools['"],requireAuth,/);
  assert.match(serverSource,/app\.put\(['"]\/api\/admin\/chat-tools['"],requireAdmin,/);
  pass('chat shortcuts resolve identically for every authenticated account and across public/private/wall senders');
  pass('Arabic and Latin digits, text shortcuts, emoji, image-smiley tokens, and unknown text regression cases');
  pass('shortcut editing remains protected by administrator authorization');
 } catch(error) { fail('role-independent chat shortcut resolution regression',error.message); }


// Authentication lifecycle persistence must not synchronously block the Node event loop.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const authSource=fs.readFileSync(path.join(root,'lib/auth/entry-routes.js'),'utf8');
  const auditSource=fs.readFileSync(path.join(root,'lib/auth/login-audit-recorder.js'),'utf8');
  const sessionSource=fs.readFileSync(path.join(root,'lib/auth/session-creator.js'),'utf8');
  assert.match(source,/createSessionCreator/,'server composes the isolated session creator');
  const loginHistory=auditSource.match(/async function recordLoginEvent\(req, name, type, mode = 'normal'\)\s*\{[\s\S]*?\n  \}/)?.[0]||'';
  assert.match(sessionSource,/async function createSession/);
  assert.match(sessionSource,/await saveAsync\(\)/);
  assert.doesNotMatch(sessionSource,/\bsave\(\)/);
  assert.ok(loginHistory,'async recordLoginEvent is present');
  assert.match(loginHistory,/await saveAsync\(\)/);
  assert.doesNotMatch(loginHistory,/\bsave\(\)/);
  for(const route of ['/api/register','/api/login','/api/login-privileged','/api/guest']){
    const routeSource=authSource;
    const line=routeSource.split('\n').find(value=>value.includes("app.post('"+route+"'"))||'';
    assert.match(line,/async\s*\(/,route+' must be asynchronous');
  }
  assert.match(authSource,/const sessionId = await makeSession/);
  assert.match(authSource,/await recordLoginEvent/);
  const logout = logoutRouteSource;
  assert.match(logout, /await saveAsync\(\)/);
  assert.doesNotMatch(logout, /\bsave\(\)/);
  assert.match(logout,/await saveAsync\(\)/);
  assert.doesNotMatch(logout,/\bsave\(\)/);
  pass('register, member/privileged/guest login, login history and logout use awaited asynchronous durable persistence');
} catch(error) { fail('non-blocking authentication persistence regression',error.message); }

// Unknown API requests must return JSON 404 instead of the SEO homepage.
try {
  const source=(fs.readFileSync(server,'utf8')+'\n'+memberDecorationRoutesSource+'\n'+chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const apiFallback=source.indexOf("app.use('/api',(req,res)=>res.status(404).json({error:'المسار غير موجود'}));");
  const seoFallback=source.indexOf("app.get(/.*/,(req,res)=>sendSeoIndex(req,res));");
  assert.ok(apiFallback>=0&&seoFallback>apiFallback,'API 404 middleware must precede the SEO catch-all');
  pass('unmatched API methods and paths terminate as JSON 404 before the SEO fallback');
} catch(error) { fail('API fallback routing regression',error.message); }


})().catch(error=>{console.error('chat-tools catalogue refresh concurrency regression failed:',error.message);process.exitCode=1;});


// Built-in bot commands are isolated from the Socket.IO composition root.
try {
  const source = (fs.readFileSync(server, 'utf8') + '\n' + memberDecorationRoutesSource + '\n' + chatToolsRoutesSource + '\n' + memberProfileRoutesSource);
  const botSource = fs.readFileSync(path.join(root, 'lib/chat/bot-commands.js'), 'utf8');
  assert.match(source, /createBuiltInBotCommandHandler/);
  assert.match(source, /const processBuiltInBotCommand = createBuiltInBotCommandHandler/);
  assert.match(source, /getDatabaseStats: \(\) =>/);
  assert.match(botSource, /emitRoomEvent\(room, 'admin-notice'/);
  assert.doesNotMatch(source, /async function processBuiltInBotCommand\(/);
  pass('built-in bot command parsing, permission checks, statistics, and announcements are isolated behind injected dependencies');
} catch (error) {
  fail('built-in bot command module boundary', error.message);
}


// Reference-video member card: preserve actions but match the visible row order and collapse secondary tools.
try {
  const html = fs.readFileSync(mainPath, 'utf8');
  const start = html.indexOf('async function openMemberProfile(name)');
  const end = html.indexOf('\nasync function openMembers()', start);
  const member = html.slice(start, end);
  const primaryStart = member.indexOf('const primaryRows=[');
  const primaryEnd = member.indexOf('];', primaryStart);
  const primary = member.slice(primaryStart, primaryEnd);
  const ordered = [
    "['avatar_delete'", "['member_nicknames_view'", "['gifts'",
    "['global_kick'", "['kick_room'", "['rank_assign'",
    "['global_ban'", "['mute_room'", "['ignore_action'"
  ];
  const positions = ordered.map(token => primary.indexOf(token));
  assert.ok(start >= 0 && end > start && primaryStart >= 0 && positions.every(i => i >= 0));
  assert.deepEqual(positions, positions.slice().sort((a,b)=>a-b), 'primary card controls must retain the video row order');
  const secondaryStart = member.indexOf('const secondaryRows=[');
  const secondaryEnd = member.indexOf('];', secondaryStart);
  const secondary = member.slice(secondaryStart, secondaryEnd);
  assert.ok(secondary.includes("['wall_delete_user'") && secondary.includes("['ban_room'") && secondary.includes("['member_ip'"));
  const toolsToggle = member.indexOf('id="rimazRefToolsToggle"');
  const secondaryRender = member.indexOf('rimazRefSecondaryGrid', toolsToggle);
  const toolsPanel = member.indexOf('id="rimazRefForms"', toolsToggle);
  assert.ok(toolsToggle >= 0 && toolsPanel > toolsToggle && secondaryRender > toolsPanel, 'secondary actions must stay inside the collapsed administrative tools');
  assert.ok(member.includes("me?.staff&&key(name)!==key(me.name)?'':`<button type=\"button\" class=\"ignore\""));
  assert.equal((member.match(/ignoreUser\(/g)||[]).length, 2, 'ignore action remains available once for staff and once for ordinary member profile rendering');
  assert.equal(fs.readFileSync(mainPath,'utf8'), fs.readFileSync(path.join(root,'public','index.html'),'utf8'));
  pass('reference-video member card rows match the recorded order; secondary controls remain available in collapsed tools');
} catch (error) {
  fail('reference-video member card layout and action retention', error.message);
}
