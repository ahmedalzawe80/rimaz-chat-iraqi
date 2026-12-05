'use strict';

function createBuiltInBotCommandHandler({
  getSettings,
  emitRoomBotMessage,
  emitRoomEvent,
  canNotice,
  displayName,
  userLikes,
  rankDefinition,
  profile,
  level,
  getOnlineUsers,
  getDatabaseStats,
  getRoomName,
  random = Math.random
} = {}) {
  const dependencies = {
    getSettings, emitRoomBotMessage, emitRoomEvent, canNotice, displayName,
    userLikes, rankDefinition, profile, level, getOnlineUsers,
    getDatabaseStats, getRoomName, random
  };
  for (const [name, value] of Object.entries(dependencies)) {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  }

  return async function processBuiltInBotCommand(socket, user, room, text, onError = null) {
    const settings = getSettings() || {};
    const raw = String(text || '').trim();
    if (!/^[!/]/.test(raw)) return false;

    const [head, ...tail] = raw.slice(1).trim().split(/\s+/);
    const command = String(head || '').toLowerCase();
    const argument = tail.join(' ').trim();
    if (!command) return false;

    if (['مساعدة', 'help', 'بوتات'].includes(command)) {
      const lines = ['🤖 أوامر بوت رماز:'];
      if (settings.games?.enabled) lines.push('/نرد — رمية نرد', '/عملة — رمي العملة', '/رقم — رقم عشوائي');
      if (settings.stats?.enabled) lines.push('/احصائياتي — معلومات حسابك', '/المتواجدين — عدد المتصلين', '/احصائيات — إحصائيات الدردشة');
      if (settings.adminCommands?.enabled && canNotice(user)) lines.push('/تنبيه نص الرسالة — إعلان إداري للغرفة');
      if (lines.length === 1) lines.push('لا توجد بوتات تفاعلية مفعّلة حالياً.');
      await emitRoomBotMessage(room, lines.join('\n'));
      return true;
    }

    if (settings.games?.enabled && ['نرد', 'dice', 'عملة', 'coin', 'رقم', 'random'].includes(command)) {
      if (['نرد', 'dice'].includes(command)) {
        await emitRoomBotMessage(room, `🎲 ${displayName(user.name)} رمى النرد والنتيجة: ${1 + Math.floor(random() * 6)}`);
      } else if (['عملة', 'coin'].includes(command)) {
        await emitRoomBotMessage(room, `🪙 ${displayName(user.name)}: ${random() < .5 ? 'وجه' : 'كتابة'}`);
      } else {
        await emitRoomBotMessage(room, `🎯 ${displayName(user.name)} حصل على الرقم: ${1 + Math.floor(random() * 100)}`);
      }
      return true;
    }

    if (settings.stats?.enabled && ['احصائياتي', 'me', 'المتواجدين', 'online', 'احصائيات', 'stats'].includes(command)) {
      if (['احصائياتي', 'me'].includes(command)) {
        const likes = userLikes(user);
        const currentProfile = profile(user.name);
        await emitRoomBotMessage(room, `📊 ${displayName(user.name)}\nالرتبة: ${rankDefinition(currentProfile.rank)?.name || 'عضو'}\nالإعجابات: ${likes}\nالمستوى: ${level(likes)}\nالغرفة: ${getRoomName(room) || 'الدردشة'}`);
      } else if (['المتواجدين', 'online'].includes(command)) {
        await emitRoomBotMessage(room, `👥 عدد المتواجدين حالياً: ${getOnlineUsers().length}`);
      } else {
        const stats = getDatabaseStats() || {};
        await emitRoomBotMessage(room, `📊 إحصائيات رماز: ${Number(stats.registered) || 0} عضو مسجل، ${Number(stats.guests) || 0} زائر، ${getOnlineUsers().length} متصل حالياً.`);
      }
      return true;
    }

    if (settings.adminCommands?.enabled && ['تنبيه', 'announce'].includes(command)) {
      if (!canNotice(user)) {
        const message = 'هذا الأمر يحتاج صلاحية إرسال التنبيهات الإدارية';
        if (onError) onError(message, 403);
        else socket.emit('error-msg', { error: message });
        return true;
      }
      if (!argument) {
        const message = 'اكتب نص التنبيه بعد الأمر /تنبيه';
        if (onError) onError(message, 400);
        else socket.emit('error-msg', { error: message });
        return true;
      }
      emitRoomEvent(room, 'admin-notice', { from: user.name, text: argument.slice(0, 500) });
      await emitRoomBotMessage(room, `📢 تم إرسال التنبيه بواسطة ${displayName(user.name)}.`);
      return true;
    }

    return false;
  };
}

module.exports = { createBuiltInBotCommandHandler };
