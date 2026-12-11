'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const baseUrl = String(process.env.RIMAZ_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const socketUrl = baseUrl.replace(/^http/, 'ws') + '/socket.io/?EIO=4&transport=websocket';
const timeoutMs = 10000;

async function requestJson(path, options = {}) {
  const response = await fetch(baseUrl + path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status + ': ' + (body.error || 'request failed'));
  return body;
}

class SocketIoProbe {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.waiters = new Map();
    this.acknowledgements = new Map();
    this.nextAckId = 0;
  }

  async connect() {
    if (typeof WebSocket !== 'function') throw new Error('Node.js WebSocket support is required for Socket.IO integration tests');
    await new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(socketUrl);
      const timer = setTimeout(() => reject(new Error('Socket.IO handshake timed out')), timeoutMs);
      ws.addEventListener('message', event => {
        const packet = String(event.data);
        if (packet.startsWith('0')) {
          ws.send('40');
          return;
        }
        if (packet === '2') {
          ws.send('3');
          return;
        }
        if (packet.startsWith('40')) {
          this.connected = true;
          clearTimeout(timer);
          resolve();
          return;
        }
        if (packet.startsWith('43')) {
          const match = packet.match(/^43(\d+)(.*)$/);
          if (!match) return;
          const acknowledgement = this.acknowledgements.get(Number(match[1]));
          if (!acknowledgement) return;
          let values;
          try { values = JSON.parse(match[2]); } catch { return; }
          clearTimeout(acknowledgement.timer);
          this.acknowledgements.delete(Number(match[1]));
          acknowledgement.resolve(values[0]);
          return;
        }
        if (packet.startsWith('42')) {
          let data;
          try { data = JSON.parse(packet.slice(2)); } catch { return; }
          if (!Array.isArray(data) || typeof data[0] !== 'string') return;
          const name = data[0], payload = data[1];
          const waiters = this.waiters.get(name) || [];
          for (const waiter of [...waiters]) {
            if (!waiter.predicate || waiter.predicate(payload)) {
              clearTimeout(waiter.timer);
              this.waiters.set(name, waiters.filter(item => item !== waiter));
              waiter.resolve(payload);
            }
          }
        }
        if (packet.startsWith('44')) {
          clearTimeout(timer);
          reject(new Error('Socket.IO rejected namespace connection: ' + packet));
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('Socket.IO WebSocket transport failed'));
      }, { once: true });
      ws.addEventListener('close', () => {
        if (!this.connected) {
          clearTimeout(timer);
          reject(new Error('Socket.IO transport closed before connection'));
        }
      });
    });
  }

  emit(name, payload) {
    if (!this.connected || this.ws.readyState !== WebSocket.OPEN) throw new Error('Socket.IO probe is not connected');
    this.ws.send('42' + JSON.stringify([name, payload]));
  }

  emitWithAck(name, payload, timeout = timeoutMs) {
    if (!this.connected || this.ws.readyState !== WebSocket.OPEN) throw new Error('Socket.IO probe is not connected');
    const id = this.nextAckId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.acknowledgements.delete(id);
        reject(new Error('Timed out waiting for Socket.IO acknowledgement: ' + name));
      }, timeout);
      this.acknowledgements.set(id, { resolve, reject, timer });
      this.ws.send('42' + id + JSON.stringify([name, payload]));
    });
  }

  waitFor(name, predicate = null, timeout = timeoutMs) {
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const list = this.waiters.get(name) || [];
          this.waiters.set(name, list.filter(item => item !== waiter));
          reject(new Error('Timed out waiting for Socket.IO event: ' + name));
        }, timeout)
      };
      const list = this.waiters.get(name) || [];
      list.push(waiter);
      this.waiters.set(name, list);
    });
  }

  close() {
    if (this.ws && this.ws.readyState < WebSocket.CLOSING) this.ws.close(1000, 'integration test complete');
  }
}

async function createAccount(path, name, password, extra = {}) {
  return requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password, ...extra })
  });
}

async function joinRoom(client, sid, room) {
  const history = client.waitFor('history', value => value?.room === room);
  client.emit('join', { sid, room });
  await history;
}

