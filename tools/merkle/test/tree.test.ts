import { beforeAll, describe, expect, test } from 'vitest';
import {
  FIELD_MODULUS,
  initPoseidon,
  leafFromSecret,
  nullifierFor,
  poseidon2,
  PoseidonMerkleTree,
  randomFieldElement,
  TREE_DEPTH,
} from '../src/index.ts';

beforeAll(async () => {
  await initPoseidon();
});

describe('poseidon2', () => {
  test('es determinista', () => {
    expect(poseidon2([1n, 2n])).toBe(poseidon2([1n, 2n]));
  });

  test('devuelve un elemento del campo BN254', () => {
    const h = poseidon2([123n]);
    expect(h).toBeGreaterThan(0n);
    expect(h).toBeLessThan(FIELD_MODULUS);
  });

  test('rechaza inputs fuera del campo', () => {
    expect(() => poseidon2([FIELD_MODULUS])).toThrow('fuera del campo');
    expect(() => poseidon2([-1n])).toThrow('fuera del campo');
  });

  test('distingue aridad y orden', () => {
    expect(poseidon2([1n, 2n])).not.toBe(poseidon2([2n, 1n]));
    expect(poseidon2([1n])).not.toBe(poseidon2([1n, 0n]));
  });
});

describe('PoseidonMerkleTree', () => {
  test('raíz determinista para hojas conocidas', () => {
    const a = new PoseidonMerkleTree([1n, 2n, 3n]);
    const b = new PoseidonMerkleTree([1n, 2n, 3n]);
    expect(a.root).toBe(b.root);
    expect(a.root).not.toBe(new PoseidonMerkleTree([1n, 2n, 4n]).root);
  });

  test('todas las pruebas de membresía verifican', () => {
    const leaves = [10n, 20n, 30n, 40n, 50n];
    const tree = new PoseidonMerkleTree(leaves);
    for (let i = 0; i < leaves.length; i++) {
      const proof = tree.proof(i);
      expect(proof.siblings).toHaveLength(TREE_DEPTH);
      expect(PoseidonMerkleTree.verify(tree.root, leaves[i], proof)).toBe(true);
    }
  });

  test('una prueba no verifica con hoja o raíz incorrecta', () => {
    const tree = new PoseidonMerkleTree([10n, 20n, 30n]);
    const proof = tree.proof(1);
    expect(PoseidonMerkleTree.verify(tree.root, 999n, proof)).toBe(false);
    expect(PoseidonMerkleTree.verify(tree.root + 1n, 20n, proof)).toBe(false);
  });

  test('el hermano de una hoja impar es el zero del nivel', () => {
    const tree = new PoseidonMerkleTree([10n]);
    const proof = tree.proof(0);
    expect(proof.siblings[0]).toBe(0n); // zeros[0] = 0
    expect(PoseidonMerkleTree.verify(tree.root, 10n, proof)).toBe(true);
  });

  test('rechaza árbol vacío e índices inválidos', () => {
    expect(() => new PoseidonMerkleTree([])).toThrow('al menos una hoja');
    const tree = new PoseidonMerkleTree([1n]);
    expect(() => tree.proof(5)).toThrow('fuera de rango');
  });
});

describe('primitivas KYC', () => {
  test('leaf y nullifier son deterministas y distintos entre sí', () => {
    const secret = 777n;
    expect(leafFromSecret(secret)).toBe(leafFromSecret(secret));
    expect(nullifierFor(secret, 1n)).toBe(nullifierFor(secret, 1n));
    expect(nullifierFor(secret, 1n)).not.toBe(nullifierFor(secret, 2n));
    expect(leafFromSecret(secret)).not.toBe(nullifierFor(secret, 1n));
  });

  test('randomFieldElement genera valores únicos dentro del campo', () => {
    const a = randomFieldElement();
    const b = randomFieldElement();
    expect(a).not.toBe(b);
    expect(a).toBeLessThan(FIELD_MODULUS);
  });

  test('flujo emisor completo: onboarding → prueba de membresía', () => {
    const secrets = [randomFieldElement(), randomFieldElement(), randomFieldElement()];
    const leaves = secrets.map(leafFromSecret);
    const tree = new PoseidonMerkleTree(leaves);
    const proof = tree.proof(1);
    expect(PoseidonMerkleTree.verify(tree.root, leafFromSecret(secrets[1]), proof)).toBe(true);
  });
});
