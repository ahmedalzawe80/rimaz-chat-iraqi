'use strict';

// Wall API routes are registered here to keep the server entry point focused
// on composing application dependencies.
function registerWallRoutes(app, dependencies) {
  const {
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
    canCreateWallPost = () => true
  } = dependencies;

  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function') {
    throw new TypeError('An Express-compatible app is required');
  }
  for (const [name, value] of Object.entries({
    requireAuth, requireAdmin, hasPermission, db, siteModuleEnabled, keyName,
    withChatPersistenceTransaction, saveAsync, cleanName, crypto,
    appendWallPost, io, denyHigherRankTarget, isOwnerName, isOwner,
    getUser, getGuest, removePublicUploadIfUnreferenced, canCreateWallPost
  })) {
    if (value === undefined || value === null) {
      throw new TypeError(`Missing wall route dependency: ${name}`);
    }
  }

  app.get('/api/wall/status',requireAuth,(req,res)=>{res.set('Cache-Control','no-store');res.json({enabled:db.wallEnabled!==false&&siteModuleEnabled('wall')});});
  app.get('/api/wall/unread',requireAuth,(req,res)=>{const me=keyName(req.user.name),started=Number(req.user.created)||0,readAt=Number(db.wallReadAt?.[me]||0);const count=siteModuleEnabled('wall')?db.wall.filter(p=>Number(p.at||0)>=started&&Number(p.at||0)>readAt&&keyName(p.from)!==me).length:0;res.set('Cache-Control','no-store');res.json({count});});
  app.post('/api/wall/read',requireAuth,(req,res)=>withChatPersistenceTransaction(async()=>{const me=keyName(req.user.name),requested=Number(req.body?.throughAt),throughAt=Number.isFinite(requested)?Math.min(Date.now(),Math.max(0,requested)):0;db.wallReadAt=db.wallReadAt||{};const previous=Number(db.wallReadAt[me]||0);if(throughAt>previous){db.wallReadAt[me]=throughAt;try{await saveAsync();}catch(error){db.wallReadAt[me]=previous;return res.status(500).json({error:'تعذر تحديث قراءة الحائط'});}}const started=Number(req.user.created)||0,readAt=Number(db.wallReadAt[me]||0),count=siteModuleEnabled('wall')?db.wall.filter(p=>Number(p.at||0)>=started&&Number(p.at||0)>readAt&&keyName(p.from)!==me).length:0;res.json({ok:true,count,readAt});}));
  app.get('/api/wall',requireAuth,(req,res)=>{if(!siteModuleEnabled('wall'))return res.status(403).json({error:'ميزة الحائط متوقفة من إدارة الموقع'});const started=Number(req.user.created)||0;res.set('Cache-Control','no-store');res.json(db.wall.filter(x=>Number(x.at||0)>=started).slice(-100).reverse());});
  app.post('/api/wall',requireAuth,async(req,res)=>{if(!siteModuleEnabled('wall'))return res.status(403).json({error:'ميزة الحائط متوقفة من إدارة الموقع'});if(db.wallEnabled===false)return res.status(403).json({error:'الجدار متوقف مؤقتاً من الإدارة'});if(!canCreateWallPost(req.user))return res.status(403).json({error:'النشر على الحائط يتطلب عدد اللايكات المحدد من الإدارة'});const text=String(req.body.text||'').trim();if(!text)return res.status(400).json({error:'اكتب منشورك'});const p={id:crypto.randomUUID(),from:req.user.name,text:text.slice(0,2000),media:null,at:Date.now(),likes:0};let removed;try{removed=await appendWallPost(p)}catch(e){if(e?.code==='WALL_POST_COOLDOWN')return res.status(429).json({error:'يجب الانتظار قبل نشر منشور آخر على الحائط',retryAfterSeconds:Math.max(1,Number(e.retryAfterSeconds)||1)});console.error('Wall post save failed:',e.message);return res.status(500).json({error:'تعذر حفظ المنشور'});}if(removed.length)io.emit('wall-retention-cleaned',{ids:removed.map(item=>String(item.id))});io.emit('wall-new',p);res.json(p);});
  app.post('/api/wall/like',requireAuth,(req,res)=>withChatPersistenceTransaction(async()=>{
    if(!siteModuleEnabled('wall'))return res.status(403).json({error:'ميزة الحائط متوقفة من إدارة الموقع'});
    const p=db.wall.find(x=>x.id===req.body.id);
    if(!p)return res.status(404).json({error:'المنشور غير موجود'});
    // A member may like a given wall post once; repeated requests are idempotent.
    const liker=keyName(req.user.name);
    p.likedBy=Array.isArray(p.likedBy)?p.likedBy:[];
    if(p.likedBy.some(name=>keyName(name)===liker))return res.json({ok:true,liked:false,likes:Number(p.likes)||0});
    p.likedBy.push(req.user.name);
    p.likes=Math.max(0,Number(p.likes)||0)+1;
    try{await saveAsync()}catch(e){p.likedBy=p.likedBy.filter(name=>keyName(name)!==liker);p.likes=Math.max(0,(Number(p.likes)||1)-1);return res.status(500).json({error:'تعذر حفظ الإعجاب'});}
    io.emit('wall-like',{id:p.id,likes:p.likes});
    res.json({ok:true,liked:true,likes:p.likes});
  }));
  app.post('/api/admin/wall/control',requireAdmin,async(req,res)=>{
    const action=String(req.body.action||'');
    const permission=({stop:'wall_stop',restart:'wall_restart',clear:'wall_clear','delete-user':'wall_delete_user'})[action];
    if(!permission)return res.status(400).json({error:'إجراء الجدار غير معروف'});
    if(!hasPermission(req.user,permission))return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
    if(action==='stop'||action==='restart'){
      const result=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(req.user,permission))return {forbidden:true};
        const previous=db.wallEnabled;db.wallEnabled=action==='restart';
        try{await saveAsync();return {enabled:db.wallEnabled};}
        catch(error){db.wallEnabled=previous;console.error('Wall state save failed:',error.message);return {error};}
      });
      if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(result.error)return res.status(500).json({error:'تعذر حفظ حالة الحائط'});
      io.emit('wall-state',{enabled:result.enabled});return res.json({ok:true,enabled:result.enabled});
    }
    if(action==='clear'||action==='delete-user'){
      const name=action==='delete-user'?cleanName(req.body.name||''):'';
      if(action==='delete-user'&&!name)return res.status(400).json({error:'حدد اسم العضو'});
      if(action==='delete-user'&&denyHigherRankTarget(req.user,name,res))return;
      if(action==='delete-user'&&(isOwnerName(name)||isOwner({name,role:(getUser(name)||getGuest(name)||{}).role}))&&!isOwner(req.user))return res.status(403).json({error:'منشورات صاحب الموقع محمية'});
      const result=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(req.user,permission))return {forbidden:true};
        const previous=db.wall,before=previous.length;
        db.wall=action==='clear'
          ? (isOwner(req.user)?[]:previous.filter(post=>isOwnerName(post.from)||isOwner({name:post.from,role:(getUser(post.from)||getGuest(post.from)||{}).role})))
          : previous.filter(post=>keyName(post.from)!==keyName(name));
        const removed=before-db.wall.length,removedPosts=previous.filter(post=>!db.wall.includes(post));
        try{await saveAsync();return {removed,removedPosts};}
        catch(error){db.wall=previous;console.error('Wall cleanup save failed:',error.message);return {error};}
      });
      if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(result.error)return res.status(500).json({error:action==='clear'?'تعذر حفظ تنظيف الحائط':'تعذر حفظ حذف منشورات العضو'});
      for(const post of result.removedPosts)if(post?.media?.url)removePublicUploadIfUnreferenced(post.media.url);
      if(action==='clear'){io.emit('wall-cleared',{removed:result.removed});return res.json({ok:true,removed:result.removed});}
      io.emit('wall-user-deleted',{name,removed:result.removed});return res.json({ok:true,removed:result.removed,name});
    }
    return res.status(400).json({error:'إجراء الجدار غير معروف'});
  });
}

module.exports = { registerWallRoutes };
