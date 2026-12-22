/// <reference lib="webworker" />
import { type WorldBundle, bakeWorld } from '../world/bake';

export type WorldWorkerMessage = { type: 'ready'; bundle: WorldBundle } | { type: 'error'; message: string };

self.onmessage = (): void => {
  try {
    const bundle = bakeWorld();
    const msg: WorldWorkerMessage = { type: 'ready', bundle };
    (self as unknown as Worker).postMessage(msg, [bundle.ground.buffer, bundle.glow.buffer]);
  } catch (err) {
    const msg: WorldWorkerMessage = { type: 'error', message: err instanceof Error ? err.message : String(err) };
    (self as unknown as Worker).postMessage(msg);
  }
};
