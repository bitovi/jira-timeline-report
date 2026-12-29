import { describe, expect, it, vi } from 'vitest';
import { GROWTH_LOOP_LIMIT, createSizeReporter } from './size';

function setup() {
  let height = 0;
  let time = 0;
  const send = vi.fn();
  const warn = vi.fn();
  const onFreeze = vi.fn();
  const reporter = createSizeReporter({ measure: () => height, send, warn, onFreeze, now: () => time });
  return {
    send,
    warn,
    onFreeze,
    resize(next: number, after = 10) {
      height = next;
      time += after;
      reporter.update();
    },
  };
}

describe('createSizeReporter', () => {
  it('reports the content height, rounded up, only when it changes', () => {
    const { send, resize } = setup();

    resize(100.2);
    resize(100.2);
    resize(80);

    expect(send.mock.calls).toEqual([[101], [80]]);
  });

  it('stops growing when every report makes the content taller again (100vh content)', () => {
    const { send, warn, onFreeze, resize } = setup();

    for (let i = 1; i <= GROWTH_LOOP_LIMIT + 10; i++) resize(100 + i * 50);

    expect(send).toHaveBeenCalledTimes(GROWTH_LOOP_LIMIT);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/100vh/));
    expect(onFreeze).toHaveBeenCalledWith(true);
  });

  it('keeps growing when the increases are spread out', () => {
    const { send, warn, resize } = setup();

    for (let i = 1; i <= GROWTH_LOOP_LIMIT + 10; i++) resize(100 + i * 50, 1000);

    expect(send).toHaveBeenCalledTimes(GROWTH_LOOP_LIMIT + 10);
    expect(warn).not.toHaveBeenCalled();
  });

  it('starts again when the content gets shorter', () => {
    const { send, onFreeze, resize } = setup();
    for (let i = 1; i <= GROWTH_LOOP_LIMIT + 1; i++) resize(100 + i * 50);
    send.mockClear();

    resize(90);
    resize(120);

    expect(onFreeze).toHaveBeenLastCalledWith(false);
    expect(send.mock.calls).toEqual([[90], [120]]);
  });
});
