import { afterEach, describe, expect, it, vi } from 'vitest';
import { yieldToMain } from '../scheduler';

describe('scheduler.yieldToMain', () => {
  const originalScheduler = (globalThis as { scheduler?: unknown }).scheduler;

  afterEach(() => {
    if (originalScheduler === undefined) {
      delete (globalThis as { scheduler?: unknown }).scheduler;
    } else {
      (globalThis as { scheduler?: unknown }).scheduler = originalScheduler;
    }
    vi.restoreAllMocks();
  });

  it('當原生 scheduler.yield 存在時優先呼叫', async () => {
    const mockYield = vi.fn().mockResolvedValue(undefined);
    (globalThis as { scheduler?: { yield: () => Promise<void> } }).scheduler = {
      yield: mockYield,
    };

    await yieldToMain();
    expect(mockYield).toHaveBeenCalledTimes(1);
  });

  it('當不支援 scheduler.yield 時安全降級為 setTimeout(0)', async () => {
    delete (globalThis as { scheduler?: unknown }).scheduler;
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    await yieldToMain();
    expect(timeoutSpy).toHaveBeenCalledTimes(1);
  });
});
