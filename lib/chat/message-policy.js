'use strict';
const WINDOW_MS=5000,ROOM_WINDOW_LIMIT=7,ROOM_REPEAT_LIMIT=3,PRIVATE_WINDOW_LIMIT=7,PRIVATE_REPEAT_LIMIT=3;
const ROOM_BLOCK_MESSAGE='🤖 بوت الحماية: تم إيقاف الرسائل المتكررة أو السريعة، انتظر قليلاً';
function normalizeChatFilterText(value){return String(value||'').normalize('NFKC').toLocaleLowerCase('ar').replace(/[\\u064B-\\u065F\\u0670\\u0640\\u200B-\\u200F\\uFEFF]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[\\s\\u00A0]+/g,' ').trim();}
function createChatMessagePolicy({getChatFilter,getAntiSpamConfig,now=Date.now,botMessageWindows=new Map(),privateMessageWindows=new Map()}={}){
 if(typeof getChatFilter!=='function')throw new TypeError('getChatFilter must be a function');
 if(typeof getAntiSpamConfig!=='function')throw new TypeError('getAntiSpamConfig must be a function');
 if(typeof now!=='function')throw new TypeError('now must be a function');
 if(!(botMessageWindows instanceof Map)||!(privateMessageWindows instanceof Map))throw new TypeError('message windows must be Maps');
 function blockedChatTerm(text){const filter=getChatFilter()||{};if(filter.enabled!==true)return '';const normalized=normalizeChatFilterText(text);return (Array.isArray(filter.words)?filter.words:[]).find(word=>{const term=normalizeChatFilterText(word);return term&&normalized.includes(term)})||'';}
 function consume(windows,sid,text,at,limit,repeatLimit){const message=String(text||'').trim();if(!message)return null;const state=windows.get(sid)||{start:at,count:0,lastText:'',repeat:0};if(at-state.start>WINDOW_MS){state.start=at;state.count=0;state.lastText='';state.repeat=0;}state.count++;state.repeat=state.lastText===message?state.repeat+1:1;state.lastText=message;windows.set(sid,state);return {allowed:state.count<=limit&&state.repeat<=repeatLimit};}
 function roomMessageRateLimitError(sid,text,at=now()){const config=getAntiSpamConfig()||{};if(config.enabled!==true)return '';if(!sid)return 'تعذر التحقق من جلسة الدردشة';const result=consume(botMessageWindows,String(sid),text,at,ROOM_WINDOW_LIMIT,ROOM_REPEAT_LIMIT);return !result?'':result.allowed?'':ROOM_BLOCK_MESSAGE;}
 function allowPrivateMessage(sid,text,at=now()){if(!sid)return false;const result=consume(privateMessageWindows,String(sid),text,at,PRIVATE_WINDOW_LIMIT,PRIVATE_REPEAT_LIMIT);return !!result?.allowed;}
 function clearSession(sid){if(!sid)return;const key=String(sid);botMessageWindows.delete(key);privateMessageWindows.delete(key);}
 function pruneOrphanedSessions(sessions,socketUsers,disconnectTimers){if(!(sessions instanceof Map)||!(socketUsers instanceof Map)||!(disconnectTimers instanceof Map))throw new TypeError('session, socket and disconnect state must be Maps');for(const sid of botMessageWindows.keys())if(!sessions.has(sid)||(!socketUsers.has(sid)&&!disconnectTimers.has(sid)))botMessageWindows.delete(sid);for(const sid of privateMessageWindows.keys())if(!sessions.has(sid)||(!socketUsers.has(sid)&&!disconnectTimers.has(sid)))privateMessageWindows.delete(sid);}
 return {normalizeChatFilterText,blockedChatTerm,roomMessageRateLimitError,allowPrivateMessage,clearSession,pruneOrphanedSessions,windows:{bot:botMessageWindows,private:privateMessageWindows}};
}
module.exports={createChatMessagePolicy,normalizeChatFilterText};
