/**
 * Firebase data layer for CineSahra.
 *
 * Security model:
 * - Anonymous Firebase Auth gives every visitor a uid; RTDB rules key all
 *   access off that uid (see database.rules.json).
 * - Room data under rooms/{code} is readable only by the owner and members.
 *   The lobby reads roomIndex/{code}, which only carries listing metadata.
 * - A room PIN is never stored in plaintext and never checked in the
 *   browser. The owner browser derives a PBKDF2-SHA256 hash and writes it to
 *   roomSecrets/{code}, which no client can read. Joining a PIN room goes
 *   through the Cloudflare Pages Function /api/join-room, which verifies the
 *   caller's Firebase ID token, compares the PIN against the hash with the
 *   Admin SDK, rate-limits attempts, and only then writes membership.
 *   Rules refuse direct self-join into a PIN room, so the function is the
 *   only way in.
 * - Playback sync anchors use server timestamps; clients read the server
 *   clock offset from .info/serverTimeOffset.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, type Auth, type User } from 'firebase/auth';
import {
  equalTo,
  get,
  getDatabase,
  limitToLast,
  onDisconnect,
  onValue,
  orderByChild,
  push,
  query,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
  type Database,
} from 'firebase/database';
import type { Locale } from './i18n';
import type { Message, Profile, Room, RoomMember } from './types';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.databaseURL);

const app: FirebaseApp = initializeApp({
  apiKey: firebaseConfig.apiKey ?? 'placeholder',
  authDomain: firebaseConfig.authDomain ?? 'placeholder.firebaseapp.com',
  databaseURL: firebaseConfig.databaseURL ?? 'https://placeholder.firebaseio.com',
  projectId: firebaseConfig.projectId ?? 'placeholder',
  appId: firebaseConfig.appId ?? 'placeholder',
});

export const auth: Auth = getAuth(app);
export const db: Database = getDatabase(app);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retry transient network failures with backoff so a slow connection
 *  never surfaces as a hard error on first load. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await sleep(600 * 2 ** attempt);
    }
  }
  throw lastError;
}

let sessionPromise: Promise<User> | null = null;

/** Anonymous sign in, created lazily the first time the app needs data. */
export function ensureSession(): Promise<User> {
  if (!sessionPromise) {
    sessionPromise = withRetry(async () => {
      const existing = await new Promise<User | null>((resolve) => {
        const unsub = onAuthStateChanged(auth, (user) => {
          unsub();
          resolve(user);
        });
      });
      if (existing) return existing;
      const credential = await signInAnonymously(auth);
      return credential.user;
    }).catch((error) => {
      sessionPromise = null;
      throw error;
    });
  }
  return sessionPromise;
}

const NAME_KEY = 'cinesahra.displayName';

export function savedDisplayName(): string {
  return localStorage.getItem(NAME_KEY) ?? '';
}

export function defaultGuestName(locale: Locale): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return locale === 'ar' ? `ضيف ${suffix}` : `Guest ${suffix}`;
}

interface ProfileData {
  displayName: string;
  locale: string;
  createdAt: number;
  updatedAt: number;
}

function toProfile(uid: string, data: ProfileData): Profile {
  return {
    id: uid,
    display_name: data.displayName,
    avatar_url: null,
    locale: data.locale,
    created_at: new Date(data.createdAt).toISOString(),
    updated_at: new Date(data.updatedAt).toISOString(),
  };
}

export async function ensureProfile(locale: Locale): Promise<Profile> {
  const user = await ensureSession();
  return withRetry(async () => {
    const snap = await get(ref(db, `profiles/${user.uid}`));
    if (snap.exists()) return toProfile(user.uid, snap.val() as ProfileData);
    const name = savedDisplayName() || defaultGuestName(locale);
    const now = Date.now();
    const data: ProfileData = { displayName: name, locale, createdAt: now, updatedAt: now };
    try {
      await set(ref(db, `profiles/${user.uid}`), data);
      return toProfile(user.uid, data);
    } catch {
      // Another tab may have created it first; read back whatever won.
      const again = await get(ref(db, `profiles/${user.uid}`));
      if (again.exists()) return toProfile(user.uid, again.val() as ProfileData);
      throw new Error('profile create failed');
    }
  });
}

