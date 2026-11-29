'use strict';

/**
 * Offline checks for chat photo upload (normalize + Gemini parts, no live API).
 * Run: node scripts/verify-chat-photo.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

process.env.GEMINI_API_KEY = '';
process.env.GEMINI_API_KEY_2 = '';

const {
  normalizeChatImage,
  normalizeChatMessages,
  toGeminiContents,
  MAX_CHAT_IMAGE_BYTES,
  PHOTO_PLACEHOLDER_TEXT,
  CHAT_IMAGE_MIME_ALLOW,
  app,
} = require('../server');

assert.ok(CHAT_IMAGE_MIME_ALLOW.has('image/jpeg'));
assert.ok(CHAT_IMAGE_MIME_ALLOW.has('image/png'));
assert.ok(CHAT_IMAGE_MIME_ALLOW.has('image/webp'));
assert.ok(CHAT_IMAGE_MIME_ALLOW.has('image/gif'));
assert.ok(MAX_CHAT_IMAGE_BYTES >= 200_000);

// Tiny valid-looking JPEG base64 (1x1 pixel).
const TINY_JPEG_B64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGcP//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hf//Z';

assert.strictEqual(normalizeChatImage(null), null);
assert.strictEqual(normalizeChatImage({ mimeType: 'image/tiff', data: TINY_JPEG_B64 }), null);
assert.strictEqual(normalizeChatImage({ mimeType: 'image/jpeg', data: 'short' }), null);

const okImg = normalizeChatImage({ mimeType: 'image/jpeg', data: TINY_JPEG_B64 });
assert.ok(okImg);
assert.strictEqual(okImg.mimeType, 'image/jpeg');
assert.ok(okImg.data.length > 32);

const dataUrlImg = normalizeChatImage({
  mimeType: 'image/jpeg',
  data: `data:image/jpeg;base64,${TINY_JPEG_B64}`,
});
assert.ok(dataUrlImg);
assert.strictEqual(dataUrlImg.data, TINY_JPEG_B64);

// Photo-only turn → placeholder text.
const photoOnly = normalizeChatMessages([
  { role: 'user', content: '  ', image: { mimeType: 'image/jpeg', data: TINY_JPEG_B64 } },
]);
assert.strictEqual(photoOnly.length, 1);
assert.strictEqual(photoOnly[0].content, PHOTO_PLACEHOLDER_TEXT);
assert.ok(photoOnly[0].image);

// Only latest user image kept.
const multi = normalizeChatMessages([
  {
    role: 'user',
    content: 'раньше',
    image: { mimeType: 'image/jpeg', data: TINY_JPEG_B64 },
  },
  { role: 'assistant', content: 'ок' },
  {
    role: 'user',
    content: 'что приготовить?',
    image: { mimeType: 'image/png', data: TINY_JPEG_B64 },
  },
]);
assert.strictEqual(multi.length, 3);
assert.strictEqual(multi[0].image, undefined);
assert.ok(multi[2].image);
assert.strictEqual(multi[2].image.mimeType, 'image/png');

const contents = toGeminiContents(multi);
assert.strictEqual(contents.length, 3);
assert.strictEqual(contents[2].role, 'user');
assert.strictEqual(contents[2].parts.length, 2);
assert.ok(contents[2].parts[0].inline_data);
assert.strictEqual(contents[2].parts[0].inline_data.mime_type, 'image/png');
assert.strictEqual(contents[2].parts[1].text, 'что приготовить?');
assert.strictEqual(contents[0].parts.length, 1);

// UI + prompt + privacy mentions.
const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const scriptJs = fs.readFileSync(path.join(root, 'public', 'script.js'), 'utf8');
const promptTxt = fs.readFileSync(path.join(root, 'prompt.txt'), 'utf8');
const privacyHtml = fs.readFileSync(path.join(root, 'public', 'privacy.html'), 'utf8');

assert.match(indexHtml, /id="photo-input"/);
assert.match(indexHtml, /id="attach"/);
assert.match(indexHtml, /id="term-attach"/);
assert.match(indexHtml, /прикреплённые фото/i);
assert.match(scriptJs, /prepareChatPhoto/);
assert.match(scriptJs, /pendingPhoto/);
assert.match(promptTxt, /Фото в чате \(vision\)/);
assert.match(promptTxt, /холодильник/i);
assert.match(promptTxt, /не подыгрывай/i);
assert.match(privacyHtml, /фото/i);

function listen(appRef) {
  return new Promise((resolve) => {
    const server = http.createServer(appRef);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function main() {
  const { server, base } = await listen(app);
  try {
    // Mock path still accepts image on /api/chat (SSE).
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({
        messages: [
          {
            role: 'user',
            content: 'Что можно из этого?',
            image: { mimeType: 'image/jpeg', data: TINY_JPEG_B64 },
          },
        ],
      }),
    });
    assert.ok(res.ok);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/i);
    const text = await res.text();
    assert.match(text, /data:/);
  } finally {
    server.close();
  }

  console.log('verify:chat-photo ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
