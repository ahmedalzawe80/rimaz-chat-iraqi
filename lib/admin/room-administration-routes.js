'use strict';

function registerRoomAdministrationRoutes(app, d) {
  const {
    requireAuth, requireAdmin, db, cleanName, keyName, withChatPersistenceTransaction,
    saveAsync, crypto, bcrypt, uploadImage, validateUploadedContent, removeUploadedFile,
    removePublicUploadIfUnreferenced, isOwner, hasPermission, emitState, clearDeletedRoomRuntime,
    logger = console
  } = d;
  const requirePermission = permission => (req, res, next) => {
    if (isOwner(req.user) || hasPermission(req.user, permission)) return next();
    return res.status(403).json({ error: 'ما عندك صلاحية لهذا الإجراء' });
  };

  app.post('/api/rooms', requireAuth, async (req,res) => {
    const name=cleanName(req.body.name).slice(0,40), desc=String(req.body.desc||'غرفة جديدة').trim().slice(0,160);
    const kind=req.body.kind==='voice'?'voice':'public';
    if(name.length<2)return res.status(400).json({error:'اسم الغرفة لازم يكون حرفين على الأقل'});
    const result=await withChatPersistenceTransaction(async()=>{
      if(db.rooms.some(r=>keyName(r.name)===keyName(name)))return {conflict:true};
      if(db.rooms.length>=250)return {limit:true};
      const id='r_'+crypto.randomBytes(5).toString('hex'),room={id,name,desc:desc||'غرفة جديدة',kind,micEnabled,mics:micEnabled?Math.max(1,Math.min(20,Number(req.body.mics)||5)):0,capacity:Math.max(2,Math.min(200,Number(req.body.capacity)||50)),owner:req.user.name,created:Date.now()};
      db.rooms.push(room);
      try{await saveAsync();return {id,room};}
      catch(error){db.rooms=db.rooms.filter(x=>x.id!==id);logger.error('Public room creation save failed:',error);return {error};}
    });
    if(result.conflict)return res.status(409).json({error:'اسم الغرفة مستخدم بالفعل'});
    if(result.limit)return res.status(400).json({error:'وصل الموقع إلى الحد الأعلى للغرف حالياً'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الغرفة على السيرفر. تحقق من صلاحية مجلد البيانات ثم أعد المحاولة.'});
    emitState();const {passwordHash: _passwordHash,...publicRoom}=result.room;return res.json({ok:true,id:result.id,room:publicRoom});
  });

  app.post('/api/admin/room',requireAdmin,requirePermission('room_create'),async(req,res)=>{
    if(req.body.pinned===true&&!isOwner(req.user)&&!hasPermission(req.user,'room_pin'))return res.status(403).json({error:'ما عندك صلاحية تثبيت الغرف'});
    const name=cleanName(req.body.name).slice(0,40),kind=req.body.kind==='voice'?'voice':req.body.kind==='private'?'private':'public';
    if(name.length<2)return res.status(400).json({error:'اسم الغرفة لازم يكون حرفين على الأقل'});
    const likesRequired=Number(req.body.likesRequired??0);
    if(!Number.isSafeInteger(likesRequired)||likesRequired<0||likesRequired>1000000)return res.status(400).json({error:'عدد اللايكات المطلوب لازم يكون بين 0 و1000000'});
    if(req.body.micEnabled!==undefined&&typeof req.body.micEnabled!=='boolean')return res.status(400).json({error:'إعداد تشغيل المايك غير صالح'});
    const micEnabled=req.body.micEnabled===true||kind==='voice';
    const nameColor=String(req.body.nameColor||'#c91624');
    if(!/^#[0-9a-fA-F]{6}$/.test(nameColor))return res.status(400).json({error:'لون اسم الغرفة غير صالح'});
    const roomPassword=String(req.body.password||'');
    if(roomPassword.length>128)return res.status(400).json({error:'كلمة مرور الغرفة لا تتجاوز 128 حرفاً'});
    let passwordHash;
    if(roomPassword.trim()){
      try{passwordHash=await bcrypt.hash(roomPassword,12);}
      catch(error){logger.error('Room creation password hash failed:',error.message);return res.status(500).json({error:'تعذر تجهيز كلمة مرور الغرفة'});}
    }
    const result=await withChatPersistenceTransaction(async()=>{
      if(db.rooms.length>=250)return {limit:true};
      if(db.rooms.some(r=>keyName(r.name)===keyName(name)))return {conflict:true};
      const id='r_'+crypto.randomBytes(5).toString('hex'),room={id,name,desc:String(req.body.desc||'غرفة جديدة').trim().slice(0,160),welcomeMessage:String(req.body.welcomeMessage||'').trim().slice(0,500),theme:req.body.theme==='black'?'black':'red',nameColor,pinned:req.body.pinned===true,likesRequired,...(passwordHash?{passwordHash}:{}),kind,capacity:Math.max(2,Math.min(200,Number(req.body.capacity)||50)),mics:kind==='voice'?Math.max(1,Math.min(20,Number(req.body.mics)||5)):0,owner:req.user.name,created:Date.now()};
      db.rooms.push(room);
      try{await saveAsync();return {id,room};}
      catch(error){db.rooms=db.rooms.filter(item=>item.id!==id);logger.error('Admin room creation save failed:',error);return {error};}
    });
    if(result.limit)return res.status(400).json({error:'وصل الموقع إلى الحد الأعلى للغرف حالياً'});
    if(result.conflict)return res.status(409).json({error:'اسم الغرفة مستخدم بالفعل'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الغرفة على السيرفر'});
    emitState();const {passwordHash: _passwordHash,...publicRoom}=result.room;return res.json({ok:true,id:result.id,room:publicRoom});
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
      const previous=room.pinned;room.pinned=pinned;
      try{await saveAsync();return {room};}
      catch(error){if(previous===undefined)delete room.pinned;else room.pinned=previous;logger.error('Room pin update save failed:',error);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ تثبيت الغرفة'});
    emitState();return res.json({ok:true,pinned:result.room.pinned,room:result.room});
  }
  app.post('/api/admin/room/:id/pin',requireAdmin,requirePermission('room_pin'),(req,res)=>setRoomPinned(req,res,true));
  app.delete('/api/admin/room/:id/pin',requireAdmin,requirePermission('room_pin'),(req,res)=>setRoomPinned(req,res,false));

  app.patch('/api/admin/room/:id',requireAdmin,requirePermission('room_edit'),async(req,res)=>{
    const roomId=req.params.id;
    const result=await withChatPersistenceTransaction(async()=>{
      const room=db.rooms.find(x=>x.id===roomId);if(!room)return {missing:true};
      if(req.body.theme!==undefined&&!['black','red'].includes(String(req.body.theme||'')))return {invalidTheme:true};
      if(req.body.kind!==undefined&&!['public','private','voice'].includes(String(req.body.kind)))return {invalidKind:true};
      if(req.body.micEnabled!==undefined&&typeof req.body.micEnabled!=='boolean')return {invalidMicEnabled:true};
      const nameColor=req.body.nameColor===undefined?undefined:String(req.body.nameColor||'');
      if(nameColor!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(nameColor))return {invalidNameColor:true};
      const likesRequired=req.body.likesRequired===undefined?undefined:Number(req.body.likesRequired);
      if(likesRequired!==undefined&&(!Number.isSafeInteger(likesRequired)||likesRequired<0||likesRequired>1000000))return {invalidLikesRequired:true};
      const previous={...room};
      if(req.body.name!==undefined){const name=cleanName(req.body.name).slice(0,40);if(name.length<2)return {invalidName:true};if(db.rooms.some(item=>item.id!==room.id&&keyName(item.name)===keyName(name)))return {duplicateName:true};room.name=name;}
      if(req.body.desc!==undefined)room.desc=String(req.body.desc).trim().slice(0,160);
      if(req.body.welcomeMessage!==undefined)room.welcomeMessage=String(req.body.welcomeMessage||'').trim().slice(0,500);
      if(req.body.theme!==undefined)room.theme=String(req.body.theme);
      if(req.body.kind!==undefined)room.kind=String(req.body.kind);
      if(req.body.micEnabled!==undefined)room.micEnabled=req.body.micEnabled;
      if(nameColor!==undefined)room.nameColor=nameColor;
      if(likesRequired!==undefined)room.likesRequired=likesRequired;
      if(req.body.capacity!==undefined)room.capacity=Math.max(2,Math.min(200,Number(req.body.capacity)||room.capacity));
      if(req.body.mics!==undefined&&(room.kind==='voice'||room.micEnabled===true))room.mics=room.micEnabled===true?Math.max(1,Math.min(20,Number(req.body.mics)||room.mics||5)):0;
      else if(req.body.micEnabled===true&&!Number(room.mics))room.mics=5;
      else if(req.body.micEnabled===false&&room.kind!=='voice')room.mics=0;
      try{await saveAsync();return {room};}
      catch(error){Object.keys(room).forEach(key=>delete room[key]);Object.assign(room,previous);logger.error('Room update save failed:',error);return {error};}
    });
    if(result.missing)return res.status(404).json({error:'الغرفة غير موجودة'});
    if(result.invalidName)return res.status(400).json({error:'اسم الغرفة لازم يكون حرفين على الأقل'});
    if(result.duplicateName)return res.status(409).json({error:'اسم الغرفة مستخدم بالفعل'});
    if(result.invalidTheme)return res.status(400).json({error:'لون الغرفة غير صالح'});
    if(result.invalidKind)return res.status(400).json({error:'نوع الغرفة غير صالح'});
    if(result.invalidMicEnabled)return res.status(400).json({error:'إعداد تشغيل المايك غير صالح'});
    if(result.invalidNameColor)return res.status(400).json({error:'لون اسم الغرفة غير صالح'});
    if(result.invalidLikesRequired)return res.status(400).json({error:'عدد اللايكات المطلوب لازم يكون بين 0 و1000000'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ تعديلات الغرفة'});
    emitState();return res.json({ok:true,room:result.room});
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
