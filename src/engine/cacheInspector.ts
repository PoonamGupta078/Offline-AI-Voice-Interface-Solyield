const MODEL_CACHE_NAMES = ['transformers-cache', 'kokoro-voices', 'solyield-models-v1'];

export async function measureCachedModelBytes(): Promise<number | null> {
  if (typeof caches === 'undefined') {
    return null;
  }

  let total = 0;
  let inspectedAny = false;

  try {
    const keys = await caches.keys();
    for (const cacheName of keys) {
      if (!MODEL_CACHE_NAMES.includes(cacheName)) {
        continue;
      }
      inspectedAny = true;
      const cache = await caches.open(cacheName);
      const requests = await cache.keys();
      for (const req of requests) {
        const res = await cache.match(req);
        if (!res) {
          continue;
        }
        const headerLen = res.headers.get('content-length');
        if (headerLen && /^\d+$/.test(headerLen)) {
          total += Number(headerLen);
        } else {
          try {
            const buf = await res.clone().arrayBuffer();
            total += buf.byteLength;
          } catch {
            // Opaque response without readable body; skip without guessing.
          }
        }
      }
    }
  } catch {
    return null;
  }

  return inspectedAny && total > 0 ? total : null;
}
