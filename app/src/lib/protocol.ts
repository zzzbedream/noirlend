// Operaciones del protocolo sobre viem — puras respecto a la UI.
import {
  erc20Abi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { gatewayAbi, registryAbi, routerAbi, type Deployment } from './contracts.ts';

export interface RegistryState {
  root: Hex;
  epoch: bigint;
}

export interface PositionState {
  shares: bigint;
  principal: bigint;
  value: bigint;
  totalPrincipal: bigint;
  usdcBalance: bigint;
  allowance: bigint;
}

export async function readRegistryState(
  client: PublicClient,
  d: Deployment,
): Promise<RegistryState> {
  const [root, epoch] = await Promise.all([
    client.readContract({ address: d.registry, abi: registryAbi, functionName: 'currentRoot' }),
    client.readContract({ address: d.registry, abi: registryAbi, functionName: 'currentEpoch' }),
  ]);
  return { root, epoch: BigInt(epoch) };
}

export async function isNullifierUsed(
  client: PublicClient,
  d: Deployment,
  nullifier: Hex,
): Promise<boolean> {
  return client.readContract({
    address: d.registry,
    abi: registryAbi,
    functionName: 'isNullifierUsed',
    args: [nullifier],
  });
}

export async function readPosition(
  client: PublicClient,
  d: Deployment,
  user: Address,
): Promise<PositionState> {
  const [shares, principal, value, totalPrincipal, usdcBalance, allowance] =
    await Promise.all([
      client.readContract({
        address: d.router, abi: routerAbi, functionName: 'positionShares', args: [user, d.usdc],
      }),
      client.readContract({
        address: d.router, abi: routerAbi, functionName: 'principalOf', args: [user, d.usdc],
      }),
      client.readContract({
        address: d.router, abi: routerAbi, functionName: 'positionValue', args: [user, d.usdc],
      }),
      client.readContract({
        address: d.router, abi: routerAbi, functionName: 'totalPrincipal', args: [d.usdc],
      }),
      client.readContract({
        address: d.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [user],
      }),
      client.readContract({
        address: d.usdc, abi: erc20Abi, functionName: 'allowance', args: [user, d.gateway],
      }),
    ]);
  return { shares, principal, value, totalPrincipal, usdcBalance, allowance };
}

export async function readActionBinding(
  client: PublicClient,
  d: Deployment,
  depositor: Address,
  amount: bigint,
): Promise<bigint> {
  return client.readContract({
    address: d.gateway,
    abi: gatewayAbi,
    functionName: 'actionBindingFor',
    args: [depositor, d.usdc, amount],
  });
}

export async function approveGateway(
  publicClient: PublicClient,
  walletClient: WalletClient,
  d: Deployment,
  amount: bigint,
): Promise<Hex> {
  const hash = await walletClient.writeContract({
    address: d.usdc,
    abi: erc20Abi,
    functionName: 'approve',
    args: [d.gateway, amount],
    chain: walletClient.chain,
    account: walletClient.account!,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export interface DepositParams {
  proofHex: Hex;
  root: Hex;
  nullifier: Hex;
  epoch: bigint;
  amount: bigint;
}

export async function depositWithProof(
  publicClient: PublicClient,
  walletClient: WalletClient,
  d: Deployment,
  params: DepositParams,
): Promise<Hex> {
  const hash = await walletClient.writeContract({
    address: d.gateway,
    abi: gatewayAbi,
    functionName: 'depositWithProof',
    args: [
      params.proofHex,
      params.root,
      params.nullifier,
      params.epoch,
      d.usdc,
      params.amount,
    ],
    chain: walletClient.chain,
    account: walletClient.account!,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error('La transacción de depósito revirtió.');
  }
  return hash;
}

export async function withdrawShares(
  publicClient: PublicClient,
  walletClient: WalletClient,
  d: Deployment,
  shares: bigint,
): Promise<Hex> {
  const hash = await walletClient.writeContract({
    address: d.gateway,
    abi: gatewayAbi,
    functionName: 'withdraw',
    args: [d.usdc, shares],
    chain: walletClient.chain,
    account: walletClient.account!,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error('La transacción de retiro revirtió.');
  }
  return hash;
}
