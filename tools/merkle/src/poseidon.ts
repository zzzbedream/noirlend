import { BarretenbergSync } from '@aztec/bb.js';

/** Módulo del campo escalar de BN254 (Fr) — el campo nativo de Noir/Barretenberg. */
export const FIELD_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

let bb: BarretenbergSync | undefined;

/** Inicializa el WASM de Barretenberg. Idempotente; llamar antes de cualquier hash. */
export async function initPoseidon(): Promise<void> {
  if (!bb) {
    bb = await BarretenbergSync.initSingleton();
  }
}

/** Serializa un elemento de campo a los 32 bytes big-endian que espera bb.js. */
export function fieldToBytes(x: bigint): Uint8Array {
  const bytes = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i--) {
    bytes[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return bytes;
}

/** Deserializa 32 bytes big-endian a bigint. */
export function bytesToField(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) {
    v = (v << 8n) | BigInt(b);
  }
  return v;
}

/**
 * Poseidon2 sobre BN254 — idéntica a `std::hash::poseidon2::Poseidon2::hash`
 * del stdlib de Noir, lo que garantiza que emisor, tests, dApp y circuito
 * computan exactamente los mismos árboles y nullifiers.
 */
export function poseidon2(inputs: readonly bigint[]): bigint {
  if (!bb) {
    throw new Error('Poseidon no inicializado: llama a initPoseidon() primero');
  }
  for (const x of inputs) {
    if (x < 0n || x >= FIELD_MODULUS) {
      throw new Error(`Input fuera del campo BN254: ${x}`);
    }
  }
  const { hash } = bb.poseidon2Hash({ inputs: inputs.map(fieldToBytes) });
  return bytesToField(hash);
}

/** Genera un elemento de campo aleatorio criptográficamente seguro (secret_id). */
export function randomFieldElement(): bigint {
  const bytes = new Uint8Array(31); // 31 bytes < 254 bits ⇒ siempre dentro del campo
  globalThis.crypto.getRandomValues(bytes);
  let value = 0n;
  for (const b of bytes) {
    value = (value << 8n) | BigInt(b);
  }
  return value;
}
