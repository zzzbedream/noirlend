import type { RegistryState } from '../lib/protocol.ts';
import type { Deployment } from '../lib/contracts.ts';
import { shortHex } from '../lib/format.ts';

interface Props {
  deployment: Deployment;
  registry?: RegistryState;
}

export function RegistryCard({ deployment, registry }: Props) {
  return (
    <section className="card" aria-labelledby="registro-title">
      <div className="card-title">
        <h2 id="registro-title">Registro de cumplimiento</h2>
        <span className="hint">emisor KYC</span>
      </div>

      <div className="kv">
        <div className="kv-row">
          <span className="kv-key">Raíz de Merkle vigente</span>
          <span className="kv-val">{registry ? shortHex(registry.root, 8) : '—'}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Época</span>
          <span className="kv-val">{registry ? registry.epoch.toString() : '—'}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Verificador</span>
          <span className="kv-val">{shortHex(deployment.verifier, 6)}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Gateway</span>
          <span className="kv-val">{shortHex(deployment.gateway, 6)}</span>
        </div>
      </div>

      <p className="notice">
        La lista blanca del emisor vive on-chain solo como raíz de Merkle. Cada
        operación consume un <span className="mono">nullifier</span> de un solo
        uso por época: imposible correlacionar depósitos con instituciones.
      </p>
    </section>
  );
}
