'use strict';

function registerMemberActionRoutes(app, deps) {
  const {
    requireAdmin, accountKey, keyName, hasPermission, getUser, getGuest,
    isOwnerName, isOwner, notifyOwnerProtectedAttempt, denyHigherRankTarget, higherRankTargetError,
    emitToUser, removeFromChat, withChatPersistenceTransaction, db, io,
    socketUsers, socketClientIp, saveAsync, profile, level, notify,
    displayName, roleOf, emitState, crypto, cleanName,
    socketBySession, removeSessionFromRoomRuntime, consumeDailyRankQuota, logger = console
  } = deps;

  app.post('/api/admin/member-action',requireAdmin,async(req,res)=>{
    const actor=req.user,n=accountKey(req.body.name),action=String(req.body.action||''),room=String(req.body.room||'public');
    if(!n)return res.status(400).json({error:'الاسم مطلوب'});
    const actionPermission=({'global-kick':'global_kick','global-ban':'global_ban','kick':'kick_room','ban':'ban_room','mute':'mute_room','grant-like':'grant_likes','reset-likes':'reset_likes','grant-vip':'vip','gift':'gifts'})[action];if(!actionPermission)return res.status(400).json({error:'الإجراء غير معروف'});if(!hasPermission(actor,actionPermission))return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
    const protectedTarget=getUser(n)||getGuest(n);
    if((isOwnerName(n)||isOwner({name:n,role:protectedTarget?.role}))&&!isOwner(actor)){notifyOwnerProtectedAttempt(actor,({ 'global-kick':'الطرد من الدردشة','global-ban':'الحظر من الدردشة',kick:'الطرد من الغرفة',ban:'الحظر من الغرفة',mute:'الكتم في الغرفة','grant-like':'تعديل اللايكات','reset-likes':'تصفير اللايكات','grant-vip':'تغيير عضوية VIP',gift:'إرسال هدية'}[action]||action));return res.status(403).json({error:'حساب صاحب الموقع محمي ولا يمكن للإداري تنفيذ هذا الإجراء'});}
    if(denyHigherRankTarget(actor,n,res))return;
    if(action==='global-kick'){
      const committed=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(actor,actionPermission))return {forbidden:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        const quota=typeof consumeDailyRankQuota==='function'?consumeDailyRankQuota(actor,'kickDaily'):{ok:true,rollback(){}};
        if(!quota.ok)return {quotaExceeded:quota};
        try{await saveAsync();return {quota};}
        catch(error){quota.rollback?.();logger.error('Global kick quota save failed:',error.message);return {error};}
      });
      if(committed.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(committed.higherRank)return res.status(403).json({error:'لا يمكنك تنفيذ إجراء على عضو رتبته أعلى منك'});
      if(committed.quotaExceeded)return res.status(429).json({error:'استنفدت حصة الطرد اليومية لهذه الرتبة',limit:committed.quotaExceeded.limit,used:committed.quotaExceeded.used});
      if(committed.error)return res.status(500).json({error:'تعذر تسجيل استهلاك حصة الطرد؛ لم يتم تنفيذ الطرد'});
      emitToUser(n,'admin-action-notice',{title:'🚪 طرد من الدردشة',text:'قام '+actor.name+' (admin) بطردك من الدردشة'});
      removeFromChat(n,false);
      return res.json({ok:true,quota:committed.quota});
    }
    if(action==='global-ban'){
      const result=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        const previousGlobalBans=db.globalBans,previousGlobalIpBans=db.globalIpBans;
        db.globalBans={...(db.globalBans||{})};db.globalIpBans={...(db.globalIpBans||{})};
        const until=Date.now()+5*60*1000,targetIps=new Set();
        for(const so of io.sockets.sockets.values()){const sid2=so.data?.sid,u2=so.data?.user||socketUsers.get(sid2);if(u2&&keyName(u2.name)===keyName(n)){const ip=socketClientIp(so);if(ip)targetIps.add(ip);}}
        db.globalBans[keyName(n)]={name:keyName(n),until};for(const ip of targetIps)db.globalIpBans[ip]={ip,name:keyName(n),until};
        try{await saveAsync();return {until,ipCount:targetIps.size};}
        catch(error){if(previousGlobalBans===undefined)delete db.globalBans;else db.globalBans=previousGlobalBans;if(previousGlobalIpBans===undefined)delete db.globalIpBans;else db.globalIpBans=previousGlobalIpBans;logger.error('Global ban save failed:',error.message);return {error};}
      });
      if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(result.higherRank)return res.status(403).json({error:'لا يمكنك تنفيذ إجراء على عضو رتبته أعلى منك'});
      if(result.error)return res.status(500).json({error:'تعذر حفظ الحظر العام'});
      emitToUser(n,'admin-action-notice',{title:'⛔ حظر من الدردشة',text:'قام '+actor.name+' (admin) بحظرك من الدردشة لمدة 5 دقائق'});
      removeFromChat(n,true);return res.json({ok:true,until:result.until,ipCount:result.ipCount});
    }
    const target=getUser(n)||getGuest(n);
    if(!target && !['kick','ban','mute'].includes(action))return res.status(404).json({error:'المستخدم غير موجود'});
    if(action==='grant-like'){const amount=Math.max(1,Math.min(10000,Number(req.body.amount)||1));const result=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};const current=getUser(n)||getGuest(n);if(!current)return {missing:true};if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};if((isOwnerName(n)||isOwner({name:n,role:current.role}))&&!(isOwner(actor)&&keyName(actor.name)===keyName(n)))return {protected:true};const previous=Number(current.likes||0);current.likes=previous+amount;try{await saveAsync();return {likes:current.likes};}catch(error){current.likes=previous;logger.error('Member-action like grant save failed:',error.message);return {error};}});if(result.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});if(result.missing)return res.status(404).json({error:'المستخدم غير موجود'});if(result.higherRank)return res.status(403).json({error:'لا يمكنك تعديل عضو رتبته أعلى منك'});if(result.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});if(result.error)return res.status(500).json({error:'تعذر حفظ اللايكات'});const likes=result.likes;io.emit('likes-changed',{name:n,likes,level:level(likes)});const likeText='لقد استلمت '+amount+' إعجاب من '+displayName(actor.name);if(profile(n).notificationsOpen!==false){await notify(n,{type:'like-received',from:actor.name,text:likeText,amount,likes});emitToUser(n,'like-received',{from:actor.name,text:likeText,amount,likes});}return res.json({ok:true,likes,amount});}
    if(action==='reset-likes'){if(isOwner({name:n,role:target.role})&&!(isOwner(actor)&&keyName(actor.name)===keyName(n)))return res.status(403).json({error:'لا يمكن تعديل لايكات صاحب الموقع'});const result=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};const current=getUser(n)||getGuest(n);if(!current)return {missing:true};if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};if((isOwnerName(n)||isOwner({name:n,role:current.role}))&&!(isOwner(actor)&&keyName(actor.name)===keyName(n)))return {protected:true};const previous=Number(current.likes||0);current.likes=0;try{await saveAsync();return true;}catch(error){current.likes=previous;logger.error('Member-action like reset save failed:',error.message);return false;}});if(result?.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});if(result?.missing)return res.status(404).json({error:'المستخدم غير موجود'});if(result?.higherRank)return res.status(403).json({error:'لا يمكنك تعديل عضو رتبته أعلى منك'});if(result?.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});if(!result)return res.status(500).json({error:'تعذر حفظ تصفير اللايكات'});io.emit('likes-changed',{name:n,likes:0,level:1});return res.json({ok:true});}
    if(action==='grant-vip'){
      const until=Date.now()+24*60*60*1000;
      const committed=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};
        const current=getUser(n)||getGuest(n);if(!current)return {missing:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        if(isOwnerName(n)||isOwner({name:n,role:current.role}))return {protected:true};
        const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles,n),p=profile(n),previousVipUntil=p.vipManualUntil,hadVipUntil=Object.prototype.hasOwnProperty.call(p,'vipManualUntil');
        p.vipManualUntil=until;
        try{await saveAsync();return {ok:true,profile:p};}
        catch(error){if(hadVipUntil)p.vipManualUntil=previousVipUntil;else delete p.vipManualUntil;if(!hadProfile)delete db.profiles[n];logger.error('Member-action VIP grant save failed:',error.message);return {error:true};}
      });
      if(committed?.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});if(committed?.missing)return res.status(404).json({error:'المستخدم غير موجود'});if(committed?.higherRank)return res.status(403).json({error:'لا يمكنك منح VIP لعضو رتبته أعلى منك'});if(committed?.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});if(committed?.error)return res.status(500).json({error:'تعذر حفظ عضوية VIP'});
      const p=committed.profile;
      io.emit('profile-changed',{name:n,profile:p});emitToUser(n,'vip-changed',{name:n,vipUntil:until,from:actor.name});emitToUser(n,'admin-action-notice',{title:'👑 عضوية VIP',text:'منحك '+actor.name+' (admin) عضوية VIP لمدة 24 ساعة'});emitState();return res.json({ok:true,vipUntil:until});
    }
    if(action==='gift'){
      const gift=cleanName(req.body.gift||'هدية'),giftId=String(req.body.giftId||'').trim().slice(0,120),category=String(req.body.category||'gift')==='vip'?'vip':'gift';
      const catalog=category==='vip'?(db.vipGiftCatalog||[]):(db.giftCatalog||[]),item=catalog.find(x=>String(x.id||'')===giftId);
      if(!item)return res.status(400).json({error:'الهدية غير موجودة في الكتالوج الحالي'});
      const giftIcon=String(item.icon||'🎁').slice(0,24),giftImage=String(item.image||'').startsWith('/')?item.image:'';
      const record={id:crypto.randomBytes(8).toString('hex'),gift,giftIcon,giftId,giftImage,category,from:actor.name,at:Date.now()};
      const committed=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};
        const current=getUser(n)||getGuest(n);if(!current)return {missing:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        if(isOwnerName(n)||isOwner({name:n,role:current.role}))return {protected:true};
        const currentCatalog=category==='vip'?(db.vipGiftCatalog||[]):(db.giftCatalog||[]);
        const currentItem=currentCatalog.find(x=>String(x.id||'')===giftId);if(!currentItem)return {catalogMissing:true};
        record.gift=cleanName(currentItem.name||gift||'هدية');record.giftIcon=String(currentItem.icon||'🎁').slice(0,24);record.giftImage=String(currentItem.image||'').startsWith('/')?currentItem.image:'';
        const hadProfile=Object.prototype.hasOwnProperty.call(db.profiles||{},n),p=profile(n),previousGifts=p.gifts,hadGifts=Object.prototype.hasOwnProperty.call(p,'gifts');
        const quota=typeof consumeDailyRankQuota==='function'?consumeDailyRankQuota(actor,'giftsDaily'):{ok:true,rollback(){}};
        if(!quota.ok){if(!hadProfile)delete db.profiles[n];return {quotaExceeded:quota};}
        p.gifts=[record];
        try{await saveAsync();return {ok:true,quota,profile:p};}
        catch(error){if(hadGifts)p.gifts=previousGifts;else delete p.gifts;quota.rollback?.();if(!hadProfile)delete db.profiles[n];logger.error('Member-action gift save failed:',error.message);return {error};}
      });
      if(committed?.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});if(committed?.missing)return res.status(404).json({error:'المستخدم غير موجود'});if(committed?.higherRank)return res.status(403).json({error:'لا يمكنك إرسال هدية لعضو رتبته أعلى منك'});if(committed?.protected)return res.status(403).json({error:'حساب صاحب الموقع محمي'});if(committed?.catalogMissing)return res.status(409).json({error:'تغير كتالوج الهدايا؛ حدّث القائمة وحاول مجدداً'});if(committed?.quotaExceeded)return res.status(429).json({error:'استنفدت حصة الهدايا اليومية لهذه الرتبة',limit:committed.quotaExceeded.limit,used:committed.quotaExceeded.used});if(committed?.error)return res.status(500).json({error:'تعذر حفظ الهدية'});
      const p=committed.profile;
      io.emit('profile-changed',{name:n,profile:p});emitToUser(n,'gift',{name:n,gift:record.gift,giftIcon:record.giftIcon,giftId,giftImage:record.giftImage,from:actor.name,fromDisplayName:displayName(actor.name),fromProfile:profile(actor.name),fromRole:roleOf(actor)});emitState();return res.json({ok:true,gift,giftIcon,giftId,giftImage});
    }
    if(action==='kick'){
      const committed=await withChatPersistenceTransaction(async()=>{
        if(!hasPermission(actor,actionPermission))return {forbidden:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        // A room kick is valid only while at least one live session belongs to
        // the requested room. Resolve sessions before reserving rank quota so
        // stale/offline targets cannot consume a moderator's daily allowance.
        const sessions=[...socketUsers.entries()].filter(([sid,user])=>
          keyName(user?.name)===keyName(n)&&String(user?.room||'public')===room&&!!socketBySession(sid)
        );
        if(!sessions.length)return {notInRoom:true};
        const quota=typeof consumeDailyRankQuota==='function'?consumeDailyRankQuota(actor,'kickDaily'):{ok:true,unlimited:true,rollback(){}};
        if(!quota.ok)return {quotaExceeded:quota};
        if(!quota.unlimited){
          try{await saveAsync();}
          catch(error){quota.rollback?.();logger.error('Member-action room kick quota save failed:',error.message);return {error};}
        }
        return {quota,sessions};
      });
      if(committed.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(committed.higherRank)return res.status(403).json({error:'لا يمكنك تنفيذ إجراء على عضو رتبته أعلى منك'});
      if(committed.notInRoom)return res.status(404).json({error:'العضو غير موجود داخل الغرفة المحددة'});
      if(committed.quotaExceeded)return res.status(429).json({error:'استنفدت حصة الطرد اليومية لهذه الرتبة',limit:committed.quotaExceeded.limit,used:committed.quotaExceeded.used});
      if(committed.error)return res.status(500).json({error:'تعذر تسجيل استهلاك حصة الطرد؛ لم يتم تنفيذ الطرد'});
      let kicked=0;
      for(const [sid2] of committed.sessions){
        const current=socketUsers.get(sid2);
        if(!current||keyName(current.name)!==keyName(n)||String(current.room||'public')!==room)continue;
        const so=socketBySession(sid2);
        if(!so)continue;
        so.leave(room);
        removeSessionFromRoomRuntime(sid2,room);
        if(so.data?.user)so.data.user.room='';
        if(socketUsers.get(sid2))socketUsers.get(sid2).room='';
        so.emit('kicked',{room,banned:false});
        kicked++;
      }
      if(kicked){
        emitToUser(n,'admin-action-notice',{title:'🚪 طرد من الغرفة',text:'قام '+actor.name+' (admin) بطردك من الغرفة'});
        emitState();
      }
      return res.json({ok:true,quota:committed.quota,kicked});
    }
    if(action==='ban'){
      const committed=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        const hadRoom=Object.prototype.hasOwnProperty.call(db.roomBans,room),previousRoom=Array.isArray(db.roomBans[room])?db.roomBans[room].slice():db.roomBans[room],until=Date.now()+15*60*1000;
        db.roomBans[room]=Array.isArray(db.roomBans[room])?db.roomBans[room]:[];
        db.roomBans[room]=db.roomBans[room].filter(x=>typeof x==='string'?keyName(x)!==keyName(n):keyName(x?.name)!==keyName(n));db.roomBans[room].push({name:keyName(n),until});
        try{await saveAsync();return {until};}
        catch(error){if(hadRoom)db.roomBans[room]=previousRoom;else delete db.roomBans[room];logger.error('Member-action room ban save failed:',error.message);return {error};}
      });
      if(committed.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});
      if(committed.higherRank)return res.status(403).json({error:'لا يمكنك تنفيذ إجراء على عضو رتبته أعلى منك'});
      if(committed.error)return res.status(500).json({error:'تعذر حفظ حظر الغرفة'});
      const until=committed.until;emitToUser(n,'admin-action-notice',{title:'⛔ حظر من الغرفة',text:'قام '+actor.name+' (admin) بحظرك من الغرفة لمدة 15 دقيقة'});
      for(const [sid2,u2] of socketUsers){if(keyName(u2.name)===keyName(n)&&u2.room===room){const so=socketBySession(sid2);so?.leave(room);removeSessionFromRoomRuntime(sid2,room);if(so?.data?.user)so.data.user.room='';if(socketUsers.get(sid2))socketUsers.get(sid2).room='';so?.emit('kicked',{room,banned:true,until});}}
      emitState();return res.json({ok:true,until});
    }
    if(action==='mute'){
      const committed=await withChatPersistenceTransaction(async()=>{if(!hasPermission(actor,actionPermission))return {forbidden:true};
        if(typeof higherRankTargetError==='function'&&higherRankTargetError(actor,n))return {higherRank:true};
        const hadRoom=Object.prototype.hasOwnProperty.call(db.roomMutes,room),previousRoom=Array.isArray(db.roomMutes[room])?db.roomMutes[room].slice():db.roomMutes[room];
        db.roomMutes[room]=Array.isArray(db.roomMutes[room])?db.roomMutes[room]:[];const kn=keyName(n);if(!db.roomMutes[room].includes(kn))db.roomMutes[room].push(kn);
        try{await saveAsync();return true;}
        catch(error){if(hadRoom)db.roomMutes[room]=previousRoom;else delete db.roomMutes[room];logger.error('Member-action room mute save failed:',error.message);return false;}
      });
      if(committed?.forbidden)return res.status(403).json({error:'ما عندك صلاحية لهذا الإجراء'});if(committed?.higherRank)return res.status(403).json({error:'لا يمكنك تنفيذ إجراء على عضو رتبته أعلى منك'});if(!committed)return res.status(500).json({error:'تعذر حفظ كتم الغرفة'});
      emitToUser(n,'error-msg',{error:'تم كتمك في هذه الغرفة'});emitState();return res.json({ok:true});
    }
    return res.status(400).json({error:'إجراء غير معروف'});
  });
  
}

module.exports = { registerMemberActionRoutes };