export async function updateProfile(userId: string, patch: { display_name?: string; locale?: string }): Promise<void> {
  if (patch.display_name) localStorage.setItem(NAME_KEY, patch.display_name);
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.display_name) data.displayName = patch.display_name;
  if (patch.locale) data.locale = patch.locale;
  await update(ref(db, `profiles/${userId}`), data);
}

export function subscribeProfile(uid: string, cb: (profile: Profile | null) => void): () => void {
  return onValue(ref(db, `profiles/${uid}`), (snap) => {
    cb(snap.exists() ? toProfile(uid, snap.val() as ProfileData) : null);
  });
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let code = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

/** PBKDF2-SHA256 PIN hash, computed in the owner's browser at creation.
 *  Only the hash is stored (in a node no client can read); verification
 *  happens server-side in /api/join-room. */
export async function hashPin(pin: string): Promise<string> {
  // Cloudflare Workers caps WebCrypto PBKDF2 at 100k iterations; a hash
  // derived above that in the browser can never be verified server-side.
  const iterations = 100_000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    keyMaterial,
    256,
  );
  const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

export interface RoomFormData {
  title: string;
  videoUrl: string;
  posterUrl: string;
  description: string;
  isPublic: boolean;
  pin: string;
}

interface RoomIndexData {
  title: string;
  description: string;
  posterUrl?: string;
  ownerId: string;
  isPublic: boolean;
  hasPin: boolean;
  playbackState: 'playing' | 'paused';
  createdAt: number;
  expiresAt: number;
  presence?: Record<string, boolean>;
}

interface RoomData {
  ownerId: string;
  title: string;
  description: string;
  videoUrl: string;
  posterUrl?: string;
  isPublic: boolean;
  hasPin: boolean;
  playback: { state: 'playing' | 'paused'; position: number; rate: number; changedAt: number };
  createdAt: number;
  expiresAt: number;
}

const ROOM_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function indexToRoom(code: string, data: RoomIndexData): Room {
  return {
    id: code,
    code,
    owner_id: data.ownerId,
    title: data.title,
    description: data.description ?? '',
    video_url: '',
    poster_url: data.posterUrl ?? null,
    is_public: data.isPublic,
    has_pin: data.hasPin,
    playback_state: data.playbackState,
    position_seconds: 0,
    playback_rate: 1,
    state_changed_at: new Date(data.createdAt).toISOString(),
    expires_at: new Date(data.expiresAt).toISOString(),
    created_at: new Date(data.createdAt).toISOString(),
    updated_at: new Date(data.createdAt).toISOString(),
  };
}

function roomDataToRoom(code: string, data: RoomData): Room {
  return {
    id: code,
    code,
    owner_id: data.ownerId,
    title: data.title,
    description: data.description ?? '',
    video_url: data.videoUrl,
    poster_url: data.posterUrl ?? null,
    is_public: data.isPublic,
    has_pin: data.hasPin,
    playback_state: data.playback.state,
    position_seconds: data.playback.position,
    playback_rate: data.playback.rate,
    state_changed_at: new Date(data.playback.changedAt).toISOString(),
    expires_at: new Date(data.expiresAt).toISOString(),
    created_at: new Date(data.createdAt).toISOString(),
    updated_at: new Date(data.createdAt).toISOString(),
  };
}

export interface RoomListResult {
  rooms: Room[];
  onlineCounts: Record<string, number>;
}

/** Public rooms plus my rooms (merged, deduped), newest first. */
export async function listRooms(uid: string): Promise<RoomListResult> {
  const [publicSnap, mineSnap] = await Promise.all([
    get(query(ref(db, 'roomIndex'), orderByChild('isPublic'), equalTo(true), limitToLast(60))),
    get(query(ref(db, 'roomIndex'), orderByChild('ownerId'), equalTo(uid), limitToLast(60))),
  ]);
  const byCode = new Map<string, RoomIndexData>();
  for (const snap of [publicSnap, mineSnap]) {
    snap.forEach((child) => {
      if (child.key) byCode.set(child.key, child.val() as RoomIndexData);
    });
  }
  const now = Date.now();
  const entries = [...byCode.entries()]
    .filter(([, data]) => data.expiresAt > now)
    .sort((a, b) => b[1].createdAt - a[1].createdAt);
  const onlineCounts: Record<string, number> = {};
  for (const [code, data] of entries) {
    onlineCounts[code] = data.presence ? Object.keys(data.presence).length : 0;
  }
  return { rooms: entries.map(([code, data]) => indexToRoom(code, data)), onlineCounts };
}

export async function createRoom(ownerId: string, form: RoomFormData): Promise<Room> {
  const pin = form.pin.trim();
  const pinHash = pin ? await hashPin(pin) : null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    const now = Date.now();
    const room: Record<string, unknown> = {
      ownerId,
      title: form.title.trim(),
      description: form.description.trim(),
      videoUrl: form.videoUrl.trim(),
      isPublic: form.isPublic,
      hasPin: Boolean(pin),
      playback: { state: 'paused', position: 0, rate: 1, changedAt: serverTimestamp() },
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
      members: {
        [ownerId]: { role: 'owner', joinedAt: serverTimestamp(), lastSeenAt: serverTimestamp() },
      },
    };
    if (form.posterUrl.trim()) room.posterUrl = form.posterUrl.trim();
    const index: Record<string, unknown> = {
      title: form.title.trim(),
      description: form.description.trim(),
      ownerId,
      isPublic: form.isPublic,
      hasPin: Boolean(pin),
      playbackState: 'paused',
      createdAt: now,
      expiresAt: now + ROOM_TTL_MS,
      presence: { [ownerId]: true },
    };
    if (form.posterUrl.trim()) index.posterUrl = form.posterUrl.trim();
    try {
      await update(ref(db), { [`rooms/${code}`]: room, [`roomIndex/${code}`]: index });
    } catch (error) {
      // Code collision with someone else's room is denied by rules; retry.
      if (attempt < 4 && isPermissionError(error)) continue;
      throw error;
    }
    if (pinHash) {
      try {
        await set(ref(db, `roomSecrets/${code}`), { pinHash, updatedAt: serverTimestamp() });
      } catch (error) {
        // Single-path removes: multi-location deletes are rejected by the
        // validation rules, sequential removes are not.
        await remove(ref(db, `rooms/${code}`)).catch(() => undefined);
        await remove(ref(db, `roomIndex/${code}`)).catch(() => undefined);
        throw error;
      }
    }
    const snap = await get(ref(db, `rooms/${code}`));
    return roomDataToRoom(code, snap.val() as RoomData);
  }
  throw new Error('code collision');
}

