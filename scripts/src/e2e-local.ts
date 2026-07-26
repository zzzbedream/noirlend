import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  erc20Abi,
  http,
  parseAbi,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { initPoseidon, nullifierFor, PoseidonMerkleTree } from '@noirlend/merkle';
import { REPO_ROOT } from './paths.ts';
import { loadOrCompileCircuit } from './compile.ts';
import { createProverSession, proveKycMembership, proofToHex } from './zk.ts';
import { DEMO_MEMBER_INDEX, DEMO_SECRETS } from './roster.ts';

/**
 * E2E headless: prueba ZK real → depositWithProof → verificación de estado →
 * replay rechazado → retiro. Corre contra la red que indique
 * app/public/deployment.json (anvil por defecto; Nibiru Testnet tras el
 * deploy de testnet). Overrides: E2E_RPC, E2E_KEY / DEPLOYER_PRIVATE_KEY.
 * Prerrequisito: `pnpm deploy:local` (o el deploy de testnet del runbook §2).
 */

const ANVIL_KEY_0 =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;

const gatewayAbi = parseAbi([
  'function depositWithProof(bytes proof, bytes32 merkleRoot, bytes32 nullifier, uint64 epoch, address asset, uint256 amount) returns (uint256)',
  'function withdraw(address asset, uint256 shares) returns (uint256)',
  'function actionBindingFor(address depositor, address asset, uint256 amount) view returns (uint256)',
]);
const routerAbi = parseAbi([
  'function positionShares(address user, address asset) view returns (uint256)',
  'function principalOf(address user, address asset) view returns (uint256)',
]);
const registryAbi = parseAbi([
  'function isNullifierUsed(bytes32 nullifier) view returns (bool)',
  'function currentEpoch() view returns (uint64)',
]);

function check(condition: boolean, label: string) {
  if (!condition) throw new Error(`FALLÓ: ${label}`);
  console.log(`  ✓ ${label}`);
}

const toHex32 = (x: bigint): Hex => `0x${x.toString(16).padStart(64, '0')}` as Hex;

// ── Setup ───────────────────────────────────────────────────────────
const appPublic = path.join(REPO_ROOT, 'app', 'public');
const deployment = JSON.parse(
  await readFile(path.join(appPublic, 'deployment.json'), 'utf-8'),
) as {
  chainId?: number;
  rpcUrl?: string;
  gateway: Hex;
  router: Hex;
  registry: Hex;
  usdc: Hex;
};
const roster = JSON.parse(
  await readFile(path.join(appPublic, 'roster.json'), 'utf-8'),
) as { leaves: Hex[]; root: Hex; epoch: number };

const chainId = deployment.chainId ?? 31337;
const rpcUrl =
  process.env['E2E_RPC'] ??
  deployment.rpcUrl ??
  (chainId === 6911 ? 'https://evm-rpc.testnet-2.nibiru.fi' : 'http://127.0.0.1:8545');
const privateKey = (process.env['E2E_KEY'] ??
  process.env['DEPLOYER_PRIVATE_KEY'] ??
  ANVIL_KEY_0) as Hex;

