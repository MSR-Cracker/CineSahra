import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Locale } from './i18n';
import type { Profile } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && publishableKey);

export const supabase: SupabaseClient = createClient(url ?? 'https://placeholder.supabase.co', publishableKey ?? 'placeholder', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

let sessionPromise: Promise<User> | null = null;

/** Anonymous sign in, created lazily the first time the app needs data. */
export function ensureSession(): Promise<User> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) return data.session.user;
      const { data: anon, error } = await supabase.auth.signInAnonymously();
      if (error || !anon.user) throw error ?? new Error('anonymous sign in failed');
      return anon.user;
    })().catch((error) => {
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
  const { data: existing } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (existing) return existing as Profile;
  const name = savedDisplayName() || defaultGuestName(locale);
  const { data, error } = await supabase
    .from('profiles')
    .insert({ id: user.id, display_name: name, locale })
    .select('*')
    .single();
  if (error) throw error;
  return data as Profile;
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