export async function updateRoom(code: string, form: RoomFormData): Promise<void> {
  const pin = form.pin.trim();
  const patch: Record<string, unknown> = {
    [`rooms/${code}/title`]: form.title.trim(),
    [`rooms/${code}/description`]: form.description.trim(),
    [`rooms/${code}/videoUrl`]: form.videoUrl.trim(),
    [`rooms/${code}/posterUrl`]: form.posterUrl.trim() || null,
    [`rooms/${code}/isPublic`]: form.isPublic,
    [`roomIndex/${code}/title`]: form.title.trim(),
    [`roomIndex/${code}/description`]: form.description.trim(),
    [`roomIndex/${code}/posterUrl`]: form.posterUrl.trim() || null,
    [`roomIndex/${code}/isPublic`]: form.isPublic,
  };
  if (pin) {
    patch[`rooms/${code}/hasPin`] = true;
    patch[`roomIndex/${code}/hasPin`] = true;
  }
  await update(ref(db), patch);
  if (pin) {
    await set(ref(db, `roomSecrets/${code}`), { pinHash: await hashPin(pin), updatedAt: serverTimestamp() });
  }
}

export async function deleteRoom(code: string): Promise<void> {
  // Sequential single-path removes: a multi-location delete update is
  // rejected by the RTDB validation rules (verified live), removes pass.
  // Secret first, while the room still proves ownership to the rules.
  await remove(ref(db, `roomSecrets/${code}`)).catch(() => undefined);
  await remove(ref(db, `rooms/${code}`));
  await remove(ref(db, `roomIndex/${code}`));
}

