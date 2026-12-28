import { useEffect, useState } from 'react';

const MOBILE_MAX_WIDTH = 820;

function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const narrowViewport = window.innerWidth <= MOBILE_MAX_WIDTH;
  const shortTouchLandscape =
    window.innerHeight <= 520 && window.matchMedia('(pointer: coarse)').matches;
  return narrowViewport || shortTouchLandscape;
}

/**
 * Reactive mobile viewport detector.
 * Returns `true` for phone/compact touch viewports (portrait <= 820px or coarse-pointer landscape <= 520px tall),
 * leaving desktop completely untouched.
 */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectIsMobile());

  useEffect(() => {
    const update = () => setIsMobile(detectIsMobile());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobile;
}
