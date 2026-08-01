import type { RegistryState } from '../lib/protocol.ts';
import type { Deployment } from '../lib/contracts.ts';
import { shortHex } from '../lib/format.ts';

interface Props {
  deployment: Deployment;
  registry?: RegistryState;
}

export function RegistryCard({ deployment, registry }: Props) {
  return (
    <section className="card" aria-labelledby="registry-title">
      <div className="card-title">
        <h2 id="registry-title">Compliance registry</h2>
        <span className="hint">KYC issuer</span>
      </div>

      <div className="kv">
        <div className="kv-row">
          <span className="kv-key">Current Merkle root</span>
          <span className="kv-val">{registry ? shortHex(registry.root, 8) : '—'}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Epoch</span>
          <span className="kv-val">{registry ? registry.epoch.toString() : '—'}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Verifier</span>
          <span className="kv-val">{shortHex(deployment.verifier, 6)}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Gateway</span>
          <span className="kv-val">{shortHex(deployment.gateway, 6)}</span>
        </div>
      </div>

      <p className="notice">
        The issuer's whitelist lives on-chain only as a Merkle root. Every
        operation consumes a single-use <span className="mono">nullifier</span>
        {' '}per epoch: correlating deposits with institutions is impossible.
      </p>
    </section>
  );
}
