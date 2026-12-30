import React, { createContext, useCallback, useContext, useState } from 'react';
import { Build, OptimizerMode } from '../engine/types';
import { useStore } from '../store/store';
import { RunState, useOptimizer } from './useOptimizer';

interface RunCtx {
  state: RunState;
  start: (b: Build, m: OptimizerMode) => void;
  cancel: () => void;
  /** Which search's result the Results page shows (null = the latest run). */
  view: OptimizerMode | null;
  setView: (m: OptimizerMode | null) => void;
}
const Ctx = createContext<RunCtx | null>(null);
export const useRun = () => useContext(Ctx)!;

export function RunProvider({ children }: { children: React.ReactNode }) {
  const S = useStore();
  const opt = useOptimizer(S.setResult);
  const [view, setView] = useState<OptimizerMode | null>(null);
  const start = useCallback((b: Build, m: OptimizerMode) => {
    setView(m);
    opt.run(b, S.items, m, S.settings.maxSearchSeconds);
  }, [opt, S.items, S.settings.maxSearchSeconds]);
  return <Ctx.Provider value={{ state: opt.state, start, cancel: opt.cancel, view, setView }}>{children}</Ctx.Provider>;
}
