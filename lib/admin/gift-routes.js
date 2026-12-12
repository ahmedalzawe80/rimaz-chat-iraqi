'use strict';

function countGifImageFrames(buffer){try{if(!Buffer.isBuffer(buffer)||buffer.length<14||!/^GIF8[79]a$/.test(buffer.subarray(0,6).toString('ascii')))return 0;let offset=13;const packed=buffer[10];if(packed&0x80)offset+=3*(1<<((packed&7)+1));let frames=0,guard=0;while(offset<buffer.length&&guard++<10000){const marker=buffer[offset++];if(marker===0x3B)break;if(marker===0x21){if(offset>=buffer.length)return 0;const label=buffer[offset++];if(label===0xF9){if(offset>=buffer.length)return 0;const size=buffer[offset++];offset+=size;if(buffer[offset]===0)offset++;}else{while(offset<buffer.length){const size=buffer[offset++];if(size===0)break;offset+=size;}}continue;}if(marker===0x2C){if(offset+9>buffer.length)return 0;const imagePacked=buffer[offset+8];offset+=9;if(imagePacked&0x80)offset+=3*(1<<((imagePacked&7)+1));if(offset>=buffer.length)return 0;offset++;while(offset<buffer.length){const size=buffer[offset++];if(size===0)break;offset+=size;}frames++;continue;}return 0;}return frames;}catch{return 0;}}

