import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type Chain,
} from 'viem';
import { chainById } from '../lib/chains.ts';

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (payload: unknown) => void) => void;
  removeListener?: (event: string, handler: (payload: unknown) => void) => void;
}

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export function useWallet(targetChain: Chain | undefined, rpcUrl?: string) {
  const [address, setAddress] = useState<Address>();
  const [walletChainId, setWalletChainId] = useState<number>();
  const [error, setError] = useState<string>();

  const publicClient = useMemo(() => {
    if (!targetChain) return undefined;
    return createPublicClient({
      chain: targetChain,
      transport: http(rpcUrl ?? targetChain.rpcUrls.default.http[0]),
    });
  }, [targetChain, rpcUrl]);

  const walletClient = useMemo(() => {
    if (!targetChain || !window.ethereum || !address) return undefined;
    return createWalletClient({
      chain: targetChain,
      transport: custom(window.ethereum),
      account: address,
    });
  }, [targetChain, address]);

  const refreshChainId = useCallback(async () => {
    if (!window.ethereum) return;
    const hex = (await window.ethereum.request({ method: 'eth_chainId' })) as string;
    setWalletChainId(Number.parseInt(hex, 16));
  }, []);

  const connect = useCallback(async () => {
    setError(undefined);
    if (!window.ethereum) {
      setError('No se detectó una wallet EVM (MetaMask u otra).');
      return;
    }
    try {
      const accounts = (await window.ethereum.request({
        method: 'eth_requestAccounts',
      })) as string[];
      setAddress(accounts[0] as Address);
      await refreshChainId();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Conexión rechazada.');
    }
  }, [refreshChainId]);

  const switchToTarget = useCallback(async () => {
    if (!window.ethereum || !targetChain) return;
    const hexId = `0x${targetChain.id.toString(16)}`;
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: hexId }],
      });
    } catch {
      // 4902: la cadena no existe en la wallet — se agrega.
      await window.ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexId,
            chainName: targetChain.name,
            nativeCurrency: targetChain.nativeCurrency,
            rpcUrls: [rpcUrl ?? targetChain.rpcUrls.default.http[0]],
          },
        ],
      });
    }
    await refreshChainId();
  }, [targetChain, rpcUrl, refreshChainId]);

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth?.on) return;
    const onAccounts = (accounts: unknown) => {
      const list = accounts as string[];
      setAddress(list.length > 0 ? (list[0] as Address) : undefined);
    };
    const onChain = (hex: unknown) => setWalletChainId(Number.parseInt(hex as string, 16));
    eth.on('accountsChanged', onAccounts);
    eth.on('chainChanged', onChain);
    return () => {
      eth.removeListener?.('accountsChanged', onAccounts);
      eth.removeListener?.('chainChanged', onChain);
    };
  }, []);

  const wrongNetwork =
    address !== undefined &&
    targetChain !== undefined &&
    walletChainId !== undefined &&
    walletChainId !== targetChain.id;

  return {
    address,
    walletChainId,
    walletChainName: walletChainId ? chainById(walletChainId)?.name : undefined,
    wrongNetwork,
    error,
    connect,
    switchToTarget,
    publicClient,
    walletClient,
  };
}
