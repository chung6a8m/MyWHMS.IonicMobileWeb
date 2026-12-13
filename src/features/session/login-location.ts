const mobileRoot = '/im/';

export function loginLocation(location: Pick<Location, 'origin' | 'pathname' | 'search' | 'hash'>) {
  const { origin, pathname, search, hash } = location;
  let target = mobileRoot;
  if (pathname === '/im' || pathname.startsWith(mobileRoot)) {
    const candidate = new URL((pathname === '/im' ? mobileRoot : pathname) + search + hash, origin);
    if (candidate.origin === origin && candidate.pathname.startsWith(mobileRoot)) {
      target = candidate.pathname + candidate.search + candidate.hash;
    }
  }
  return `/Account/Login?${new URLSearchParams({ returnUrl: target })}`;
}
