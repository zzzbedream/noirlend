import {
  initPoseidon,
  leafFromSecret,
  PoseidonMerkleTree,
} from '@noirlend/merkle';

/**
 * Roster DEMO del emisor KYC: 5 instituciones con credenciales deterministas.
 * En producción, el emisor genera los secretos durante el onboarding y publica
 * únicamente las hojas H(secret) — jamás los secretos.
 * Debe coincidir con los SECRETS de gen-fixtures.ts para reusar pruebas.
 */
export const DEMO_SECRETS = [1001n, 1002n, 1003n, 1004n, 1005n] as const;

/** Índice de la credencial usada en demos locales. */
export const DEMO_MEMBER_INDEX = 1;

export interface RosterFile {
  leaves: `0x${string}`[];
  root: `0x${string}`;
  epoch: number;
}

const toHex32 = (x: bigint): `0x${string}` =>
  `0x${x.toString(16).padStart(64, '0')}` as `0x${string}`;

export async function buildDemoRoster(epoch = 1): Promise<{
  roster: RosterFile;
  demoSecretHex: `0x${string}`;
}> {
  await initPoseidon();
  const leaves = DEMO_SECRETS.map((s) => leafFromSecret(s));
  const tree = new PoseidonMerkleTree(leaves);
  return {
    roster: {
      leaves: leaves.map(toHex32),
      root: toHex32(tree.root),
      epoch,
    },
    demoSecretHex: toHex32(DEMO_SECRETS[DEMO_MEMBER_INDEX]),
  };
}
