import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CIRCUIT_ARTIFACT, CIRCUIT_DIR } from './paths.ts';

/** Artefacto que produce `nargo compile` (mismo formato que consume noir_js). */
export interface CircuitArtifact {
  noir_version: string;
  hash?: string;
  abi: { parameters: unknown[]; return_type?: unknown };
  bytecode: string;
  [key: string]: unknown;
}

/** Convierte un path Windows (c:\...) al equivalente WSL (/mnt/c/...). */
function toWslPath(winPath: string): string {
  return winPath
    .replace(/^([a-zA-Z]):[\\/]/, (_m, drive: string) => `/mnt/${drive.toLowerCase()}/`)
    .replace(/\\/g, '/');
}

/**
 * Compila el circuito con nargo. En Windows delega en la instalación de WSL
 * (noir_wasm 1.0.0-beta.22 hace panic en Windows; nargo es la vía soportada).
 * En Linux/macOS/CI usa el nargo del PATH.
 */
export async function compileCircuit(): Promise<CircuitArtifact> {
  if (process.platform === 'win32') {
    const wslDir = toWslPath(CIRCUIT_DIR);
    execFileSync(
      'wsl',
      ['--', 'bash', '-c', `cd '${wslDir}' && ~/.nargo/bin/nargo compile`],
      { stdio: 'inherit' },
    );
  } else {
    execFileSync('nargo', ['compile'], { cwd: CIRCUIT_DIR, stdio: 'inherit' });
  }
  return readArtifact();
}

/** Lee el artefacto compilado desde target/. */
export async function readArtifact(): Promise<CircuitArtifact> {
  const raw = await readFile(CIRCUIT_ARTIFACT, 'utf-8');
  return JSON.parse(raw) as CircuitArtifact;
}

/** Carga el artefacto si existe; si no, compila. */
export async function loadOrCompileCircuit(): Promise<CircuitArtifact> {
  try {
    return await readArtifact();
  } catch {
    return compileCircuit();
  }
}

// Entry point CLI: `pnpm build:circuit`
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  await compileCircuit();
  console.log(`✓ Circuito compilado → ${CIRCUIT_ARTIFACT}`);
}