export type JoinErrorKind = 'needs_pin' | 'invalid_pin' | 'not_found' | 'not_configured' | 'rate_limited' | 'generic';

export class JoinError extends Error {
  kind: JoinErrorKind;
  constructor(kind: JoinErrorKind) {
    super(kind);
    this.kind = kind;
  }
}

function isPermissionError(error: unknown): boolean {
  return error instanceof Error && /permission/i.test(error.message);
}

/**
 * Join a room. Without a PIN this writes membership directly (rules only
 * allow that for PIN-less rooms, the owner, or existing members). With a
 * PIN it goes through /api/join-room for server-side verification.
 */
export async function joinRoom(code: string, pin?: string): Promise<void> {
  const user = await ensureSession();
  const roomCode = code.trim().toUpperCase();
  if (pin?.trim()) {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/join-room', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ code: roomCode, pin: pin.trim() }),
    });
    if (res.ok) return;
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (data.error === 'invalid_pin') throw new JoinError('invalid_pin');
    if (data.error === 'room_not_found') throw new JoinError('not_found');
    if (data.error === 'pin_not_configured') throw new JoinError('not_configured');
    if (data.error === 'rate_limited') throw new JoinError('rate_limited');
    throw new JoinError('generic');
  }
  // Already a member or the owner? Refresh lastSeen and presence.
  try {
    const memberSnap = await get(ref(db, `rooms/${roomCode}/members/${user.uid}`));
    if (memberSnap.exists()) {
      await update(ref(db), {
        [`rooms/${roomCode}/members/${user.uid}/lastSeenAt`]: serverTimestamp(),
        [`roomIndex/${roomCode}/presence/${user.uid}`]: true,
      });
      return;
    }
  } catch {
    // Not a member yet; fall through to the join write below.
  }
  let role: 'owner' | 'member' = 'member';
  try {
    const indexSnap = await get(ref(db, `roomIndex/${roomCode}/ownerId`));
    if (indexSnap.exists() && indexSnap.val() === user.uid) role = 'owner';
  } catch {
    // Private room index is not readable before joining; role stays member
    // and rules will still accept the owner via the ownerId check.
  }
  try {
    await update(ref(db), {
      [`rooms/${roomCode}/members/${user.uid}`]: {
        role,
        joinedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      },
      [`roomIndex/${roomCode}/presence/${user.uid}`]: true,
    });
  } catch (error) {
    if (isPermissionError(error)) throw new JoinError('needs_pin');
    throw error;
  }
}

