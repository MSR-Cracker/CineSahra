import { describe, expect, it, vi } from 'vitest';
import {
  detectScriptLocale,
  handleTranslateRequest,
  normalizeLocale,
  resolveSourceLocale,
  translateText,
} from '../src/lib/translateCore';

describe('locale normalization', () => {
  it('accepts supported locales and strips regions', () => {
    expect(normalizeLocale('ar-EG')).toBe('ar');
    expect(normalizeLocale('EN-us')).toBe('en');
    expect(normalizeLocale('id')).toBe('id');
  });

  it('rejects unsupported locales', () => {
    expect(normalizeLocale('ja')).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });
});

describe('source detection', () => {
  it('detects Arabic script regardless of declared locale', () => {
    expect(detectScriptLocale('المشهد ده كان رائع')).toBe('ar');
    expect(resolveSourceLocale('المشهد ده كان رائع', 'en')).toBe('ar');
  });

  it('keeps the declared locale for ambiguous Latin text', () => {
    expect(resolveSourceLocale('halo semua', 'id')).toBe('id');
    expect(resolveSourceLocale('hello everyone', 'en')).toBe('en');
  });

  it('uses diacritics when the declared locale is English', () => {
    expect(resolveSourceLocale('¿Cómo estás?', 'en')).toBe('es');
  });
});

describe('translateText', () => {
  it('calls MyMemory with the right language pair', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      expect(url).toContain('langpair=ar%7Cen');
      return new Response(JSON.stringify({ responseData: { translatedText: 'That scene was great' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const result = await translateText(
      { text: 'المشهد ده كان رائع', source: 'ar', target: 'en' },
      fetchFn as unknown as typeof fetch,
    );
    expect(result).toEqual({ translated: 'That scene was great', source: 'ar', target: 'en' });
  });

  it('skips the provider when source equals target', async () => {
    const fetchFn = vi.fn();
    const result = await translateText(
      { text: 'hello', source: 'en', target: 'en' },
      fetchFn as unknown as typeof fetch,
    );
    expect(result.translated).toBe('hello');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('handleTranslateRequest', () => {
  it('rejects non POST and bad payloads', async () => {
    expect((await handleTranslateRequest(new Request('http://x/api/translate'))).status).toBe(405);
    const bad = new Request('http://x/api/translate', { method: 'POST', body: '{}' });
    expect((await handleTranslateRequest(bad)).status).toBe(400);
  });
});
