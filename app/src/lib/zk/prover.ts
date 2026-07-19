// Cliente del worker de proving. Serializa la cola de peticiones y expone una
// API de promesas tipada.

export interface ProofResult {
  proofHex: `0x${string}`;
  publicInputs: `0x${string}`[];
  elapsedMs: number;
  threads: number;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export class ZkProver {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event) => {
      const data = event.data as { id: number; ok: boolean; error?: string };
      const entry = this.pending.get(data.id);
      if (!entry) return;
      this.pending.delete(data.id);
      if (data.ok) entry.resolve(data);
      else entry.reject(new Error(data.error ?? 'error desconocido de proving'));
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'el worker de proving falló');
      for (const entry of this.pending.values()) entry.reject(error);
      this.pending.clear();
    };
  }

  private send<T>(kind: 'prove' | 'warmup', inputs?: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, kind, inputs });
    });
  }

  /** Precarga los WASM de Noir/Barretenberg (≈ segundos la primera vez). */
  warmup(): Promise<void> {
    return this.send<void>('warmup');
  }

  async prove(inputs: Record<string, unknown>): Promise<ProofResult> {
    const raw = await this.send<{
      proof: Uint8Array;
      publicInputs: `0x${string}`[];
      elapsedMs: number;
      threads: number;
    }>('prove', inputs);
    let hex = '0x';
    for (const byte of raw.proof) hex += byte.toString(16).padStart(2, '0');
    return {
      proofHex: hex as `0x${string}`,
      publicInputs: raw.publicInputs,
      elapsedMs: raw.elapsedMs,
      threads: raw.threads,
    };
  }

  destroy(): void {
    this.worker.terminate();
  }
}
