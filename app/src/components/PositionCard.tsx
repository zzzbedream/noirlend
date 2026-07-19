import { useState } from 'react';
import type { Address, PublicClient, WalletClient } from 'viem';
import type { Deployment } from '../lib/contracts.ts';
import type { PositionState } from '../lib/protocol.ts';
import { withdrawShares } from '../lib/protocol.ts';
import { fmtAmount } from '../lib/format.ts';

interface Props {
  deployment: Deployment;
  position?: PositionState;
  address?: Address;
  publicClient?: PublicClient;
  walletClient?: WalletClient;
  onSettled: () => void;
}

export function PositionCard(props: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const decimals = props.deployment.usdcDecimals;
  const position = props.position;
  const hasPosition = position !== undefined && position.shares > 0n;

  async function withdrawAll() {
    if (!position || !props.publicClient || !props.walletClient) return;
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      await withdrawShares(
        props.publicClient,
        props.walletClient,
        props.deployment,
        position.shares,
      );
      setDone('Retiro completado hacia tu dirección verificada.');
      props.onSettled();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="posicion-title">
      <div className="card-title">
        <h2 id="posicion-title">Posición institucional</h2>
        <span className="hint">supply · LayerBank</span>
      </div>

      {!props.address && (
        <p className="notice">Conecta la wallet para ver tu posición.</p>
      )}

      {props.address && position && (
        <div className="kv">
          <div className="kv-row">
            <span className="kv-key">Valor actual</span>
            <span className="kv-val big">
              {fmtAmount(position.value, decimals)}{' '}
              <span style={{ fontSize: 'var(--text-sm)', color: 'var(--ivory-dim)' }}>USDC</span>
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Principal depositado</span>
            <span className="kv-val">{fmtAmount(position.principal, decimals)} USDC</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Rendimiento</span>
            <span className="kv-val" style={{ color: 'var(--jade)' }}>
              +{fmtAmount(
                position.value > position.principal ? position.value - position.principal : 0n,
                decimals,
              )}{' '}
              USDC
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Health factor</span>
            <span className="kv-val">∞ · sin deuda</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">TVL del gateway</span>
            <span className="kv-val">{fmtAmount(position.totalPrincipal, decimals)} USDC</span>
          </div>
        </div>
      )}

      {hasPosition && (
        <button className="btn btn-ghost" onClick={withdrawAll} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden /> : null}
          {busy ? 'Retirando…' : 'Retirar todo'}
        </button>
      )}

      {done && <div className="notice ok">{done}</div>}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
