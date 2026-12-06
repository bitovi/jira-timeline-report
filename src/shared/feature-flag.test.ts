import { afterEach, describe, expect, it, vi } from 'vitest';

import { defineFeatureFlag } from './feature-flag';

describe('defineFeatureFlag', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('reads the current localStorage value on every call', () => {
    const read = defineFeatureFlag('test-flag-live', 'a test flag');
    expect(read()).toBe(false);

    localStorage.setItem('test-flag-live', 'ON');
    expect(read()).toBe(true);
  });

  it('applies the converter to the stored value', () => {
    const read = defineFeatureFlag('test-flag-convert', 'a test flag', (v: string | null) => Number(v ?? 0));
    localStorage.setItem('test-flag-convert', '7');
    expect(read()).toBe(7);
  });

  // spec/045: the roll-up pipeline defines flags at import and also runs in an opaque-origin
  // sandbox frame, where any localStorage access throws a SecurityError.
  it('neither defining nor reading touches a localStorage that throws', () => {
    const throwing = {
      getItem() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    };
    vi.stubGlobal('localStorage', throwing);

    let read: () => unknown = () => undefined;
    expect(() => {
      read = defineFeatureFlag('test-flag-throwing', 'a test flag');
    }).not.toThrow();
    expect(read()).toBe(false);
  });

  it('reads as unset when there is no localStorage at all', () => {
    vi.stubGlobal('localStorage', undefined);
    const read = defineFeatureFlag('test-flag-missing', 'a test flag');
    expect(read()).toBe(false);
  });
});
