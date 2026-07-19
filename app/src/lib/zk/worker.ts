/// <reference lib="webworker" />
// Worker de proving: la generación de la prueba UltraHonk corre aquí para que
// la UI nunca se bloquee. El secreto entra al worker y NUNCA sale del
// navegador — solo regresan la prueba y los inputs públicos.
import { Noir, type InputMap } from '@noir-lang/noir_js';
import { Barretenberg, UltraHonkBackend } from '@aztec/bb.js';
import circuit from '../../../../circuits/kyc_membership/target/kyc_membership.json';

interface ProveRequest {
  id: number;
  kind: 'prove' | 'warmup';
  inputs?: Record<string, unknown>;
}

type ProveResponse =
  | { id: number; ok: true; kind: 'warmup' }
  | {
      id: number;
      ok: true;
      kind: 'prove';
      proof: Uint8Array;
      publicInputs: string[];
      elapsedMs: number;
      threads: number;
    }
  | { id: number; ok: false; error: string };

interface Session {
  noir: Noir;
  backend: UltraHonkBackend;
  threads: number;
}

let sessionPromise: Promise<Session> | null = null;

function getSession(): Promise<Session> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      // Con COOP/COEP activos hay SharedArrayBuffer ⇒ proving multihilo.
      const threads = globalThis.crossOriginIsolated
        ? Math.min(navigator.hardwareConcurrency || 1, 8)
        : 1;
      const api = await Barretenberg.new({ threads });
      const program = circuit as { bytecode: string };
      return {
        noir: new Noir(circuit as ConstructorParameters<typeof Noir>[0]),
        backend: new UltraHonkBackend(program.bytecode, api),
        threads,
      };
    })();
  }
  return sessionPromise;
}

self.onmessage = async (event: MessageEvent<ProveRequest>) => {
  const { id, kind, inputs } = event.data;
  try {
    if (kind === 'warmup') {
      await getSession();
      postResponse({ id, ok: true, kind: 'warmup' });
      return;
    }
    if (!inputs) throw new Error('faltan inputs');
    const session = await getSession();
    const startedAt = performance.now();
    const { witness } = await session.noir.execute(inputs as InputMap);
    const proofData = await session.backend.generateProof(witness, {
      verifierTarget: 'evm',
    });
    postResponse({
      id,
      ok: true,
      kind: 'prove',
      proof: proofData.proof,
      publicInputs: proofData.publicInputs as string[],
      elapsedMs: performance.now() - startedAt,
      threads: session.threads,
    });
  } catch (error) {
    postResponse({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

function postResponse(response: ProveResponse) {
  self.postMessage(response);
}
