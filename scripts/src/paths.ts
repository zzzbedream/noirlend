import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, '..', '..');
export const CIRCUITS_DIR = path.join(REPO_ROOT, 'circuits');
export const CIRCUIT_NAME = 'kyc_membership';
export const CIRCUIT_DIR = path.join(CIRCUITS_DIR, CIRCUIT_NAME);
export const CIRCUIT_ARTIFACT = path.join(CIRCUIT_DIR, 'target', `${CIRCUIT_NAME}.json`);
export const EVM_DIR = path.join(REPO_ROOT, 'contracts-evm');
export const VERIFIER_SOL = path.join(EVM_DIR, 'src', 'Verifier.sol');
export const FIXTURES_DIR = path.join(EVM_DIR, 'test', 'fixtures');
