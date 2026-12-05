'use strict';

function registerMemberDecorationRoutes(app, dependencies) {
  const {
    requireAdmin, isOwner, hasPermission, canManageRankArt,
    RANK_PERMISSION_PROFILES, rankDefinition, db, cleanName, removeUploadedFile,
    uploadSmallImage, validateUploadedContent, crypto, withChatPersistenceTransaction,
    saveAsync, logger = console, io, removePublicUploadIfUnreferenced, emitState,
    uploadImage, accountKey, getUser, getGuest, isOwnerName,
    notifyOwnerProtectedAttempt, denyHigherRankTarget, profile
  } = dependencies;

  const rankArtItem = id => (db.rankArtCatalog || []).find(item => String(item.id) === String(id)) || null;
  const canManageChatBanners = user => isOwner(user)||hasPermission(user,'chat_banners_manage');

  app.get('/api/admin/rank-art',requireAdmin,(req,res)=>{
   if(!canManageRankArt(req.user))return res.status(403).json({error:'ما عندك صلاحية إدارة زخارف الرتب'});
   res.set('Cache-Control','no-store');
   res.json({items:(db.rankArtCatalog||[]).map(x=>({id:x.id,name:x.name,image:x.image,mime:x.mime})),ranks:(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).map(r=>({id:r.id,name:r.name,artId:r.artId||'',artUrl:r.artUrl||''}))});
  });
  app.post('/api/admin/rank-art/upload',requireAdmin,(req,res,next)=>{if(!hasPermission(req.user,'rank_art_manage'))return res.status(403).json({error:'ما عندك صلاحية إضافة أشكال للرتب'});next();},uploadSmallImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    try{
      if(!hasPermission(req.user,'rank_art_manage')){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إضافة أشكال للرتب'});}
      if(!req.file||!['image/gif','image/png','image/jpeg','image/webp'].includes(String(req.file.mimetype||''))){removeUploadedFile(req.file);return res.status(400).json({error:'ارفع GIF أو PNG أو JPG أو WEBP'});}
      const name=String(req.body?.name||'').trim().slice(0,50)||'شكل رتبة جديد';
      const item={id:crypto.randomUUID(),name,image:'/uploads/'+req.file.filename,mime:req.file.mimetype,createdAt:Date.now(),by:cleanName(req.user.name)};
      const result=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(req.user,'rank_art_manage'))return {forbidden:true};
        const previous=db.rankArtCatalog;
        if((previous||[]).length>=300)return {limit:true};
        db.rankArtCatalog=[...(previous||[]),item];
        try{await saveAsync();return {ok:true};}
        catch(error){if(previous===undefined)delete db.rankArtCatalog;else db.rankArtCatalog=previous;console.error('Rank artwork upload failed:',error.message);return {error};}
      });
      if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إضافة أشكال للرتب'});}
      if(result.limit){removeUploadedFile(req.file);return res.status(400).json({error:'وصلت مكتبة الأشكال إلى 300 ملف'});}
      if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ شكل الرتبة'});}
      return res.json({ok:true,item:{id:item.id,name:item.name,image:item.image,mime:item.mime}});
    }catch(error){console.error('Rank artwork upload failed:',error);removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ شكل الرتبة'});}
  });
  app.put('/api/admin/rank-art/assign',requireAdmin,async(req,res)=>{
    if(!hasPermission(req.user,'rank_art_manage'))return res.status(403).json({error:'ما عندك صلاحية ربط أشكال الرتب'});
    const rank=String(req.body?.rank||''),artId=String(req.body?.artId||'');if(!RANK_PERMISSION_PROFILES.includes(rank))return res.status(400).json({error:'اختر رتبة من الرتب السبع'});
    const definition=rankDefinition(rank);if(!definition)return res.status(404).json({error:'الرتبة غير موجودة'});
    const item=artId?rankArtItem(artId):null;if(artId&&!item)return res.status(404).json({error:'الشكل المحدد غير موجود'});
    const result=await withChatPersistenceTransaction(async()=>{
      const old={artId:definition.artId,artUrl:definition.artUrl};if(item){definition.artId=item.id;definition.artUrl=item.image;}else{delete definition.artId;delete definition.artUrl;}
      try{await saveAsync();return {ok:true};}
      catch(error){if(old.artId!==undefined)definition.artId=old.artId;else delete definition.artId;if(old.artUrl!==undefined)definition.artUrl=old.artUrl;else delete definition.artUrl;console.error('Rank artwork assignment failed:',error.message);return {error};}
    });
    if(result.error)return res.status(500).json({error:'تعذر حفظ شكل الرتبة'});
    io.emit('rank-art-updated',{rank,artUrl:item?.image||''});return res.json({ok:true,rank,artId:item?.id||'',artUrl:item?.image||''});
  });
  app.delete('/api/admin/rank-art/:id',requireAdmin,async(req,res)=>{
    if(!hasPermission(req.user,'rank_art_manage'))return res.status(403).json({error:'ما عندك صلاحية حذف أشكال الرتب'});
    const id=String(req.params.id||'');
    const result=await withChatPersistenceTransaction(async()=>{
      const catalog=Array.isArray(db.rankArtCatalog)?db.rankArtCatalog:[],index=catalog.findIndex(x=>String(x.id)===id);if(index<0)return {missing:true};
      const item=catalog[index],previousCatalog=db.rankArtCatalog,oldRanks=(db.rankDefinitions||[]).map(r=>({r,artId:r.artId,artUrl:r.artUrl})),oldProfiles=Object.entries(db.profiles||{}).map(([name,p])=>({name,customDecorationId:p.customDecorationId,customDecorationImage:p.customDecorationImage,customDecorationName:p.customDecorationName}));
      db.rankArtCatalog=catalog.filter(x=>String(x.id)!==id);
      for(const rank of db.rankDefinitions||[])if(String(rank.artId||'')===id){delete rank.artId;delete rank.artUrl;}
      for(const profileData of Object.values(db.profiles||{}))if(String(profileData.customDecorationId||'')===id){delete profileData.customDecorationId;delete profileData.customDecorationImage;delete profileData.customDecorationName;}
      try{await saveAsync();return {item,ranks:oldRanks};}
      catch(error){
        if(previousCatalog===undefined)delete db.rankArtCatalog;else db.rankArtCatalog=previousCatalog;
        for(const x of oldRanks){if(x.artId!==undefined)x.r.artId=x.artId;else delete x.r.artId;if(x.artUrl!==undefined)x.r.artUrl=x.artUrl;else delete x.r.artUrl;}
        for(const x of oldProfiles){const p=db.profiles[x.name];if(!p)continue;for(const k of ['customDecorationId','customDecorationImage','customDecorationName'])if(x[k]!==undefined)p[k]=x[k];else delete p[k];}
        console.error('Rank artwork deletion failed:',error.message);return {error};
      }
    });
    if(result.missing)return res.status(404).json({error:'الشكل غير موجود'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ حذف الشكل'});
    if(result.item.image?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.item.image);
    io.emit('rank-art-updated',{deleted:id,ranks:(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).map(r=>({id:r.id,artUrl:r.artUrl||''}))});
    return res.json({ok:true,deleted:id});
  });
  // Chat/rank banners are independent from the small rank artwork library and personal profile banners.
  app.get('/api/admin/chat-banners',requireAdmin,(req,res)=>{
   if(!canManageChatBanners(req.user))return res.status(403).json({error:'ما عندك صلاحية إدارة بنرات الدردشة'});
   res.set('Cache-Control','no-store');
   res.json({ranks:(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).slice().sort((a,b)=>Number(b.level)-Number(a.level)).map(r=>({id:r.id,name:r.name,bannerUrl:r.bannerUrl||'',bannerName:r.bannerName||''}))});
  });
  app.post('/api/admin/chat-banners/:rank',requireAdmin,(req,res,next)=>{if(!canManageChatBanners(req.user))return res.status(403).json({error:'ما عندك صلاحية إدارة بنرات الدردشة'});next();},uploadImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    if(!canManageChatBanners(req.user)){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة بنرات الدردشة'});}
    const rank=String(req.params.rank||''),definition=rankDefinition(rank);
    if(!definition){removeUploadedFile(req.file);return res.status(400).json({error:'اختر رتبة صحيحة من الرتب السبع'});}
    if(!req.file||!['image/gif','image/png','image/jpeg','image/webp'].includes(String(req.file.mimetype||''))){removeUploadedFile(req.file);return res.status(400).json({error:'ارفع صورة GIF أو PNG أو JPG أو WEBP'});}
    const nextUrl='/uploads/'+req.file.filename,nextName=String(req.body?.name||'').trim().slice(0,50)||definition.name;
    const result=await withChatPersistenceTransaction(async()=>{
      if(!canManageChatBanners(req.user))return {forbidden:true};
      const previous={url:definition.bannerUrl,name:definition.bannerName};definition.bannerUrl=nextUrl;definition.bannerName=nextName;
      try{await saveAsync();return {previous};}
      catch(error){if(previous.url!==undefined)definition.bannerUrl=previous.url;else delete definition.bannerUrl;if(previous.name!==undefined)definition.bannerName=previous.name;else delete definition.bannerName;console.error('Chat rank banner save failed:',error.message);return {error};}
    });
    if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة بنرات الدردشة'});}
    if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ بنر الرتبة'});}
    if(result.previous.url?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.previous.url);
    const ranks=(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).map(r=>({id:r.id,name:r.name,bannerUrl:r.bannerUrl||'',bannerName:r.bannerName||''}));
    io.emit('rank-banners-updated',{rank,bannerUrl:definition.bannerUrl,bannerName:definition.bannerName,ranks});emitState();
    return res.json({ok:true,rank,bannerUrl:definition.bannerUrl,bannerName:definition.bannerName});
  });
  app.delete('/api/admin/chat-banners/:rank',requireAdmin,async(req,res)=>{
    if(!canManageChatBanners(req.user))return res.status(403).json({error:'ما عندك صلاحية إدارة بنرات الدردشة'});
    const rank=String(req.params.rank||''),definition=rankDefinition(rank);if(!definition)return res.status(400).json({error:'اختر رتبة صحيحة من الرتب السبع'});
    const result=await withChatPersistenceTransaction(async()=>{
      const previous={url:definition.bannerUrl,name:definition.bannerName};delete definition.bannerUrl;delete definition.bannerName;
      try{await saveAsync();return {previous};}
      catch(error){if(previous.url!==undefined)definition.bannerUrl=previous.url;if(previous.name!==undefined)definition.bannerName=previous.name;console.error('Chat rank banner deletion failed:',error.message);return {error};}
    });
    if(result.error)return res.status(500).json({error:'تعذر حذف بنر الرتبة'});
    if(result.previous.url?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.previous.url);
    const ranks=(db.rankDefinitions||[]).filter(r=>RANK_PERMISSION_PROFILES.includes(r.id)).map(r=>({id:r.id,bannerUrl:r.bannerUrl||'',bannerName:r.bannerName||''}));
    io.emit('rank-banners-updated',{rank,bannerUrl:'',bannerName:'',ranks});emitState();return res.json({ok:true,rank});
  });
  // An admin-assigned member banner is separate from self-service personal banners and rank banners.
  const canManageMemberBanner = user => isOwner(user) || hasPermission(user, 'member_banner_manage');
  app.post('/api/admin/member-banner/:name',requireAdmin,(req,res,next)=>{
    if(!canManageMemberBanner(req.user))return res.status(403).json({error:'ما عندك صلاحية رفع بنر عضو'});
    next();
  },uploadImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    try{
      if(!canManageMemberBanner(req.user)){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية رفع بنر عضو'});}
      if(!req.file||!['image/gif','image/png','image/jpeg','image/webp'].includes(String(req.file.mimetype||''))){removeUploadedFile(req.file);return res.status(400).json({error:'ارفع GIF أو PNG أو JPG أو WEBP'});}
      const name=accountKey(cleanName(req.params.name||''));
      const target=getUser(name)||getGuest(name);
      if(!name||!target){removeUploadedFile(req.file);return res.status(404).json({error:'العضو غير موجود'});}
      if(isOwnerName(name)||isOwner({name,role:target.role})){
        if(!isOwner(req.user))notifyOwnerProtectedAttempt(req.user,'تغيير بنر حساب صاحب الموقع');
        removeUploadedFile(req.file);return res.status(403).json({error:'حساب صاحب الموقع محمي'});
      }
      if(denyHigherRankTarget(req.user,name,res)){removeUploadedFile(req.file);return;}
      const nextBanner='/uploads/'+req.file.filename;
      const result=await withChatPersistenceTransaction(async()=>{
        if(!canManageMemberBanner(req.user))return {forbidden:true};
        const current=profile(name),previous=current.adminBanner;
        current.adminBanner=nextBanner;
        try{await saveAsync();return {profile:current,previous};}
        catch(error){if(previous===undefined)delete current.adminBanner;else current.adminBanner=previous;logger.error('Admin member banner save failed:',error.message);return {error};}
      });
      if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية رفع بنر عضو'});}
      if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ بنر العضو'});}
      if(typeof result.previous==='string'&&result.previous.startsWith('/uploads/')&&result.previous!==nextBanner)removePublicUploadIfUnreferenced(result.previous);
      io.emit('profile-changed',{name,profile:result.profile});
      return res.json({ok:true,name,banner:nextBanner,profile:result.profile});
    }catch(error){
      logger.error('Admin member banner upload failed:',error.message);
      removeUploadedFile(req.file);
      return res.status(500).json({error:'تعذر رفع بنر العضو'});
    }
  });
  app.delete('/api/admin/member-banner/:name',requireAdmin,async(req,res)=>{
    if(!canManageMemberBanner(req.user))return res.status(403).json({error:'ما عندك صلاحية إزالة بنر عضو'});
    const name=accountKey(cleanName(req.params.name||''));
    const target=getUser(name)||getGuest(name);
    if(!name||!target)return res.status(404).json({error:'العضو غير موجود'});
    if(isOwnerName(name)||isOwner({name,role:target.role})){
      if(!isOwner(req.user))notifyOwnerProtectedAttempt(req.user,'إزالة بنر حساب صاحب الموقع');
      return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    }
    if(denyHigherRankTarget(req.user,name,res))return;
    const result=await withChatPersistenceTransaction(async()=>{
      if(!canManageMemberBanner(req.user))return {forbidden:true};
      const current=profile(name),previous=current.adminBanner;
      if(!previous)return {missing:true};
      delete current.adminBanner;
      try{await saveAsync();return {profile:current,previous};}
      catch(error){current.adminBanner=previous;logger.error('Admin member banner deletion failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية إزالة بنر عضو'});
    if(result.missing)return res.status(404).json({error:'العضو ما عنده بنر خارجي'});
    if(result.error)return res.status(500).json({error:'تعذر إزالة بنر العضو'});
    if(typeof result.previous==='string'&&result.previous.startsWith('/uploads/'))removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed',{name,profile:result.profile});
    return res.json({ok:true,name,banner:''});
  });

  app.put('/api/admin/member-decoration',requireAdmin,async(req,res)=>{
    if(!hasPermission(req.user,'member_decoration_manage'))return res.status(403).json({error:'ما عندك صلاحية تخصيص زخرفة الأعضاء'});
    const n=accountKey(cleanName(req.body?.name||''));if(!n)return res.status(400).json({error:'اختر عضواً صالحاً'});if(isOwnerName(n)||isOwner({name:n,role:(getUser(n)||getGuest(n)||{}).role})){if(!isOwner(req.user))notifyOwnerProtectedAttempt(req.user,'تغيير زخرفة/شعار حسابك');return res.status(400).json({error:'حساب صاحب الموقع محمي'});}
    const target=getUser(n)||getGuest(n);if(!target)return res.status(404).json({error:'العضو غير موجود'});if(denyHigherRankTarget(req.user,n,res))return;
    const artId=String(req.body?.artId||''),item=artId?rankArtItem(artId):null;if(artId&&!item)return res.status(404).json({error:'الزخرفة المحددة غير موجودة'});
    const result=await withChatPersistenceTransaction(async()=>{
      const p=profile(n),old={customDecorationId:p.customDecorationId,customDecorationImage:p.customDecorationImage,customDecorationName:p.customDecorationName};
      if(!artId){delete p.customDecorationId;delete p.customDecorationImage;delete p.customDecorationName;}
      else{p.customDecorationId=item.id;p.customDecorationImage=item.image;p.customDecorationName=item.name;}
      try{await saveAsync();return {profile:p};}
      catch(error){for(const k of Object.keys(old))if(old[k]!==undefined)p[k]=old[k];else delete p[k];console.error('Member decoration save failed:',error.message);return {error};}
    });
    if(result.error)return res.status(500).json({error:'تعذر حفظ زخرفة العضو'});
    io.emit('profile-changed',{name:n,profile:result.profile});return res.json({ok:true,name:n,decoration:result.profile.customDecorationImage||'',decorationName:result.profile.customDecorationName||''});
  });
}

module.exports = { registerMemberDecorationRoutes };
