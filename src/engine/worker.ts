// Web Worker entry: runs optimizations off the UI thread. Cancel by terminating the worker.
import { optimize } from './optimize';
import { ArmorItem, Build, OptimizerMode } from './types';

interface Req { id: number; build: Build; items: ArmorItem[]; mode: OptimizerMode; maxMs: number }

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, build, items, mode, maxMs } = e.data;
  try {
    let last = 0;
    const result = optimize(build, items, mode, {
      maxMs,
      onProgress: (p) => {
        const now = Date.now();
        if (now - last > 200) { last = now; (self as unknown as Worker).postMessage({ id, type: 'progress', ...p }); }
      },
    });
    (self as unknown as Worker).postMessage({ id, type: 'done', result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
