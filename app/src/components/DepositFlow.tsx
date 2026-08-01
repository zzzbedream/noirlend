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

type Stage = 'credential' | 'amount' | 'proof' | 'done';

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
  const [stage, setStage] = useState<Stage>('credential');
  const [secret, setSecret] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [proving, setProving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proof, setProof] = useState<ProofResult | null>(null);
  const [witnessMeta, setWitnessMeta] = useState<{ nullifier: Hex; root: Hex } | null>(null);
  const [pendingAmount, setPendingAmount] = useState<bigint>(0n);
  const [txHash, setTxHash] = useState<Hex | null>(null);

  const connected = Boolean(props.address && props.publicClient && props.walletClient);

  const stepState = (self: Stage): string => {
    const order: Stage[] = ['credential', 'amount', 'proof', 'done'];
    const current = order.indexOf(stage);
    const mine = order.indexOf(self);
    if (mine < current) return 'step-chip done';
    if (mine === current) return 'step-chip active';
    return 'step-chip';
  };

  async function validateCredential() {
    setError(null);
    if (!/^0x[0-9a-fA-F]{1,64}$/.test(secret.trim())) {
      setError('The credential must be a hex value (0x…). Never share it.');
      return;
    }
    setBusy('Checking membership against the issuer roster…');
    try {
      const index = await findMembership(secret.trim(), props.roster);
      if (index < 0) {
        setError('This credential is not in the KYC issuer whitelist.');
        return;
      }
      setStage('amount');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function proveAndPrepare() {
    setError(null);
    if (!connected) {
      setError('Connect your institutional wallet to continue.');
      return;
    }
    let amount: bigint;
    try {
      amount = parseUnits(amountStr.replace(',', '.'), props.deployment.usdcDecimals);
    } catch {
      setError('Invalid amount.');
      return;
    }
    if (amount <= 0n) {
      setError('The amount must be greater than zero.');
      return;
    }
    if (amount > props.usdcBalance) {
      setError('Insufficient USDC balance for that amount.');
      return;
    }

    try {
      // 1. On-chain binding: ties the proof to (sender, asset, amount, chain, gateway).
      setBusy('Computing the operation binding…');
      const binding = await readActionBinding(
        props.publicClient!,
        props.deployment,
        props.address!,
        amount,
      );

      // 2. Witness + double-use check before spending proving time.
      setBusy('Building the membership witness…');
      const witness = await buildWitness(secret.trim(), props.roster, binding);
      if (await isNullifierUsed(props.publicClient!, props.deployment, witness.nullifier)) {
        setError(
          'This credential already operated in the current epoch. Wait for the issuer to advance the epoch.',
        );
        return;
      }

      // 3. Gateway allowance.
      if (props.allowance < amount) {
        setBusy('Approving USDC for the gateway…');
        await approveGateway(props.publicClient!, props.walletClient!, props.deployment, amount);
      }

      // 4. UltraHonk proof in the Web Worker — the secret never leaves the browser.
      setBusy('Generating the zero-knowledge proof…');
      setProving(true);
      const result = await props.prover.prove(witness.inputs);
      setProving(false);

      setProof(result);
      setWitnessMeta({ nullifier: witness.nullifier, root: witness.root });
      setPendingAmount(amount);
      setStage('proof');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProving(false);
      setBusy(null);
    }
  }

  async function sendDeposit() {
    if (!proof || !witnessMeta) return;
    setError(null);
    setBusy('Submitting the deposit with the attached proof…');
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
      setStage('done');
      props.onSettled();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(
        message.includes('NullifierAlreadyUsed')
          ? 'The nullifier was already consumed — this credential already operated this epoch.'
          : message,
      );
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setStage('credential');
    setSecret('');
    setAmountStr('');
    setProof(null);
    setWitnessMeta(null);
    setPendingAmount(0n);
    setTxHash(null);
    setError(null);
  }

  return (
    <section className="card" aria-labelledby="flow-title">
      <div className="card-title">
        <h2 id="flow-title">Private deposit</h2>
        <span className="hint">prove → verify → capital</span>
      </div>

      <div className="steps" role="list">
        <span role="listitem" className={stepState('credential')}>1 · Credential</span>
        <span role="listitem" className={stepState('amount')}>2 · Amount</span>
        <span role="listitem" className={stepState('proof')}>3 · ZK proof</span>
        <span role="listitem" className={stepState('done')}>4 · Routed</span>
      </div>

      {stage === 'credential' && (
        <>
          <div className="field">
            <label htmlFor="secret">Issuer credential (secret_id)</label>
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
              <span>Used only inside your browser for proving — it is never transmitted.</span>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={validateCredential}
            disabled={busy !== null || secret.length === 0}
          >
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Verify membership'}
          </button>
        </>
      )}

      {stage === 'amount' && (
        <>
          <div className="notice ok">Credential verified against the issuer root.</div>
          <div className="field">
            <label htmlFor="amount">Amount to deposit (USDC)</label>
            <input
              id="amount"
              inputMode="decimal"
              placeholder="1000.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
            />
            <div className="aux">
              <span>
                Available: {fmtAmount(props.usdcBalance, props.deployment.usdcDecimals)} USDC
              </span>
              <button
                type="button"
                onClick={() =>
                  setAmountStr(
                    (Number(props.usdcBalance) / 10 ** props.deployment.usdcDecimals).toString(),
                  )
                }
              >
                MAX
              </button>
            </div>
          </div>
          <button
            className="btn btn-primary"
            onClick={proveAndPrepare}
            disabled={busy !== null || !connected}
          >
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Generate ZK proof'}
          </button>
          {proving && (
            <div className="progress-track" aria-hidden>
              <div className="progress-fill" />
            </div>
          )}
        </>
      )}

      {stage === 'proof' && proof && witnessMeta && (
        <>
          <div className="notice gold">
            UltraHonk proof generated in {fmtMs(proof.elapsedMs)} ({proof.threads}{' '}
            {proof.threads === 1 ? 'thread' : 'threads'}) · {(proof.proofHex.length - 2) / 2} bytes.
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Bound amount</span>
              <span className="kv-val">
                {fmtAmount(pendingAmount, props.deployment.usdcDecimals)} USDC
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Nullifier</span>
              <span className="kv-val">{shortHex(witnessMeta.nullifier, 8)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Issuer root</span>
              <span className="kv-val">{shortHex(witnessMeta.root, 8)}</span>
            </div>
          </div>
          <button className="btn btn-primary" onClick={sendDeposit} disabled={busy !== null}>
            {busy ? <span className="spinner" aria-hidden /> : null}
            {busy ?? 'Deposit with proof'}
          </button>
        </>
      )}

      {stage === 'done' && txHash && (
        <>
          <div className="notice ok">
            Capital verified and routed to the money market. Your identity never touched the chain.
          </div>
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Transaction</span>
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
            New operation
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
