const test = require('node:test');
const assert = require('node:assert');
const { createCanvas } = require('@napi-rs/canvas');
const { PermissionFlagsBits } = require('discord.js');
const [slash, contextMenu] = require('../src/commands/removebg');
const { handleComponent, emojiName } = require('../src/commands/removebg');

async function circleDataUrl() {
  const c = createCanvas(400, 300);
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 400, 300);
  x.fillStyle = '#e00000';
  x.beginPath();
  x.arc(200, 150, 90, 0, Math.PI * 2);
  x.fill();
  return `data:image/png;base64,${(await c.encode('png')).toString('base64')}`;
}

// Records every reply-ish call: [method, payload]
function fakeInteraction(extra) {
  const calls = [];
  const rec = (name) => async (p) => { calls.push([name, p]); };
  return { calls, guild: null, reply: rec('reply'), deferReply: rec('deferReply'), editReply: rec('editReply'), showModal: rec('showModal'), ...extra };
}
const text = (p) => (typeof p === 'string' ? p : p.content);

test('slash rejects a non-image attachment without running the worker', async () => {
  const i = fakeInteraction({
    options: { getAttachment: () => ({ contentType: 'application/pdf', size: 1000, url: 'data:,x' }), getBoolean: () => null },
  });
  await slash.execute(i);
  assert.strictEqual(i.calls[0][0], 'reply');
  assert.ok(i.calls[0][1].ephemeral);
  assert.match(text(i.calls[0][1]), /ảnh/);
});

test('slash rejects images over 10 MB', async () => {
  const i = fakeInteraction({
    options: { getAttachment: () => ({ contentType: 'image/png', size: 11 * 1024 * 1024, url: 'data:,x' }), getBoolean: () => null },
  });
  await slash.execute(i);
  assert.strictEqual(i.calls[0][0], 'reply');
  assert.ok(i.calls[0][1].ephemeral);
});

test('slash replies with a 320 PNG and emoji/sticker buttons', { timeout: 120_000 }, async () => {
  const url = await circleDataUrl();
  const i = fakeInteraction({ options: { getAttachment: () => ({ contentType: 'image/png', size: 5000, url }), getBoolean: () => null } });
  await slash.execute(i);
  const [method, payload] = i.calls.at(-1);
  assert.strictEqual(method, 'editReply');
  assert.strictEqual(payload.files.length, 1);
  const ids = payload.components[0].components.map((b) => b.data.custom_id);
  assert.deepStrictEqual(ids, ['removebg:emoji', 'removebg:sticker']);
});

test('context menu uses the first image attachment of the target message', { timeout: 120_000 }, async () => {
  const url = await circleDataUrl();
  const att = new Map([['1', { contentType: 'image/png', size: 5000, url }]]);
  const i = fakeInteraction({ targetMessage: { attachments: att, embeds: [] } });
  await contextMenu.execute(i);
  assert.strictEqual(i.calls.at(-1)[0], 'editReply');
  assert.strictEqual(i.calls.at(-1)[1].files.length, 1);
});

test('context menu without an image replies ephemerally', async () => {
  const i = fakeInteraction({ targetMessage: { attachments: new Map(), embeds: [] } });
  await contextMenu.execute(i);
  assert.ok(i.calls[0][1].ephemeral);
});

test('buttons refuse members without Manage Expressions', async () => {
  const i = fakeInteraction({ isButton: () => true, isModalSubmit: () => false, customId: 'removebg:emoji', message: { id: '42' }, memberPermissions: { has: () => false } });
  await handleComponent(i);
  assert.strictEqual(i.calls[0][0], 'reply');
  assert.ok(i.calls[0][1].ephemeral);
});

test('emoji button opens a name modal tied to the message', async () => {
  const i = fakeInteraction({
    isButton: () => true, isModalSubmit: () => false, customId: 'removebg:emoji', message: { id: '42' },
    memberPermissions: { has: (p) => p === PermissionFlagsBits.ManageGuildExpressions },
  });
  await handleComponent(i);
  assert.strictEqual(i.calls[0][0], 'showModal');
  assert.strictEqual(i.calls[0][1].data.custom_id, 'removebg:emojiModal:42');
});

test('emojiName keeps letters/digits/underscore and lowercases', () => {
  assert.strictEqual(emojiName('Mèo Cute!'), 'meo_cute');
  assert.strictEqual(emojiName('a'), null);
  assert.strictEqual(emojiName('x'.repeat(40)).length, 32);
});

