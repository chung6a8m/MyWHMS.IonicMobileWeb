import { expect, test } from 'vitest';
import { resolveRuntimeMode } from '../../src/app/runtime-mode';

test('accepts only demo and live', () => {
  expect(resolveRuntimeMode('demo')).toBe('demo');
  expect(resolveRuntimeMode('live')).toBe('live');
  expect(() => resolveRuntimeMode('production')).toThrow();
});
