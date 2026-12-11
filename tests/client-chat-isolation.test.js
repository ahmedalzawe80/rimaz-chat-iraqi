'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('switching rooms clears the previous room transcript before the new join request', () => {
  const start = html.indexOf('function joinRoom(room,password=\'\')');
  const end = html.indexOf('\nfunction addPresence', start);
  const join = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(join, /if\(previousRoom!==room\)[\s\S]*?box\.replaceChildren\(\);box\.scrollTop=0/);
  assert.ok(join.indexOf('box.replaceChildren()') < join.indexOf('currentRoom=room'));
  assert.match(join, /closeVoiceAudio\(\)/);
});

test('leaving a room clears its visible transcript and invalidates the active room context', () => {
  const start = html.indexOf('function exitRoom()');
  const end = html.indexOf('\nfunction ', start + 10);
  const leave = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(leave, /socket\.emit\('leave-room'/);
  assert.match(leave, /currentRoom=''/);
  assert.match(leave, /box\.replaceChildren\(\);box\.scrollTop=0/);
});

test('public message rendering rejects any message that does not belong to the selected room', () => {
  assert.match(html, /function addMessage\(m\)\{if\(m\?\.room&&m\.room!==currentRoom&&m\.type!=='announcement'\)return;/);
  assert.match(html, /socket\.on\('message',async m=>\{if\(m\?\.type!=='announcement'&&m\.room!==currentRoom\)return;[\s\S]*?if\(m\?\.type==='announcement'\|\|m\.room===currentRoom\)addMessage\(m\)/);
});

test('private text and media events are accepted only when the current account is a conversation participant', () => {
  assert.match(html, /function isPrivateMessageForCurrentAccount\(message\)\{const meKey=key\(me\?\.name\),fromKey=key\(message\?\.from\),toKey=key\(message\?\.to\);return !!meKey&&\(meKey===fromKey\|\|meKey===toKey\)\}/);
  assert.match(html, /socket\.on\('private-message',m=>\{if\(!isPrivateMessageForCurrentAccount\(m\)\)return;/);
  assert.match(html, /socket\.on\('private-media',m=>\{if\(!isPrivateMessageForCurrentAccount\(m\)\)return;/);
  assert.match(html, /if\(privateOpen&&key\(privateTo\)===key\(other\)\)/);
});

test('root and public browser entry files remain byte-identical', () => {
  const rootHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.equal(rootHtml, html);
});
