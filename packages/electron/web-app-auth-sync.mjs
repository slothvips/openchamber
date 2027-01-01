import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { z } from 'zod';
import { isEmbeddedWebAppPartition } from './ai-chat-embeds.mjs';

const execFileAsync = promisify(execFile);
const CHROME_EPOCH_OFFSET_SECONDS = 11644473600;
const EGO_KEYCHAIN_SERVICE = 'ego safe storage';
const SYNC_RECORD_VERSION = 1;
const KEYCHAIN_RETRY_DELAY_MS = 60_000;
const keyCache = new Map();
let cachedSecret = '';
let keychainFailedAt = 0;
let keychainPromise = null;

const syncRequestSchema = z.object({
  url: z.string().min(1),
  partition: z.string().min(1),
  mode: z.enum(['auto', 'force']).optional(),
});

const nullableText = z.string().nullable().transform((value) => value ?? '');

const profileCookieSchema = z.object({
  host_key: z.string(),
  name: z.string(),
  value: nullableText,
  encrypted_hex: nullableText,
  path: nullableText,
  expires_utc: z.coerce.number(),
  is_secure: z.coerce.number(),
  is_httponly: z.coerce.number(),
  samesite: z.coerce.number(),
  has_expires: z.coerce.number(),
  is_persistent: z.coerce.number(),
  top_frame_site_key: nullableText,
  source_scheme: z.coerce.number(),
});

const parseUrl = (raw) => {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
};

const cookieDomainsForUrl = (rawUrl) => {
  const parsed = parseUrl(rawUrl);
  if (!parsed) return [];
  const host = parsed.hostname.toLowerCase();
  const domains = new Set([host]);
  if (host === 'chatgpt.com' || host.endsWith('.chatgpt.com') || host === 'chat.openai.com' || host === 'openai.com' || host.endsWith('.openai.com')) {
    domains.add('openai.com');
  }
  return [...domains];
};

const isPublicSuffixLike = (host) => {
  const labels = host.split('.');
  if (labels.length < 2) return true;
  if (labels.length === 2 && labels[1].length === 2) {
    return ['ac', 'co', 'com', 'edu', 'go', 'gov', 'mil', 'ne', 'net', 'or', 'org'].includes(labels[0]);
  }
  return false;
};

export const cookieMatchesEntryUrl = (cookieDomain, rawUrl) => {
  const cookieHost = String(cookieDomain || '').toLowerCase().replace(/^\./, '');
  const parsed = parseUrl(rawUrl);
  if (!cookieHost || !parsed) return false;
  const host = parsed.hostname.toLowerCase();
  if (host === cookieHost) return true;
  if (isPublicSuffixLike(cookieHost)) return false;
  if (host.endsWith(`.${cookieHost}`)) return true;
  const aliases = cookieDomainsForUrl(rawUrl).filter((domain) => domain !== host);
  return aliases.some((alias) => cookieHost === alias || cookieHost.endsWith(`.${alias}`));
};

export const isEgoCookieExpired = (row, nowMs = Date.now()) => {
  if (!Number(row.has_expires) || !row.is_persistent) return false;
  const expires = Number(row.expires_utc);
  if (!Number.isFinite(expires) || expires <= 0) return false;
  return expires / 1000 - CHROME_EPOCH_OFFSET_SECONDS * 1000 <= nowMs;
};

const deriveKey = (secret) => {
  const cached = keyCache.get(secret);
  if (cached) return cached;
  const key = crypto.pbkdf2Sync(secret, 'saltysalt', 1003, 16, 'sha1');
  keyCache.set(secret, key);
  return key;
};

export const decryptEgoCookieValue = ({ encryptedHex, hostKey, secret }) => {
  if (!encryptedHex || !secret) return null;
  const encrypted = Buffer.from(encryptedHex, 'hex');
  if (encrypted.length < 4) return null;
  const version = encrypted.subarray(0, 3).toString('ascii');
  if (version !== 'v10' && version !== 'v11') return null;
  try {
    const decipher = crypto.createDecipheriv('aes-128-cbc', deriveKey(secret), Buffer.alloc(16, 0x20));
    decipher.setAutoPadding(true);
    let plain = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()]);
    const hostHash = crypto.createHash('sha256').update(String(hostKey || '')).digest();
    if (plain.length >= 32 && plain.subarray(0, 32).equals(hostHash)) plain = plain.subarray(32);
    return plain.toString('utf8');
  } catch {
    return null;
  }
};

const sameSiteFromDb = (raw) => {
  const value = Number(raw);
  if (value === 0) return 'no_restriction';
  if (value === 1) return 'lax';
  if (value === 2) return 'strict';
  return 'unspecified';
};

