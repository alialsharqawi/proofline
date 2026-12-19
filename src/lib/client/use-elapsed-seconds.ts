'use client';

import { useEffect, useState } from 'react';

/**
 * Tracks elapsed whole seconds while an async operation (`active === true`) is running.
 * Resets cleanly to 0 whenever `active` transitions false -> true.
 */
export function useElapsedSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    setSeconds(0);
    const started = Date.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 500);

    return () => {
      window.clearInterval(timer);
    };
  }, [active]);

  return seconds;
}
