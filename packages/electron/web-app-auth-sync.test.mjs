import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  cookieMatchesEntryUrl,
  decryptEgoCookieValue,
  isEgoCookieExpired,
  planCookieSync,
  rowToElectronCookie,
  syncEmbeddedWebAppCookies,
} from './web-app-auth-sync.mjs';

const SECRET = 'test-ego-secret';
const CHROME_OFFSET_SECONDS = 11644473600;

const chromeTime = (unixSeconds) => Math.round((unixSeconds + CHROME_OFFSET_SECONDS) * 1000) * 1000;

const encryptCookie = ({ hostKey, value, withHostHash = true, version = 'v10' }) => {
  const key = crypto.pbkdf2Sync(SECRET, 'saltysalt', 1003, 16, 'sha1');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20));
  const prefix = withHostHash ? crypto.createHash('sha256').update(hostKey).digest() : Buffer.alloc(0);
  const encrypted = Buffer.concat([Buffer.from(version, 'ascii'), cipher.update(Buffer.concat([prefix, Buffer.from(value, 'utf8')])), cipher.final()]);
  return encrypted.toString('hex');
};

const createCookieDb = (dbPath, rows) => {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE cookies (
      host_key TEXT NOT NULL,
      name TEXT NOT NULL,
      value TEXT NOT NULL,
      encrypted_value BLOB NOT NULL,
      path TEXT NOT NULL,
      expires_utc INTEGER NOT NULL,
      is_secure INTEGER NOT NULL,
      is_httponly INTEGER NOT NULL,
      samesite INTEGER NOT NULL,
      has_expires INTEGER NOT NULL,
      is_persistent INTEGER NOT NULL,
      top_frame_site_key TEXT NOT NULL,
      source_scheme INTEGER NOT NULL
    )
  `);
  const insert = db.prepare('INSERT INTO cookies VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const row of rows) {
    insert.run(
      row.hostKey,
      row.name,
      row.value ?? '',
      Buffer.from(row.encryptedHex ?? '', 'hex'),
      row.path ?? '/',
      row.expiresUtc ?? 0,
      row.secure ? 1 : 0,
      row.httpOnly ? 1 : 0,
      row.sameSite ?? 1,
      row.hasExpires ? 1 : 0,
      row.isPersistent ? 1 : 0,
      row.topFrameSiteKey ?? '',
      row.sourceScheme ?? 2,
    );
  }
  db.close();
};

test('matches only the entry site and known auth domains', () => {
  assert.equal(cookieMatchesEntryUrl('.linux.do', 'https://linux.do/tag/444'), true);
  assert.equal(cookieMatchesEntryUrl('linux.do', 'https://tag.linux.do/'), true);
  assert.equal(cookieMatchesEntryUrl('.google.com', 'https://gemini.google.com/app'), true);
  assert.equal(cookieMatchesEntryUrl('.openai.com', 'https://chatgpt.com/'), true);
  assert.equal(cookieMatchesEntryUrl('.example.com', 'https://linux.do/'), false);
  assert.equal(cookieMatchesEntryUrl('.co.uk', 'https://example.co.uk/'), false);
  assert.equal(cookieMatchesEntryUrl('localhost', 'http://localhost:3000/'), true);
});

test('decrypts v10 cookies with and without the host hash prefix', () => {
  const withHash = encryptCookie({ hostKey: '.linux.do', value: '_t-value' });
  assert.equal(decryptEgoCookieValue({ encryptedHex: withHash, hostKey: '.linux.do', secret: SECRET }), '_t-value');
  const withoutHash = encryptCookie({ hostKey: 'linux.do', value: 'session-value', withHostHash: false });
  assert.equal(decryptEgoCookieValue({ encryptedHex: withoutHash, hostKey: 'linux.do', secret: SECRET }), 'session-value');
  assert.equal(decryptEgoCookieValue({ encryptedHex: withHash, hostKey: '.linux.do', secret: 'wrong' }), null);
  assert.equal(decryptEgoCookieValue({ encryptedHex: '76323000', hostKey: 'linux.do', secret: SECRET }), null);
});

test('builds Electron cookie details and filters expired cookies', () => {
  const nowMs = Date.UTC(2027, 0, 1);
  const row = {
    host_key: '.linux.do',
    name: '_t',
    value: '',
    encrypted_hex: '',
    path: '/',
    expires_utc: chromeTime(nowMs / 1000 + 3600),
    is_secure: 1,
    is_httponly: 1,
    samesite: 0,
    has_expires: 1,
    is_persistent: 1,
    top_frame_site_key: '',
    source_scheme: 2,
  };
  const details = rowToElectronCookie(row, 'secret');
  assert.equal(details.url, 'https://linux.do/');
  assert.equal(details.domain, '.linux.do');
  assert.equal(details.sameSite, 'no_restriction');
  assert.equal(details.httpOnly, true);
  assert.equal(details.expirationDate, Math.round((row.expires_utc / 1_000_000 - CHROME_OFFSET_SECONDS) * 1e6) / 1e6);
  assert.equal(isEgoCookieExpired(row, nowMs), false);
  assert.equal(isEgoCookieExpired({ ...row, expires_utc: chromeTime(nowMs / 1000 - 10) }, nowMs), true);
  assert.equal(isEgoCookieExpired({ ...row, has_expires: 0, is_persistent: 0, expires_utc: 0 }, nowMs), false);
  const hostOnly = rowToElectronCookie({ ...row, host_key: 'linux.do', is_secure: 0, source_scheme: 1, has_expires: 0, is_persistent: 0, expires_utc: 0 }, 'v');
  assert.equal('domain' in hostOnly, false);
  assert.equal(hostOnly.url, 'http://linux.do/');
  assert.equal('expirationDate' in hostOnly, false);
});

test('auto mode keeps existing target cookies while force mode overwrites them', () => {
  const row = { host_key: '.linux.do', name: '_t', value: 'new', encrypted_hex: '', path: '/', expires_utc: 0, is_secure: 1, is_httponly: 1, samesite: 1, has_expires: 0, is_persistent: 0, top_frame_site_key: '', source_scheme: 2 };
  const source = [{ row, value: 'new' }];
  const target = [{ domain: '.linux.do', hostOnly: false, name: '_t', path: '/' }];
  const auto = planCookieSync({ sourceCookies: source, targetCookies: target, mode: 'auto' });
  assert.equal(auto.items.length, 0);
  assert.equal(auto.skipped, 1);
  const force = planCookieSync({ sourceCookies: source, targetCookies: target, mode: 'force' });
  assert.equal(force.items.length, 1);
  assert.equal(force.items[0].details.value, 'new');
});

test('syncs matching cookies from the best ego profile and records the sync', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-auth-sync-'));
  try {
    const egoRoot = path.join(root, 'ego');
    fs.mkdirSync(egoRoot, { recursive: true });
    fs.writeFileSync(path.join(egoRoot, 'Local State'), JSON.stringify({ profile: { last_used: 'Profile 2', last_active_profiles: ['Profile 2', 'Profile 1'] } }));
    const future = chromeTime(Date.now() / 1000 + 3600);
    const past = chromeTime(Date.now() / 1000 - 60);
    createCookieDb(path.join(egoRoot, 'Profile 2', 'Cookies'), [
      { hostKey: '.linux.do', name: 'only-profile-2', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'p2' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true, httpOnly: true },
    ]);
    createCookieDb(path.join(egoRoot, 'Profile 1', 'Cookies'), [
      { hostKey: '.linux.do', name: '_t', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'token' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true, httpOnly: true },
      { hostKey: 'linux.do', name: '_forum_session', encryptedHex: encryptCookie({ hostKey: 'linux.do', value: 'session', withHostHash: false }), expiresUtc: 0, hasExpires: false, isPersistent: false, secure: true, httpOnly: true },
      { hostKey: 'linux.do', name: 'expired', encryptedHex: encryptCookie({ hostKey: 'linux.do', value: 'old' }), expiresUtc: past, hasExpires: true, isPersistent: true, secure: true },
      { hostKey: '.linux.do', name: 'partitioned', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'p' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true, topFrameSiteKey: 'https://linux.do' },
      { hostKey: '.example.com', name: 'other', encryptedHex: encryptCookie({ hostKey: '.example.com', value: 'x' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true },
    ]);
    const recordPath = path.join(root, 'state', 'auth-sync.json');
    const setCalls = [];
    let stored = [];
    const partitionSession = {
      cookies: {
        get: async () => stored,
        set: async (details) => {
          setCalls.push(details);
          const host = new URL(details.url).hostname;
          stored = [...stored.filter((cookie) => !(cookie.name === details.name && cookie.path === details.path && cookie.domain === (details.domain || host))), {
            domain: details.domain || host,
            hostOnly: !details.domain,
            name: details.name,
            path: details.path,
            value: details.value,
          }];
        },
      },
    };
    const session = { fromPartition: (partition) => { assert.equal(partition, 'persist:openchamber-webapp-linuxdo'); return partitionSession; } };
    const log = { info: () => {}, warn: () => {} };
    const args = { url: 'https://linux.do/tag/444', partition: 'persist:openchamber-webapp-linuxdo', mode: 'auto' };
    const deps = { platform: 'darwin', egoRoot, getKeychainSecret: async () => SECRET };

    const first = await syncEmbeddedWebAppCookies({ session, args, log, recordPath, deps });
    assert.deepEqual(first, { ok: true, profile: 'Profile 1', matched: 2, imported: 2, skipped: 0, failed: 0 });
    assert.equal(setCalls.length, 2);
    assert.equal(setCalls[0].name, '_t');
    assert.equal(setCalls[0].value, 'token');
    assert.equal(setCalls[0].domain, '.linux.do');
    assert.equal(setCalls[1].name, '_forum_session');
    assert.equal('domain' in setCalls[1], false);
    assert.equal(JSON.parse(fs.readFileSync(recordPath, 'utf8')).apps['persist:openchamber-webapp-linuxdo'].url, 'https://linux.do/tag/444');

    const second = await syncEmbeddedWebAppCookies({ session, args, log, recordPath, deps });
    assert.equal(second.reason, 'already-synced');
    assert.equal(setCalls.length, 2);

    const forced = await syncEmbeddedWebAppCookies({ session, args: { ...args, mode: 'force' }, log, recordPath, deps });
    assert.equal(forced.imported, 2);
    assert.equal(setCalls.length, 4);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reports missing matches and keychain failures without writing a sync record', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-auth-sync-'));
  try {
    const egoRoot = path.join(root, 'ego');
    fs.mkdirSync(path.join(egoRoot, 'Profile 1'), { recursive: true });
    const recordPath = path.join(root, 'record.json');
    const session = { fromPartition: () => ({ cookies: { get: async () => [], set: async () => {} } }) };
    const log = { info: () => {}, warn: () => {} };
    const partition = 'persist:openchamber-webapp-fail';
    let keychainCalled = false;
    const missing = await syncEmbeddedWebAppCookies({
      session,
      args: { url: 'https://linux.do/', partition, mode: 'auto' },
      log,
      recordPath,
      deps: { platform: 'darwin', egoRoot, getKeychainSecret: async () => { keychainCalled = true; return SECRET; } },
    });
    assert.equal(missing.reason, 'no-matching-cookies');
    assert.equal(keychainCalled, false);
    assert.equal(fs.existsSync(recordPath), false);

    const future = chromeTime(Date.now() / 1000 + 3600);
    createCookieDb(path.join(egoRoot, 'Profile 1', 'Cookies'), [
      { hostKey: '.linux.do', name: '_t', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'token' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true },
    ]);
    const denied = await syncEmbeddedWebAppCookies({
      session,
      args: { url: 'https://linux.do/', partition, mode: 'auto' },
      log,
      recordPath,
      deps: { platform: 'darwin', egoRoot, getKeychainSecret: async () => { throw new Error('denied'); } },
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, 'keychain-unavailable');
    assert.equal(fs.existsSync(recordPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('does not record a failed sync, so auto mode retries next time', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-auth-sync-'));
  try {
    const egoRoot = path.join(root, 'ego');
    const future = chromeTime(Date.now() / 1000 + 3600);
    createCookieDb(path.join(egoRoot, 'Profile 1', 'Cookies'), [
      { hostKey: '.linux.do', name: 'good', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'token' }), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true },
      { hostKey: '.linux.do', name: 'unsupported', encryptedHex: Buffer.from('v20-not-decryptable').toString('hex'), expiresUtc: future, hasExpires: true, isPersistent: true, secure: true },
    ]);
    const recordPath = path.join(root, 'state', 'auth-sync.json');
    let stored = [];
    const session = {
      fromPartition: () => ({
        cookies: {
          get: async () => stored,
          set: async (details) => {
            stored = [...stored, { domain: details.domain || new URL(details.url).hostname, hostOnly: !details.domain, name: details.name, path: details.path }];
          },
        },
      }),
    };
    const args = { url: 'https://linux.do/', partition: 'persist:openchamber-webapp-linuxdo', mode: 'auto' };
    const deps = { platform: 'darwin', egoRoot, getKeychainSecret: async () => SECRET };
    const first = await syncEmbeddedWebAppCookies({ session, args, log: { info: () => {}, warn: () => {} }, recordPath, deps });
    assert.equal(first.imported, 1);
    assert.equal(first.failed, 1);
    assert.equal(fs.existsSync(recordPath), false);
    const second = await syncEmbeddedWebAppCookies({ session, args, log: { info: () => {}, warn: () => {} }, recordPath, deps });
    assert.notEqual(second.reason, 'already-synced');
    assert.equal(second.failed, 1);
    assert.equal(fs.existsSync(recordPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses to overwrite cookies when the partition cookie store cannot be read', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-auth-sync-'));
  try {
    const egoRoot = path.join(root, 'ego');
    createCookieDb(path.join(egoRoot, 'Profile 1', 'Cookies'), [
      { hostKey: '.linux.do', name: '_t', encryptedHex: encryptCookie({ hostKey: '.linux.do', value: 'token' }), expiresUtc: 0, hasExpires: false, isPersistent: false, secure: true },
    ]);
    let setCalled = false;
    const session = { fromPartition: () => ({ cookies: { get: async () => { throw new Error('db locked'); }, set: async () => { setCalled = true; } } }) };
    const result = await syncEmbeddedWebAppCookies({
      session,
      args: { url: 'https://linux.do/', partition: 'persist:openchamber-webapp-linuxdo', mode: 'auto' },
      log: { info: () => {}, warn: () => {} },
      recordPath: path.join(root, 'record.json'),
      deps: { platform: 'darwin', egoRoot, getKeychainSecret: async () => SECRET },
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'target-unavailable');
    assert.equal(setCalled, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
