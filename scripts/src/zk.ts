import { Barretenberg, UltraHonkBackend, type ProofData } from '@aztec/bb.js';
import { Noir } from '@noir-lang/noir_js';
import { initPoseidon, nullifierFor } from '@noirlend/merkle';
import { encodeAbiParameters, keccak256, type Address } from 'viem';
import type { CircuitArtifact } from './compile.ts';

export interface ProverSession {
  noir: Noir;
  backend: UltraHonkBackend;
  api: Barretenberg;
  destroy: () => Promise<void>;
}

/** Crea la sesión de proving (Noir + Barretenberg). Destruir al terminar para liberar el WASM. */
export async function createProverSession(program: CircuitArtifact): Promise<ProverSession> {
  await initPoseidon();
  // threads: 1 — el pool de workers de bb.js crashea (0xC0000409) en Node/Windows;
  // en el navegador el proving usa su propio Web Worker (ver app/).
  const api = await Barretenberg.new({ threads: 1 });
  const backend = new UltraHonkBackend(program.bytecode, api);
  const noir = new Noir(program as ConstructorParameters<typeof Noir>[0]);
  return { noir, backend, api, destroy: () => api.destroy() };
}

export interface KycWitnessInput {
  secretId: bigint;
  siblings: bigint[];
  indices: number[];
  root: bigint;
  epoch: bigint;
  actionBinding: bigint;
}

/** Mapea los inputs del dominio al InputMap del circuito (mismo orden que main.nr). */
export function toCircuitInputs(input: KycWitnessInput): Record<string, unknown> {
  return {
    secret_id: input.secretId.toString(),
    merkle_path: input.siblings.map((s) => s.toString()),
    path_indices: input.indices.map((i) => i.toString()),
    merkle_root: input.root.toString(),
    nullifier: nullifierFor(input.secretId, input.epoch).toString(),
    epoch: input.epoch.toString(),
    action_binding: input.actionBinding.toString(),
  };
}

/** Genera una prueba UltraHonk con target EVM (keccak + ZK). */
export async function proveKycMembership(
  session: ProverSession,
  input: KycWitnessInput,
): Promise<ProofData> {
  const { witness } = await session.noir.execute(toCircuitInputs(input));
  return session.backend.generateProof(witness, { verifierTarget: 'evm' });
}

/**
 * Binding de la acción — espejo EXACTO de `_actionBinding` en NoirLendGateway.sol:
 * `uint256(keccak256(abi.encode(sender, asset, amount, chainid, gateway))) >> 8`.
 * El shift de 8 bits garantiza que el valor entra en el campo BN254 (248 < 254 bits).
 */
export function actionBinding(
  sender: Address,
  asset: Address,
  amount: bigint,
  chainId: bigint,
  gateway: Address,
): bigint {
  const encoded = encodeAbiParameters(
    [
      { type: 'address' },
      { type: 'address' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'address' },
    ],
    [sender, asset, amount, chainId, gateway],
  );
  return BigInt(keccak256(encoded)) >> 8n;
}

/** Serializa un ProofData a hex para consumo desde Foundry/viem. */
export function proofToHex(proof: ProofData): { proofHex: string; publicInputs: string[] } {
  return {
    proofHex: `0x${Buffer.from(proof.proof).toString('hex')}`,
    publicInputs: proof.publicInputs as string[],
  };
}
