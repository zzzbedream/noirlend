import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EVM_DIR, REPO_ROOT } from './paths.ts';
import { buildDemoRoster } from './roster.ts';

/**
 * Orquestador del entorno local completo:
 *  1. Levanta anvil si no está corriendo.
 *  2. Construye el roster demo del emisor y despliega los contratos.
 *  3. Publica deployment.json + roster.json para la dApp.
 */

const ANVIL_RPC = 'http://127.0.0.1:8545';
/** Cuenta #0 de anvil (mnemónico por defecto de foundry — SOLO local). */
const ANVIL_ACCOUNT_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ANVIL_KEY_0 =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

async function isAnvilUp(): Promise<boolean> {
  try {
    const response = await fetch(ANVIL_RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureAnvil(): Promise<void> {
  if (await isAnvilUp()) {
    console.log('· anvil ya está corriendo');
    return;
  }
  console.log('· levantando anvil…');
  const child = spawn('anvil', ['--silent'], {
    detached: true,
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  child.unref();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isAnvilUp()) return;
  }
  throw new Error('anvil no respondió en 15 s — ¿está instalado foundry?');
}

const { roster, demoSecretHex } = await buildDemoRoster();
await ensureAnvil();

console.log('· desplegando contratos en anvil…');
execFileSync(
  'forge',
  [
    'script',
    'script/DeployLocal.s.sol',
    '--rpc-url',
    ANVIL_RPC,
    '--private-key',
    ANVIL_KEY_0,
    '--broadcast',
  ],
  {
    cwd: EVM_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      ROSTER_ROOT: roster.root,
      DEMO_ACCOUNT: ANVIL_ACCOUNT_0,
    },
    shell: process.platform === 'win32',
  },
);

const appPublic = path.join(REPO_ROOT, 'app', 'public');
await mkdir(appPublic, { recursive: true });
await copyFile(
  path.join(EVM_DIR, 'deployments', 'local.json'),
  path.join(appPublic, 'deployment.json'),
);
await writeFile(path.join(appPublic, 'roster.json'), JSON.stringify(roster, null, 2));

const deployment = JSON.parse(
  await readFile(path.join(appPublic, 'deployment.json'), 'utf-8'),
) as Record<string, string>;

console.log('\n══════════════════════════════════════════════════════════');
console.log('Entorno local listo. Para la demo en el navegador:');
console.log(`  1. pnpm --filter @noirlend/app dev`);
console.log(`  2. Importa en MetaMask la clave de anvil #0:`);
console.log(`     ${ANVIL_KEY_0}`);
console.log(`  3. Credencial demo (institución ${1 + 1} del roster):`);
console.log(`     ${demoSecretHex}`);
console.log(`  Gateway: ${deployment['gateway']}`);
console.log('══════════════════════════════════════════════════════════');
