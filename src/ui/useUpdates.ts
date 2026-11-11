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
    setEnabled: (on: boolean) => d?.setAutoUpdate?.(on).then(setS),
  };
}
