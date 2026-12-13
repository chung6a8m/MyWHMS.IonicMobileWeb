export function resolveRuntimeMode(mode: string): 'demo' | 'live' {
  if (mode !== 'demo' && mode !== 'live') throw new Error('Choose the demo or live runtime mode');
  return mode;
}
