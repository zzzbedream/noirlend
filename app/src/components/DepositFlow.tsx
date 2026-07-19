import { useState } from 'react';
import { parseUnits, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import type { Deployment } from '../lib/contracts.ts';
import type { IssuerRoster } from '../lib/zk/inputs.ts';
import { buildWitness, findMembership } from '../lib/zk/inputs.ts';
import type { ProofResult, ZkProver } from '../lib/zk/prover.ts';
import {
  approveGateway,
  depositWithProof,
  isNullifierUsed,
  readActionBinding,
} from '../lib/protocol.ts';
import { fmtAmount, fmtMs, shortHex } from '../lib/format.ts';

type Stage = 'credencial' | 'monto' | 'prueba' | 'exito';

interface Props {
  deployment: Deployment;
  roster: IssuerRoster;
  prover: ZkProver;
  address?: Address;
  publicClient?: PublicClient;
  walletClient?: WalletClient;
  usdcBalance: bigint;
  allowance: bigint;
  explorerTxUrl?: (hash: string) => string;
  onSettled: () => void;
}

export function DepositFlow(props: Props) {
  const [stage, setStage] = useState<Stage>('credencial');
  const [secret, setSecret] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proof, setProof] = useState<ProofResult | null>(null);
  const [witnessMeta, setWitnessMeta] = useState<{ nullifier: Hex; root: Hex } | null>(null);
  const [pendingAmount, setPendingAmount] = useState<bigint>(0n);
  const [txHash, setTxHash] = useState<Hex | null>(null);

  const connected = Boolean(props.address && props.publicClient && props.walletClient);

  const stepState = (self: Stage): string => {
    const order: Stage[] = ['credencial', 'monto', 'prueba', 'exito'];
    const current = order.indexOf(stage);
    const mine = order.indexOf(self);
    if (mine < current) return 'step-chip done';
    if (mine === current) return 'step-chip active';
    return 'step-chip';
  };

  async function validateCredential() {
    setError(null);
    if (!/^0x[0-9a-fA-F]{1,64}$/.test(secret.trim())) {
      setError('La credencial debe ser un valor hex (0x…). Nunca la compartas.');
      return;
    }
    setBusy('Verificando membresía contra el roster del emisor…');
    try {
      const index = await findMembership(secret.trim(), props.roster);
      if (index < 0) {
        setError('Esta credencial no está en la lista blanca del emisor KYC.');
        return;
      }
      setStage('monto');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function proveAndPrepare() {
    setError(null);
    if (!connected) {
      setError('Conecta la wallet institucional para continuar.');
      return;
    }
    let amount: bigint;
    try {
      amount = parseUnits(amountStr.replace(',', '.'), props.deployment.usdcDecimals);
    } catch {
      setError('Monto inválido.');
      return;
    }
    if (amount <= 0n) {
      setError('El monto debe ser mayor que cero.');
      return;
    }
    if (amount > props.usdcBalance) {
      setError('Saldo USDC insuficiente para ese monto.');
      return;
    }

    try {
      // 1. Binding on-chain: liga la prueba a (sender, asset, amount, chain, gateway).
      setBusy('Calculando el binding de la operación…');
      const binding = await readActionBinding(
        props.publicClient!,
        props.deployment,
        props.address!,
        amount,
      );

      // 2. Witness + chequeo de doble uso antes de gastar tiempo de proving.
      setBusy('Construyendo el witness de membresía…');
      const witness = await buildWitness(secret.trim(), props.roster, binding);
      if (await isNullifierUsed(props.publicClient!, props.deployment, witness.nullifier)) {
        setError(
          'Esta credencial ya operó en la época vigente. Espera el avance de época del emisor.',
        );
        return;
      }

      // 3. Allowance del gateway.
      if (props.allowance < amount) {
        setBusy('Aprobando USDC para el gateway…');
        await approveGateway(props.publicClient!, props.walletClient!, props.deployment, amount);
      }

      // 4. Prueba UltraHonk en el Web Worker — el secreto nunca sale del navegador.
      setBusy('Generando la prueba de conocimiento cero…');
      const result = await props.prover.prove(witness.inputs);

      setProof(result);
      setWitnessMeta({ nullifier: witness.nullifier, root: witness.root });
      setPendingAmount(amount);
      setStage('prueba');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function sendDeposit() {
    if (!proof || !witnessMeta) return;
    setError(null);
    setBusy('Enviando el depósito con la prueba adjunta…');
    try {
      const hash = await depositWithProof(
        props.publicClient!,
        props.walletClient!,
        props.deployment,
        {
          proofHex: proof.proofHex,
          root: witnessMeta.root,
          nullifier: witnessMeta.nullifier,
          epoch: BigInt(props.roster.epoch),
          amount: pendingAmount,
        },
      );
      setTxHash(hash);
      setStage('exito');
      props.onSettled();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(
        message.includes('NullifierAlreadyUsed')
          ? 'El nullifier ya fue consumido — la credencial ya operó esta época.'
          : message,
      );
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setStage('credencial');
    setSecret('');
    setAmountStr('');
    setProof(null);
    setWitnessMeta(null);
    setPendingAmount(0n);
    setTxHash(null);
    setError(null);
  }

  return (
    <section className="card" aria-labelledby="flujo-title">
      <div className="card-title">
        <h2 id="flujo-title">Depósito con privacidad</h2>
        <span className="hint">prueba → verificación → capital</span>
      </div>

      <div className="steps" role="list">
        <span role="listitem" className={stepState('credencial')}>1 · Credencial</span>
        <span role="listitem" className={stepState('monto')}>2 · Monto</span>
        <span role="listitem" className={stepState('prueba')}>3 · Prueba ZK</span>
        <span role="listitem" className={stepState('exito')}>4 · Enrutado</span>
      </div>

      {stage === 'credencial' && (
        <>
          <div className="field">
            <label htmlFor="secret">Credencial del emisor (secret_id)</label>
            <input
              id="secret"
              type="password"
              placeholder="0x…"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <div className="aux">
              <span>Se usa solo dentro de tu navegador para el proving — jamás se transmite.</span>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={validateCredential}
            disabled={busy !== null || secret.length === 0}
          >
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Verificar membresía'}
          </button>
        </>
      )}

      {stage === 'monto' && (
        <>
          <div className="notice ok">Credencial verificada contra la raíz del emisor.</div>
          <div className="field">
            <label htmlFor="amount">Monto a depositar (USDC)</label>
            <input
              id="amount"
              inputMode="decimal"
              placeholder="1000.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
            />
            <div className="aux">
              <span>
                Disponible: {fmtAmount(props.usdcBalance, props.deployment.usdcDecimals)} USDC
              </span>
              <button
                type="button"
                onClick={() =>
                  setAmountStr(
                    (Number(props.usdcBalance) / 10 ** props.deployment.usdcDecimals).toString(),
                  )
                }
              >
                MÁX
              </button>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={proveAndPrepare}
            disabled={busy !== null || !connected}
          >
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Generar prueba ZK'}
          </button>
          {busy?.includes('prueba') && (
            <div className="progress-track" aria-hidden>
              <div className="progress-fill" />
            </div>
          )}
        </>
      )}

      {stage === 'prueba' && proof && witnessMeta && (
        <>
          <div className="notice gold">
            Prueba UltraHonk generada en {fmtMs(proof.elapsedMs)} ({proof.threads}{' '}
            {proof.threads === 1 ? 'hilo' : 'hilos'}) · {(proof.proofHex.length - 2) / 2} bytes.
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Monto ligado</span>
              <span className="kv-val">
                {fmtAmount(pendingAmount, props.deployment.usdcDecimals)} USDC
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Nullifier</span>
              <span className="kv-val">{shortHex(witnessMeta.nullifier, 8)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Raíz del emisor</span>
              <span className="kv-val">{shortHex(witnessMeta.root, 8)}</span>
            </div>
          </div>
          <button className="btn btn-primary" onClick={sendDeposit} disabled={busy !== null}>
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Depositar con prueba'}
          </button>
        </>
      )}

      {stage === 'exito' && txHash && (
        <>
          <div className="notice ok">
            Capital verificado y enrutado al money market. Tu identidad nunca tocó la cadena.
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Transacción</span>
              <span className="kv-val">
                {props.explorerTxUrl ? (
                  <a href={props.explorerTxUrl(txHash)} target="_blank" rel="noreferrer">
                    {shortHex(txHash, 8)}
                  </a>
                ) : (
                  shortHex(txHash, 8)
                )}
              </span>
            </div>
          </div>
          <button className="btn btn-ghost" onClick={reset}>
            Nueva operación
          </button>
        </>
      )}

      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
