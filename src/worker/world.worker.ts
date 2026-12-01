import { type BuildPhase, type WorldData, buildWorldData } from '../world/sceneBuilder';

export interface WorkerProgressMessage {
  type: 'progress';
  phase: BuildPhase;
  pct: number;
  depthMeters: number;
}

export interface WorkerReadyMessage {
  type: 'ready';
  world: WorldData;
}

export interface WorkerErrorMessage {
  type: 'error';
  message: string;
}

export type WorldWorkerMessage =
  | WorkerProgressMessage
  | WorkerReadyMessage
  | WorkerErrorMessage;

const postMsg = (msg: WorldWorkerMessage, transfer: Transferable[] = []): void => {
  self.postMessage(msg, transfer);
};

self.onmessage = (): void => {
  try {
    const world = buildWorldData((phase, pct, depthMeters) => {
      postMsg({ type: 'progress', phase, pct, depthMeters });
    });

    const transferables: Transferable[] = [
      world.vAB,
      world.idxA.buffer,
      world.instData.buffer,
      world.cInfo.buffer,
      world.cDraw.buffer,
      world.ld.buffer,
      world.grid.buffer,
      world.vents.buffer,
    ];

    postMsg({ type: 'ready', world }, transferables);
  } catch (err) {
    postMsg({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
