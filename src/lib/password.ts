/**
 * src/lib/password.ts
 * PBKDF2-SHA256 (primary) + bcrypt (legacy, for migrated users)
 */
import bcrypt from 'bcryptjs';

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEY_LEN = 32;
const SALT_LEN = 16;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function hashPassword(password: string, pepper: string = ''): Promise<string> {
  if (!password || typeof password !== 'string') {
    throw new Error('Password is required');
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const encoder = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password + pepper),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_LEN * 8
  );

  const hashBytes = new Uint8Array(derivedBits);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hashBytes)}`;
}

/**
 * Verify password — supports PBKDF2 (native) + bcrypt (legacy).
 * Returns { ok, needsUpgrade } where needsUpgrade=true means the stored hash
 * should be re-hashed with PBKDF2 on successful login.
 */
export async function verifyPassword(
  password: string,
  stored: string,
  pepper: string = ''
): Promise<{ ok: boolean; needsUpgrade?: boolean }> {
  if (!password || !stored) return { ok: false };

  // ============ bcrypt (legacy from MySQL migration) ============
  if (stored.startsWith('$2y$') || stored.startsWith('$2a$') || stored.startsWith('$2b$')) {
    try {
      // bcryptjs handles $2a$, $2b$. Convert $2y$ → $2b$ (compatible).
      const cleanHash = stored.startsWith('$2y$')
        ? '$2b$' + stored.substring(4)
        : stored;
      const ok = await bcrypt.compare(password, cleanHash);
      return { ok, needsUpgrade: ok };
    } catch (e) {
      console.error('bcrypt compare error:', e);
      return { ok: false };
    }
  }

  // ============ PBKDF2 (native) ============
  if (!stored.startsWith('pbkdf2$')) return { ok: false };

  const parts = stored.split('$');
  if (parts.length !== 4) return { ok: false };

  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 1000) return { ok: false };

  let salt: Uint8Array;
  try {
    salt = base64ToBytes(parts[2]);
  } catch {
    return { ok: false };
  }

  const expected = parts[3];
  const encoder = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password + pepper),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_LEN * 8
  );

  const actual = bytesToBase64(new Uint8Array(derivedBits));

  if (actual.length !== expected.length) return { ok: false };

  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  }

  return { ok: diff === 0 };
}

/**
 * Legacy hash detector — kept for backward compatibility.
 * bcrypt hashes are now *supported*, so this returns false for them.
 */
export function isLegacyHash(stored: string): boolean {
  // Was: return bcrypt hashes as "legacy". Now: bcrypt is supported.
  // Only return true for truly unsupported formats (none currently).
  return false;
}