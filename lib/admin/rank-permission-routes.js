'use strict';

function registerRankPermissionRoutes(app, {
  requireAdmin, isOwner, hasPermission, effectivePermissionsForUser, emitState,
  RANK_PERMISSION_PROFILES, rankDefinition, PERMISSION_CATALOG,
  DEFAULT_RANK_PERMISSIONS, ALL_PERMISSION_KEYS, db, getUser, profile,
  keyName, accountKey, isOwnerName, withChatPersistenceTransaction, saveAsync, io, logger = console
}) {
  app.put('/api/admin/ranks/:id',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user))return res.status(403).json({error:'تعديل اسم الرتبة وترتيبها وأيقونتها متاح لصاحب الموقع فقط'});
    const id=String(req.params?.id||'');
    if(!RANK_PERMISSION_PROFILES.includes(id))return res.status(404).json({error:'الرتبة غير موجودة'});
    const name=typeof req.body?.name==='string'?req.body.name.trim():'';
    const icon=typeof req.body?.icon==='string'?req.body.icon.trim():'';
    const level=Number(req.body?.level);
    const hasControlCharacters=value=>Array.from(value).some(character=>{const code=character.codePointAt(0);return code<=31||code===127;});
    if(!name||Array.from(name).length>48||hasControlCharacters(name))return res.status(400).json({error:'اسم الرتبة مطلوب وبحد أقصى 48 حرفاً'});
    if(!Number.isSafeInteger(level)||level<0||level>9999)return res.status(400).json({error:'ترتيب الرتبة يجب أن يكون عدداً صحيحاً بين 0 و9999'});
    if(Array.from(icon).length>16||hasControlCharacters(icon))return res.status(400).json({error:'أيقونة الرتبة غير صحيحة'});
    let quotas;
    if(req.body?.quotas!==undefined){
      const input=req.body.quotas;
      const fields=['kickDaily','announcementsDaily','fixedRooms','giftsDaily'];
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||fields.some(field=>!Object.hasOwn(input,field)))return res.status(400).json({error:'حدود الرتبة الرقمية غير مكتملة'});
      quotas={};
      for(const field of fields){const value=Number(input[field]);if(!Number.isSafeInteger(value)||value<0||value>999999)return res.status(400).json({error:'حدود الرتبة يجب أن تكون أعداداً صحيحة بين 0 و999999'});quotas[field]=value;}
    }
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user))return {forbidden:true};
      const definition=rankDefinition(id);
      if(!definition)return {missing:true};
      const previous={name:definition.name,level:definition.level,icon:definition.icon,quotas:definition.quotas};
      definition.name=name;definition.level=level;definition.icon=icon;if(quotas)definition.quotas={...quotas};
      try{await saveAsync();const savedDefinition={id,name,level,icon};if(definition.quotas!==undefined)savedDefinition.quotas=definition.quotas;return {definition:savedDefinition};}
      catch(error){
        definition.name=previous.name;definition.level=previous.level;definition.icon=previous.icon;if(previous.quotas===undefined)delete definition.quotas;else definition.quotas=previous.quotas;
        logger.error('Rank definition update save failed:',error.message);
        return {error};
      }
    });
    if(result.forbidden)return res.status(403).json({error:'صلاحية صاحب الموقع مطلوبة'});
    if(result.missing)return res.status(404).json({error:'الرتبة غير موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ بيانات الرتبة؛ بقيت البيانات السابقة محفوظة'});
    io.emit('rank-definitions-updated',{rank:id});
    io.emit('permissions-updated',{rank:id});
    if(typeof emitState==='function')emitState();
    return res.json({ok:true,rank:result.definition});
  });
  app.get('/api/admin/permissions',requireAdmin,(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الرتب'});
    const ranks=Object.fromEntries(RANK_PERMISSION_PROFILES.map(id=>[id,[...(rankDefinition(id)?.permissions||[])].filter(p=>Object.hasOwn(PERMISSION_CATALOG,p))]));
    res.json({appVersion:require('../../package.json').version||'unknown',permissionSchemaVersion:21,permissionKeys:ALL_PERMISSION_KEYS,catalog:PERMISSION_CATALOG,defaults:DEFAULT_RANK_PERMISSIONS,ranks,rankIds:RANK_PERMISSION_PROFILES});
  });
  app.put('/api/admin/permissions',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الرتب'});
    const rank=String(req.body?.rank||'');if(!RANK_PERMISSION_PROFILES.includes(rank))return res.status(400).json({error:'اختر واحدة من الرتب السبع فقط'});
    const definition=rankDefinition(rank);if(!definition)return res.status(404).json({error:'تعريف الرتبة غير موجود'});
    if(!Array.isArray(req.body?.permissions))return res.status(400).json({error:'قائمة صلاحيات الرتبة غير صحيحة'});const requested=req.body.permissions;if(requested.some(p=>!Object.hasOwn(PERMISSION_CATALOG,p)))return res.status(400).json({error:'توجد صلاحية غير معروفة'});
    if(!isOwner(req.user)){const own=effectivePermissionsForUser(req.user);if(requested.some(p=>!own.has(p)))return res.status(403).json({error:'لا يمكنك منح صلاحيات أعلى من صلاحياتك الحالية'});}
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user)){
        if(!hasPermission(req.user,'permission_manage'))return {forbidden:true};
        const currentPermissions=effectivePermissionsForUser(req.user);
        if(requested.some(permission=>!currentPermissions.has(permission)))return {forbidden:true};
      }
      const currentDefinition=rankDefinition(rank);
      if(!currentDefinition)return {missing:true};
      const previous=[...(currentDefinition.permissions||[])],previousUpdatedAt=currentDefinition.updatedAt,hadUpdatedAt=Object.prototype.hasOwnProperty.call(currentDefinition,'updatedAt');
      currentDefinition.permissions=[...new Set(requested)];currentDefinition.updatedAt=Date.now();
      try{await saveAsync();return {permissions:currentDefinition.permissions};}
      catch(error){currentDefinition.permissions=previous;if(hadUpdatedAt)currentDefinition.updatedAt=previousUpdatedAt;else delete currentDefinition.updatedAt;logger.error('Rank permission save failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'تغيّرت صلاحياتك قبل تنفيذ الحفظ؛ لم يتم تطبيق التغيير'});
    if(result.missing)return res.status(404).json({error:'تعريف الرتبة غير موجود'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ صلاحيات الرتبة؛ لم يتم تطبيق التغيير'});
    io.emit('permissions-updated',{rank});return res.json({ok:true,rank,permissions:result.permissions});
  });
  app.get('/api/admin/account-permissions/:name',requireAdmin,(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الأعضاء'});
    const n=accountKey(req.params.name),target=getUser(n);if(!target)return res.status(404).json({error:'الحساب المسجل غير موجود'});if(isOwnerName(n))return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    const key=keyName(n),stored=db.accountPermissions?.[key],custom=Array.isArray(stored);
    const inheritedRank=profile(n).rank,definition=rankDefinition(inheritedRank),inherited=[...(definition?.permissions||[])];
    const permissions=custom?[...stored]:inherited;
    res.json({name:n,rank:inheritedRank||'none',customized:custom,permissions,inheritedPermissions:inherited,catalog:PERMISSION_CATALOG});
  });
  app.put('/api/admin/account-permissions/:name',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الأعضاء'});
    const n=accountKey(req.params.name);const target=getUser(n);if(!target)return res.status(404).json({error:'الحساب المسجل غير موجود'});if(isOwnerName(n))return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    const key=keyName(n);
    const requested=req.body?.permissions;
    if(req.body?.inherit!==true){
      if(!Array.isArray(requested))return res.status(400).json({error:'قائمة صلاحيات العضو غير صحيحة'});
      if(requested.some(p=>!Object.hasOwn(PERMISSION_CATALOG,p)))return res.status(400).json({error:'توجد صلاحية غير معروفة'});
      if(!isOwner(req.user)){const own=effectivePermissionsForUser(req.user);if(requested.some(p=>!own.has(p)))return res.status(403).json({error:'لا يمكنك منح صلاحيات أعلى من صلاحياتك الحالية'});}
    }
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user)){
        if(!hasPermission(req.user,'permission_manage'))return {forbidden:true};
        if(req.body?.inherit!==true){
          const currentPermissions=effectivePermissionsForUser(req.user);
          if(requested.some(permission=>!currentPermissions.has(permission)))return {forbidden:true};
        }
      }
      if(isOwnerName(n))return {protected:true};
      if(!getUser(n))return {missing:true};
      const previousMap=db.accountPermissions,nextMap={...(db.accountPermissions||{})};
      if(req.body?.inherit===true)delete nextMap[key];
      else nextMap[key]=[...new Set(requested)];
      db.accountPermissions=nextMap;
      try{await saveAsync();return {customized:req.body?.inherit!==true,permissions:req.body?.inherit===true?[...(rankDefinition(profile(n).rank)?.permissions||[])]:nextMap[key]};}
      catch(error){if(previousMap===undefined)delete db.accountPermissions;else db.accountPermissions=previousMap;logger.error('Account permissions save failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'تغيّرت صلاحياتك قبل تنفيذ الحفظ؛ لم يتم تطبيق التغيير'});
    if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});
    if(result.missing)return res.status(404).json({error:'الحساب المسجل غير موجود'});
    if(result.error)return res.status(500).json({error:req.body?.inherit===true?'تعذر إرجاع صلاحيات الرتبة':'تعذر حفظ صلاحيات العضو'});
    io.emit('permissions-updated',{name:n});return res.json({ok:true,name:n,customized:result.customized,permissions:result.permissions});
  });
}


module.exports = { registerRankPermissionRoutes };
