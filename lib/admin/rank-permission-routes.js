'use strict';

const { createRankId, validateRankMetadata } = require('./rank-definition-policy');

function registerRankPermissionRoutes(app, {
  requireAdmin, isOwner, hasPermission, effectivePermissionsForUser, emitState,
  RANK_PERMISSION_PROFILES, getRankIds, rankDefinition, PERMISSION_CATALOG,
  DEFAULT_RANK_PERMISSIONS, ALL_PERMISSION_KEYS, db, getUser, profile,
  keyName, accountKey, isOwnerName, higherRankTargetError, withChatPersistenceTransaction, saveAsync, io, crypto, DEFAULT_RANK_QUOTAS, logger = console
}) {
  const rankIds = () => typeof getRankIds === 'function' ? getRankIds() : RANK_PERMISSION_PROFILES;
  const clone = value => JSON.parse(JSON.stringify(value));
  app.put('/api/admin/ranks/:id',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user))return res.status(403).json({error:'تعديل اسم الرتبة وترتيبها وأيقونتها متاح لصاحب الموقع فقط'});
    const id=String(req.params?.id||'');
    if(!rankIds().includes(id))return res.status(404).json({error:'الرتبة غير موجودة'});
    const metadata=validateRankMetadata(req.body||{});
    if(!metadata.ok)return res.status(400).json({error:metadata.error});
    const {name,level,icon}=metadata.value;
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
      const previousProfiles=Object.entries(db.profiles||{}).filter(([,memberProfile])=>String(memberProfile?.rank||'')===id).map(([memberName,memberProfile])=>({memberName,rankGrantedName:memberProfile.rankGrantedName,rankGrantedIcon:memberProfile.rankGrantedIcon}));
      definition.name=name;definition.level=level;definition.icon=icon;if(quotas)definition.quotas={...quotas};
      for(const item of previousProfiles){const memberProfile=db.profiles[item.memberName];memberProfile.rankGrantedName=name;memberProfile.rankGrantedIcon=icon||'★';}
      try{await saveAsync();const savedDefinition={id,name,level,icon};if(definition.quotas!==undefined)savedDefinition.quotas=definition.quotas;return {definition:savedDefinition};}
      catch(error){
        definition.name=previous.name;definition.level=previous.level;definition.icon=previous.icon;if(previous.quotas===undefined)delete definition.quotas;else definition.quotas=previous.quotas;
        for(const item of previousProfiles){const memberProfile=db.profiles[item.memberName];if(!memberProfile)continue;if(item.rankGrantedName===undefined)delete memberProfile.rankGrantedName;else memberProfile.rankGrantedName=item.rankGrantedName;if(item.rankGrantedIcon===undefined)delete memberProfile.rankGrantedIcon;else memberProfile.rankGrantedIcon=item.rankGrantedIcon;}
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

  app.post('/api/admin/ranks',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user))return res.status(403).json({error:'إضافة الرتب متاحة لصاحب الموقع فقط'});
    const metadata=validateRankMetadata(req.body||{});
    if(!metadata.ok)return res.status(400).json({error:metadata.error});
    const requestedPermissions=req.body?.permissions===undefined?[]:req.body.permissions;
    if(!Array.isArray(requestedPermissions)||requestedPermissions.some(permission=>!Object.hasOwn(PERMISSION_CATALOG,permission)))return res.status(400).json({error:'قائمة صلاحيات الرتبة غير صحيحة'});
    const quotasInput=req.body?.quotas===undefined?DEFAULT_RANK_QUOTAS:req.body.quotas;
    const quotaFields=Object.keys(DEFAULT_RANK_QUOTAS||{});
    if(!quotasInput||typeof quotasInput!=='object'||Array.isArray(quotasInput)||quotaFields.some(field=>!Object.hasOwn(quotasInput,field))||Object.keys(quotasInput).some(field=>!quotaFields.includes(field)))return res.status(400).json({error:'حدود الرتبة الرقمية غير مكتملة'});
    const quotas={};
    for(const field of quotaFields){const value=Number(quotasInput[field]);if(!Number.isSafeInteger(value)||value<0||value>999999)return res.status(400).json({error:'حدود الرتبة يجب أن تكون أعداداً صحيحة بين 0 و999999'});quotas[field]=value;}
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user))return {forbidden:true};
      if((db.rankDefinitions||[]).length>=100)return {limit:true};
      const id=createRankId(crypto,db);
      const definition={id,...metadata.value,permissions:[...new Set(requestedPermissions)],quotas,createdAt:Date.now(),updatedAt:Date.now()};
      db.rankDefinitions=[...(db.rankDefinitions||[]),definition];
      try{await saveAsync();return {definition};}
      catch(error){db.rankDefinitions=db.rankDefinitions.filter(item=>item!==definition);logger.error('Custom rank creation failed:',error.message);return {error};}
    });
    if(result.forbidden)return res.status(403).json({error:'صلاحية صاحب الموقع مطلوبة'});
    if(result.limit)return res.status(409).json({error:'وصلت إلى الحد الأعلى للرتب المخصصة'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الرتبة الجديدة'});
    io.emit('rank-definitions-updated',{rank:result.definition.id});
    io.emit('permissions-updated',{rank:result.definition.id});
    if(typeof emitState==='function')emitState();
    return res.status(201).json({ok:true,rank:result.definition});
  });

  app.delete('/api/admin/ranks/:id',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user))return res.status(403).json({error:'حذف الرتب متاح لصاحب الموقع فقط'});
    const id=String(req.params?.id||'');
    if(RANK_PERMISSION_PROFILES.includes(id))return res.status(403).json({error:'الرتب الأساسية محمية ولا يمكن حذفها'});
    const replacementId=String(req.body?.replacementRankId||'');
    if(!replacementId||replacementId===id||!rankIds().includes(replacementId))return res.status(400).json({error:'اختر رتبة بديلة صحيحة قبل الحذف'});
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user))return {forbidden:true};
      const definition=rankDefinition(id),replacement=rankDefinition(replacementId);
      if(!definition)return {missing:true};
      if(!replacement)return {replacementMissing:true};
      const previousRanks=clone(db.rankDefinitions||[]);
      const previousProfiles=clone(db.profiles||{});
      const previousPlans=clone(db.subscriptionPlans||[]);
      const previousSubscriptions=clone(db.subscriptions||[]);
      const previousVirtualAccounts=db.virtualAccounts;
      for(const memberProfile of Object.values(db.profiles||{})){
        if(!memberProfile||String(memberProfile.rank||'')!==id)continue;
        memberProfile.rank=replacementId;
        memberProfile.rankGrantedName=replacement.name;memberProfile.rankGrantedIcon=replacement.icon||'★';memberProfile.rankGrantedArt=replacement.artUrl||'';
      }
      const originalPlanRanks=new Map(previousPlans.map(plan=>[String(plan?.id||''),String(plan?.rankId||'')]));
      db.subscriptionPlans=(db.subscriptionPlans||[]).map(plan=>plan&&String(plan.rankId||'')===id?{...plan,rankId:replacementId,updatedAt:Date.now()}:plan);
      db.virtualAccounts=(db.virtualAccounts||[]).map(account=>account&&String(account.rankId||'')===id?{...account,rankId:replacementId,updatedAt:Date.now()}:account);
      db.subscriptions=(db.subscriptions||[]).map(subscription=>{
        if(!subscription||subscription.status!=='active')return subscription;
        const linkedPlanRank=originalPlanRanks.get(String(subscription.planId||''))||'';
        if(String(subscription.rankId||linkedPlanRank)!==id)return subscription;
        return {...subscription,rankId:replacementId,rankName:replacement.name,updatedAt:Date.now()};
      });
      db.rankDefinitions=(db.rankDefinitions||[]).filter(item=>String(item.id)!==id);
      try{await saveAsync();return {replacement};}
      catch(error){
        db.rankDefinitions=previousRanks;db.profiles=previousProfiles;db.subscriptionPlans=previousPlans;db.subscriptions=previousSubscriptions;if(previousVirtualAccounts===undefined)delete db.virtualAccounts;else db.virtualAccounts=previousVirtualAccounts;
        logger.error('Custom rank deletion failed:',error.message);return {error};
      }
    });
    if(result.forbidden)return res.status(403).json({error:'صلاحية صاحب الموقع مطلوبة'});
    if(result.missing)return res.status(404).json({error:'الرتبة غير موجودة'});
    if(result.replacementMissing)return res.status(409).json({error:'الرتبة البديلة لم تعد موجودة'});
    if(result.error)return res.status(500).json({error:'تعذر حذف الرتبة؛ تمت استعادة البيانات السابقة'});
    io.emit('rank-definitions-updated',{deleted:id,replacementRankId:replacementId});
    io.emit('permissions-updated',{deleted:id,replacementRankId:replacementId});
    if(typeof emitState==='function')emitState();
    return res.json({ok:true,deleted:id,replacementRankId:replacementId});
  });

  app.get('/api/admin/permissions',requireAdmin,(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الرتب'});
    const ids=rankIds();
    const ranks=Object.fromEntries(ids.map(id=>[id,[...(rankDefinition(id)?.permissions||[])].filter(p=>Object.hasOwn(PERMISSION_CATALOG,p))]));
    res.json({appVersion:require('../../package.json').version||'unknown',permissionSchemaVersion:22,permissionKeys:ALL_PERMISSION_KEYS,catalog:PERMISSION_CATALOG,defaults:DEFAULT_RANK_PERMISSIONS,ranks,rankIds:ids});
  });
  app.put('/api/admin/permissions',requireAdmin,async(req,res)=>{
    if(!isOwner(req.user)&&!hasPermission(req.user,'permission_manage'))return res.status(403).json({error:'ما عندك صلاحية إدارة صلاحيات الرتب'});
    const rank=String(req.body?.rank||'');if(!rankIds().includes(rank))return res.status(400).json({error:'اختر رتبة معرّفة'});
    const definition=rankDefinition(rank);if(!definition)return res.status(404).json({error:'تعريف الرتبة غير موجود'});
    if(!Array.isArray(req.body?.permissions))return res.status(400).json({error:'قائمة صلاحيات الرتبة غير صحيحة'});
    const requested=req.body.permissions;
    if(requested.some(p=>!Object.hasOwn(PERMISSION_CATALOG,p)))return res.status(400).json({error:'توجد صلاحية غير معروفة'});
    let requestedQuotas=null;
    if(req.body?.quotas!==undefined){
      if(!isOwner(req.user))return res.status(403).json({error:'تعديل حصص الرتب متاح لصاحب الموقع فقط'});
      const fields=['kickDaily','announcementsDaily','fixedRooms','giftsDaily'];
      const input=req.body.quotas;
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||fields.some(field=>!Object.hasOwn(input,field)))return res.status(400).json({error:'حدود الرتبة الرقمية غير مكتملة'});
      requestedQuotas={};
      for(const field of fields){
        const value=Number(input[field]);
        if(!Number.isSafeInteger(value)||value<0||value>999999)return res.status(400).json({error:'حدود الرتبة يجب أن تكون أعداداً صحيحة بين 0 و999999'});
        requestedQuotas[field]=value;
      }
    }
    if(!isOwner(req.user)){
      const own=effectivePermissionsForUser(req.user);
      if(requested.some(p=>!own.has(p)))return res.status(403).json({error:'لا يمكنك منح صلاحيات أعلى من صلاحياتك الحالية'});
    }
    const result=await withChatPersistenceTransaction(async()=>{
      if(!isOwner(req.user)){
        if(req.body?.quotas!==undefined)return {forbidden:true};
        if(!hasPermission(req.user,'permission_manage'))return {forbidden:true};
        const currentPermissions=effectivePermissionsForUser(req.user);
        if(requested.some(permission=>!currentPermissions.has(permission)))return {forbidden:true};
      }
      const currentDefinition=rankDefinition(rank);
      if(!currentDefinition)return {missing:true};
      const previousPermissions=[...(currentDefinition.permissions||[])];
      const previousUpdatedAt=currentDefinition.updatedAt;
      const hadUpdatedAt=Object.prototype.hasOwnProperty.call(currentDefinition,'updatedAt');
      const previousQuotas=currentDefinition.quotas;
      currentDefinition.permissions=[...new Set(requested)];
      if(requestedQuotas)currentDefinition.quotas={...requestedQuotas};
      currentDefinition.updatedAt=Date.now();
      try{
        await saveAsync();
        return {permissions:currentDefinition.permissions,quotas:currentDefinition.quotas};
      }catch(error){
        currentDefinition.permissions=previousPermissions;
        if(previousQuotas===undefined)delete currentDefinition.quotas;
        else currentDefinition.quotas=previousQuotas;
        if(hadUpdatedAt)currentDefinition.updatedAt=previousUpdatedAt;
        else delete currentDefinition.updatedAt;
        logger.error('Rank permission save failed:',error.message);
        return {error};
      }
    });
    if(result.forbidden)return res.status(403).json({error:'تغيّرت صلاحياتك قبل تنفيذ الحفظ؛ لم يتم تطبيق التغيير'});
    if(result.missing)return res.status(404).json({error:'تعريف الرتبة غير موجود'});
    if(result.error)return res.status(500).json({error:'تعذر حفظ الصلاحيات والحصص؛ تمت استعادة البيانات السابقة'});
    io.emit('permissions-updated',{rank});
    if(requestedQuotas)io.emit('rank-definitions-updated',{rank});
    return res.json({ok:true,rank,permissions:result.permissions,quotas:result.quotas||null});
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
    if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return res.status(403).json({error:'لا يمكنك إدارة صلاحيات عضو رتبته أعلى منك'});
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
      if(typeof higherRankTargetError==='function'&&higherRankTargetError(req.user,n))return {higherRank:true};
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
    if(result.higherRank)return res.status(403).json({error:'تغيّرت رتبة العضو قبل الحفظ؛ لم يتم تطبيق التعديل'});
    if(result.error)return res.status(500).json({error:req.body?.inherit===true?'تعذر إرجاع صلاحيات الرتبة':'تعذر حفظ صلاحيات العضو'});
    io.emit('permissions-updated',{name:n});return res.json({ok:true,name:n,customized:result.customized,permissions:result.permissions});
  });
}


module.exports = { registerRankPermissionRoutes };
