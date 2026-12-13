import { describe, expect, it } from 'vitest';
import { computeRealTimeFactor, formatBytesMb } from './metrics';

describe('metrics helpers', () => {
  it('computes real-time factor accurately and returns null for invalid/zero audio', () => {
    expect(computeRealTimeFactor(250, 1000)).toBe(0.25);
    expect(computeRealTimeFactor(0, 1000)).toBe(0);
    expect(computeRealTimeFactor(250, 0)).toBeNull();
    expect(computeRealTimeFactor(null, 1000)).toBeNull();
  });

  it('formats byte sizes cleanly and returns -- when unmeasured', () => {
    expect(formatBytesMb(null)).toBe('--');
    expect(formatBytesMb(0)).toBe('--');
    expect(formatBytesMb(1024 * 1024 * 85.4)).toBe('85.4 MB');
  });
});