export const rowToElectronCookie = (row, value) => {
  const domainCookie = row.host_key.startsWith('.');
  const host = row.host_key.toLowerCase().replace(/^\./, '');
  const cookiePath = row.path.startsWith('/') ? row.path : '/';
  const secure = Boolean(Number(row.is_secure));
  const scheme = secure || Number(row.source_scheme) === 2 ? 'https' : 'http';
  const details = {
    url: `${scheme}://${host}${cookiePath}`,
    name: row.name,
    value,
    path: cookiePath,
    secure,
    httpOnly: Boolean(Number(row.is_httponly)),
    sameSite: sameSiteFromDb(row.samesite),
  };
  if (domainCookie) details.domain = row.host_key.toLowerCase();
  const expires = Number(row.expires_utc);
  if (Number(row.has_expires) && Number(row.is_persistent) && expires > 0) {
    details.expirationDate = expires / 1_000_000 - CHROME_EPOCH_OFFSET_SECONDS;
  }
  return details;
};

const targetCookieKey = (cookie) => {
  const host = String(cookie.domain || '').replace(/^\./, '').toLowerCase();
  const kind = cookie.hostOnly ? 'host' : 'domain';
  return `${host}|${kind}|${cookie.path || '/'}|${cookie.name}`;
};

const sourceCookieKey = (row) => {
  const host = row.host_key.replace(/^\./, '').toLowerCase();
  const kind = row.host_key.startsWith('.') ? 'domain' : 'host';
  const cookiePath = row.path.startsWith('/') ? row.path : '/';
  return `${host}|${kind}|${cookiePath}|${row.name}`;
};

export const planCookieSync = ({ sourceCookies, targetCookies, mode = 'auto' }) => {
  const existing = new Set(targetCookies.map(targetCookieKey));
  const items = [];
  let skipped = 0;
  for (const entry of sourceCookies) {
    const key = sourceCookieKey(entry.row);
    if (mode !== 'force' && existing.has(key)) {
      skipped += 1;
      continue;
    }
    items.push({ row: entry.row, value: entry.value, details: rowToElectronCookie(entry.row, entry.value) });
  }
  return { items, skipped };
};

const defaultEgoRoot = (platform = process.platform) => (
  platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Citro Labs', 'ego lite') : null
);

const localStateSchema = z.object({
  profile: z.object({
    last_used: z.string().optional(),
    last_active_profiles: z.array(z.string()).optional(),
  }).optional(),
});

const readLocalStateOrder = (egoRoot) => {
  try {
    const parsed = localStateSchema.safeParse(JSON.parse(fs.readFileSync(path.join(egoRoot, 'Local State'), 'utf8')));
    if (!parsed.success) return [];
    const profile = parsed.data.profile;
    const ordered = [profile?.last_used, ...(profile?.last_active_profiles ?? [])];
    return ordered.filter((name) => Boolean(name));
  } catch {
    return [];
  }
};

const listEgoProfiles = (egoRoot) => {
  let entries = [];
  try {
    entries = fs.readdirSync(egoRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'System Profile')
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(egoRoot, name, 'Cookies')));
  const ordered = readLocalStateOrder(egoRoot).filter((name) => dirs.includes(name));
  const remaining = dirs.filter((name) => !ordered.includes(name)).sort();
  return [...ordered, ...remaining].map((name) => ({ name, dbPath: path.join(egoRoot, name, 'Cookies') }));
};

const readProfileCookies = (dbPath) => {
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 1000');
    const rows = db.prepare(`
      SELECT host_key, name, value, hex(encrypted_value) AS encrypted_hex, path, CAST(expires_utc AS TEXT) AS expires_utc,
             is_secure, is_httponly, samesite, has_expires, is_persistent, top_frame_site_key, source_scheme
      FROM cookies
    `).all();
    const result = [];
    for (const row of rows) {
      const parsed = profileCookieSchema.safeParse(row);
      if (parsed.success) result.push(parsed.data);
    }
    return result;
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch { db = undefined; }
  }
};

const findEgoCookies = ({ egoRoot, url, nowMs = Date.now() }) => {
  if (!egoRoot) return null;
  let best = null;
  for (const profile of listEgoProfiles(egoRoot)) {
    const rows = readProfileCookies(profile.dbPath);
    if (!rows) continue;
    const matching = rows.filter((row) => (
      cookieMatchesEntryUrl(row.host_key, url)
      && !(row.top_frame_site_key && row.top_frame_site_key.trim() !== '')
      && !isEgoCookieExpired(row, nowMs)
    ));
    if (matching.length > 0 && (!best || matching.length > best.cookies.length)) {
      best = { profile: profile.name, cookies: matching };
    }
  }
  return best;
};

const getKeychainSecret = async (deps = {}, forceRetry = false) => {
  if (deps.getKeychainSecret) return deps.getKeychainSecret();
  if (cachedSecret) return cachedSecret;
  if (keychainPromise) return keychainPromise;
  if (!forceRetry && keychainFailedAt && Date.now() - keychainFailedAt < KEYCHAIN_RETRY_DELAY_MS) {
    throw new Error('Keychain access was denied recently');
  }
  keychainPromise = execFileAsync('/usr/bin/security', ['find-generic-password', '-s', EGO_KEYCHAIN_SERVICE, '-w'], {
    timeout: 60_000,
    maxBuffer: 4096,
    encoding: 'utf8',
  }).then(({ stdout }) => {
    const secret = String(stdout || '').trim();
    if (!secret) throw new Error('Empty keychain secret');
    cachedSecret = secret;
    keychainFailedAt = 0;
    return secret;
  }).catch((error) => {
    keychainFailedAt = Date.now();
    throw error;
  }).finally(() => {
    keychainPromise = null;
  });
  return keychainPromise;
};

