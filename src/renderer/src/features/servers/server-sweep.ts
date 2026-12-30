export function serverWaveRunning(): boolean {
  return false;
}

export function serverSweepShown(): boolean {
  return false;
}

export function sweepToServer<Result>(
  open: () => Promise<Result>,
  _opened: (result: Result) => boolean,
  _ready: () => boolean,
): Promise<Result> {
  return open();
}
