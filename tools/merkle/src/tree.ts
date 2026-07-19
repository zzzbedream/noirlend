import { poseidon2 } from './poseidon.ts';

/** Profundidad del árbol KYC — DEBE coincidir con `DEPTH` en kyc_membership/src/main.nr. */
export const TREE_DEPTH = 16;

export interface MerkleProof {
  /** Hermanos de abajo hacia arriba (longitud TREE_DEPTH). */
  siblings: bigint[];
  /** Bit por nivel: 0 = el nodo es hijo izquierdo, 1 = hijo derecho. */
  indices: number[];
}

/**
 * Árbol de Merkle Poseidon2 de profundidad fija con padding por "zeros chain"
 * (zeros[0] = 0, zeros[i+1] = H(zeros[i], zeros[i])), el esquema estándar de
 * los protocolos de privacidad. Solo se computan los nodos poblados: O(n) hashes.
 */
export class PoseidonMerkleTree {
  readonly depth: number;
  readonly zeros: bigint[];
  private readonly levels: bigint[][];

  constructor(leaves: readonly bigint[], depth: number = TREE_DEPTH) {
    if (leaves.length === 0) {
      throw new Error('El árbol requiere al menos una hoja');
    }
    if (leaves.length > 2 ** depth) {
      throw new Error(`Demasiadas hojas (${leaves.length}) para profundidad ${depth}`);
    }
    this.depth = depth;

    this.zeros = [0n];
    for (let i = 0; i < depth; i++) {
      this.zeros.push(poseidon2([this.zeros[i], this.zeros[i]]));
    }

    this.levels = [Array.from(leaves)];
    for (let level = 0; level < depth; level++) {
      const current = this.levels[level];
      const next: bigint[] = [];
      for (let i = 0; i < current.length; i += 2) {
        const left = current[i];
        const right = i + 1 < current.length ? current[i + 1] : this.zeros[level];
        next.push(poseidon2([left, right]));
      }
      this.levels.push(next);
    }
  }

  get root(): bigint {
    return this.levels[this.depth][0];
  }

  get leaves(): readonly bigint[] {
    return this.levels[0];
  }

  proof(leafIndex: number): MerkleProof {
    if (leafIndex < 0 || leafIndex >= this.levels[0].length) {
      throw new Error(`Índice de hoja fuera de rango: ${leafIndex}`);
    }
    const siblings: bigint[] = [];
    const indices: number[] = [];
    let index = leafIndex;
    for (let level = 0; level < this.depth; level++) {
      const nodes = this.levels[level];
      const siblingIndex = index ^ 1;
      siblings.push(siblingIndex < nodes.length ? nodes[siblingIndex] : this.zeros[level]);
      indices.push(index & 1);
      index >>= 1;
    }
    return { siblings, indices };
  }

  static verify(root: bigint, leaf: bigint, proof: MerkleProof): boolean {
    let node = leaf;
    for (let level = 0; level < proof.siblings.length; level++) {
      const sibling = proof.siblings[level];
      node =
        proof.indices[level] === 0
          ? poseidon2([node, sibling])
          : poseidon2([sibling, node]);
    }
    return node === root;
  }
}

/** Hoja del árbol KYC: H(secret_id). El emisor solo conoce la hoja, nunca el secreto en claro tras el onboarding. */
export function leafFromSecret(secretId: bigint): bigint {
  return poseidon2([secretId]);
}

/** Nullifier por época: H(secret_id, epoch) — impide el doble uso dentro de una época. */
export function nullifierFor(secretId: bigint, epoch: bigint): bigint {
  return poseidon2([secretId, epoch]);
}
