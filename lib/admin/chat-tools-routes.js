'use strict';

function normalizeLabel(value) {
  return String(value || '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function normalizeSmileyShortcut(value) {
  return String(value || '').trim()
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .toLocaleLowerCase();
}

function registerChatToolsRoutes(app, dependencies) {
  const {
    requireAuth, requireAdmin, db, hasPermission, siteModuleEnabled, uploadSmallImage,
    validateUploadedContent, removeUploadedFile, crypto,
    withChatPersistenceTransaction, saveAsync, removePublicUploadIfUnreferenced,
    logger = console
  } = dependencies;

  app.get('/api/chat-tools',requireAuth,(req,res)=>res.json({shortcuts:(db.chatShortcuts||[]).map(x=>({id:x.id,title:x.title,text:x.text})),smileys:(db.customSmileys||[]).map(x=>({id:x.id,icon:x.icon,name:x.name,shortcut:x.shortcut||''})),gifts:siteModuleEnabled('gifts')&&hasPermission(req.user,'gifts')?(db.giftCatalog||[]):[],vipGifts:siteModuleEnabled('gifts')&&hasPermission(req.user,'gifts')?(db.vipGiftCatalog||[]):[]}));
  app.post('/api/admin/chat-tools/smiley-upload',requireAdmin,(req,res,next)=>{
    if(!hasPermission(req.user,'smileys_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة السميلات'});
    return next();
  },uploadSmallImage.single('file'),validateUploadedContent('image'),async(req,res)=>{
    try{
      if(!hasPermission(req.user,'smileys_manage')){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة السميلات'});}
      if(!req.file||!/^image\/(gif|png|jpeg|webp)$/i.test(req.file.mimetype)){removeUploadedFile(req.file);return res.status(400).json({error:'ارفع صورة GIF أو PNG أو JPG أو WEBP'});}
      const name=String(req.body.name||'').trim().slice(0,40)||'سميل جديد',shortcut=String(req.body.shortcut||'').trim().slice(0,24);
      if(!shortcut){removeUploadedFile(req.file);return res.status(400).json({error:'اكتب اختصاراً لهذا السميل مثل ض1'});}
      const item={id:crypto.randomUUID(),icon:'/uploads/'+req.file.filename,name,shortcut};
      const result=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(req.user,'smileys_manage'))return {forbidden:true};
        if((db.customSmileys||[]).length>=450)return {limit:true};
        if((db.customSmileys||[]).some(x=>normalizeSmileyShortcut(x.shortcut)===normalizeSmileyShortcut(shortcut)))return {duplicate:true};
        db.customSmileys.push(item);
        try{await saveAsync();return {ok:true};}
        catch(error){const index=db.customSmileys.findIndex(x=>x.id===item.id);if(index>=0)db.customSmileys.splice(index,1);logger.error('smiley upload persistence failed:',error.message);return {error};}
      });
      if(result.forbidden){removeUploadedFile(req.file);return res.status(403).json({error:'ما عندك صلاحية إدارة السميلات'});}
      if(result.limit){removeUploadedFile(req.file);return res.status(400).json({error:'وصلت إلى الحد الأعلى 450 سميل'});}
      if(result.duplicate){removeUploadedFile(req.file);return res.status(409).json({error:'هذا الاختصار مستخدم لسميل آخر'});}
      if(result.error){removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ السميل المرفوع'});}
      return res.json({ok:true,smiley:item});
    }catch(e){logger.error('smiley upload failed:',e);removeUploadedFile(req.file);return res.status(500).json({error:'تعذر حفظ السميل المرفوع'});}
  });
  app.put('/api/admin/chat-tools',requireAdmin,async(req,res)=>{
    try{
      const shortcuts=Array.isArray(req.body?.shortcuts)?req.body.shortcuts:[],smileys=Array.isArray(req.body?.smileys)?req.body.smileys:[],same=(a,b)=>JSON.stringify(a||[])===JSON.stringify(b||[]);
      if(!same(shortcuts,db.chatShortcuts||[])&&!hasPermission(req.user,'shortcuts_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة الاختصارات'});
      if(!same(smileys,db.customSmileys||[])&&!hasPermission(req.user,'smileys_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة السميلات'});
      if(shortcuts.length>100)return res.status(400).json({error:'الحد الأعلى 100 اختصار'});
      if(smileys.length>450)return res.status(400).json({error:'الحد الأعلى 450 سميل'});
      const cleanShortcuts=[];for(const x of shortcuts){const title=String(x?.title||'').trim().slice(0,50),text=String(x?.text||'').trim().slice(0,500);if(!title&&!text)continue;if(!title||!text)return res.status(400).json({error:'كل اختصار يحتاج اسماً ونصاً'});cleanShortcuts.push({id:String(x.id||crypto.randomUUID()).slice(0,80),title,text});}
      const cleanSmileys=[];for(const x of smileys){const icon=String(x?.icon||'').trim().slice(0,12000),name=String(x?.name||'').trim().slice(0,40),shortcut=String(x?.shortcut||'').trim().slice(0,24);if(!icon&&!name)continue;if(!icon)return res.status(400).json({error:'رمز السميل مطلوب'});cleanSmileys.push({id:String(x.id||crypto.randomUUID()).slice(0,80),icon,name:name||'سميل',shortcut});}
      const hasDuplicates=(items,key,normalize)=>{const seen=new Set();for(const item of items){const value=normalize(key(item));if(!value)continue;if(seen.has(value))return true;seen.add(value);}return false;};
      if(hasDuplicates(cleanShortcuts,item=>item.id,normalizeLabel)||hasDuplicates(cleanSmileys,item=>item.id,normalizeLabel))return res.status(400).json({error:'توجد معرّفات مكررة في القائمة'});
      if(hasDuplicates(cleanShortcuts,item=>item.title,normalizeLabel))return res.status(409).json({error:'اسم الاختصار مستخدم مسبقاً'});
      if(hasDuplicates(cleanSmileys,item=>item.shortcut,normalizeSmileyShortcut))return res.status(409).json({error:'اختصار السميل مستخدم مسبقاً'});
      const result=await withChatPersistenceTransaction(async()=>{
        if(!same(cleanShortcuts,db.chatShortcuts||[])&&!hasPermission(req.user,'shortcuts_manage'))return {forbidden:'ما عندك صلاحية إدارة الاختصارات'};
        if(!same(cleanSmileys,db.customSmileys||[])&&!hasPermission(req.user,'smileys_manage'))return {forbidden:'ما عندك صلاحية إدارة السميلات'};
        if((db.customSmileys||[]).length>0&&cleanSmileys.length===0&&req.body?.confirmEmptySmileyCatalog!==true)return {emptyCatalog:true};
        const oldS=db.chatShortcuts,oldM=db.customSmileys;db.chatShortcuts=cleanShortcuts;db.customSmileys=cleanSmileys;
        try{await saveAsync();return {oldM};}
        catch(error){db.chatShortcuts=oldS;db.customSmileys=oldM;logger.error('chat-tools save failed:',error);return {error};}
      });
      if(result.forbidden)return res.status(403).json({error:result.forbidden});
      if(result.emptyCatalog)return res.status(409).json({error:'رفض حفظ كتالوج سميلات فارغ لحماية المكتبة الحالية. أرسل تأكيداً صريحاً فقط إذا كنت تقصد حذفها كلها.'});
      if(result.error)return res.status(500).json({error:'تعذر حفظ الاختصارات والسميلات'});
      for(const item of (result.oldM||[]))if(item?.icon?.startsWith('/uploads/'))removePublicUploadIfUnreferenced(item.icon);
      return res.json({ok:true,shortcuts:cleanShortcuts,smileys:cleanSmileys});
    }catch(e){logger.error('chat-tools save failed:',e);return res.status(500).json({error:'تعذر حفظ الاختصارات والسميلات'});}
  });
}

module.exports = { registerChatToolsRoutes, normalizeLabel, normalizeSmileyShortcut };
