import { useEffect, useState } from 'react';
import { desktop, UpdateState } from '../store/fileSave';

/** Live auto-update state from the desktop app (null in the browser version). */
export function useUpdates() {
  const d = desktop();
  const [s, setS] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!d?.updateState) return;
    let live = true;
    d.updateState().then((x) => live && setS(x));
    const off = d.onUpdate?.((x) => setS(x));
    return () => { live = false; off?.(); };
  }, [d]);
  return {
    state: s,
    check: () => d?.checkForUpdates?.().then(setS),
    install: () => d?.installUpdate?.(),
    postpone: () => d?.postponeUpdate?.().then(setS),
    setEnabled: (on: boolean) => d?.setAutoUpdate?.(on).then(setS),
  };
}

/** Seconds left before an automatic restart into a downloaded update, ticking once a second. */
export function useCountdown(at?: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}
