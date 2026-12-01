/** Fetch helpers with byte progress, abort, and "missing file" detection. */

export interface FetchedBytes {
  buffer: ArrayBuffer;
  contentType: string;
  url: string;
}

export type BytesCallback = (loaded: number, total: number | null) => void;

export interface FetchOptions {
  signal?: AbortSignal;
  accept?: string;
  onProgress?: BytesCallback;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError')
  );
}

/**
 * `/room/*` files keep their names; the build hashes them (next.config.ts) and this adds the hash
 * as ?v= so they can be cached for a year. No version (a bare test run): the URL as it is.
 */
export function roomUrl(url: string): string {
  const v = process.env.NEXT_PUBLIC_ROOM_VERSION;
  if (!v || url.includes('?') || !url.includes('/room/')) return url;
  return `${url}?v=${v}`;
}

/**
 * Resolves null when the file does not exist (404, or an HTML fallback page).
 * Throws on network errors and aborts.
 */
export async function fetchBytes(url: string, opts: FetchOptions = {}): Promise<FetchedBytes | null> {
  const res = await fetch(roomUrl(url), {
    signal: opts.signal,
    headers: opts.accept ? { Accept: opts.accept } : undefined,
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok || contentType.includes('text/html')) {
    // Drain so the connection is released.
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const lengthHeader = res.headers.get('content-length');
  const encoded = res.headers.get('content-encoding');
  // content-length is the compressed size when the server gzips; don't present it as a total.
  const total = lengthHeader && !encoded ? Number(lengthHeader) || null : null;

  if (!res.body || !opts.onProgress) {
    const buffer = await res.arrayBuffer();
    opts.onProgress?.(buffer.byteLength, buffer.byteLength);
    return { buffer, contentType, url };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  opts.onProgress(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    opts.onProgress(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  opts.onProgress(loaded, loaded);
  return { buffer: out.buffer, contentType, url };
}

export async function fetchJSON<T = unknown>(url: string, signal?: AbortSignal): Promise<T | null> {
  const got = await fetchBytes(url, { signal, accept: 'application/json' });
  if (!got) return null;
  try {
    return JSON.parse(new TextDecoder().decode(got.buffer)) as T;
  } catch (err) {
    console.warn(`[room] ${url} is not valid JSON`, err);
    return null;
  }
}

export function mimeFromUrl(url: string): string {
  const ext = url.split('?')[0]?.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'avif':
      return 'image/avif';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}
