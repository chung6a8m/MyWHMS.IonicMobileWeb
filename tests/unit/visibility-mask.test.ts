import { expect, test } from 'vitest';
import { observeVisibility } from '../../src/features/session/visibility-mask';

test('pagehide sets the DOM mask synchronously before suspending application state', () => {
  const attributes = new Set<string>();
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    documentElement: {
      toggleAttribute(name: string, value: boolean) {
        if (value) attributes.add(name);
        else attributes.delete(name);
      },
    },
  });
  const window = new EventTarget();
  let suspended = false;
  let resumed = false;
  const stop = observeVisibility(
    document as unknown as Document, window as unknown as Window,
    () => { suspended = attributes.has('data-imw-masked'); },
    () => { resumed = attributes.has('data-imw-masked'); },
  );
  window.dispatchEvent(new Event('pagehide'));
  expect(suspended).toBe(true);
  window.dispatchEvent(new Event('pageshow'));
  expect(resumed).toBe(true);
  expect(attributes.has('data-imw-masked')).toBe(true);
  stop();
});