async function assertNoEvent(client, name, emit, timeout = 300) {
  const unexpected = client.waitFor(name, null, timeout);
  emit();
  await assert.rejects(unexpected, new RegExp('Timed out waiting for Socket.IO event: ' + name));
}

async function main() {
  const clients = [];
  try {
    // Exercise every committed smiley asset through the same HTTP static route used by browsers.
    // This catches packaging omissions and wrong content types beyond a single representative GIF.
    const smileyDirectory = path.join(__dirname, '..', 'public', 'smileys');
    const smileyFiles = fs.readdirSync(smileyDirectory).filter(file => /^smiley-\d+\.(?:gif|png|jpe?g|webp)$/i.test(file)).sort();
    assert.ok(smileyFiles.length > 0, 'the production image directory must contain built-in smileys');
    for (const filename of smileyFiles) {
      const response = await fetch(baseUrl + '/smileys/' + encodeURIComponent(filename));
      assert.equal(response.status, 200, 'built-in smiley must be served: ' + filename);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.ok(bytes.length >= 12, 'built-in smiley response must not be truncated: ' + filename);
      const type = filename.toLowerCase().endsWith('.gif') ? 'gif'
        : filename.toLowerCase().endsWith('.png') ? 'png'
        : /\.jpe?g$/i.test(filename) ? 'jpeg' : 'webp';
      const contentType = response.headers.get('content-type') || '';
      assert.match(contentType, new RegExp('^image/' + type + '\\b', 'i'), 'built-in smiley content type must match its extension: ' + filename);
      const validSignature = type === 'gif'
        ? bytes.subarray(0, 6).toString('ascii').startsWith('GIF8')
        : type === 'png'
          ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : type === 'jpeg'
            ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
            : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
      assert.ok(validSignature, 'built-in smiley response must contain matching image bytes: ' + filename);
    }
    console.log('Verified ' + smileyFiles.length + ' built-in smiley HTTP assets');
    const builtInSmiley = await fetch(baseUrl + '/smileys/smiley-018.gif', { redirect: 'manual' });
    assert.equal(builtInSmiley.status, 200, 'existing built-in smiley files must be served instead of intercepted by the legacy alias route');
    assert.match(builtInSmiley.headers.get('content-type') || '', /^image\/gif\b/i, 'built-in smiley must retain its GIF content type');
    const builtInSmileyBytes = Buffer.from(await builtInSmiley.arrayBuffer());
    assert.ok(builtInSmileyBytes.subarray(0, 6).toString('ascii').startsWith('GIF8'), 'built-in smiley response must contain the actual GIF bytes');

    const legacySmiley = await fetch(baseUrl + '/smileys/smiley-125.png', { redirect: 'manual' });
    assert.equal(legacySmiley.status, 302, 'legacy smiley filename must use a temporary redirect after the static file lookup misses');
    assert.equal(legacySmiley.headers.get('cache-control'), 'no-store', 'legacy smiley redirects must not be cached');
    assert.equal(legacySmiley.headers.get('location'), '/smileys/smiley-125.gif', 'legacy smiley redirect must target its corrected filename');
    const correctedSmiley = await fetch(baseUrl + legacySmiley.headers.get('location'));
    assert.equal(correctedSmiley.status, 200, 'corrected legacy smiley target must be served');
    assert.match(correctedSmiley.headers.get('content-type') || '', /^image\/gif\b/i, 'corrected legacy smiley must retain its GIF content type');
    const correctedSmileyBytes = Buffer.from(await correctedSmiley.arrayBuffer());
    assert.ok(correctedSmileyBytes.subarray(0, 6).toString('ascii').startsWith('GIF8'), 'corrected legacy smiley response must contain GIF bytes');
    const legacyClassicSmiley = await fetch(baseUrl + '/classic-smileys/smiley-018.gif', { redirect: 'manual' });
    assert.equal(legacyClassicSmiley.status, 302, 'persisted legacy classic-smiley URLs must use a temporary redirect to the current smiley asset namespace');
    assert.equal(legacyClassicSmiley.headers.get('cache-control'), 'no-store', 'legacy classic-smiley redirects must not be cached');
    assert.equal(legacyClassicSmiley.headers.get('location'), '/smileys/smiley-018.gif', 'legacy classic-smiley redirect must preserve the verified asset filename');
    const classicSmileyResponse = await fetch(baseUrl + legacyClassicSmiley.headers.get('location'));
    const classicSmileyBytes = Buffer.from(await classicSmileyResponse.arrayBuffer());
    assert.equal(classicSmileyResponse.status, 200, 'legacy classic-smiley target must be served');
    assert.ok(classicSmileyBytes.subarray(0, 6).toString('ascii').startsWith('GIF8'), 'legacy classic-smiley target must return real GIF bytes');
    const legacyClassicAlias = await fetch(baseUrl + '/classic-smileys/smiley-125.png', { redirect: 'manual' });
    assert.equal(legacyClassicAlias.status, 302, 'legacy classic-smiley extension aliases must use a temporary redirect');
    assert.equal(legacyClassicAlias.headers.get('cache-control'), 'no-store', 'legacy classic-smiley alias redirects must not be cached');
    assert.equal(legacyClassicAlias.headers.get('location'), '/smileys/smiley-125.gif', 'legacy classic-smiley alias must point at the verified canonical file');
    const oversizedJsonResponse = await fetch(baseUrl + '/api/wall/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: 'x'.repeat(600 * 1024) })
    });
    assert.equal(oversizedJsonResponse.status, 413, 'oversized JSON requests must be rejected before route handling');
    const alpha = await createAccount('/api/register', 'ci-owner', 'Rimaz-CI-Owner-Password-2026!', {
      bootstrapToken: 'Rimaz-CI-Owner-Bootstrap-Token-2026-12-05'
    });
    const beta = await createAccount('/api/guest', 'integration-peer', undefined);
    // The private-chat threshold is 2,000 likes by default. Seed the peer through
    // the same owner-authorized admin action used by production instead of
    // weakening the production threshold for the integration test.
    const betaLikes = await requestJson('/api/admin/member-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-session': alpha.sid },
      body: JSON.stringify({ name: 'integration-peer', action: 'grant-like', amount: 2000 })
    });
    assert.ok(betaLikes.likes >= 2000, 'private-chat peer must meet the configured likes threshold');
    const intruder = await createAccount('/api/guest', 'integration-outsider', undefined);
    const first = new SocketIoProbe(), second = new SocketIoProbe(), outsider = new SocketIoProbe();
    clients.push(first, second, outsider);
    await Promise.all([first.connect(), second.connect(), outsider.connect()]);
    await Promise.all([joinRoom(first, alpha.sid, 'public'), joinRoom(second, beta.sid, 'public')]);

    const publicMarker = 'rimaz-ci-public-' + Date.now();
    const publicRequestId = 'smoke-public-' + Date.now();
    const publicMessage = second.waitFor('message', value => value?.text === publicMarker && value?.from === 'ci-owner');
    const publicAck = await first.emitWithAck('send-message', { room: 'public', text: publicMarker, requestId: publicRequestId });
    assert.equal(publicAck?.ok, true, 'public message must be acknowledged after durable acceptance');
    assert.ok(publicAck.messageId, 'public acknowledgement must include the stored message ID');
    await publicMessage;
    const duplicatePublicAck = await first.emitWithAck('send-message', { room: 'public', text: publicMarker, requestId: publicRequestId });
    assert.equal(duplicatePublicAck.messageId, publicAck.messageId, 'public retry must reuse original result');
    const conflictingPublicEvent = second.waitFor('message', value => value?.text === publicMarker + '-different');
    const conflictingPublicAck = await first.emitWithAck('send-message', { room: 'public', text: publicMarker + '-different', requestId: publicRequestId });
    assert.equal(conflictingPublicAck?.ok, false, 'public request ID must not be reusable for different content');
    await assert.rejects(conflictingPublicEvent, /Timed out waiting for Socket.IO event: message/);
    const duplicatePublicBroadcast = first.waitFor('message', value => value?.id === publicAck.messageId, 300);
    first.emit('send-message', { room: 'public', text: publicMarker, requestId: publicRequestId });
    await assert.rejects(duplicatePublicBroadcast, /Timed out waiting for Socket.IO event: message/);
    const rejectedPublicAck = await first.emitWithAck('send-message', { room: 'missing-room', text: 'must be rejected', requestId: 'smoke-rejected-' + Date.now() });
    assert.equal(rejectedPublicAck?.ok, false, 'invalid room must return a negative acknowledgement');

    const privateMarker = 'rimaz-ci-private-' + Date.now();
    const privateRequestId = 'smoke-private-' + Date.now();
    const privateMessage = second.waitFor('private-message', value => value?.text === privateMarker && value?.from === 'ci-owner');
    const privateAck = await first.emitWithAck('private-message', { to: 'integration-peer', text: privateMarker, requestId: privateRequestId });
    assert.equal(privateAck?.ok, true, 'private message must be acknowledged after in-memory acceptance');
    assert.ok(privateAck.messageId, 'private acknowledgement must include accepted message ID');
    await privateMessage;
    const privateRead=await requestJson('/api/private/read',{method:'POST',headers:{'Content-Type':'application/json','x-session':beta.sid},body:JSON.stringify({from:'ci-owner'})});
    assert.equal(privateRead.ok,true,'private read cursor must commit through the asynchronous persistence queue');
    const duplicatePrivateAck = await first.emitWithAck('private-message', { to: 'integration-peer', text: privateMarker, requestId: privateRequestId });
    assert.equal(duplicatePrivateAck.messageId, privateAck.messageId, 'private retry must reuse original result');
    const conflictingPrivateEvent = second.waitFor('private-message', value => value?.text === privateMarker + '-different');
    const conflictingPrivateAck = await first.emitWithAck('private-message', { to: 'integration-peer', text: privateMarker + '-different', requestId: privateRequestId });
    assert.equal(conflictingPrivateAck?.ok, false, 'private request ID must not be reusable for different content');
    await assert.rejects(conflictingPrivateEvent, /Timed out waiting for Socket.IO event: private-message/);
    const duplicatePrivateDelivery = second.waitFor('private-message', value => value?.id === privateAck.messageId, 300);
    first.emit('private-message', { to: 'integration-peer', text: privateMarker, requestId: privateRequestId });
    await assert.rejects(duplicatePrivateDelivery, /Timed out waiting for Socket.IO event: private-message/);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'private-test.png');
    form.append('scope', 'private');
    form.append('to', 'integration-peer');
    const privateMediaEvent = second.waitFor('private-media', value => value?.from === 'ci-owner');
    const uploaded = await requestJson('/api/media', { method: 'POST', headers: { 'x-session': alpha.sid }, body: form });
    assert.match(uploaded.media.url, /^\/api\/private\/media\/[a-zA-Z0-9._-]+$/);
    const deliveredMedia = await privateMediaEvent;
    assert.equal(deliveredMedia.media.url, uploaded.media.url, 'private media must be delivered to the intended recipient');

    const denied = await fetch(baseUrl + uploaded.media.url, { headers: { 'x-session': intruder.sid } });
    assert.equal(denied.status, 404, 'unrelated account must not read private media');
    const ticket = await requestJson('/api/private/media-ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-session': beta.sid },
      body: JSON.stringify({ url: uploaded.media.url })
    });
    const ticketUrl = new URL(ticket.url, baseUrl);
    const ranged = await fetch(ticketUrl, { headers: { Range: 'bytes=0-7' } });
    assert.equal(ranged.status, 206, 'private media stream must support byte-range requests for seeking');
    assert.equal(ranged.headers.get('content-range'), 'bytes 0-7/' + png.length);
    const rangedBytes = Buffer.from(await ranged.arrayBuffer());
    assert.deepEqual(rangedBytes, png.subarray(0, 8), 'private media range must return the exact requested bytes');

    const streamed = await fetch(ticketUrl);
    assert.equal(streamed.status, 200, 'recipient playback ticket must stream private media');
    const streamedBytes = Buffer.from(await streamed.arrayBuffer());
    assert.deepEqual(streamedBytes, png, 'private media stream must preserve the complete file');

    const wrongFilenameUrl = new URL(ticketUrl);
    wrongFilenameUrl.pathname += '.wrong';
    const wrongFilename = await fetch(wrongFilenameUrl);
    assert.equal(wrongFilename.status, 401, 'playback ticket must be bound to its exact media filename');

    const wallMarker='rimaz-ci-wall-'+Date.now();
    const wallPost=await requestJson('/api/wall',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-session':alpha.sid},
      body:JSON.stringify({text:wallMarker})
    });
    assert.equal(wallPost.text,wallMarker,'wall post must be acknowledged only after its asynchronous durable commit');
    assert.ok(wallPost.id,'wall post must include its committed ID');
    const wallRead=await requestJson('/api/wall/read',{method:'POST',headers:{'Content-Type':'application/json','x-session':alpha.sid},body:JSON.stringify({throughAt:wallPost.at})});
    assert.equal(wallRead.readAt,wallPost.at,'wall read cursor must commit through the asynchronous persistence queue');

    const emptyVoiceState = second.waitFor('voice-state', value => value?.room === 'voice' && value.count === 0);
    await Promise.all([joinRoom(first, alpha.sid, 'voice'), joinRoom(second, beta.sid, 'voice')]);
    await emptyVoiceState;
    const micGranted = first.waitFor('voice-mic-granted');
    const initialVoiceState = second.waitFor('voice-state', value => value?.room === 'voice' && value.count === 1);
    first.emit('request-mic', { room: 'voice', raised: true, seatIndex: 0 });
    await Promise.all([micGranted, initialVoiceState]);

    const duplicateGrant = first.waitFor('voice-mic-granted');
    await assertNoEvent(second, 'voice-state', () => {
      first.emit('request-mic', { room: 'voice', raised: true, seatIndex: 0 });
    });
    await duplicateGrant;

    const offer = { type: 'offer', sdp: 'v=0\r\n' };
    const voiceOffer = second.waitFor('voice-peer-offer', value => value?.from === alpha.sid);
    first.emit('voice-peer-offer', { room: 'voice', to: beta.sid, offer });
    await voiceOffer;

    const answer = { type: 'answer', sdp: 'v=0\r\n' };
    const voiceAnswer = first.waitFor('voice-peer-answer', value => value?.from === beta.sid);
    second.emit('voice-peer-answer', { room: 'voice', to: alpha.sid, answer });
    await voiceAnswer;
    await assertNoEvent(outsider, 'voice-peer-offer', () => {
      first.emit('voice-peer-offer', { room: 'voice', to: intruder.sid, offer });
    });

    const incomingCall = second.waitFor('call-offer', value => value?.from === 'ci-owner');
    first.emit('call-offer', { to: 'integration-peer', offer, video: true });
    await incomingCall;
    const accepted = second.waitFor('call-answer-accepted');
    const callerAnswer = first.waitFor('call-answer', value => value?.from === 'integration-peer');
    second.emit('call-answer', { to: 'ci-owner', answer });
    await Promise.all([accepted, callerAnswer]);
    await assertNoEvent(first, 'call-answer', () => {
      outsider.emit('call-answer', { to: 'ci-owner', answer });
    });

    const lowered = first.waitFor('voice-mic-lowered');
    const loweredState = second.waitFor('voice-state', value => value?.room === 'voice' && value.count === 0);
    first.emit('request-mic', { room: 'voice', raised: false });
    await Promise.all([lowered, loweredState]);
    const duplicateLowered = first.waitFor('voice-mic-lowered');
    await assertNoEvent(second, 'voice-state', () => {
      first.emit('request-mic', { room: 'voice', raised: false });
    });
    await duplicateLowered;

    console.log('✓ authenticated public chat, private text/media authorization and playback, idempotent room-mic transitions, room-scoped voice signaling, and authorized video-call signaling');
  } finally {
    for (const client of clients) client.close();
  }
}

main().catch(error => {
  console.error('✗ authenticated chat integration smoke test:', error.message);
  process.exitCode = 1;
});
