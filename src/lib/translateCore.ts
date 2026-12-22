/**
 * Translation handler shared by the Cloudflare Pages Function
 * (/api/translate) and the Vite dev server. Uses the free MyMemory API.
 * No imports, safe in any edge runtime.
 */

export const SUPPORTED_LOCALES = ['ar', 'en', 'id', 'es', 'fr', 'de', 'pt', 'tr'] as const;

export function normalizeLocale(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const base = tag.toLowerCase().split('-')[0];
  return (SUPPORTED_LOCALES as readonly string[]).includes(base) ? base : null;
}

/**
 * Cheap script based source detection, used when the sender wrote in a
 * language other than their interface locale. Returns null when the text
 * is Latin script and ambiguous, so the caller can fall back to the
 * declared source locale.
 */
export function detectScriptLocale(text: string): string | null {
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(text)) return 'ar';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  if (/[\u0590-\u05FF]/.test(text)) return 'he';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[ğşıİ]/.test(text)) return 'tr';
  if (/[ñ¡¿]/.test(text)) return 'es';
  if (/[ãõç]/.test(text)) return 'pt';
  if (/[äöüß]/.test(text)) return 'de';
  if (/[àâçéèêëîïôûù]/.test(text)) return 'fr';
  return null;
}

export interface TranslateRequest {
  text: string;
  source?: string | null;
  target: string;
}

export function resolveSourceLocale(text: string, declared: string | null | undefined): string {
  const detected = detectScriptLocale(text);
  const declaredNorm = normalizeLocale(declared);
  if (detected && detected !== declaredNorm) {
    // Strong script signal beats the declared interface locale, except
    // when detection only found Latin diacritics of the declared family.
    if (detected === 'ar' || !declaredNorm) return detected;
    if (declaredNorm === 'en') return detected;
    return declaredNorm;
  }
  return declaredNorm ?? detected ?? 'en';
}

interface MyMemoryResponse {
  responseData?: { translatedText?: string };
  responseStatus?: number | string;
}

export async function translateText(
  req: TranslateRequest,
  fetchFn: typeof fetch = fetch,
): Promise<{ translated: string; source: string; target: string }> {
  const text = req.text.trim().slice(0, 1000);
  const target = normalizeLocale(req.target) ?? 'en';
  const source = resolveSourceLocale(text, req.source);
  if (!text || source === target) return { translated: text, source, target };
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(text) +
    '&langpair=' +
    encodeURIComponent(`${source}|${target}`);
  try {
    const res = await fetchFn(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`translation provider ${res.status}`);
    const data = (await res.json()) as MyMemoryResponse;
    const translated = data.responseData?.translatedText?.trim();
    if (!translated || translated.startsWith('MYMEMORY WARNING')) {
      throw new Error('empty translation');
    }
    return { translated, source, target };
  } catch {
    // Fallback provider for when the free MyMemory quota is exhausted.
    const fallbackUrl =
      'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=' +
      encodeURIComponent(source) +
      '&tl=' +
      encodeURIComponent(target) +
      '&q=' +
      encodeURIComponent(text);
    const res = await fetchFn(fallbackUrl, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`fallback translation provider ${res.status}`);
    const data = (await res.json()) as [Array<[string]>];
    const translated = (data[0] ?? []).map((part) => part[0]).join('').trim();
    if (!translated) throw new Error('empty translation');
    return { translated, source, target };
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function handleTranslateRequest(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  let payload: Partial<TranslateRequest>;
  try {
    payload = (await request.json()) as Partial<TranslateRequest>;
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (!payload.text || typeof payload.text !== 'string' || !payload.target) {
    return json({ error: 'text and target are required' }, 400);
  }
  try {
    const result = await translateText({
      text: payload.text,
      source: payload.source ?? null,
      target: payload.target,
    });
    return json(result);
  } catch {
    return json({ error: 'translation failed' }, 502);
  }
}
