import { useEffect, useState } from 'react';

/**
 * Formats an elapsed duration in seconds into a compact human-readable label (e.g. "12s" or "1m 24s").
 */
export function formatElapsedSeconds(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

/**
 * Tracks elapsed seconds while `isActive` is true and resets when it becomes false.
 */
export function useElapsedTimer(isActive: boolean): number {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isActive) {
      setElapsedSeconds(0);
      return;
    }

    setElapsedSeconds(0);
    const intervalId = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);

    return () => clearInterval(intervalId);
  }, [isActive]);

  return elapsedSeconds;
}
