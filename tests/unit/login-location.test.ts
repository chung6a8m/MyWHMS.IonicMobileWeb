import { describe, expect, test } from 'vitest';
import { loginLocation } from '../../src/features/session/login-location';

const origin = 'http://127.0.0.1:8080';

function returnPath(pathname: string, search = '', hash = '') {
  const login = new URL(loginLocation({ origin, pathname, search, hash }), origin);
  expect(login.pathname).toBe('/Account/Login');
  return login.searchParams.get('returnUrl');
}

describe('MVC login return URL', () => {
  test('keeps the direct order ID, query and fragment', () => {
    expect(returnPath('/im/sales/orders/9007199254740993', '?from=direct', '#lines'))
      .toBe('/im/sales/orders/9007199254740993?from=direct#lines');
    expect(returnPath('/im', '?from=bookmark')).toBe('/im/?from=bookmark');
  });

  test('rejects destinations outside the Ionic application', () => {
    for (const path of ['/Account/Login', '//outside.example/im/', '/im/%2e%2e/Account', '/im-other/']) {
      expect(returnPath(path)).toBe('/im/');
    }
  });
});
