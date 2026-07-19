import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  initPoseidon,
  leafFromSecret,
  nullifierFor,
  PoseidonMerkleTree,
} from '@noirlend/merkle';
import type { Address } from 'viem';
import { loadOrCompileCircuit } from './compile.ts';
import { FIXTURES_DIR } from './paths.ts';
import {
  actionBinding,
  createProverSession,
  proveKycMembership,
  proofToHex,
} from './zk.ts';

/**
 * Genera fixtures de pruebas ZK REALES para los tests de Foundry.
 * Las constantes espejo (sender/asset/gateway/amount/chainId) deben coincidir
 * con las de `contracts-evm/test/ZkFixtures.sol`.
 */

// ── Constantes espejo de los tests Foundry ──────────────────────────
const SENDER: Address = '0x1111111111111111111111111111111111111111';
const ASSET: Address = '0x2222222222222222222222222222222222222222';
const GATEWAY: Address = '0x3333333333333333333333333333333333333333';
const AMOUNT = 1_000_000_000n; // 1,000 USDC (6 decimales)
const CHAIN_ID = 31337n; // chainid por defecto de Foundry/anvil

// Set de emisor determinista (5 instituciones de prueba)
const SECRETS = [1001n, 1002n, 1003n, 1004n, 1005n];
const MEMBER = 1; // institución que deposita en los tests
const EPOCH = 1n;

const toHex32 = (x: bigint) => `0x${x.toString(16).padStart(64, '0')}`;

await initPoseidon();
const tree = new PoseidonMerkleTree(SECRETS.map(leafFromSecret));
const program = await loadOrCompileCircuit();
const session = await createProverSession(program);

try {
  const memberProof = tree.proof(MEMBER);
  const binding = actionBinding(SENDER, ASSET, AMOUNT, CHAIN_ID, GATEWAY);

  const base = {
    secretId: SECRETS[MEMBER],
    siblings: memberProof.siblings,
    indices: memberProof.indices,
    root: tree.root,
    epoch: EPOCH,
    actionBinding: binding,
  };

  console.log('Generando prueba válida...');
  const valid = proofToHex(await proveKycMembership(session, base));

  console.log('Generando prueba ligada a otro monto (replay con binding ajeno)...');
  const wrongAmountBinding = actionBinding(SENDER, ASSET, AMOUNT + 1n, CHAIN_ID, GATEWAY);
  const wrongAmount = proofToHex(
    await proveKycMembership(session, { ...base, actionBinding: wrongAmountBinding }),
  );

  // Prueba adulterada: flip de un byte en el cuerpo de la prueba válida
  const tamperedBytes = Buffer.from(valid.proofHex.slice(2), 'hex');
  tamperedBytes[200] ^= 0xff;
  const tamperedHex = `0x${tamperedBytes.toString('hex')}`;

  const fixture = {
    description:
      'Fixtures ZK reales para tests Foundry — regenerar con `pnpm gen:fixtures` si cambia el circuito',
    chainId: Number(CHAIN_ID),
    sender: SENDER,
    asset: ASSET,
    gateway: GATEWAY,
    amount: AMOUNT.toString(),
    epoch: Number(EPOCH),
    root: toHex32(tree.root),
    nullifier: toHex32(nullifierFor(SECRETS[MEMBER], EPOCH)),
    binding: toHex32(binding),
    proof: valid.proofHex,
    publicInputs: valid.publicInputs,
    proofTampered: tamperedHex,
    proofWrongAmount: wrongAmount.proofHex,
    publicInputsWrongAmount: wrongAmount.publicInputs,
  };

  await mkdir(FIXTURES_DIR, { recursive: true });
  const outPath = path.join(FIXTURES_DIR, 'kyc_deposit.json');
  await writeFile(outPath, JSON.stringify(fixture, null, 2), 'utf-8');
  console.log(`✓ Fixtures → ${outPath}`);
} finally {
  await session.destroy();
}