/** Subscribe to room metadata + playback without pulling chat/members. */
export function subscribeRoom(code: string, cb: (room: Room | null) => void): () => void {
  const fields = ['ownerId', 'title', 'description', 'videoUrl', 'posterUrl', 'isPublic', 'hasPin', 'playback', 'createdAt', 'expiresAt'] as const;
  const data: Record<string, unknown> = {};
  let seen = 0;
  const unsubs = fields.map((field) =>
    onValue(
      ref(db, `rooms/${code}/${field}`),
      (snap) => {
        data[field] = snap.val();
        seen += 1;
        if (seen >= fields.length) {
          if (data.ownerId == null) cb(null);
          else cb(roomDataToRoom(code, data as unknown as RoomData));
        }
      },
      () => cb(null),
    ),
  );
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeMembers(code: string, cb: (members: RoomMember[]) => void): () => void {
  return onValue(ref(db, `rooms/${code}/members`), (snap) => {
    const members: RoomMember[] = [];
    snap.forEach((child) => {
      const value = child.val() as { role: RoomMember['role']; joinedAt: number; lastSeenAt: number };
      members.push({
        room_id: code,
        user_id: child.key ?? '',
        role: value.role,
        joined_at: new Date(value.joinedAt).toISOString(),
        last_seen_at: new Date(value.lastSeenAt).toISOString(),
      });
    });
    cb(members);
  });
}

interface MessageData {
  senderId: string;
  body: string;
  sourceLocale: string;
  replyTo?: string;
  createdAt: number;
  deletedAt?: number;
}

function toMessage(code: string, id: string, data: MessageData): Message {
  return {
    id,
    room_id: code,
    sender_id: data.senderId,
    body: data.body,
    source_locale: data.sourceLocale,
    reply_to: data.replyTo ?? null,
    created_at: new Date(data.createdAt).toISOString(),
    edited_at: null,
    deleted_at: data.deletedAt ? new Date(data.deletedAt).toISOString() : null,
  };
}

export function subscribeMessages(code: string, cb: (messages: Message[]) => void): () => void {
  const messagesQuery = query(ref(db, `rooms/${code}/messages`), orderByChild('createdAt'), limitToLast(200));
  return onValue(messagesQuery, (snap) => {
    const messages: Message[] = [];
    snap.forEach((child) => {
      if (child.key) messages.push(toMessage(code, child.key, child.val() as MessageData));
    });
    messages.sort((a, b) => a.created_at.localeCompare(b.created_at));
    cb(messages);
  });
}

export async function sendMessage(
  code: string,
  senderId: string,
  body: string,
  sourceLocale: string,
  replyTo: string | null,
): Promise<void> {
  const data: Record<string, unknown> = {
    senderId,
    body: body.slice(0, 1000),
    sourceLocale,
    createdAt: serverTimestamp(),
  };
  if (replyTo) data.replyTo = replyTo;
  await push(ref(db, `rooms/${code}/messages`), data);
}

export async function deleteMessage(code: string, messageId: string): Promise<void> {
  await update(ref(db, `rooms/${code}/messages/${messageId}`), {
    body: '',
    deletedAt: serverTimestamp(),
  });
}

export async function getTranslation(code: string, messageId: string, locale: string): Promise<string | null> {
  const snap = await get(ref(db, `rooms/${code}/translations/${messageId}/${locale}`));
  return snap.exists() ? (snap.val() as string) : null;
}

export async function saveTranslation(code: string, messageId: string, locale: string, body: string): Promise<void> {
  await set(ref(db, `rooms/${code}/translations/${messageId}/${locale}`), body.slice(0, 2000));
}

export interface PlaybackPatch {
  state: 'playing' | 'paused';
  position: number;
  rate: number;
}

export async function writePlayback(code: string, patch: PlaybackPatch): Promise<void> {
  await update(ref(db), {
    [`rooms/${code}/playback`]: { ...patch, changedAt: serverTimestamp() },
    [`roomIndex/${code}/playbackState`]: patch.state,
  });
}

/** Presence + heartbeat. onDisconnect cleans presence up server-side. */
export function setupPresence(code: string, uid: string): () => void {
  const presenceRef = ref(db, `roomIndex/${code}/presence/${uid}`);
  void set(presenceRef, true).catch(() => undefined);
  void onDisconnect(presenceRef).remove();
  void onDisconnect(ref(db, `rooms/${code}/members/${uid}/lastSeenAt`)).set(serverTimestamp());
  const heartbeat = window.setInterval(() => {
    void update(ref(db), {
      [`rooms/${code}/members/${uid}/lastSeenAt`]: serverTimestamp(),
      [`roomIndex/${code}/presence/${uid}`]: true,
    }).catch(() => undefined);
  }, 20000);
  return () => {
    window.clearInterval(heartbeat);
    void onDisconnect(presenceRef).cancel();
  };
}

export async function leaveRoom(code: string, uid: string, isOwner: boolean): Promise<void> {
  const patch: Record<string, unknown> = { [`roomIndex/${code}/presence/${uid}`]: null };
  if (!isOwner) patch[`rooms/${code}/members/${uid}`] = null;
  await update(ref(db), patch);
}

/** Server clock offset (serverNow = Date.now() + offset), kept live. */
export function subscribeServerOffset(cb: (offsetMs: number) => void): () => void {
  return onValue(ref(db, '.info/serverTimeOffset'), (snap) => {
    cb(typeof snap.val() === 'number' ? (snap.val() as number) : 0);
  });
}