function modalInteraction(kind, name, { create, message } = {}) {
  const created = [];
  const i = fakeInteraction({
    isButton: () => false, isModalSubmit: () => true, customId: `removebg:${kind}Modal:42`,
    memberPermissions: { has: () => true },
    fields: { getTextInputValue: () => name },
    channel: { messages: { fetch: async () => { if (!message) throw Object.assign(new Error('Unknown Message'), { code: 10008 }); return message; } } },
    guild: {
      id: 'g',
      emojis: { create: async (o) => { created.push(['emoji', o]); if (create) await create(); return { toString: () => `<:${o.name}:1>`, name: o.name }; } },
      stickers: { create: async (o) => { created.push(['sticker', o]); if (create) await create(); return { name: o.name }; } },
    },
    user: { tag: 'u', id: '1' },
  });
  return { i, created };
}

async function botMessage() {
  const url = await circleDataUrl();
  return { attachments: new Map([['1', { url }]]) };
}

test('emoji modal creates a 128 px emoji with a cleaned name', { timeout: 60_000 }, async () => {
  const { i, created } = modalInteraction('emoji', 'Mèo Cute', { message: await botMessage() });
  await handleComponent(i);
  assert.strictEqual(created[0][0], 'emoji');
  assert.strictEqual(created[0][1].name, 'meo_cute');
  assert.ok(Buffer.isBuffer(created[0][1].attachment));
  assert.match(text(i.calls.at(-1)[1]), /meo_cute/);
});

test('sticker modal creates a sticker with a default emoji tag', { timeout: 60_000 }, async () => {
  const { i, created } = modalInteraction('sticker', 'Mèo', { message: await botMessage() });
  await handleComponent(i);
  assert.strictEqual(created[0][0], 'sticker');
  assert.strictEqual(created[0][1].name, 'Mèo');
  assert.strictEqual(created[0][1].tags, '🙂');
});

test('full emoji slots give a clear message', { timeout: 60_000 }, async () => {
  const { i } = modalInteraction('emoji', 'cat', {
    message: await botMessage(),
    create: async () => { throw Object.assign(new Error('Maximum'), { code: 30008 }); },
  });
  await handleComponent(i);
  assert.match(text(i.calls.at(-1)[1]), /hết chỗ/);
});

test('deleted source message gives a clear message', async () => {
  const { i } = modalInteraction('emoji', 'cat', {});
  await handleComponent(i);
  assert.match(text(i.calls.at(-1)[1]), /không còn/);
});

test('slash rejects images with a side over 8000 px before downloading', async () => {
  const i = fakeInteraction({
    options: { getAttachment: () => ({ contentType: 'image/png', size: 500_000, width: 14000, height: 14000, url: 'data:,x' }), getBoolean: () => null },
  });
  await slash.execute(i);
  assert.strictEqual(i.calls[0][0], 'reply');
  assert.ok(i.calls[0][1].ephemeral);
});

test('context menu reads embed images through the Discord proxy URL', { timeout: 120_000 }, async () => {
  const proxyURL = await circleDataUrl();
  const i = fakeInteraction({
    targetMessage: { attachments: new Map(), embeds: [{ image: { url: 'http://127.0.0.1:9/never', proxyURL } }] },
  });
  await contextMenu.execute(i);
  assert.strictEqual(i.calls.at(-1)[0], 'editReply');
  assert.strictEqual(i.calls.at(-1)[1].files.length, 1);
});

test('downloads stop as soon as they pass 10 MB', { timeout: 20_000 }, async () => {
  // Server that streams forever: must be cut off quickly, not buffered
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'image/png' });
    const chunk = Buffer.alloc(1024 * 1024);
    const t = setInterval(() => res.write(chunk), 1);
    res.on('close', () => clearInterval(t));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/x.png`;
  const i = fakeInteraction({ targetMessage: { attachments: new Map(), embeds: [{ image: { url, proxyURL: url } }] } });
  const t0 = Date.now();
  await contextMenu.execute(i);
  server.closeAllConnections();
  server.close();
  assert.ok(Date.now() - t0 < 10_000, 'gave up quickly');
  assert.match(text(i.calls.at(-1)[1]), /không đọc được/i);
});

test('modal uses the message Discord attached instead of re-fetching it', { timeout: 60_000 }, async () => {
  const { i, created } = modalInteraction('emoji', 'cat', {});
  i.message = await botMessage(); // channel fetch throws (no Read Message History), but the message is attached
  await handleComponent(i);
  assert.strictEqual(created[0][0], 'emoji');
});

test('buttons accept members with only Create Expressions', async () => {
  const i = fakeInteraction({
    isButton: () => true, isModalSubmit: () => false, customId: 'removebg:sticker', message: { id: '7' },
    memberPermissions: { has: (p) => p === PermissionFlagsBits.CreateGuildExpressions },
  });
  await handleComponent(i);
  assert.strictEqual(i.calls[0][0], 'showModal');
});
