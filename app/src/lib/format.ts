import { formatUnits } from 'viem';

/** Formatea unidades con separador de miles y decimales acotados. */
export function fmtAmount(value: bigint, decimals: number, maxFraction = 2): string {
  const raw = Number(formatUnits(value, decimals));
  return raw.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFraction,
  });
}

export function shortHex(hex: string, chars = 6): string {
  if (hex.length <= 2 + chars * 2) return hex;
  return `${hex.slice(0, 2 + chars)}…${hex.slice(-chars)}`;
}

export function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}
