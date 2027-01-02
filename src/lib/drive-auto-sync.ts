export const DRIVE_AUTO_SYNC_INTERVAL_MS = 120_000;

export type DriveAutoSyncRuntime<TimerHandle> = {
  isVisible: () => boolean;
  onVisibilityChange: (listener: () => void) => () => void;
  setInterval: (callback: () => void, delay: number) => TimerHandle;
  clearInterval: (timer: TimerHandle) => void;
};

export function startDriveAutoSync<TimerHandle>(
  runSync: () => void,
  runtime: DriveAutoSyncRuntime<TimerHandle>,
): () => void {
  const runWhenVisible = () => {
    if (runtime.isVisible()) runSync();
  };
  const timer = runtime.setInterval(runWhenVisible, DRIVE_AUTO_SYNC_INTERVAL_MS);
  const stopListening = runtime.onVisibilityChange(runWhenVisible);
  runWhenVisible();

  return () => {
    runtime.clearInterval(timer);
    stopListening();
  };
}