'use strict';

function registerRoomAdministrationRoutes(app, d) {
  const {
    requireAuth, requireAdmin, db, cleanName, keyName, withChatPersistenceTransaction,
    saveAsync, crypto, bcrypt, uploadImage, validateUploadedContent, removeUploadedFile,
    removePublicUploadIfUnreferenced, isOwner, hasPermission, emitState, clearDeletedRoomRuntime,
    canPinFixedRoom = () => ({ ok: true }), logger = console
  } = d;
  const requirePermission = permission => (req, res, next) => {
    if (isOwner(req.user) || hasPermission(req.user, permission)) return next();
    return res.status(403).json({ error: 'ما عندك صلاحية لهذا الإجراء' });
  };
  // Parse multipart room edits only when an image is actually being submitted.
  // Check the image capability before Multer writes anything to disk.
  const parseOptionalRoomImage = (req, res, next) => {
    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) return next();
    if (!isOwner(req.user) && !hasPermission(req.user, 'room_image_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة صور الغرف' });
    }
    return uploadImage.single('file')(req, res, next);
  };

  app.post('/api/rooms', requireAuth, async (req,res) => {
    const name=cleanName(req.body.name).slice(0,40), desc=String(req.body.desc||'غرفة جديدة').trim().slice(0,160);
    const kind=req.body.kind==='voice'?'voice':'public';
    if(name.length<2)return res.status(400).json({error:'اسم الغرفة لازم يكون حرفين على الأقل'});
    const result=await withChatPersistenceTransaction(async()=>{
      if(db.rooms.some(r=>keyName(r.name)===keyName(name)))return {conflict:true};
      if(db.rooms.length>=250)return {limit:true};
      const id='r_'+crypto.randomBytes(5).toString('hex'),room={id,name,desc:desc||'غرفة جديدة',kind,capacity:Math.max(2,Math.min(200,Number(req.body.capacity)||50)),mics:kind==='voice'?Math.max(1,Math.min(20,Number(req.body.mics)||5)):0,owner:req.user.name,created:Date.now()};
      db.rooms.push(room);
      try{await saveAsync();return {id,room};}
      catch(error){db.rooms=db.rooms.filter(x=>x.id!==id);logger.error('Public room creation save failed:',error);return {error};}
    });
    if(result.conflict)return res.status(409).json({error:'اسم الغرفة مستخدم بالفعل'});
    if(result.limit)return res.status(400).json({error:'وصل الموقع إلى الحد الأعلى للغرف حالياً'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الغرفة على السيرفر. تحقق من صلاحية مجلد البيانات ثم أعد المحاولة.'});
    emitState();const {passwordHash: _passwordHash,pinnedBy: _pinnedBy,...publicRoom}=result.room;return res.json({ok:true,id:result.id,room:publicRoom});
  });

  app.post('/api/admin/room', requireAdmin, requirePermission('room_create'), parseOptionalRoomImage, validateUploadedContent('image'), async (req, res) => {
    const fail = (status, error) => {
      removeUploadedFile(req.file);
      return res.status(status).json({ error });
    };
    const body = req.body || {};
    if (req.file && !String(req.file.mimetype || '').startsWith('image/')) return fail(400, 'اختر صورة صالحة للغرفة');
    const pinnedInput = body.pinned;
    const pinned = pinnedInput === true || pinnedInput === 'true';
    if (pinnedInput !== undefined && ![true, false, 'true', 'false'].includes(pinnedInput)) return fail(400, 'إعداد تثبيت الغرفة غير صالح');
    if (pinned && !isOwner(req.user) && !hasPermission(req.user, 'room_pin')) return fail(403, 'ما عندك صلاحية تثبيت الغرف');
    const name = cleanName(body.name).slice(0, 40);
    const kind = body.kind === 'voice' ? 'voice' : body.kind === 'private' ? 'private' : 'public';
    if (name.length < 2) return fail(400, 'اسم الغرفة لازم يكون حرفين على الأقل');
    const likesRequired = Number(body.likesRequired ?? 0);
    if (!Number.isSafeInteger(likesRequired) || likesRequired < 0 || likesRequired > 1000000) return fail(400, 'عدد اللايكات المطلوب لازم يكون بين 0 و1000000');
    const micInput = body.micEnabled;
    if (micInput !== undefined && ![true, false, 'true', 'false'].includes(micInput)) return fail(400, 'إعداد تشغيل المايك غير صالح');
    const micEnabled = micInput === true || micInput === 'true' || kind === 'voice';
    const nameColor = String(body.nameColor || '#c91624');
    if (!/^#[0-9a-fA-F]{6}$/.test(nameColor)) return fail(400, 'لون اسم الغرفة غير صالح');
    const roomPassword = String(body.password || '');
    if (roomPassword.length > 128) return fail(400, 'كلمة مرور الغرفة لا تتجاوز 128 حرفاً');
    let passwordHash;
    if (roomPassword.trim()) {
      try { passwordHash = await bcrypt.hash(roomPassword, 12); }
      catch (error) {
        logger.error('Room creation password hash failed:', error.message);
        return fail(500, 'تعذر تجهيز كلمة مرور الغرفة');
      }
    }
    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'room_create')) return { forbidden: true };
      if (req.file && !isOwner(req.user) && !hasPermission(req.user, 'room_image_manage')) return { forbiddenImage: true };
      if (pinned && !isOwner(req.user) && !hasPermission(req.user, 'room_pin')) return { forbiddenPin: true };
      if (pinned) { const pinQuota = canPinFixedRoom(req.user, { pinned: false }); if (!pinQuota.ok) return { pinnedRoomLimit: pinQuota }; }
      if (db.rooms.length >= 250) return { limit: true };
      if (db.rooms.some(room => keyName(room.name) === keyName(name))) return { conflict: true };
      const id = 'r_' + crypto.randomBytes(5).toString('hex');
      const room = {
        id, name,
        desc: String(body.desc || 'غرفة جديدة').trim().slice(0, 160),
        welcomeMessage: String(body.welcomeMessage || '').trim().slice(0, 500),
        theme: body.theme === 'black' ? 'black' : 'red',
        nameColor,
        pinned,
        ...(pinned ? { pinnedBy: String(req.user.name || '') } : {}),
        likesRequired,
        ...(passwordHash ? { passwordHash } : {}),
        ...(req.file ? { image: '/uploads/' + req.file.filename } : {}),
        kind,
        micEnabled,
        mics: micEnabled ? Math.max(1, Math.min(20, Number(body.mics) || 5)) : 0,
        capacity: Math.max(2, Math.min(200, Number(body.capacity) || 50)),
        owner: req.user.name,
        created: Date.now()
      };
      db.rooms.push(room);
      try { await saveAsync(); return { id, room }; }
      catch (error) {
        db.rooms = db.rooms.filter(item => item.id !== id);
        logger.error('Admin room creation save failed:', error);
        return { error };
      }
    });
    if (result.forbidden || result.forbiddenImage || result.forbiddenPin) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: result.forbiddenImage ? 'ما عندك صلاحية إدارة صور الغرف' : result.forbiddenPin ? 'ما عندك صلاحية تثبيت الغرف' : 'ما عندك صلاحية لهذا الإجراء' });
    }
    if (result.pinnedRoomLimit) return fail(429, 'وصلت إلى الحد الأعلى للغرف الثابتة لهذه الرتبة');
    if (result.limit) return fail(400, 'وصل الموقع إلى الحد الأعلى للغرف حالياً');
    if (result.conflict) return fail(409, 'اسم الغرفة مستخدم بالفعل');
    if (result.error) return fail(500, 'تعذر حفظ الغرفة على السيرفر');
    emitState();
    const { passwordHash: _passwordHash, pinnedBy: _pinnedBy, ...publicRoom } = result.room;
    return res.json({ ok: true, id: result.id, room: publicRoom });
  });

  app.post('/api/admin/room/:id/lock',requireAdmin,requirePermission('room_lock'),async(req,res)=>{
    const password=String(req.body.password||'');
    if(password.length<1)return res.status(400).json({error:'اكتب باسورد الغرفة أولاً'});
    if(password.length>128)return res.status(400).json({error:'الباسورد طويل جداً'});
    const passwordHash=await bcrypt.hash(password,12);
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(x=>x.id===req.params.id);if(!room)return {missing:true};
      const previous=room.passwordHash;room.passwordHash=passwordHash;
      try{await saveAsync();return {locked:true};}
      catch(error){if(previous===undefined)delete room.passwordHash;else room.passwordHash=previous;logger.error('Room lock save failed:',error.message);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ قفل الغرفة'});
    emitState();return res.json({ok:true,locked:true});
  });

  app.delete('/api/admin/room/:id/lock',requireAdmin,requirePermission('room_lock'),async(req,res)=>{
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(x=>x.id===req.params.id);if(!room)return {missing:true};
      const previous=room.passwordHash;delete room.passwordHash;
      try{await saveAsync();return {unlocked:true};}
      catch(error){if(previous!==undefined)room.passwordHash=previous;logger.error('Room unlock save failed:',error.message);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ إزالة قفل الغرفة'});
    emitState();return res.json({ok:true,locked:false});
  });

  app.post('/api/admin/room/:id/image',requireAdmin,requirePermission('room_image_manage'),uploadImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'room_image_manage')){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة صور الغرف'});}
    const roomId=req.params.id,room=db.rooms.find(x=>x.id===roomId);
    if(!room){removeUploadedFile(req.file);return res.status(404).json({error:'الغرفة غير موجودة'});}
    if(!req.file||!req.file.mimetype.startsWith('image/')){removeUploadedFile(req.file);return res.status(400).json({error:'اختر صورة للغرفة'});}
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user)&&!hasPermission(req.user,'room_image_manage'))return {forbidden:true};
      const current=db.rooms.find(x=>x.id===roomId);if(!current)return {missing:true};
      const previous=current.image;current.image='/uploads/'+req.file.filename;
      try{await saveAsync();return {previous,room:current};}
      catch(error){current.image=previous;logger.error('Admin room image save failed:',error.message);return {error};}
    });
    if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة صور الغرف'});}
    if(result.missing){removeUploadedFile(req.file);return res.status(404).json({error:'الغرفة غير موجودة'});}
    if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ صورة الغرفة'});}
    if(result.previous?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.previous);
    emitState();return res.json({ok:true,image:result.room.image,room:result.room});
  });

  app.post('/api/rooms/:id/image',requireAuth,(req,res,next)=>{
    const room=db.rooms.find(x=>x.id===req.params.id);if(!room)return res.status(404).json({error:'الغرفة غير موجودة'});
    const owner=keyName(room.owner||'')===keyName(req.user.name||'');
    if(!owner&&!isOwner(req.user)&&!hasPermission(req.user,'room_image_manage'))return res.status(403).json({error:'صورة الغرفة يگدر يغيرها منشئ الغرفة أو من يملك صلاحية إدارة صور الغرف'});
    return next();
  },uploadImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    const roomId=req.params.id,initial=db.rooms.find(x=>x.id===roomId);
    if(!initial){removeUploadedFile(req.file);return res.status(404).json({error:'الغرفة غير موجودة'});}
    const allowed=keyName(initial.owner||'')===keyName(req.user.name||'')||isOwner(req.user)||hasPermission(req.user,'room_image_manage');
    if(!allowed){removeUploadedFile(req.file);return res.status(403).json({error:'صورة الغرفة يگدر يغيرها منشئ الغرفة أو من يملك صلاحية إدارة صور الغرف'});}
    if(!req.file||!req.file.mimetype.startsWith('image/')){removeUploadedFile(req.file);return res.status(400).json({error:'اختار ملف صورة صالح للغرفة'});}
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(x=>x.id===roomId);if(!room)return {missing:true};
      const owner=keyName(room.owner||'')===keyName(req.user.name||'');
      if(!owner&&!isOwner(req.user)&&!hasPermission(req.user,'room_image_manage'))return {forbidden:true};
      const previous=room.image;room.image='/uploads/'+req.file.filename;
      try{await saveAsync();return {previous,room};}
      catch(error){room.image=previous;logger.error('Public room image save failed:',error.message);return {error};}
    });
    if(result.missing||result.forbidden){removeUploadedFile(req.file);return res.status(result.missing?404:403).json({error:result.missing?'الغرفة غير موجودة':'صورة الغرفة يگدر يغيرها منشئ الغرفة أو من يملك صلاحية إدارة صور الغرف'});}
    if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ صورة الغرفة على السيرفر'});}
    if(result.previous?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.previous);
    emitState();return res.json({ok:true,image:result.room.image,room:result.room});
  });

  async function clearRoomImage(req,res){
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(x=>x.id===req.params.id);if(!room)return {missing:true};
      const oldImage=String(room.image||'');delete room.image;
      try{await saveAsync();return {oldImage,room};}
      catch(error){room.image=oldImage;logger.error('Room image reset save failed:',error);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ حذف الصورة؛ تحقق من صلاحية التخزين'});
    if(result.oldImage.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.oldImage);
    emitState();return res.json({ok:true,image:null,room:result.room});
  }
  app.delete('/api/admin/room/:id/image',requireAdmin,requirePermission('room_image_manage'),clearRoomImage);
  // POST fallback for hosting/proxies that block DELETE requests.
  app.post('/api/admin/room/:id/image/delete',requireAdmin,requirePermission('room_image_manage'),clearRoomImage);


  async function setRoomPinned(req,res,pinned){
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(item=>item.id===req.params.id);if(!room)return {missing:true};
      if(pinned&&room.pinned!==true){const pinQuota=canPinFixedRoom(req.user,room);if(!pinQuota.ok)return {pinnedRoomLimit:pinQuota};}
      const previous=room.pinned,previousPinnedBy=room.pinnedBy,hadPinnedBy=Object.prototype.hasOwnProperty.call(room,'pinnedBy');room.pinned=pinned;
      if(pinned)room.pinnedBy=String(req.user.name||'');else delete room.pinnedBy;
      try{await saveAsync();return {room};}
      catch(error){if(previous===undefined)delete room.pinned;else room.pinned=previous;if(hadPinnedBy)room.pinnedBy=previousPinnedBy;else delete room.pinnedBy;logger.error('Room pin update save failed:',error);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.pinnedRoomLimit)return res.status(429).json({error:'وصلت إلى الحد الأعلى للغرف الثابتة لهذه الرتبة',limit:result.pinnedRoomLimit.limit,used:result.pinnedRoomLimit.used});
    if(result.error)return res.status(500).json({error:'تعذر حفظ تثبيت الغرفة'});
    emitState();const {pinnedBy: _pinnedBy,...publicRoom}=result.room;return res.json({ok:true,pinned:result.room.pinned,room:publicRoom});
  }
  app.post('/api/admin/room/:id/pin',requireAdmin,requirePermission('room_pin'),(req,res)=>setRoomPinned(req,res,true));
  app.delete('/api/admin/room/:id/pin',requireAdmin,requirePermission('room_pin'),(req,res)=>setRoomPinned(req,res,false));

  app.patch('/api/admin/room/:id', requireAdmin, requirePermission('room_edit'), parseOptionalRoomImage, validateUploadedContent('image'), async (req, res) => {
    const body = req.body || {};
    const fail = (status, error) => {
      removeUploadedFile(req.file);
      return res.status(status).json({ error });
    };
    if (req.file && !String(req.file.mimetype || '').startsWith('image/')) return fail(400, 'اختر صورة صالحة للغرفة');
    if (body.theme !== undefined && !['black', 'red'].includes(String(body.theme || ''))) return fail(400, 'لون الغرفة غير صالح');
    if (body.kind !== undefined && !['public', 'private', 'voice'].includes(String(body.kind))) return fail(400, 'نوع الغرفة غير صالح');
    let micEnabled;
    if (body.micEnabled !== undefined) {
      if (![true, false, 'true', 'false'].includes(body.micEnabled)) return fail(400, 'إعداد تشغيل المايك غير صالح');
      micEnabled = body.micEnabled === true || body.micEnabled === 'true';
    }
    const nameColor = body.nameColor === undefined ? undefined : String(body.nameColor || '');
    if (nameColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(nameColor)) return fail(400, 'لون اسم الغرفة غير صالح');
    const likesRequired = body.likesRequired === undefined ? undefined : Number(body.likesRequired);
    if (likesRequired !== undefined && (!Number.isSafeInteger(likesRequired) || likesRequired < 0 || likesRequired > 1000000)) return fail(400, 'عدد اللايكات المطلوب لازم يكون بين 0 و1000000');
    const password = String(body.password || '');
    if (password.length > 128) return fail(400, 'كلمة مرور الغرفة لا تتجاوز 128 حرفاً');
    if (password.trim() && !isOwner(req.user) && !hasPermission(req.user, 'room_lock')) return fail(403, 'ما عندك صلاحية قفل الغرف');
    let passwordHash;
    if (password.trim()) {
      try { passwordHash = await bcrypt.hash(password, 12); }
      catch (error) {
        logger.error('Room edit password hash failed:', error.message);
        return fail(500, 'تعذر تجهيز كلمة مرور الغرفة');
      }
    }

    const roomId = req.params.id;
    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'room_edit')) return { forbiddenEdit: true };
      if (req.file && !isOwner(req.user) && !hasPermission(req.user, 'room_image_manage')) return { forbiddenImage: true };
      if (passwordHash && !isOwner(req.user) && !hasPermission(req.user, 'room_lock')) return { forbiddenLock: true };
      const room = db.rooms.find(item => item.id === roomId);
      if (!room) return { missing: true };
      const previous = { ...room };
      if (body.name !== undefined) {
        const name = cleanName(body.name).slice(0, 40);
        if (name.length < 2) return { invalidName: true };
        if (db.rooms.some(item => item.id !== room.id && keyName(item.name) === keyName(name))) return { duplicateName: true };
        room.name = name;
      }
      if (body.desc !== undefined) room.desc = String(body.desc).trim().slice(0, 160);
      if (body.welcomeMessage !== undefined) room.welcomeMessage = String(body.welcomeMessage || '').trim().slice(0, 500);
      if (body.theme !== undefined) room.theme = String(body.theme);
      if (body.kind !== undefined) room.kind = String(body.kind);
      if (micEnabled !== undefined) room.micEnabled = micEnabled;
      if (nameColor !== undefined) room.nameColor = nameColor;
      if (likesRequired !== undefined) room.likesRequired = likesRequired;
      if (body.capacity !== undefined) room.capacity = Math.max(2, Math.min(200, Number(body.capacity) || room.capacity));
      if (body.mics !== undefined && (room.kind === 'voice' || room.micEnabled === true)) {
        room.mics = room.micEnabled === true ? Math.max(1, Math.min(20, Number(body.mics) || room.mics || 5)) : 0;
      } else if (room.micEnabled === true && !Number(room.mics)) room.mics = 5;
      else if (room.micEnabled === false && room.kind !== 'voice') room.mics = 0;
      if (passwordHash) room.passwordHash = passwordHash;
      if (req.file) room.image = '/uploads/' + req.file.filename;
      try { await saveAsync(); return { room, previousImage: previous.image }; }
      catch (error) {
        Object.keys(room).forEach(key => delete room[key]);
        Object.assign(room, previous);
        logger.error('Room update save failed:', error);
        return { error };
      }
    });
    if (result.forbiddenEdit || result.forbiddenImage || result.forbiddenLock) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: result.forbiddenImage ? 'ما عندك صلاحية إدارة صور الغرف' : result.forbiddenLock ? 'ما عندك صلاحية قفل الغرف' : 'ما عندك صلاحية لهذا الإجراء' });
    }
    if (result.missing) return fail(404, 'الغرفة غير موجودة');
    if (result.invalidName) return fail(400, 'اسم الغرفة لازم يكون حرفين على الأقل');
    if (result.duplicateName) return fail(409, 'اسم الغرفة مستخدم بالفعل');
    if (result.error) return fail(500, 'تعذر حفظ تعديلات الغرفة');
    if (req.file && result.previousImage?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previousImage);
    emitState();
    const { passwordHash: _passwordHash, ...publicRoom } = result.room;
    return res.json({ ok: true, room: publicRoom });
  });

  app.delete('/api/admin/room/:id',requireAdmin,requirePermission('room_delete'),async(req,res)=>{
    const roomId=req.params.id;
    if(['public','voice'].includes(roomId))return res.status(400).json({error:'الغرفة الأساسية محمية ولا تحذف'});
    const result=await withChatPersistenceTransaction(async()=>{
      const index=db.rooms.findIndex(r=>r.id===roomId);if(index<0)return {missing:true};
      const [removed]=db.rooms.splice(index,1),hadBans=Object.prototype.hasOwnProperty.call(db.roomBans,roomId),oldBans=db.roomBans[roomId],hadMutes=Object.prototype.hasOwnProperty.call(db.roomMutes,roomId),oldMutes=db.roomMutes[roomId];
      delete db.roomBans[roomId];delete db.roomMutes[roomId];
      try{await saveAsync();return {removed};}
      catch(error){db.rooms.splice(index,0,removed);if(hadBans)db.roomBans[roomId]=oldBans;if(hadMutes)db.roomMutes[roomId]=oldMutes;logger.error('Room deletion save failed:',error);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ حذف الغرفة'});
    if(result.removed.image&&String(result.removed.image).startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.removed.image);
    clearDeletedRoomRuntime(roomId);emitState();return res.json({ok:true});
  });
}
module.exports={registerRoomAdministrationRoutes};
