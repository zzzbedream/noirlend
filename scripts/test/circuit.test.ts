import { beforeAll, afterAll, describe, expect, test } from 'vitest';
import {
  initPoseidon,
  leafFromSecret,
  nullifierFor,
  PoseidonMerkleTree,
} from '@noirlend/merkle';
import { compileCircuit, type CircuitArtifact } from '../src/compile.ts';
import {
  actionBinding,
  createProverSession,
  proveKycMembership,
  toCircuitInputs,
  type KycWitnessInput,
  type ProverSession,
} from '../src/zk.ts';

const SECRETS = [1001n, 1002n, 1003n, 1004n, 1005n];
const EPOCH = 1n;
const BINDING = 42n;

let program: CircuitArtifact;
let session: ProverSession;
let tree: PoseidonMerkleTree;

function witnessFor(memberIndex: number): KycWitnessInput {
  const proof = tree.proof(memberIndex);
  return {
    secretId: SECRETS[memberIndex],
    siblings: proof.siblings,
    indices: proof.indices,
    root: tree.root,
    epoch: EPOCH,
    actionBinding: BINDING,
  };
}

beforeAll(async () => {
  await initPoseidon();
  tree = new PoseidonMerkleTree(SECRETS.map(leafFromSecret));
  program = await compileCircuit();
  session = await createProverSession(program);
}, 300_000);

afterAll(async () => {
  await session?.destroy();
});

describe('circuito kyc_membership — ejecución (constraints)', () => {
  test('un miembro válido genera witness', async () => {
    const { witness } = await session.noir.execute(toCircuitInputs(witnessFor(2)));
    expect(witness.length).toBeGreaterThan(0);
  }, 60_000);

  test('raíz incorrecta es rechazada', async () => {
    const input = witnessFor(2);
    input.root = input.root + 1n;
    await expect(session.noir.execute(toCircuitInputs(input))).rejects.toThrow(
      /Merkle invalida/,
    );
  }, 60_000);

  test('nullifier de otra época es rechazado', async () => {
    const inputs = toCircuitInputs(witnessFor(2));
    inputs['nullifier'] = nullifierFor(SECRETS[2], EPOCH + 1n).toString();
    await expect(session.noir.execute(inputs)).rejects.toThrow(/nullifier invalido/);
  }, 60_000);

  test('un secreto fuera del árbol es rechazado', async () => {
    const input = witnessFor(2);
    input.secretId = 999999n; // no es miembro
    await expect(session.noir.execute(toCircuitInputs(input))).rejects.toThrow(
      /Merkle invalida/,
    );
  }, 60_000);

  test('el camino de otro miembro no sirve', async () => {
    const input = witnessFor(2);
    const ajeno = tree.proof(3);
    input.siblings = ajeno.siblings;
    input.indices = ajeno.indices;
    await expect(session.noir.execute(toCircuitInputs(input))).rejects.toThrow(
      /Merkle invalida/,
    );
  }, 60_000);
});

describe('circuito kyc_membership — prueba UltraHonk (target EVM)', () => {
  test('roundtrip prove → verify con orden correcto de public inputs', async () => {
    const binding = actionBinding(
      '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      '0x5FbDB2315678afecb367f032d93F642f64180aa3',
      1_000_000_000n,
      31337n,
      '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
    );
    const input = witnessFor(1);
    input.actionBinding = binding;

    const proof = await proveKycMembership(session, input);

    // Orden de public inputs = orden de declaración en main.nr
    expect(proof.publicInputs).toHaveLength(4);
    expect(BigInt(proof.publicInputs[0])).toBe(tree.root);
    expect(BigInt(proof.publicInputs[1])).toBe(nullifierFor(SECRETS[1], EPOCH));
    expect(BigInt(proof.publicInputs[2])).toBe(EPOCH);
    expect(BigInt(proof.publicInputs[3])).toBe(binding);

    const ok = await session.backend.verifyProof(proof, { verifierTarget: 'evm' });
    expect(ok).toBe(true);
  }, 300_000);

  test('una prueba adulterada no verifica', async () => {
    const proof = await proveKycMembership(session, witnessFor(0));
    const tampered = new Uint8Array(proof.proof);
    tampered[100] ^= 0xff;
    const ok = await session.backend
      .verifyProof({ ...proof, proof: tampered }, { verifierTarget: 'evm' })
      .catch(() => false);
    expect(ok).toBe(false);
  }, 300_000);
});
