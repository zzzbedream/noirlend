// ABIs mínimos del protocolo (subset exacto de contracts-evm/src).
export const gatewayAbi = [
  {
    type: 'function',
    name: 'depositWithProof',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'proof', type: 'bytes' },
      { name: 'merkleRoot', type: 'bytes32' },
      { name: 'nullifier', type: 'bytes32' },
      { name: 'epoch', type: 'uint64' },
      { name: 'asset', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: 'shares', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'withdraw',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'asset', type: 'address' },
      { name: 'shares', type: 'uint256' },
    ],
    outputs: [{ name: 'amount', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'actionBindingFor',
    stateMutability: 'view',
    inputs: [
      { name: 'depositor', type: 'address' },
      { name: 'asset', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export const routerAbi = [
  {
    type: 'function',
    name: 'positionShares',
    stateMutability: 'view',
    inputs: [
      { name: 'user', type: 'address' },
      { name: 'asset', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'principalOf',
    stateMutability: 'view',
    inputs: [
      { name: 'user', type: 'address' },
      { name: 'asset', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'positionValue',
    stateMutability: 'view',
    inputs: [
      { name: 'user', type: 'address' },
      { name: 'asset', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'totalPrincipal',
    stateMutability: 'view',
    inputs: [{ name: 'asset', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'healthFactor',
    stateMutability: 'view',
    inputs: [{ name: 'asset', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export const registryAbi = [
  {
    type: 'function',
    name: 'currentRoot',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'currentEpoch',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint64' }],
  },
  {
    type: 'function',
    name: 'isNullifierUsed',
    stateMutability: 'view',
    inputs: [{ name: 'nullifier', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

/** Direcciones publicadas por el script de deploy en public/deployment.json. */
export interface Deployment {
  chainId: number;
  rpcUrl?: string;
  gateway: `0x${string}`;
  router: `0x${string}`;
  registry: `0x${string}`;
  verifier: `0x${string}`;
  usdc: `0x${string}`;
  usdcDecimals: number;
}

export async function loadDeployment(): Promise<Deployment> {
  // BASE_URL respeta el subpath de despliegue (/ en local, /app/ en Vercel).
  const response = await fetch(`${import.meta.env.BASE_URL}deployment.json`, {
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(
      'No hay deployment.json — corre `pnpm deploy:local` (anvil) o el deploy de testnet.',
    );
  }
  return (await response.json()) as Deployment;
}

export async function loadRoster(): Promise<import('./zk/inputs.ts').IssuerRoster> {
  const response = await fetch(`${import.meta.env.BASE_URL}roster.json`, {
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('No hay roster.json del emisor — corre el script de deploy.');
  }
  return (await response.json()) as import('./zk/inputs.ts').IssuerRoster;
}
