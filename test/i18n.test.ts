import { describe, expect, it } from 'vitest';
import { DICTIONARIES, LOCALES, localeDir, resolveLocale, t } from '../src/lib/i18n';

describe('i18n dictionaries', () => {
  it('covers eight locales', () => {
    expect(LOCALES).toEqual(['ar', 'en', 'id', 'es', 'fr', 'de', 'pt', 'tr']);
  });

  it('every locale defines every key with non empty text', () => {
    const keys = Object.keys(DICTIONARIES.en);
    for (const locale of LOCALES) {
      expect(Object.keys(DICTIONARIES[locale]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(DICTIONARIES[locale][key as keyof typeof DICTIONARIES.en].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('Arabic is genuinely translated, not English fallback', () => {
    expect(t('ar', 'createRoom')).not.toBe(t('en', 'createRoom'));
    expect(t('id', 'autoTranslate')).not.toBe(t('en', 'autoTranslate'));
  });
});

describe('locale resolution', () => {
  it('maps regional tags to supported locales', () => {
    expect(resolveLocale('ar-EG')).toBe('ar');
    expect(resolveLocale('id-ID')).toBe('id');
    expect(resolveLocale('pt-BR')).toBe('pt');
  });

  it('falls back to English for unsupported tags', () => {
    expect(resolveLocale('ja-JP')).toBe('en');
    expect(resolveLocale(null)).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
  });

  it('only Arabic is right to left', () => {
    expect(localeDir('ar')).toBe('rtl');
    for (const locale of LOCALES.filter((l) => l !== 'ar')) {
      expect(localeDir(locale)).toBe('ltr');
    }
  });
});
