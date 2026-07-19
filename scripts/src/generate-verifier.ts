import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadOrCompileCircuit } from './compile.ts';
import { createProverSession } from './zk.ts';
import { VERIFIER_SOL } from './paths.ts';

/**
 * Genera `contracts-evm/src/Verifier.sol` (HonkVerifier) desde el circuito.
 * El contrato es AUTOGENERADO: nunca editarlo a mano — regenerar con
 * `pnpm gen:verifier` tras cualquier cambio del circuito.
 */
const program = await loadOrCompileCircuit();
const session = await createProverSession(program);
try {
  const vk = await session.backend.getVerificationKey({ verifierTarget: 'evm' });
  const solidity = await session.backend.getSolidityVerifier(vk, { verifierTarget: 'evm' });

  const header = [
    '// ═══════════════════════════════════════════════════════════════════',
    '// ARCHIVO AUTOGENERADO por scripts/src/generate-verifier.ts — NO EDITAR.',
    `// Circuito: kyc_membership (noir ${program.noir_version})`,
    '// Regenerar con: pnpm gen:verifier',
    '// ═══════════════════════════════════════════════════════════════════',
    '',
  ].join('\n');

  await mkdir(path.dirname(VERIFIER_SOL), { recursive: true });
  await writeFile(VERIFIER_SOL, header + solidity, 'utf-8');
  console.log(`✓ Verificador Solidity → ${VERIFIER_SOL} (${solidity.length} bytes)`);
} finally {
  await session.destroy();
}
