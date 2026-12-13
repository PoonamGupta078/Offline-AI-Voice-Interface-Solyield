export function computeRealTimeFactor(
  latencyMs: number | null | undefined,
  audioDurationMs: number | null | undefined
): number | null {
  if (
    typeof latencyMs !== 'number' ||
    typeof audioDurationMs !== 'number' ||
    !Number.isFinite(latencyMs) ||
    !Number.isFinite(audioDurationMs) ||
    audioDurationMs <= 0 ||
    latencyMs < 0
  ) {
    return null;
  }
  return Number((latencyMs / audioDurationMs).toFixed(3));
}

export function formatBytesMb(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '--';
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
