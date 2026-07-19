import { defineChain } from 'viem';

/** Nibiru Testnet-2 (EVM). Faucet: https://app.nibiru.fi/faucet */
export const nibiruTestnet = defineChain({
  id: 6911,
  name: 'Nibiru Testnet-2',
  nativeCurrency: { name: 'Nibiru', symbol: 'NIBI', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://evm-rpc.testnet-2.nibiru.fi'] },
  },
  blockExplorers: {
    default: { name: 'NibiScan', url: 'https://testnet.nibiscan.io' },
  },
  testnet: true,
});

/** Nibiru Mainnet (EVM). */
export const nibiruMainnet = defineChain({
  id: 6900,
  name: 'Nibiru',
  nativeCurrency: { name: 'Nibiru', symbol: 'NIBI', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://evm-rpc.nibiru.fi'] },
  },
  blockExplorers: {
    default: { name: 'NibiScan', url: 'https://nibiscan.io' },
  },
});

/** Anvil local para desarrollo y demo E2E. */
export const anvil = defineChain({
  id: 31337,
  name: 'Anvil (local)',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: ['http://127.0.0.1:8545'] },
  },
  testnet: true,
});

export const SUPPORTED_CHAINS = [anvil, nibiruTestnet, nibiruMainnet] as const;

export function chainById(id: number) {
  return SUPPORTED_CHAINS.find((c) => c.id === id);
}
