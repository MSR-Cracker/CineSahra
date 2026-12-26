/**
 * Server-side PIN verification for joining a CineSahra room.
 *
 * Runs as a Cloudflare Pages Function (Spark has no Cloud Functions).
 * The PIN is never stored in plaintext and never checked in the browser:
 * the owner browser stored a PBKDF2-SHA256 hash in roomSecrets/{code}
 * (unreadable by any client), and this handler compares the submitted PIN
 * against that hash using the Firebase Admin SDK credentials, which live
 * only in the FIREBASE_SERVICE_ACCOUNT Pages secret.
 *
 * Until that secret is configured, PIN joins return pin_not_configured;
 * PIN-less rooms keep working through RTDB rules alone.
 */

export interface JoinEnv {
  FIREBASE_SERVICE_ACCOUNT?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_DATABASE_URL?: string;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id: string;
}

const DEFAULT_PROJECT_ID = 'cinesahra-app';
const DEFAULT_DATABASE_URL = 'https://cinesahra-app-default-rtdb.firebaseio.com';
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

let jwksCache: { keys: JsonWebKey[] & { kid?: string }[]; fetchedAt: number } | null = null;

async function fetchJwks(): Promise<{ kid?: string; kty?: string; n?: string; e?: string }[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys;
  const res = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!res.ok) throw new Error('jwks fetch failed');
  const data = (await res.json()) as { keys: { kid?: string; kty?: string; n?: string; e?: string }[] };
  jwksCache = { keys: data.keys as never, fetchedAt: Date.now() };
  return data.keys;
}

/** Verify a Firebase ID token and return its uid, or null. */
export async function verifyIdToken(idToken: string, projectId: string): Promise<string | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  let header: { kid?: string; alg?: string };
  let payload: { aud?: string; iss?: string; exp?: number; iat?: number; sub?: string; user_id?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!payload.exp || payload.exp <= nowSeconds) return null;
  if (!payload.iat || payload.iat > nowSeconds + 300) return null;
  const uid = payload.sub ?? payload.user_id;
  if (!uid) return null;
  const jwk = (await fetchJwks()).find((key) => key.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlDecode(parts[2]) as BufferSource,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  return valid ? uid : null;
}

let adminTokenCache: { token: string; expiresAt: number } | null = null;

async function adminAccessToken(serviceAccount: ServiceAccount): Promise<string> {
  if (adminTokenCache && adminTokenCache.expiresAt > Date.now() + 60_000) return adminTokenCache.token;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSeconds,
        exp: nowSeconds + 3600,
      }),
    ),
  );
  const pem = serviceAccount.private_key.replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    base64UrlDecode(pem.replace(/\+/g, '-').replace(/\//g, '_')) as BufferSource,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`));
  const assertion = `${header}.${claims}.${base64UrlEncode(new Uint8Array(signature))}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error('admin token exchange failed');
  const data = (await res.json()) as { access_token: string; expires_in: number };
  adminTokenCache = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function rtdbRequest(
  databaseUrl: string,
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const res = await fetch(`${databaseUrl}/${path}.json`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`rtdb ${method} ${path} failed: ${res.status}`);
  return res.json().catch(() => null);
}

/** Constant-time-ish PBKDF2 verification against the stored hash format. */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const iterations = Number(parts[1]);
  // Workers refuses PBKDF2 above 100k iterations; legacy hashes above the
  // cap are unverifiable here and fail as invalid_pin, not server_error.
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 100_000) return false;
  const salt = Uint8Array.from(atob(parts[2]), (c) => c.charCodeAt(0));
  const expected = Uint8Array.from(atob(parts[3]), (c) => c.charCodeAt(0));
  const keyMaterial = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, keyMaterial, expected.length * 8),
  );
  let diff = bits.length ^ expected.length;
  for (let i = 0; i < Math.min(bits.length, expected.length); i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
}

export async function handleJoinRoomRequest(request: Request, env: JoinEnv): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const projectId = env.FIREBASE_PROJECT_ID ?? DEFAULT_PROJECT_ID;
  const databaseUrl = (env.FIREBASE_DATABASE_URL ?? DEFAULT_DATABASE_URL).replace(/\/$/, '');
  const authorization = request.headers.get('authorization') ?? '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!idToken) return json({ error: 'auth_required' }, 401);
  const uid = await verifyIdToken(idToken, projectId).catch(() => null);
  if (!uid) return json({ error: 'auth_required' }, 401);

  let code = '';
  let pin = '';
  try {
    const body = (await request.json()) as { code?: string; pin?: string };
    code = (body.code ?? '').trim().toUpperCase();
    pin = (body.pin ?? '').trim();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (!/^[A-Z0-9]{6}$/.test(code) || !/^\d{4,6}$/.test(pin)) return json({ error: 'bad_request' }, 400);

  if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: 'pin_not_configured' }, 501);
  let serviceAccount: ServiceAccount;
  try {
    serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
  } catch {
    return json({ error: 'pin_not_configured' }, 501);
  }

  try {
    const token = await adminAccessToken(serviceAccount);
    const room = (await rtdbRequest(databaseUrl, token, 'GET', `rooms/${code}`)) as {
      ownerId?: string;
      expiresAt?: number;
      hasPin?: boolean;
      members?: Record<string, { role: string }>;
    } | null;
    if (!room || !room.ownerId || (room.expiresAt ?? 0) <= Date.now()) {
      return json({ error: 'room_not_found' }, 404);
    }
    if (room.members?.[uid]) return json({ ok: true, alreadyMember: true }, 200);

    const attemptsPath = `joinAttempts/${code}/${uid}`;
    const attempts = (await rtdbRequest(databaseUrl, token, 'GET', attemptsPath)) as {
      count?: number;
      windowStart?: number;
    } | null;
    const now = Date.now();
    const inWindow = attempts?.windowStart && now - attempts.windowStart < ATTEMPT_WINDOW_MS;
    if (inWindow && (attempts.count ?? 0) >= MAX_ATTEMPTS) {
      return json({ error: 'rate_limited' }, 429);
    }

    const secret = (await rtdbRequest(databaseUrl, token, 'GET', `roomSecrets/${code}`)) as {
      pinHash?: string;
    } | null;
    const pinOk = secret?.pinHash ? await verifyPin(pin, secret.pinHash) : false;
    if (!pinOk) {
      await rtdbRequest(databaseUrl, token, 'PUT', attemptsPath, {
        count: inWindow ? (attempts.count ?? 0) + 1 : 1,
        windowStart: inWindow ? attempts.windowStart : now,
      }).catch(() => undefined);
      return json({ error: 'invalid_pin' }, 403);
    }

    await rtdbRequest(databaseUrl, token, 'DELETE', attemptsPath).catch(() => undefined);
    await rtdbRequest(databaseUrl, token, 'PATCH', '', {
      [`rooms/${code}/members/${uid}`]: {
        role: room.ownerId === uid ? 'owner' : 'member',
        joinedAt: { '.sv': 'timestamp' },
        lastSeenAt: { '.sv': 'timestamp' },
      },
      [`roomIndex/${code}/presence/${uid}`]: true,
    });
    return json({ ok: true }, 200);
  } catch {
    return json({ error: 'server_error' }, 500);
  }
}
