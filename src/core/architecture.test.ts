import { describe, expect, it } from 'vitest';

const CORE_SOURCES = import.meta.glob('./**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('Core Architecture Boundaries (#16)', () => {
  it('enforces zero React, component, hook, or Zustand store imports inside src/core/', () => {
    const entries = Object.entries(CORE_SOURCES).filter(([file]) => !file.endsWith('.test.ts'));
    expect(entries.length).toBeGreaterThan(5);

    const forbiddenPatterns = [
      /from\s+['"]react['"]/,
      /from\s+['"]react-dom['"]/,
      /from\s+['"]@react-three\//,
      /from\s+['"]zustand['"]/,
      /from\s+['"][^'"]*\/components\//,
      /from\s+['"][^'"]*\/hooks\//,
      /from\s+['"][^'"]*\/store\//,
    ];

    const violations: string[] = [];
    for (const [file, source] of entries) {
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(source)) {
          violations.push(`${file} matched ${pattern}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