const recordFileSchema = z.object({
  apps: z.record(z.string(), z.object({ url: z.string(), syncedAt: z.string().optional() })).optional(),
});

const readRecordFile = (recordPath) => {
  if (!recordPath) return { version: SYNC_RECORD_VERSION, apps: {} };
  try {
    const parsed = recordFileSchema.safeParse(JSON.parse(fs.readFileSync(recordPath, 'utf8')));
    return { version: SYNC_RECORD_VERSION, apps: parsed.success ? (parsed.data.apps ?? {}) : {} };
  } catch {
    return { version: SYNC_RECORD_VERSION, apps: {} };
  }
};

const writeRecordFile = (recordPath, record) => {
  if (!recordPath) return;
  const dir = path.dirname(recordPath);
  const temp = `${recordPath}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    fs.renameSync(temp, recordPath);
  } catch {
    try { fs.rmSync(temp, { force: true }); } catch { return; }
  }
};

export const syncEmbeddedWebAppCookies = async ({ session, args, log, recordPath, deps = {} }) => {
  const parsed = syncRequestSchema.safeParse(args);
  if (!parsed.success) throw new Error('Invalid web app auth sync request');
  const parsedUrl = parseUrl(parsed.data.url);
  if (!parsedUrl) throw new Error('Invalid web app URL');
  const { partition } = parsed.data;
  const mode = parsed.data.mode === 'force' ? 'force' : 'auto';
  if (!isEmbeddedWebAppPartition(partition)) throw new Error('Invalid web app partition');
  const platform = deps.platform ?? process.platform;
  if (platform !== 'darwin') {
    return { ok: false, reason: 'unsupported-platform', matched: 0, imported: 0, skipped: 0, failed: 0 };
  }
  const normalizedUrl = parsedUrl.toString();
  const record = readRecordFile(recordPath);
  if (mode === 'auto' && record.apps[partition]?.url === normalizedUrl) {
    return { ok: true, reason: 'already-synced', matched: 0, imported: 0, skipped: 0, failed: 0 };
  }
  const egoRoot = deps.egoRoot ?? defaultEgoRoot(platform);
  const found = findEgoCookies({ egoRoot, url: normalizedUrl, nowMs: deps.nowMs ?? Date.now() });
  if (!found) {
    return { ok: true, reason: 'no-matching-cookies', matched: 0, imported: 0, skipped: 0, failed: 0 };
  }
  let secret;
  try {
    secret = await getKeychainSecret(deps, mode === 'force');
  } catch (error) {
    log?.warn?.('[web-app-auth-sync] could not read ego lite keychain key', error?.message);
    return {
      ok: false,
      reason: 'keychain-unavailable',
      message: '无法读取 ego lite 的 Cookie 密钥，请在钥匙串授权弹窗中允许访问',
      matched: found.cookies.length,
      imported: 0,
      skipped: 0,
      failed: 0,
    };
  }
  const decoded = [];
  let failed = 0;
  for (const row of found.cookies) {
    let value = row.value;
    if (row.encrypted_hex) {
      const decrypted = decryptEgoCookieValue({ encryptedHex: row.encrypted_hex, hostKey: row.host_key, secret });
      if (decrypted === null) {
        failed += 1;
        continue;
      }
      value = decrypted;
    }
    decoded.push({ row, value });
  }
  const partitionSession = session.fromPartition(partition);
  let targetCookies;
  try {
    targetCookies = await partitionSession.cookies.get({});
  } catch (error) {
    log?.warn?.('[web-app-auth-sync] could not read existing partition cookies', error?.message);
    return { ok: false, reason: 'target-unavailable', message: '无法读取内嵌网页的 Cookie 存储', matched: found.cookies.length, imported: 0, skipped: 0, failed: 0 };
  }
  const plan = planCookieSync({ sourceCookies: decoded, targetCookies, mode });
  let imported = 0;
  for (const item of plan.items) {
    try {
      await partitionSession.cookies.set(item.details);
      imported += 1;
    } catch (error) {
      failed += 1;
      log?.warn?.('[web-app-auth-sync] could not set cookie', item.details.name, error?.message);
    }
  }
  if (failed === 0 && (imported > 0 || plan.skipped > 0)) {
    record.version = SYNC_RECORD_VERSION;
    record.apps[partition] = { url: normalizedUrl, syncedAt: new Date().toISOString() };
    writeRecordFile(recordPath, record);
  }
  log?.info?.('[web-app-auth-sync] synced web app cookies', { partition, profile: found.profile, matched: found.cookies.length, imported, skipped: plan.skipped, failed });
  return {
    ok: true,
    profile: found.profile,
    matched: found.cookies.length,
    imported,
    skipped: plan.skipped,
    failed,
  };
};
