import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

export interface AuthTokenClaims {
  uid: string;
  orgId: string;
  role: string;
  iat: number;
  exp: number;
}

export interface EncryptedBackupEnvelope {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  encryptedAt: string;
}

const EPHEMERAL_AUTH_SIGNING_SECRET = randomBytes(32).toString('hex');

function isPlaceholderSecret(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith('MY_') || trimmed.startsWith('CHANGE_ME');
}

function getAuthSigningSecret(): string {
  const configured = process.env.AUTH_TOKEN_SECRET?.trim();
  if (configured && configured.length >= 16 && !isPlaceholderSecret(configured)) {
    return configured;
  }
  return EPHEMERAL_AUTH_SIGNING_SECRET;
}

function requireSecret(envName: string, minLength = 16): string {
  const value = process.env[envName];
  if (!value || value.trim().length < minLength || isPlaceholderSecret(value)) {
    throw new Error(
      `Missing or weak server secret "${envName}". Must be configured with at least ${minLength} characters.`
    );
  }
  return value.trim();
}

function deriveAes256Key(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return createHash('sha256').update(rawKey, 'utf8').digest();
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('كلمة المرور يجب أن لا تقل عن 8 أحرف.');
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (typeof password !== 'string' || password.length === 0 || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = scryptSync(password, salt, expectedBuf.length);
    return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

export function signAuthToken(
  claims: Omit<AuthTokenClaims, 'iat' | 'exp'>,
  ttlSeconds = 3600
): string {
  const secret = getAuthSigningSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const fullClaims: AuthTokenClaims = {
    ...claims,
    iat: nowSec,
    exp: nowSec + Math.max(60, Math.floor(ttlSeconds)),
  };

  const headerSegment = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadSegment = toBase64Url(JSON.stringify(fullClaims));
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = createHmac('sha256', secret).update(signingInput).digest();
  return `${signingInput}.${toBase64Url(signature)}`;
}

export function verifyAuthToken(token: string): AuthTokenClaims {
  const secret = getAuthSigningSecret();
  const parts = String(token || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid auth token format.');
  }
  const [headerSegment, payloadSegment, sigSegment] = parts;
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSig = createHmac('sha256', secret).update(signingInput).digest();
  const actualSig = fromBase64Url(sigSegment);

  if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
    throw new Error('Invalid auth token signature.');
  }

  const parsed = JSON.parse(fromBase64Url(payloadSegment).toString('utf8')) as AuthTokenClaims;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!parsed.exp || parsed.exp < nowSec) {
    throw new Error('Auth token has expired.');
  }
  if (!parsed.uid || !parsed.orgId || !parsed.role) {
    throw new Error('Auth token missing required claims.');
  }
  return parsed;
}

export function verifyAdminBootPasscode(candidate: string): boolean {
  const configured = process.env.ADMIN_BOOT_PASSCODE;
  if (!configured || configured.trim().length < 8 || isPlaceholderSecret(configured)) {
    return false;
  }
  if (typeof candidate !== 'string' || candidate.length === 0) {
    return false;
  }
  const expectedDigest = createHash('sha256').update(configured.trim(), 'utf8').digest();
  const actualDigest = createHash('sha256').update(candidate.trim(), 'utf8').digest();
  return timingSafeEqual(expectedDigest, actualDigest);
}

export function encryptBackupPayload(plaintextJson: string): string {
  const rawKey = requireSecret('BACKUP_ENCRYPTION_KEY', 16);
  const key = deriveAes256Key(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextJson, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedBackupEnvelope = {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    encryptedAt: new Date().toISOString(),
  };
  return JSON.stringify(envelope);
}

export function decryptBackupPayload(envelopeJson: string): string {
  const rawKey = requireSecret('BACKUP_ENCRYPTION_KEY', 16);
  const key = deriveAes256Key(rawKey);
  const envelope = JSON.parse(envelopeJson) as EncryptedBackupEnvelope;

  if (!envelope || envelope.alg !== 'aes-256-gcm' || !envelope.iv || !envelope.tag || !envelope.ciphertext) {
    throw new Error('Invalid encrypted backup envelope.');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
