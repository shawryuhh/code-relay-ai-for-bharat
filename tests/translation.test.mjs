import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TRANSLATION_MODULE_URL = pathToFileURL(
  path.resolve(__dirname, '..', 'server', 'translation.mjs'),
).href;

function runIsolated(script, envOverrides = {}) {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, ...envOverrides },
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `Subprocess failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

test('default offline phrasebook translates scripted EN<->HI exchange with zero outbound fetch calls', () => {
  const out = runIsolated(
    `
    let fetches = 0;
    globalThis.fetch = async () => { fetches += 1; throw new Error('Outbound fetch forbidden'); };
    const mod = await import(${JSON.stringify(TRANSLATION_MODULE_URL)});
    const hiToEn = await mod.translateMessage('मुझे आपसे अकेले में बात करनी है।', 'hi', 'en');
    const enToHi = await mod.translateMessage('Of course. Can we talk in a separate room?', 'en', 'hi');
    const companionHi = await mod.translateMessage('Your companion will wait outside.', 'en', 'hi');
    const moreHi = await mod.translateMessage('Can you tell me more?', 'en', 'hi');
    const aliasReverse = await mod.translateMessage('क्या आप मुझे इसके बारे में और जानकारी दे सकते/सकती हैं?', 'hi', 'en');
    const unknown = await mod.translateMessage('Unlisted fictional sentence for offline test', 'en', 'hi');
    console.log(JSON.stringify({
      fetches,
      setup: mod.describeTranslationSetup(),
      hiToEn,
      enToHi,
      companionHi,
      moreHi,
      aliasReverse,
      unknown,
      detectedHi: mod.detectLocale('मुझे आपसे अकेले में बात करनी है।', 'en'),
    }));
    `,
    { RELAY_PUBLIC_MODE: '', TRANSLATION_PROVIDER: '', TRANSLATION_FORCE_FAIL: '' },
  );

  assert.equal(out.fetches, 0);
  assert.equal(out.detectedHi, 'hi');
  assert.equal(out.hiToEn.status, 'phrasebook');
  assert.equal(out.hiToEn.text, 'I need to speak with you alone.');
  assert.equal(out.enToHi.status, 'phrasebook');
  assert.equal(out.enToHi.text, 'ज़रूर। क्या हम किसी अलग कमरे में बात करें?');
  assert.equal(out.companionHi.text, 'आपके साथ जो आए हैं, वे बाहर इंतज़ार करेंगे।');
  assert.equal(out.moreHi.text, 'कृपया इसके बारे में थोड़ा और बताइए।');
  assert.equal(out.aliasReverse.status, 'phrasebook');
  assert.equal(out.aliasReverse.text, 'Can you tell me more?');
  assert.equal(out.unknown.status, 'failed');
});

test('RELAY_PUBLIC_MODE=1 hard-enforces offline phrasebook even when TRANSLATION_PROVIDER=mymemory', () => {
  const out = runIsolated(
    `
    let fetches = 0;
    globalThis.fetch = async () => { fetches += 1; throw new Error('Outbound fetch forbidden in public mode'); };
    const mod = await import(${JSON.stringify(TRANSLATION_MODULE_URL)});
    const known = await mod.translateMessage('मुझे आपसे अकेले में बात करनी है।', 'hi', 'en');
    const unknown = await mod.translateMessage('Some unlisted public demo message', 'en', 'hi');
    console.log(JSON.stringify({ fetches, setup: mod.describeTranslationSetup(), known, unknown }));
    `,
    { RELAY_PUBLIC_MODE: '1', TRANSLATION_PROVIDER: 'mymemory', TRANSLATION_FORCE_FAIL: '' },
  );

  assert.equal(out.fetches, 0);
  assert.match(out.setup, /offline enforced in public mode/i);
  assert.equal(out.known.status, 'phrasebook');
  assert.equal(out.unknown.status, 'failed');
});

test('TRANSLATION_FORCE_FAIL=1 fails gracefully without throwing or making external calls', () => {
  const out = runIsolated(
    `
    let fetches = 0;
    globalThis.fetch = async () => { fetches += 1; throw new Error('Outbound fetch forbidden'); };
    const mod = await import(${JSON.stringify(TRANSLATION_MODULE_URL)});
    const failed = await mod.translateMessage('मुझे आपसे अकेले में बात करनी है।', 'hi', 'en');
    console.log(JSON.stringify({ fetches, failed }));
    `,
    { TRANSLATION_FORCE_FAIL: '1', RELAY_PUBLIC_MODE: '' },
  );

  assert.equal(out.fetches, 0);
  assert.equal(out.failed.status, 'failed');
});
