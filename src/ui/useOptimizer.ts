import { useCallback, useRef, useState } from 'react';
import OptimizerWorker from '../engine/worker?worker&inline';
import { ArmorItem, Build, OptimizeResult, OptimizerMode } from '../engine/types';

export interface RunState { running: boolean; phase: string; nodes: number; leaves: number; startedAt: number; error: string | null }

export function useOptimizer(onDone: (r: OptimizeResult) => void) {
  const worker = useRef<Worker | null>(null);
  const [state, setState] = useState<RunState>({ running: false, phase: '', nodes: 0, leaves: 0, startedAt: 0, error: null });
  const seq = useRef(0);

  const cancel = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    setState((s) => ({ ...s, running: false, phase: 'Cancelled' }));
  }, []);

  const run = useCallback((build: Build, items: ArmorItem[], mode: OptimizerMode, maxSeconds: number) => {
    worker.current?.terminate();
    const w = new OptimizerWorker();
    worker.current = w;
    const id = ++seq.current;
    setState({ running: true, phase: 'Preparing', nodes: 0, leaves: 0, startedAt: Date.now(), error: null });
    w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') setState((s) => ({ ...s, phase: m.phase, nodes: m.nodes, leaves: m.leaves }));
      else if (m.type === 'done') { setState((s) => ({ ...s, running: false, phase: 'Done' })); w.terminate(); worker.current = null; onDone(m.result); }
      else if (m.type === 'error') { setState((s) => ({ ...s, running: false, error: m.message })); w.terminate(); worker.current = null; }
    };
    w.onerror = (ev) => { setState((s) => ({ ...s, running: false, error: ev.message || 'The optimizer stopped unexpectedly.' })); };
    w.postMessage({ id, build, items, mode, maxMs: maxSeconds * 1000 });
  }, [onDone]);

  return { state, run, cancel };
}
