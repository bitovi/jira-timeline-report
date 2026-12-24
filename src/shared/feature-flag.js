import { reloadApp } from './reload-app';

const flags = {};
function toBoolean(b) {
  return !!b;
}

/**
 * Reads `localStorage` without throwing. Pipeline code that defines flags also runs inside the
 * custom-report sandbox (spec/045): an opaque-origin frame where touching `localStorage` throws a
 * SecurityError. There, every flag reads as unset.
 */
function readStorage(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Defines a localStorage-backed feature flag and returns a function that reads its current value.
 *
 * Nothing is read at definition time — modules call this at import, and importing must stay
 * side-effect free so the roll-up pipeline can load where storage is unavailable.
 */
export function defineFeatureFlag(key, description, convertValue, defaultValue = 'ON') {
  convertValue = convertValue || toBoolean;
  Object.defineProperty(flags, key, {
    enumerable: true,
    get: readFeatureFlag,
  });
  Object.defineProperty(flags, key + ' read details', {
    get: function () {
      console.log(
        `== ${key} ==

Current Value: ${readFeatureFlag()}
--------
${description}
`,
      );
    },
  });
  Object.defineProperty(flags, key + ' toggle value', {
    get() {
      if (readFeatureFlag()) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, defaultValue);
      }
      reloadApp();
    },
  });

  function readFeatureFlag() {
    return convertValue(readStorage(key));
  }
  return readFeatureFlag;
}

setTimeout(() => {
  console.log('Feature Flags', flags);
}, 1000);
