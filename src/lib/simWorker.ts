// Web worker hosting one instance of the official wowsims/forever simulation
// engine (a Go WASM binary). The page compiles the engine once and hands the
// compiled module to every worker in its pool; each worker instantiates it
// with the Go runtime glue (wasmExecRuntime.js, from the Go 1.27 standard
// library) and answers raid-sim requests over JSON, one at a time.

import './wasmExecRuntime.js';

export type EngineWorkerMessage =
  | { type: 'init'; module: WebAssembly.Module }
  | { type: 'sim'; request: unknown } // RaidSimRequest as plain JSON (protojson field names)
  | { type: 'stats'; request: unknown }; // ComputeStatsRequest: what the character has (spells, auras…)

export type EngineWorkerReply =
  | { type: 'ready' }
  | { type: 'result'; result: unknown } // RaidSimResult as plain JSON
  | { type: 'error'; error: string };

const reply = (message: EngineWorkerReply) => postMessage(message);

// The engine logs every request it gets and each run's timing to stdout,
// which the Go glue sends to console.log. Keep the console for real messages.
const ENGINE_CHATTER = /^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d (Compute stats request|running \d+ iterations took)/;
const consoleLog = console.log.bind(console);
console.log = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && ENGINE_CHATTER.test(args[0])) return;
  consoleLog(...args);
};

// Go's wasm runtime calls this when the engine finishes booting. It must exist
// before the module starts.
(globalThis as Record<string, unknown>).wasmready = () => reply({ type: 'ready' });

addEventListener('message', async (event: MessageEvent<EngineWorkerMessage>) => {
  const msg = event.data;

  if (msg.type === 'init') {
    try {
      const go = new (globalThis as unknown as { Go: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> } }).Go();
      const instance = await WebAssembly.instantiate(msg.module, go.importObject);
      // Never resolves: the engine keeps running to serve requests.
      void go.run(instance);
    } catch (e) {
      reply({ type: 'error', error: e instanceof Error ? e.message : String(e) });
    }
    return;
  }

  const call = (globalThis as Record<string, unknown>)[msg.type === 'sim' ? 'raidSimJson' : 'computeStatsJson'] as ((json: string) => string) | undefined;
  if (typeof call !== 'function') {
    reply({ type: 'error', error: 'Engine not ready' });
    return;
  }
  try {
    reply({ type: 'result', result: JSON.parse(call(JSON.stringify(msg.request))) });
  } catch (e) {
    reply({ type: 'error', error: e instanceof Error ? e.message : String(e) });
  }
});
