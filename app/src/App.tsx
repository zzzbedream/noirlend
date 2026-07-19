import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chainById } from './lib/chains.ts';
import { loadDeployment, loadRoster, type Deployment } from './lib/contracts.ts';
import type { IssuerRoster } from './lib/zk/inputs.ts';
import {
  readPosition,
  readRegistryState,
  type PositionState,
  type RegistryState,
} from './lib/protocol.ts';
import { ZkProver } from './lib/zk/prover.ts';
import { useWallet } from './hooks/useWallet.ts';
import { DepositFlow } from './components/DepositFlow.tsx';
import { PositionCard } from './components/PositionCard.tsx';
import { RegistryCard } from './components/RegistryCard.tsx';
import { fmtAmount, shortHex } from './lib/format.ts';

const REFRESH_INTERVAL_MS = 15_000;
/** Gas medido del HonkVerifier.verify() en los tests Foundry (KPI del PRD). */
const VERIFY_GAS_KPI = '2.63M';

export default function App() {
  const [deployment, setDeployment] = useState<Deployment>();
  const [roster, setRoster] = useState<IssuerRoster>();
  const [bootError, setBootError] = useState<string>();
  const [registry, setRegistry] = useState<RegistryState>();
  const [position, setPosition] = useState<PositionState>();

  const proverRef = useRef<ZkProver | undefined>(undefined);
  if (!proverRef.current) proverRef.current = new ZkProver();

  const targetChain = useMemo(
    () => (deployment ? chainById(deployment.chainId) : undefined),
    [deployment],
  );
  const wallet = useWallet(targetChain, deployment?.rpcUrl);

  // Boot: config de despliegue + roster del emisor + warmup del prover.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [d, r] = await Promise.all([loadDeployment(), loadRoster()]);
        if (cancelled) return;
        setDeployment(d);
        setRoster(r);
        proverRef.current?.warmup().catch(() => undefined);
      } catch (e) {
        if (!cancelled) setBootError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!deployment || !wallet.publicClient) return;
    try {
      const reg = await readRegistryState(wallet.publicClient, deployment);
      setRegistry(reg);
      if (wallet.address) {
        setPosition(await readPosition(wallet.publicClient, deployment, wallet.address));
      }
    } catch {
      // la red local puede no estar levantada aún — se reintenta en el próximo tick
    }
  }, [deployment, wallet.publicClient, wallet.address]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const explorerTxUrl = useMemo(() => {
    const base = targetChain?.blockExplorers?.default.url;
    return base ? (hash: string) => `${base}/tx/${hash}` : undefined;
  }, [targetChain]);

  return (
    <div className="shell">
      <header className="site-header">
        <span className="wordmark">
          Noir<span className="tld">Lend</span>
        </span>
        <div className="header-meta">
          {targetChain && (
            <span className={`tag ${wallet.wrongNetwork ? 'warn' : 'gold'}`}>
              {targetChain.name}
            </span>
          )}
          {wallet.wrongNetwork ? (
            <button className="btn btn-ghost" onClick={wallet.switchToTarget}>
              Cambiar de red
            </button>
          ) : wallet.address ? (
            <span className="tag ok mono">{shortHex(wallet.address, 4)}</span>
          ) : (
            <button className="btn btn-primary" onClick={wallet.connect}>
              Conectar wallet
            </button>
          )}
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <span className="eyebrow">Middleware de liquidez institucional · Nibiru</span>
        <h1 id="hero-title">
          Capital institucional. Cumplimiento probado. <em>Identidad reservada.</em>
        </h1>
        <p className="hero-sub">
          NoirLend verifica on-chain que tu institución está en la lista blanca de un
          emisor KYC — mediante una prueba de conocimiento cero generada en tu propio
          navegador — y enruta el capital a los mercados de préstamo de Nibiru sin
          exponer identidad, posiciones ni historial.
        </p>
        <div className="stat-row">
          <div className="stat">
            <div className="stat-label">Gas por verificación</div>
            <div className="stat-value">
              {VERIFY_GAS_KPI}
              <span className="unit">UltraHonk on-chain</span>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">TVL enrutado</div>
            <div className="stat-value">
              {position && deployment
                ? fmtAmount(position.totalPrincipal, deployment.usdcDecimals)
                : '—'}
              <span className="unit">USDC</span>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Privacidad</div>
            <div className="stat-value">
              100%
              <span className="unit">proving client-side</span>
            </div>
          </div>
        </div>
      </section>

      {bootError && (
        <div className="notice error" role="alert">
          {bootError}
        </div>
      )}

      {deployment && roster && (
        <main className="main-grid">
          <DepositFlow
            deployment={deployment}
            roster={roster}
            prover={proverRef.current}
            address={wallet.address}
            publicClient={wallet.publicClient}
            walletClient={wallet.walletClient}
            usdcBalance={position?.usdcBalance ?? 0n}
            allowance={position?.allowance ?? 0n}
            explorerTxUrl={explorerTxUrl}
            onSettled={refresh}
          />
          <div className="aside-stack">
            <PositionCard
              deployment={deployment}
              position={position}
              address={wallet.address}
              publicClient={wallet.publicClient}
              walletClient={wallet.walletClient}
              onSettled={refresh}
            />
            <RegistryCard deployment={deployment} registry={registry} />
          </div>
        </main>
      )}

      <footer className="site-footer">
        <span>NoirLend · circuito Noir + verificador UltraHonk + MultiVM Nibiru</span>
        <span>El secreto de tu credencial jamás abandona este navegador.</span>
      </footer>
    </div>
  );
}
