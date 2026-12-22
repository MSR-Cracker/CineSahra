import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Locale } from './i18n';
import type { Profile } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && publishableKey);

export const supabase: SupabaseClient = createClient(url ?? 'https://placeholder.supabase.co', publishableKey ?? 'placeholder', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export const ROOM_COLUMNS = 'id, code, owner_id, title, description, video_url, poster_url, is_public, has_pin, playback_state, position_seconds, playback_rate, state_changed_at, expires_at, created_at, updated_at';

let sessionPromise: Promise<User> | null = null;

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

/** Anonymous sign in, created lazily the first time the app needs data. */
export function ensureSession(): Promise<User> {
  if (!sessionPromise) {
    sessionPromise = withRetry(async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) return data.session.user;
      const { data: anon, error } = await supabase.auth.signInAnonymously();
      if (error || !anon.user) throw error ?? new Error('sign in failed');
      return anon.user;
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

export async function ensureProfile(locale: Locale): Promise<Profile> {
  const user = await ensureSession();
  return withRetry(async () => {
    const { data: existing, error: readError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (readError) throw readError;
    if (existing) return existing as Profile;
    const name = savedDisplayName() || defaultGuestName(locale);
    // Upsert so a race with another tab creating the same profile
    // resolves to the existing row instead of a duplicate key error.
    const { data, error } = await supabase
      .from('profiles')
      .upsert({ id: user.id, display_name: name, locale }, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw error;
    return data as Profile;
  });
}

export function defaultGuestName(locale: Locale): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return locale === 'ar' ? `ضيف ${suffix}` : `Guest ${suffix}`;
}

export async function updateProfile(userId: string, patch: { display_name?: string; locale?: string }): Promise<void> {
  if (patch.display_name) localStorage.setItem(NAME_KEY, patch.display_name);
  await supabase.from('profiles').update(patch).eq('id', userId);
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let code = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}
