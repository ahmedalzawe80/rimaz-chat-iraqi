'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createBackupSnapshotStore } = require('../lib/admin/backup-snapshot-store');
const { registerBackupSnapshotRoutes } = require('../lib/admin/backup-snapshot-routes');

function setup(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-backup-routes-'));
  const store = createBackupSnapshotStore({
    dataDirectory: root, crypto,
    writeJson(fd, value, writeOptions) { fs.writeFileSync(fd, JSON.stringify(value, null, writeOptions.space)); },
    validateJsonFile(file) { JSON.parse(fs.readFileSync(file, 'utf8')); }
  });
  const handlers = new Map();
  const app = Object.fromEntries(['get','post','delete'].map(method => [method, (route, ...args) => handlers.set(method + ' ' + route, args[args.length - 1])]));
  const db = { users: { member: { likes: 1 } }, adminAuditLogs: [] };
  let saveError = null;
  registerBackupSnapshotRoutes(app, {
    requireAdmin(req,res,next){ next?.(); },
    hasPermission(user, permission){ return options.permissionPolicy ? options.permissionPolicy(user, permission) : user?.permissions?.includes(permission) === true; },
    store, db, crypto,
    withChatPersistenceTransaction(work){ return work(); },
    async saveAsync(){ if(saveError) throw saveError; return true; },
    appVersion: 'test',
    logger: { error(){} }
  });
  const invoke = async (method, route, req = {}) => {
    const handler = handlers.get(method + ' ' + route);
    assert.equal(typeof handler, 'function');
    const response = {
      statusCode: 200, body: null, headers: {},
      status(code){ this.statusCode=code; return this; },
      json(value){ this.body=value; return this; },
      set(key,value){ this.headers[key]=value; return this; },
      once(){ return this; }, destroy(){}
    };
    await handler({ user:{name:'tester',permissions:['backup_manage']}, params:{}, ...req }, response);
    return response;
  };
  return { root, store, db, handlers, invoke, setSaveError(error){saveError=error;}, cleanup(){fs.rmSync(root,{recursive:true,force:true});} };
}

test('snapshot API rejects users without the dedicated rank permission', async () => {
  const f=setup();
  try {
    const handler=f.handlers.get('get /api/admin/backup/snapshots');
    const res={status(code){this.code=code;return this;},json(body){this.body=body;return this;},set(){return this;}};
    handler({user:{name:'staff',permissions:[]}},res);
    assert.equal(res.code,403);
    assert.equal(f.store.list().length,0);
  } finally { f.cleanup(); }
});

test('snapshot creation persists an audit entry and returns the stored snapshot', async () => {
  const f=setup();
  try {
    const res=await f.invoke('post','/api/admin/backup/snapshots');
    assert.equal(res.statusCode,201);
    assert.equal(f.store.list().length,1);
    assert.equal(f.db.adminAuditLogs[0].action,'إنشاء نسخة قاعدة بيانات');
  } finally { f.cleanup(); }
});

test('snapshot creation rechecks backup permission inside the persistence lock', async () => {
  let checks = 0;
  const f = setup({ permissionPolicy: () => ++checks === 1 });
  try {
    const res = await f.invoke('post', '/api/admin/backup/snapshots', {
      user: { name: 'staff', permissions: ['backup_manage'] }
    });
    assert.equal(res.statusCode, 403);
    assert.equal(checks, 2);
    assert.equal(f.store.list().length, 0);
    assert.deepEqual(f.db.adminAuditLogs, []);
  } finally { f.cleanup(); }
});

test('snapshot creation rolls back the file and audit log when persistence fails', async () => {
  const f=setup();
  try {
    const previous=f.db.adminAuditLogs;
    f.setSaveError(new Error('disk full'));
    const res=await f.invoke('post','/api/admin/backup/snapshots');
    assert.equal(res.statusCode,500);
    assert.equal(f.store.list().length,0);
    assert.equal(f.db.adminAuditLogs,previous);
  } finally { f.cleanup(); }
});

test('snapshot deletion restores the snapshot and audit log when persistence fails', async () => {
  const f=setup();
  try {
    const record=f.store.create(f.db,'test');
    const previous=f.db.adminAuditLogs;
    f.setSaveError(new Error('disk full'));
    const res=await f.invoke('delete','/api/admin/backup/snapshots/:id',{params:{id:record.id}});
    assert.equal(res.statusCode,500);
    assert.equal(f.store.list().length,1);
    assert.equal(f.db.adminAuditLogs,previous);
  } finally { f.cleanup(); }
});

test('snapshot deletion rechecks backup permission inside the persistence lock', async () => {
  let checks = 0;
  const f = setup({ permissionPolicy: () => ++checks === 1 });
  try {
    const record = f.store.create(f.db, 'test');
    const res = await f.invoke('delete', '/api/admin/backup/snapshots/:id', {
      user: { name: 'staff', permissions: ['backup_manage'] }, params: { id: record.id }
    });
    assert.equal(res.statusCode, 403);
    assert.equal(checks, 2);
    assert.equal(f.store.list().length, 1);
    assert.deepEqual(f.db.adminAuditLogs, []);
  } finally { f.cleanup(); }
});

test('snapshot deletion commits the audit record and removes only the selected snapshot', async () => {
  const f=setup();
  try {
    const record=f.store.create(f.db,'test');
    const res=await f.invoke('delete','/api/admin/backup/snapshots/:id',{params:{id:record.id}});
    assert.equal(res.statusCode,200);
    assert.equal(f.store.list().length,0);
    assert.equal(f.db.adminAuditLogs[0].action,'حذف نسخة قاعدة بيانات');
  } finally { f.cleanup(); }
});

test('snapshot create and delete endpoints both require backup_manage', async () => {
  const f=setup();
  try {
    const deniedCreate=await f.invoke('post','/api/admin/backup/snapshots',{user:{name:'staff',permissions:[]}});
    assert.equal(deniedCreate.statusCode,403);
    const record=f.store.create(f.db,'test');
    const deniedDelete=await f.invoke('delete','/api/admin/backup/snapshots/:id',{user:{name:'staff',permissions:[]},params:{id:record.id}});
    assert.equal(deniedDelete.statusCode,403);
    assert.equal(f.store.list().length,1);
  } finally { f.cleanup(); }
});
