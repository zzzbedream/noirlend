// Construcción de los inputs del circuito a partir de la credencial de la
// institución y el roster público del emisor. Todo ocurre client-side.
import {
  initPoseidon,
  leafFromSecret,
  nullifierFor,
  PoseidonMerkleTree,
} from '@noirlend/merkle';

export interface IssuerRoster {
  /** Hojas H(secret) publicadas por el emisor — no revelan identidades. */
  leaves: `0x${string}`[];
  root: `0x${string}`;
  epoch: number;
}

export interface CircuitWitness {
  inputs: Record<string, unknown>;
  nullifier: `0x${string}`;
  root: `0x${string}`;
  memberIndex: number;
}

const toHex32 = (x: bigint): `0x${string}` =>
  `0x${x.toString(16).padStart(64, '0')}` as `0x${string}`;

/** ¿El secreto corresponde a una hoja del roster? Devuelve su índice o -1. */
export async function findMembership(
  secretHex: string,
  roster: IssuerRoster,
): Promise<number> {
  await initPoseidon();
  const leaf = toHex32(leafFromSecret(BigInt(secretHex)));
  return roster.leaves.findIndex((l) => l.toLowerCase() === leaf.toLowerCase());
}

/** Arma el InputMap del circuito para el depósito (binding ya calculado on-chain). */
export async function buildWitness(
  secretHex: string,
  roster: IssuerRoster,
  actionBinding: bigint,
): Promise<CircuitWitness> {
  await initPoseidon();
  const secret = BigInt(secretHex);
  const memberIndex = await findMembership(secretHex, roster);
  if (memberIndex < 0) {
    throw new Error('La credencial no pertenece a la lista blanca del emisor.');
  }

  const tree = new PoseidonMerkleTree(roster.leaves.map((l) => BigInt(l)));
  if (toHex32(tree.root).toLowerCase() !== roster.root.toLowerCase()) {
    throw new Error('El roster del emisor es inconsistente (raíz no coincide).');
  }

  const proof = tree.proof(memberIndex);
  const epoch = BigInt(roster.epoch);
  const nullifier = nullifierFor(secret, epoch);

  return {
    inputs: {
      secret_id: secret.toString(),
      merkle_path: proof.siblings.map((s) => s.toString()),
      path_indices: proof.indices.map((i) => i.toString()),
      merkle_root: tree.root.toString(),
      nullifier: nullifier.toString(),
      epoch: epoch.toString(),
      action_binding: actionBinding.toString(),
    },
    nullifier: toHex32(nullifier),
    root: toHex32(tree.root),
    memberIndex,
  };
}
