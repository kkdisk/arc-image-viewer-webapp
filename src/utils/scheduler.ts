/**
 * 主執行緒長任務預算（50ms 為 RAIL / INP 長任務門檻）。
 */
export const LONG_TASK_BUDGET_MS = 50;

interface SchedulerLike {
  yield?: () => Promise<void>;
}

/**
 * 將控制權暫時交還瀏覽器主執行緒，讓使用者輸入與畫面重繪優先執行。
 * 優先使用原生的 `scheduler.yield()`，不支援時安全降級至 `setTimeout(0)`。
 */
export async function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: SchedulerLike }).scheduler;
  if (sched && typeof sched.yield === 'function') {
    await sched.yield();
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}