const chain = defineChain({
  id: chainId,
  name: `chain-${chainId}`,
  nativeCurrency: { name: 'NIBI', symbol: 'NIBI', decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
});
const account = privateKeyToAccount(privateKey);
console.log(`Red: ${chainId} vía ${rpcUrl}\nCuenta: ${account.address}`);
// Timeout amplio: el nodo público tarda en simular la verificación ZK (~2.6M gas).
const transport = http(rpcUrl, { timeout: 180_000 });
const publicClient = createPublicClient({ chain, transport });
const walletClient = createWalletClient({ chain, transport, account });

/** Gas explícito para las txs con verificación ZK — evita el estimateGas lento. */
const ZK_TX_GAS = 6_000_000n;

const AMOUNT = 250_000_000_000n; // 250,000 USDC — ticket institucional de prueba

console.log('E2E local — flujo institucional completo con prueba ZK real\n');

// ── 1. Witness + prueba ─────────────────────────────────────────────
await initPoseidon();
const secret = DEMO_SECRETS[DEMO_MEMBER_INDEX];
const tree = new PoseidonMerkleTree(roster.leaves.map((l) => BigInt(l)));
check(toHex32(tree.root) === roster.root.toLowerCase(), 'roster consistente con la raíz');

const binding = await publicClient.readContract({
  address: deployment.gateway,
  abi: gatewayAbi,
  functionName: 'actionBindingFor',
  args: [account.address, deployment.usdc, AMOUNT],
});

console.log('· generando prueba UltraHonk…');
const program = await loadOrCompileCircuit();
const session = await createProverSession(program);
const merkleProof = tree.proof(DEMO_MEMBER_INDEX);
const started = Date.now();
const proofData = await proveKycMembership(session, {
  secretId: secret,
  siblings: merkleProof.siblings,
  indices: merkleProof.indices,
  root: tree.root,
  epoch: BigInt(roster.epoch),
  actionBinding: binding,
});
const { proofHex } = proofToHex(proofData);
console.log(
  `  ✓ prueba generada en ${Date.now() - started} ms (${(proofHex.length - 2) / 2} bytes)`,
);

const nullifier = toHex32(nullifierFor(secret, BigInt(roster.epoch)));

// ── 2. Approve + depósito ───────────────────────────────────────────
console.log('· aprobando y depositando…');
const approveHash = await walletClient.writeContract({
  address: deployment.usdc,
  abi: erc20Abi,
  functionName: 'approve',
  args: [deployment.gateway, AMOUNT],
});
await publicClient.waitForTransactionReceipt({ hash: approveHash });

const depositHash = await walletClient.writeContract({
  address: deployment.gateway,
  abi: gatewayAbi,
  functionName: 'depositWithProof',
  args: [proofHex as Hex, roster.root, nullifier, BigInt(roster.epoch), deployment.usdc, AMOUNT],
  gas: ZK_TX_GAS,
});
const depositReceipt = await publicClient.waitForTransactionReceipt({ hash: depositHash });
check(depositReceipt.status === 'success', `depósito on-chain (tx ${depositHash.slice(0, 14)}…)`);
console.log(`  · gas del depósito E2E (verify + nullifier + routing): ${depositReceipt.gasUsed}`);

const shares = await publicClient.readContract({
  address: deployment.router,
  abi: routerAbi,
  functionName: 'positionShares',
  args: [account.address, deployment.usdc],
});
check(shares === AMOUNT, 'posición registrada (shares 1:1)');
check(
  await publicClient.readContract({
    address: deployment.registry,
    abi: registryAbi,
    functionName: 'isNullifierUsed',
    args: [nullifier],
  }),
  'nullifier consumido en el registro',
);

// ── 3. Replay rechazado (tx real → revert on-chain como evidencia) ──
console.log('· intentando replay de la misma prueba…');
let replayRejected = false;
let replayHash: Hex | undefined;
try {
  replayHash = await walletClient.writeContract({
    address: deployment.gateway,
    abi: gatewayAbi,
    functionName: 'depositWithProof',
    args: [proofHex as Hex, roster.root, nullifier, BigInt(roster.epoch), deployment.usdc, AMOUNT],
    gas: ZK_TX_GAS,
  });
  const replayReceipt = await publicClient.waitForTransactionReceipt({ hash: replayHash });
  replayRejected = replayReceipt.status === 'reverted';
} catch {
  // Algunos nodos rechazan la tx que revierte ya en el envío — también cuenta.
  replayRejected = true;
}
check(replayRejected, `replay del nullifier rechazado${replayHash ? ` (tx ${replayHash.slice(0, 14)}…)` : ''}`);

// ── 4. Retiro ───────────────────────────────────────────────────────
console.log('· retirando la posición completa…');
const balanceBefore = await publicClient.readContract({
  address: deployment.usdc,
  abi: erc20Abi,
  functionName: 'balanceOf',
  args: [account.address],
});
const withdrawHash = await walletClient.writeContract({
  address: deployment.gateway,
  abi: gatewayAbi,
  functionName: 'withdraw',
  args: [deployment.usdc, shares],
});
await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
const balanceAfter = await publicClient.readContract({
  address: deployment.usdc,
  abi: erc20Abi,
  functionName: 'balanceOf',
  args: [account.address],
});
check(balanceAfter - balanceBefore === AMOUNT, 'capital devuelto a la dirección verificada');

await session.destroy();
console.log('\n★ E2E COMPLETO: prueba → verificación → capital → anti-replay → retiro ★');
console.log('\n── Evidencia (tx hashes) ──');
console.log(`chainId       ${chainId}`);
console.log(`depósito      ${depositHash}`);
if (replayHash) console.log(`replay(revert) ${replayHash}`);
console.log(`retiro        ${withdrawHash}`);
console.log(`gateway       ${deployment.gateway}`);
