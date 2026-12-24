/**
 * Fit-to-content sizing for the report frame (spec/045 § 0 row 15). The frame reports its content height; the app
 * sets the iframe to it, so there's no inner scrollbar.
 *
 * The loop guard: content sized from the viewport (`height: 100vh`) grows with the iframe, so each report makes the
 * next one taller. When the height has gone up `GROWTH_LOOP_LIMIT` times in a row, each within
 * `GROWTH_LOOP_WINDOW_MS` of the last report, the frame stops growing, warns, and lets its content scroll instead.
 * Content getting shorter starts it again.
 */
export const GROWTH_LOOP_LIMIT = 20;
export const GROWTH_LOOP_WINDOW_MS = 250;

export interface SizeReporterOptions {
  measure(): number;
  send(height: number): void;
  warn(message: string): void;
  /** `true` when growth stops (the frame should scroll), `false` when it starts again. */
  onFreeze(frozen: boolean): void;
  now?: () => number;
}

export function createSizeReporter({
  measure,
  send,
  warn,
  onFreeze,
  now = () => performance.now(),
}: SizeReporterOptions) {
  let last = -1;
  let lastAt = -Infinity;
  let streak = 0;
  let frozen = false;
  let warned = false;

  return {
    update() {
      const height = Math.max(0, Math.ceil(measure()));
      if (height === last) return;
      const time = now();

      if (frozen) {
        if (height > last) return;
        frozen = false;
        streak = 0;
        onFreeze(false);
      } else if (last >= 0 && height > last) {
        streak = time - lastAt <= GROWTH_LOOP_WINDOW_MS ? streak + 1 : 1;
        if (streak >= GROWTH_LOOP_LIMIT) {
          frozen = true;
          onFreeze(true);
          if (!warned) {
            warned = true;
            warn(
              'The report keeps growing as the frame grows (content sized with 100vh?), so the frame stopped growing and scrolls instead.',
            );
          }
          return;
        }
      } else {
        streak = 0;
      }

      last = height;
      lastAt = time;
      send(height);
    },
  };
}