function registerGiftRoutes(app, deps) {
  const {
    requireAdmin, requireAuth, siteModuleEnabled, hasPermission, accountKey,
    denyHigherRankTarget, higherRankTargetError, cleanName, getUser, getGuest, isOwnerName, isOwner, keyName,
    db, crypto, withChatPersistenceTransaction, profile,
    saveAsync, emitToUser, displayName, roleOf, io, emitState,
    uploadSmallImage, validateUploadedContent, fs, path, UP_DIR,
    removeUploadedFile, removePublicUploadIfUnreferenced, consumeDailyRankQuota, logger = console
  } = deps;

  app.post('/api/admin/gift',requireAdmin,requireAuth,async(req,res)=>{
    if(!siteModuleEnabled('gifts'))return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});
    if(!hasPermission(req.user,'gifts'))return res.status(403).json({error:'ما عندك صلاحية إرسال الهدايا'});
    const n=accountKey(req.body.name);if(denyHigherRankTarget(req.user,n,res))return;
    const gift=cleanName(req.body.gift||'هدية');if(!getUser(n)&&!getGuest(n))return res.status(404).json({error:'المستخدم غير موجود'});
    if(isOwnerName(n))return res.status(403).json({error:'حساب صاحب الموقع محمي من الهدايا الإدارية'});
    const giftId=String(req.body.giftId||'').trim().slice(0,120),category=String(req.body.category||'gift')==='vip'?'vip':'gift';
    const sourceCatalog=category==='vip'?(db.vipGiftCatalog||[]):(db.giftCatalog||[]),catalogItem=sourceCatalog.find(x=>String(x.id||'')===giftId);
    if(!catalogItem)return res.status(400).json({error:'الهدية غير موجودة في كتالوج '+(category==='vip'?'VIP':'الهدايا')+' الحالي'});
    const giftIcon=String(catalogItem.icon||'🎁').trim().slice(0,24)||'🎁',giftImage=String(catalogItem.image||'').startsWith('/')?String(catalogItem.image):'';
    const record={id:crypto.randomBytes(8).toString('hex'),gift,giftIcon,giftId,giftImage,category,from:req.user.name,at:Date.now()};
    const result=await withChatPersistenceTransaction(async()=>{
      if(!siteModuleEnabled('gifts'))return {disabled:true};
      if(!hasPermission(req.user,'gifts'))return {forbidden:true};
      const currentTarget=getUser(n)||getGuest(n);
      if(!currentTarget)return {missing:true};
      if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return {higherRank:true};
      if(isOwnerName(n)||isOwner({name:n,role:currentTarget.role}))return {protected:true};
      const currentCatalog=category==='vip'?(db.vipGiftCatalog||[]):(db.giftCatalog||[]);
      const currentItem=currentCatalog.find(x=>String(x.id||'')===giftId);
      if(!currentItem)return {catalogMissing:true};
      record.gift=cleanName(currentItem.name||gift||'هدية');
      record.giftIcon=String(currentItem.icon||'🎁').trim().slice(0,24)||'🎁';
      record.giftImage=String(currentItem.image||'').startsWith('/')?String(currentItem.image):'';
      const quota=typeof consumeDailyRankQuota==='function'?consumeDailyRankQuota(req.user,'giftsDaily'):{ok:true,rollback(){}};
      if(!quota.ok)return {quotaExceeded:quota};
      const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles,n),p=profile(n),previousGifts=p.gifts;
      p.gifts=[record];
      try{await saveAsync();return {profile:p,quota};}
      catch(error){quota.rollback?.();if(previousGifts===undefined)delete p.gifts;else p.gifts=previousGifts;if(!hadProfile)delete db.profiles[n];logger.error('Admin gift send save failed:',error.message);return {error};}
    });
    if(result.disabled)return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});
    if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية إرسال الهدايا'});
    if(result.missing)return res.status(404).json({error:'المستخدم غير موجود'});
    if(result.higherRank)return res.status(403).json({error:'لا يمكنك إرسال هدية إدارية لعضو رتبته أعلى منك'});
    if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي من الهدايا الإدارية'});
    if(result.catalogMissing)return res.status(409).json({error:'تغير كتالوج الهدايا؛ حدّث القائمة وحاول مجدداً'});
    if(result.quotaExceeded)return res.status(429).json({error:'استنفدت حصة الهدايا اليومية لهذه الرتبة',limit:result.quotaExceeded.limit,used:result.quotaExceeded.used});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الهدية'});
    emitToUser(n,'gift',{name:n,gift:record.gift,giftIcon:record.giftIcon,giftId,giftImage:record.giftImage,from:req.user.name,fromDisplayName:displayName(req.user.name),fromProfile:profile(req.user.name),fromRole:roleOf(req.user)});
    io.emit('profile-changed',{name:n,profile:result.profile});emitState();return res.json({ok:true,gift:record.gift,giftIcon:record.giftIcon,giftId,giftImage:record.giftImage});
  });
  app.post('/api/admin/gift/delete',requireAdmin,requireAuth,async(req,res)=>{
    try{
      if(!hasPermission(req.user,'gifts'))return res.status(403).json({error:'ما عندك صلاحية حذف الهدايا'});
      const n=accountKey(req.body.name),target=getUser(n)||getGuest(n);if(denyHigherRankTarget(req.user,n,res))return;
      if(!target)return res.status(404).json({error:'المستخدم غير موجود'});
      if((isOwnerName(n)||isOwner({name:n,role:target.role}))&&!(isOwner(req.user)&&keyName(req.user.name)===keyName(n)))return res.status(403).json({error:'حساب صاحب الموقع محمي من حذف الهدايا بواسطة الآخرين'});
      const result=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(req.user,'gifts'))return {forbidden:true};
        const currentTarget=getUser(n)||getGuest(n);
        if(!currentTarget)return {missingTarget:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return {higherRank:true};
        if((isOwnerName(n)||isOwner({name:n,role:currentTarget.role}))&&!(isOwner(req.user)&&keyName(req.user.name)===keyName(n)))return {protected:true};
        const p=db.profiles[n];if(!p||!Array.isArray(p.gifts)||!p.gifts.length)return {missing:true};
        let index=-1;const requestedId=String(req.body.giftId||'');
        if(requestedId)index=p.gifts.findIndex(g=>String(g.id||'')===requestedId);
        if(index<0&&req.body.gift&&req.body.from!==undefined){const gift=String(req.body.gift),from=String(req.body.from||''),at=Number(req.body.at)||0;index=p.gifts.findIndex(g=>String(g.gift||'')===gift&&String(g.from||'')===from&&Number(g.at||0)===at);}
        if(index<0&&!requestedId&&req.body.gift===undefined&&Number.isInteger(Number(req.body.index)))index=Number(req.body.index);
        if(!Number.isInteger(index)||index<0||index>=p.gifts.length)return {missing:true};
        const previousGifts=p.gifts.slice(),removed=p.gifts.splice(index,1)[0];
        try{await saveAsync();return {removed,profile:p};}
        catch(error){p.gifts=previousGifts;logger.error('Gift deletion save failed:',error.message);return {error};}
      });
      if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية حذف الهدايا'});
      if(result.missingTarget)return res.status(404).json({error:'المستخدم غير موجود'});
      if(result.higherRank)return res.status(403).json({error:'لا يمكنك حذف هدايا عضو رتبته أعلى منك'});
      if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي من حذف الهدايا بواسطة الآخرين'});
      if(result.missing)return res.status(404).json({error:'الهدية المحددة غير موجودة. حدّث النافذة وافتحها من جديد.'});
      if(result.error)return res.status(500).json({error:'تعذر حفظ حذف الهدية'});
      io.emit('profile-changed',{name:n,profile:result.profile});emitState();return res.json({ok:true,removed:result.removed,profile:result.profile});
    }catch(err){logger.error('gift-delete failed:',err);return res.status(500).json({error:'تعذر حذف الهدية من الخادم. راجع سجل الخادم.'});}
  });
  
  app.post('/api/admin/gifts/catalog/upload',requireAdmin,(req,res,next)=>requireAuth(req,res,()=>{if(!siteModuleEnabled('gifts'))return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});if(!hasPermission(req.user,'gift_catalog_manage'))return res.status(403).json({error:'ما عندك صلاحية تعديل كتالوج الهدايا'});return next();}),uploadSmallImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    try{
      if(!siteModuleEnabled('gifts')){removeUploadedFile(req.file);return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});}
      if(!hasPermission(req.user,'gift_catalog_manage')){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية تعديل كتالوج الهدايا'});}
      const assetType=String(req.body.assetType||'animated')==='icon'?'icon':'animated';
      const acceptedIconMime=/^image\/(png|jpeg|webp)$/i.test(String(req.file?.mimetype||''));
      if(!req.file||(assetType==='icon'?!acceptedIconMime:req.file.mimetype!=='image/gif')){removeUploadedFile(req.file);return res.status(400).json({error:assetType==='icon'?'ارفع أيقونة PNG أو JPG أو WEBP':'ارفع ملف GIF متحرك فقط'});}
      if(assetType==='animated'){
        const gifBytes=await fs.promises.readFile(path.join(UP_DIR,req.file.filename)),gifFrames=countGifImageFrames(gifBytes);
        if(gifFrames<2){removeUploadedFile(req.file);return res.status(400).json({error:'ملف GIF لازم يحتوي على إطارين أو أكثر حتى يكون متحركاً'});}
      }
      const name=cleanName(req.body.name||(assetType==='icon'?'أيقونة هدية':'')).slice(0,40);if(!name){removeUploadedFile(req.file);return res.status(400).json({error:'اكتب اسم الهدية'});}
      const category=String(req.body.category||'gift')==='vip'?'vip':'gift',catalogKey=category==='vip'?'vipGiftCatalog':'giftCatalog';
      const item={id:crypto.randomUUID(),name,icon:String(req.body.icon||(category==='vip'?'👑':'🎁')).slice(0,24),image:'/uploads/'+req.file.filename,assetType,price:0,builtin:false,category,createdAt:Date.now()};
      const result=await withChatPersistenceTransaction(async()=>{
        if(!siteModuleEnabled('gifts'))return {disabled:true};
        if(!hasPermission(req.user,'gift_catalog_manage'))return {forbidden:true};
        const previous=db[catalogKey],target=Array.isArray(previous)?previous:[];
        if(target.length>=200)return {limit:true};
        db[catalogKey]=[...target,item];
        try{await saveAsync();return {count:db[catalogKey].length};}
        catch(error){if(previous===undefined)delete db[catalogKey];else db[catalogKey]=previous;logger.error('Gift GIF upload failed:',error.message);return {error};}
      });
      if(result.disabled){removeUploadedFile(req.file);return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});}
      if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية تعديل كتالوج الهدايا'});}
      if(result.limit){removeUploadedFile(req.file);return res.status(400).json({error:'وصلت للحد الأعلى وهو 200 هدية'});}
      if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ الهدية المتحركة'});}
      return res.json({ok:true,gift:item,count:result.count,category});
    }catch(error){logger.error('Gift GIF upload failed:',error);removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ الهدية المتحركة'});}
  });
  app.post('/api/admin/gifts/catalog/delete',requireAdmin,async(req,res)=>{
    if(!siteModuleEnabled('gifts'))return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});
    if(!hasPermission(req.user,'gift_catalog_manage'))return res.status(403).json({error:'ما عندك صلاحية تعديل كتالوج الهدايا'});
    const category=String(req.body.category||'gift')==='vip'?'vip':'gift',catalogKey=category==='vip'?'vipGiftCatalog':'giftCatalog',id=String(req.body.id||'');
    const result=await withChatPersistenceTransaction(async()=>{
      if(!siteModuleEnabled('gifts'))return {disabled:true};
      if(!hasPermission(req.user,'gift_catalog_manage'))return {forbidden:true};
      const catalog=db[catalogKey];if(!Array.isArray(catalog))return {missing:true};
      const index=id?catalog.findIndex(g=>String(g.id)===id):Number(req.body.index);
      if(!Number.isInteger(index)||index<0||index>=catalog.length)return {missing:true};
      const removed=catalog[index],previous=catalog;
      db[catalogKey]=catalog.filter((_,i)=>i!==index);
      try{await saveAsync();return {removed,count:db[catalogKey].length};}
      catch(error){db[catalogKey]=previous;logger.error('Gift catalogue deletion failed:',error.message);return {error};}
    });
    if(result.disabled)return res.status(403).json({error:'الهدايا متوقفة من إدارة الموقع'});
    if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية تعديل كتالوج الهدايا'});
    if(result.missing)return res.status(404).json({error:'الهدية المحددة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ حذف الهدية'});
    if(result.removed?.image?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.removed.image);
    return res.json({ok:true,removed:result.removed,count:result.count,category});
  });
  app.post('/api/admin/gift-vip',requireAdmin,requireAuth,async(req,res)=>{
    if(!hasPermission(req.user,'vip'))return res.status(403).json({error:'ما عندك صلاحية منح VIP'});
    const n=accountKey(req.body.name);if(denyHigherRankTarget(req.user,n,res))return;
    const target=getUser(n)||getGuest(n);if(!target)return res.status(404).json({error:'المستخدم غير موجود'});
    if(isOwnerName(n)||isOwner({name:n,role:target.role}))return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    const days=Number(req.body.durationDays??1);if(!Number.isInteger(days)||days<1||days>365)return res.status(400).json({error:'مدة VIP يجب أن تكون من يوم إلى 365 يوم'});
    // VIP is an independent gift entitlement and may coexist with a super rank.
    const result=await withChatPersistenceTransaction(async()=>{
      if(!hasPermission(req.user,'vip'))return {forbidden:true};
      const currentTarget=getUser(n)||getGuest(n);
      if(!currentTarget)return {missing:true};
      if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return {higherRank:true};
      if(isOwnerName(n)||isOwner({name:n,role:currentTarget.role}))return {protected:true};
      const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles,n),p=profile(n),previous={...p};
      p.vipGrantedAt=Date.now();p.vipGrantedBy=req.user.name;p.vipManualUntil=Date.now()+days*24*60*60*1000;
      try{await saveAsync();return {profile:p};}
      catch(error){if(hadProfile){for(const key of Object.keys(p))delete p[key];Object.assign(p,previous);}else delete db.profiles[n];logger.error('VIP grant save failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية منح VIP'});
    if(result.missing)return res.status(404).json({error:'المستخدم غير موجود'});
    if(result.higherRank)return res.status(403).json({error:'لا يمكنك منح VIP لعضو رتبته أعلى منك'});
    if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ عضوية VIP'});
    emitToUser(n,'vip-changed',{name:n,vipUntil:result.profile.vipManualUntil,from:req.user.name});
    emitToUser(n,'admin-action-notice',{title:'👑 عضوية VIP',text:'منحك '+req.user.name+' عضوية VIP لمدة '+days+' يوم'});
    io.emit('profile-changed',{name:n,profile:result.profile});emitState();
    return res.json({ok:true,vipUntil:result.profile.vipManualUntil,durationDays:days});
  });
  app.post('/api/admin/vip/:name/revoke',requireAdmin,async(req,res)=>{
    if(!hasPermission(req.user,'vip'))return res.status(403).json({error:'ما عندك صلاحية إدارة VIP'});
    const n=accountKey(req.params.name);if(denyHigherRankTarget(req.user,n,res))return;
    if(isOwnerName(n))return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    const target=getUser(n)||getGuest(n);if(!target)return res.status(404).json({error:'العضو غير موجود'});
    const result=await withChatPersistenceTransaction(async()=>{
      if(!hasPermission(req.user,'vip'))return {forbidden:true};
      const currentTarget=getUser(n)||getGuest(n);
      if(!currentTarget)return {missing:true};
      if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return {higherRank:true};
      if(isOwnerName(n)||isOwner({name:n,role:currentTarget.role}))return {protected:true};
      const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles,n),p=profile(n),previous={...p};
      delete p.vipManualUntil;if(!p.vipSubscriptionId)delete p.vipUntil;delete p.vipGrantedAt;delete p.vipGrantedBy;
      try{await saveAsync();return {profile:p};}
      catch(error){if(hadProfile){for(const key of Object.keys(p))delete p[key];Object.assign(p,previous);}else delete db.profiles[n];logger.error('VIP revoke save failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية إدارة VIP'});
    if(result.missing)return res.status(404).json({error:'العضو غير موجود'});
    if(result.higherRank)return res.status(403).json({error:'لا يمكنك إزالة VIP عن عضو رتبته أعلى منك'});
    if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ إزالة VIP'});
    emitToUser(n,'vip-changed',{name:n,vipUntil:0,from:req.user.name});io.emit('profile-changed',{name:n,profile:result.profile});emitState();return res.json({ok:true});
  });
  
}

module.exports = { registerGiftRoutes, countGifImageFrames };
