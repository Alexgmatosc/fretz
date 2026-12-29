import { describe, expect, it } from 'vitest';

const CORE_SOURCES = import.meta.glob('./**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const PLAYER_SOURCES = import.meta.glob('../modules/player/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const TRAINER_SOURCES = import.meta.glob('../modules/trainer/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const STUDIO_SOURCES = import.meta.glob('../modules/studio/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function findViolations(sources: Record<string, string>, forbiddenPatterns: RegExp[]): string[] {
  const violations: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue;
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(source)) {
        violations.push(`${file} matched ${pattern}`);
      }
    }
  }
  return violations;
}

describe('Modular Architecture Boundaries (#16, #42)', () => {
  it('enforces zero React, component, hook, store, module, or shared/ui imports inside src/core/', () => {
    const entries = Object.entries(CORE_SOURCES).filter(([file]) => !file.endsWith('.test.ts'));
    expect(entries.length).toBeGreaterThan(5);

    const violations = findViolations(CORE_SOURCES, [
      /from\s+['"]react['"]/,
      /from\s+['"]react-dom['"]/,
      /from\s+['"]@react-three\//,
      /from\s+['"]zustand['"]/,
      /from\s+['"][^'"]*\/components\//,
      /from\s+['"][^'"]*\/hooks\//,
      /from\s+['"][^'"]*\/store\//,
      /from\s+['"][^'"]*\/modules\//,
      /from\s+['"][^'"]*\/shared\/ui\//,
    ]);

    expect(violations).toEqual([]);
  });

  it('prevents src/modules/player/ from importing trainer or studio modules', () => {
    expect(Object.keys(PLAYER_SOURCES).length).toBeGreaterThan(0);

    const violations = findViolations(PLAYER_SOURCES, [
      /from\s+['"][^'"]*\/modules\/trainer\b/,
      /from\s+['"][^'"]*\/trainer\//,
      /from\s+['"][^'"]*\/modules\/studio\b/,
      /from\s+['"][^'"]*\/studio\//,
    ]);

    expect(violations).toEqual([]);
  });

  it('prevents src/modules/trainer/ from importing studio modules', () => {
    expect(Object.keys(TRAINER_SOURCES).length).toBeGreaterThan(0);

    const violations = findViolations(TRAINER_SOURCES, [
      /from\s+['"][^'"]*\/modules\/studio\b/,
      /from\s+['"][^'"]*\/studio\//,
      /from\s+['"][^'"]*\/export\//,
    ]);

    expect(violations).toEqual([]);
  });

  it('prevents src/modules/studio/ from importing trainer modules', () => {
    expect(Object.keys(STUDIO_SOURCES).length).toBeGreaterThan(0);

    const violations = findViolations(STUDIO_SOURCES, [
      /from\s+['"][^'"]*\/modules\/trainer\b/,
      /from\s+['"][^'"]*\/trainer\//,
    ]);

    expect(violations).toEqual([]);
  });
});
