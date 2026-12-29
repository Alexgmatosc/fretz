import { getInterpolatedCurrentMs, playbackRef } from './playbackRef';

export interface FrameTickInfo {
  now: number;
  currentMs: number;
  isPlaying: boolean;
  lastUpdatedAt: number;
}

export type FrameSubscriber = (frame: FrameTickInfo) => void;

const subscribers = new Set<FrameSubscriber>();

let rafId = 0;
let idleTimerId: ReturnType<typeof setTimeout> | null = null;
let burstUntilMs = 0;
let lastObservedUpdatedAt = -1;
let visibilityBound = false;

const tickInfo: FrameTickInfo = {
  now: 0,
  currentMs: 0,
  isPlaying: false,
  lastUpdatedAt: 0,
};

function clearTimers(): void {
  if (rafId !== 0) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (idleTimerId !== null) {
    clearTimeout(idleTimerId);
    idleTimerId = null;
  }
}

function scheduleIdlePoll(): void {
  if (idleTimerId !== null || subscribers.size === 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  // Lightweight 100ms idle check when paused so direct mutations to `playbackRef.isPlaying`
  // or `playbackRef.lastUpdatedAt` still wake the master loop without spinning at 60/120 Hz.
  idleTimerId = setTimeout(() => {
    idleTimerId = null;
    if (subscribers.size === 0) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (playbackRef.isPlaying || playbackRef.lastUpdatedAt !== lastObservedUpdatedAt) {
      burstUntilMs = Math.max(burstUntilMs, performance.now() + 750);
      ensureRunning();
    } else {
      scheduleIdlePoll();
    }
  }, 100);
}

function step(now: number): void {
  rafId = 0;

  if (subscribers.size === 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  if (playbackRef.lastUpdatedAt !== lastObservedUpdatedAt) {
    lastObservedUpdatedAt = playbackRef.lastUpdatedAt;
    burstUntilMs = Math.max(burstUntilMs, now + 750);
  }

  tickInfo.now = now;
  tickInfo.currentMs = getInterpolatedCurrentMs(now);
  tickInfo.isPlaying = playbackRef.isPlaying;
  tickInfo.lastUpdatedAt = playbackRef.lastUpdatedAt;

  for (const fn of subscribers) {
    fn(tickInfo);
  }

  if (playbackRef.isPlaying || now < burstUntilMs) {
    rafId = window.requestAnimationFrame(step);
  } else {
    scheduleIdlePoll();
  }
}

function ensureRunning(): void {
  if (typeof window === 'undefined' || subscribers.size === 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (idleTimerId !== null) {
    clearTimeout(idleTimerId);
    idleTimerId = null;
  }
  if (rafId === 0) {
    rafId = window.requestAnimationFrame(step);
  }
}

function bindVisibility(): void {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimers();
    } else if (subscribers.size > 0) {
      burstUntilMs = Math.max(burstUntilMs, performance.now() + 500);
      ensureRunning();
    }
  });
}

/**
 * Wakes the single master `requestAnimationFrame` loop for at least `durationMs`
 * (e.g., on seek, camera preset switch, track change, or resize while paused).
 */
export function wakeFrameScheduler(durationMs = 750): void {
  if (typeof performance !== 'undefined') {
    burstUntilMs = Math.max(burstUntilMs, performance.now() + durationMs);
  }
  ensureRunning();
}

/**
 * Subscribes a frame callback to Fretz's unified `requestAnimationFrame` scheduler.
 * Computes `now` and `getInterpolatedCurrentMs(now)` once per frame across all UI/Canvas
 * subscribers and automatically suspends when the browser tab is hidden or idle.
 */
export function subscribeFrame(fn: FrameSubscriber, wakeMs = 500): () => void {
  bindVisibility();
  subscribers.add(fn);
  wakeFrameScheduler(wakeMs);

  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) {
      clearTimers();
    }
  };
}
