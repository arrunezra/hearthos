import CryptoJS from 'crypto-js';
import * as Keychain from 'react-native-keychain';
import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

type CacheKeys = { encryptionKey: CryptoJS.lib.WordArray; authenticationKey: CryptoJS.lib.WordArray };

export type MyImageCacheMetadata = {
  id: number;
  mimeType: string;
  byteSize: number;
  createdAt: string;
};

type CacheRecord = MyImageCacheMetadata & {
  version: 1;
  iv: string;
  ciphertext: string;
  mac: string;
};

const KEYCHAIN_SERVICE = 'com.hearthos.my-images-cache-key';
const CACHE_VERSION = 1;

function randomHex(byteCount: number): string {
  const random = new Uint8Array(byteCount);
  const secureCrypto = (globalThis as any).crypto;
  if (!secureCrypto?.getRandomValues) throw new Error('Secure random generator is unavailable. Restart the app after installing the secure cache update.');
  secureCrypto.getRandomValues(random);
  return Array.from(random, value => value.toString(16).padStart(2, '0')).join('');
}

function keychainOptions(uid: string) {
  return {
    service: `${KEYCHAIN_SERVICE}.${uid}`,
    ...(Platform.OS === 'android' ? { storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH } : {}),
  };
}

async function getCacheKeys(uid: string): Promise<CacheKeys> {
  const options = keychainOptions(uid);
  const credentials = await Keychain.getGenericPassword({ service: options.service });
  let hexKey: string;
  if (!credentials) {
    hexKey = randomHex(64);
    const saved = await Keychain.setGenericPassword(uid, hexKey, options);
    if (!saved) throw new Error('Could not initialize secure local image cache.');
  } else {
    hexKey = credentials.password;
  }
  if (!/^[a-f0-9]{128}$/i.test(hexKey)) {
    throw new Error('Secure local image cache key is invalid. Clear the My Images local cache and unlock again.');
  }
  return {
    encryptionKey: CryptoJS.enc.Hex.parse(hexKey.slice(0, 64)),
    authenticationKey: CryptoJS.enc.Hex.parse(hexKey.slice(64)),
  };
}

export async function getMyImagesCacheDirectory(): Promise<string> {
  const directory = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/my_images_encrypted_cache`;
  if (!(await ReactNativeBlobUtil.fs.exists(directory))) await ReactNativeBlobUtil.fs.mkdir(directory);
  return directory;
}

export function getMyImageCachePath(directory: string, uid: string, imageId: number): string {
  return `${directory}/${uid}_${imageId}.cache`;
}

function getMac(uid: string, metadata: MyImageCacheMetadata, iv: string, ciphertext: string, key: CryptoJS.lib.WordArray): string {
  const context = `${CACHE_VERSION}|${uid}|${metadata.id}|${metadata.mimeType}|${metadata.byteSize}|${metadata.createdAt}|${iv}|${ciphertext}`;
  return CryptoJS.HmacSHA256(context, key).toString(CryptoJS.enc.Hex);
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function readCachedMyImage(path: string, uid: string, metadata: MyImageCacheMetadata): Promise<string | null> {
  if (!(await ReactNativeBlobUtil.fs.exists(path))) return null;
  try {
    const raw = await ReactNativeBlobUtil.fs.readFile(path, 'utf8');
    const record = JSON.parse(raw) as CacheRecord;
    if (record.version !== CACHE_VERSION || record.id !== metadata.id || record.mimeType !== metadata.mimeType ||
        Number(record.byteSize) !== Number(metadata.byteSize) || record.createdAt !== metadata.createdAt) {
      await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
      return null;
    }
    const keys = await getCacheKeys(uid);
    const expectedMac = getMac(uid, metadata, record.iv, record.ciphertext, keys.authenticationKey);
    if (!constantTimeEqual(expectedMac, record.mac)) throw new Error('Local image cache authentication failed.');
    const decrypted = CryptoJS.AES.decrypt(
      { ciphertext: CryptoJS.enc.Base64.parse(record.ciphertext) } as CryptoJS.lib.CipherParams,
      keys.encryptionKey,
      { iv: CryptoJS.enc.Hex.parse(record.iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
    );
    if (!decrypted.sigBytes) throw new Error('Local image cache could not be decrypted.');
    const base64 = CryptoJS.enc.Base64.stringify(decrypted);
    if (base64.length === 0) throw new Error('Local image cache is empty.');
    return base64;
  } catch {
    await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
    return null;
  }
}

export async function writeCachedMyImage(path: string, uid: string, metadata: MyImageCacheMetadata, imageBase64: string): Promise<void> {
  const keys = await getCacheKeys(uid);
  const iv = randomHex(16);
  const ciphertext = CryptoJS.AES.encrypt(
    CryptoJS.enc.Base64.parse(imageBase64),
    keys.encryptionKey,
    { iv: CryptoJS.enc.Hex.parse(iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
  ).ciphertext.toString(CryptoJS.enc.Base64);
  const record: CacheRecord = {
    ...metadata,
    version: CACHE_VERSION,
    iv,
    ciphertext,
    mac: getMac(uid, metadata, iv, ciphertext, keys.authenticationKey),
  };
  const temporaryPath = `${path}.tmp`;
  await ReactNativeBlobUtil.fs.writeFile(temporaryPath, JSON.stringify(record), 'utf8');
  await ReactNativeBlobUtil.fs.mv(temporaryPath, path);
}

export async function pruneMyImageCache(directory: string, uid: string, keepIds: Set<number>): Promise<void> {
  const prefix = `${uid}_`;
  const entries = await ReactNativeBlobUtil.fs.ls(directory).catch(() => [] as string[]);
  await Promise.all(entries
    .filter(name => name.startsWith(prefix) && name.endsWith('.cache'))
    .filter(name => !keepIds.has(Number(name.slice(prefix.length, -'.cache'.length))))
    .map(name => ReactNativeBlobUtil.fs.unlink(`${directory}/${name}`).catch(() => undefined)));
}

