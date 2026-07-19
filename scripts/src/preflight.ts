import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { CIRCUIT_ARTIFACT, EVM_DIR, REPO_ROOT, VERIFIER_SOL } from './paths.ts';
import { buildDemoRoster } from './roster.ts';

/**
 * Preflight del despliegue en Nibiru Testnet-2: verifica TODO lo necesario
 * antes de gastar una sola tx. Salida: tabla GO/NO-GO + exit code 1 si algo
 * bloquea. Ver internal/deploy-manana.md para el checklist completo.
 */

const TESTNET_RPC = process.env['NIBIRU_TESTNET_EVM_RPC'] ?? 'https://evm-rpc.testnet-2.nibiru.fi';
const TESTNET_CHAIN_ID = 6911;
/**
 * Colchón mínimo para el deploy EVM completo. Medido en testnet-2: el nodo
 * cobra ~1 μNIBI/gas (aunque eth_gasPrice reporte 0) y el deploy usa ~16M gas
 * ⇒ ~16 NIBI + margen de headroom por límites upfront.
 */
const MIN_BALANCE_WEI = 20n * 10n ** 18n; // 20 NIBI

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const checks: Check[] = [];

function record(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail });
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

// ── 0. Cargar .env de la raíz (sin dependencia de dotenv) ───────────
try {
  const envRaw = await readFile(path.join(REPO_ROOT, '.env'), 'utf-8');
  for (const line of envRaw.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
  record('.env presente', true, 'variables cargadas');
} catch {
  record('.env presente', false, 'copia .env.example → .env y completa la clave');
}

// ── 1. Artefactos del pipeline ZK ───────────────────────────────────
record(
  'Artefacto del circuito',
  await fileExists(CIRCUIT_ARTIFACT),
  await fileExists(CIRCUIT_ARTIFACT) ? CIRCUIT_ARTIFACT : 'corre pnpm build:circuit',
);
record(
  'Verifier.sol generado',
  await fileExists(VERIFIER_SOL),
  await fileExists(VERIFIER_SOL) ? VERIFIER_SOL : 'corre pnpm gen:verifier',
);

// ── 2. Roster del emisor (y publicación para la dApp) ───────────────
const { roster, demoSecretHex } = await buildDemoRoster();
const appPublic = path.join(REPO_ROOT, 'app', 'public');
await mkdir(appPublic, { recursive: true });
const rosterPath = path.join(appPublic, 'roster.json');
if (!(await fileExists(rosterPath))) {
  await writeFile(rosterPath, JSON.stringify(roster, null, 2));
}
record('Roster demo', true, `ROSTER_ROOT=${roster.root}`);

// ── 3. Toolchain ────────────────────────────────────────────────────
try {
  const version = execFileSync('forge', ['--version'], {
    encoding: 'utf-8',
    shell: process.platform === 'win32',
  }).split('\n')[0];
  record('forge disponible', true, version.trim());
} catch {
  record('forge disponible', false, 'instala foundry (getfoundry.sh)');
}

// ── 4. Clave del deployer ───────────────────────────────────────────
let rawKey = process.env['DEPLOYER_PRIVATE_KEY']?.trim() ?? '';
// Tolerancia: aceptar la clave sin el prefijo 0x.
if (/^[0-9a-fA-F]{64}$/.test(rawKey)) rawKey = `0x${rawKey}`;
let deployerAddress: `0x${string}` | undefined;
if (/^0x[0-9a-fA-F]{64}$/.test(rawKey)) {
  deployerAddress = privateKeyToAccount(rawKey as `0x${string}`).address;
  record('DEPLOYER_PRIVATE_KEY', true, `deployer: ${deployerAddress}`);
} else {
  record('DEPLOYER_PRIVATE_KEY', false, 'falta o formato inválido (0x + 64 hex) en .env');
}

// ── 5. RPC de testnet + saldo ───────────────────────────────────────
async function rpc(method: string, params: unknown[]): Promise<string> {
  const response = await fetch(TESTNET_RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = (await response.json()) as { result?: string; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.result ?? '';
}

try {
  const chainIdHex = await rpc('eth_chainId', []);
  const chainId = Number.parseInt(chainIdHex, 16);
  record(
    'RPC Testnet-2 accesible',
    chainId === TESTNET_CHAIN_ID,
    `${TESTNET_RPC} → chainId ${chainId}${chainId === TESTNET_CHAIN_ID ? '' : ` (esperado ${TESTNET_CHAIN_ID})`}`,
  );

  if (deployerAddress) {
    const balanceHex = await rpc('eth_getBalance', [deployerAddress, 'latest']);
    const balance = BigInt(balanceHex);
    const nibi = Number(balance / 10n ** 12n) / 1e6;
    record(
      'Saldo del deployer',
      balance >= MIN_BALANCE_WEI,
      balance >= MIN_BALANCE_WEI
        ? `${nibi} NIBI`
        : `${nibi} NIBI — fondea en https://app.nibiru.fi/faucet`,
    );
  }
} catch (e) {
  record('RPC Testnet-2 accesible', false, e instanceof Error ? e.message : String(e));
}

// ── Reporte ─────────────────────────────────────────────────────────
console.log('\nPreflight · despliegue Nibiru Testnet-2');
console.log('─'.repeat(64));
let allGo = true;
for (const c of checks) {
  const status = c.ok ? ' GO ' : 'NO-GO';
  if (!c.ok) allGo = false;
  console.log(`[${status}] ${c.name.padEnd(26)} ${c.detail}`);
}
console.log('─'.repeat(64));
if (allGo) {
  console.log('★ TODO GO — siguiente paso: internal/deploy-manana.md §1');
  console.log(`  Credencial demo para el video: ${demoSecretHex}`);
  console.log(`  Deploy: cd contracts-evm && ROSTER_ROOT=${roster.root} forge script script/DeployTestnet.s.sol \\`);
  console.log(`    --rpc-url ${TESTNET_RPC} --private-key $DEPLOYER_PRIVATE_KEY --broadcast`);
} else {
  console.log('✗ Hay bloqueantes — resolver los NO-GO antes de desplegar.');
  process.exitCode = 1;
}

// referencia EVM_DIR para que el import quede usado en builds estrictos
void EVM_DIR;
