# Security Analysis — NoirLend

> Honest security posture of the NoirLend MVP, for reviewers and the Nibiru
> grants committee. It states what is **verified**, what the **residual risks**
> are, and the **path to production hardening**. Complements
> [SECURITY.md](../SECURITY.md) and [threat-model.md](threat-model.md).
> Last reviewed: 2026-07-19 · commit on `main`.

## TL;DR

The core value flow — prove KYC membership in zero-knowledge, verify it
on-chain, consume a single-use nullifier, route capital — is implemented with
defense-in-depth and is **verified end-to-end on Nibiru testnet-2** with real
transactions. Automated analysis is clean. The residual risks are the ones any
honest pre-audit protocol has: **admin centralization** (mitigated by a
multisig+timelock before Mainnet), **no external audit yet** (scoped to
milestone 3), and a few **testnet-only shortcuts** that are documented and
gated for Mainnet. We name them below rather than hide them.

## Verification snapshot (reproducible)

| Surface | Tool | Result |
|---|---|---|
| EVM contracts | Foundry (unit + fuzz + 3 invariant suites, 2,048 calls each) | **58 passed** |
| EVM static analysis | Slither (excl. auto-generated verifier) | **0 findings** (medium+) |
| CosmWasm registry | cw-multi-test + `cargo clippy -D warnings` | **15 passed, clean** |
| ZK circuit | `nargo test` + JS prove/verify roundtrip | **4 + 7 passed** |
| End-to-end | Live on Nibiru testnet-2 (chain 6911) | deposit ✓ (2,533,882 gas), replay **reverted** on-chain, withdraw ✓ |

Reproduce: `forge test` · `FOUNDRY_PROFILE=slither slither .` · `cargo test`
(in `contracts-wasm`) · `nargo test` (in `circuits/kyc_membership`) ·
`pnpm --filter @noirlend/scripts run e2e:local`.

## Verified security controls

**1. Checks-Effects-Interactions + reentrancy protection.**
`NoirLendGateway.depositWithProof` verifies the proof, then **consumes the
nullifier (effect) before any funds move**, then transfers. `nonReentrant` on
gateway and router; the nullifier-first ordering means a reentrant call finds
the nullifier already spent. (Verified: `test_replayDeLaMismaPruebaRevierte`,
Slither reentrancy detectors clean.)

**2. Anti-replay / anti-front-running by construction.**
Each proof is bound to a public input
`action_binding = keccak256(msg.sender, asset, amount, block.chainid,
gateway) >> 8`, recomputed on-chain. A proof lifted from the mempool is
worthless to any other sender, amount, chain, or deployment.
(Verified: `test_pruebaDeOtroSenderRevierte`,
`test_pruebaLigadaAOtroMontoRevierte`, and the circuit binds it as a constraint.)

**3. Single-use nullifiers (no double-spend).**
`nullifier = Poseidon2(secret_id, epoch)`, consumed once per epoch in the
registry. (Verified: invariant `invariant_nullifierDeUnSoloUso` over 2,048
calls; CosmWasm `doble_consumo_rechazado`; **and on-chain**: the testnet replay
transaction reverted with status 0.)

**4. Funds can only return to the prover.**
`Gateway.withdraw` calls `ROUTER.withdraw(msg.sender, …, msg.sender)` — the
recipient is hard-wired to the caller who proved compliance. No third party can
drain another institution's position. (Verified:
`test_unTerceroNoPuedeRetirarPosicionAjena`.)

**5. Capital is never captive.**
Withdrawals deliberately omit `whenNotPaused`. A compliance/verifier incident
can pause deposits, but institutions can always exit. (Verified:
`test_retiroFuncionaAunEnPausa`.)

**6. Oracle safety.**
Price reads check `answer > 0` and `updatedAt` freshness against a per-asset
staleness window before a deposit. (Verified: `test_precioObsoletoRevierte`,
`test_precioInvalidoRevierte`.)

**7. The registry never custodies funds.**
State only: merkle root, epoch, nullifiers. Minimal attack surface; a registry
compromise cannot move capital.

**8. Root rotation with a grace window.**
`updateMerkleRoot` keeps the previous root valid for a bounded window so proofs
in flight during an issuer rotation don't fail. (Verified:
`test_raizAnteriorValeDentroDeLaVentanaDeGracia`, `test_raizExpiradaRevierte`.)

**9. Auto-generated verifier, guarded against drift.**
`src/Verifier.sol` is produced by Barretenberg and never hand-edited; CI
regenerates it and fails on any diff, so the on-chain verifier always matches
the audited circuit.

## Residual risks (named, with mitigation and milestone)

| # | Risk | Severity | Status / Mitigation |
|---|---|---|---|
| R1 | **Admin centralization.** `DEFAULT_ADMIN_ROLE` can swap registry/adapter/oracle; on testnet it's the deployer EOA. | **High** (governance) | **Move to a multisig + timelock before Mainnet** (milestone 3). Roles — not a single key — control the protocol, so rotation is clean. |
| R2 | **No external audit yet.** | High | Internal review + this analysis now; **external audit scoped into milestone 3** before real TVL. |
| R3 | **EVM→Wasm interop atomicity** (0x802 bridge) unproven on-chain. | Medium | Deployed today on `EvmRegistry` (documented contingency). Bridge activated only after the testnet interop spike ([runbook §4.2](runbook.md)); swap is a config change, not a rewrite. |
| R4 | **Trusted single KYC issuer** — can censor onboarding (cannot steal funds). | Medium | MVP uses one issuer; multi-issuer (zkMe/Keyring) is post-MVP. Issuer is authorization-only, never custodial. |
| R5 | **Timing/amount correlation** — ZK hides identity, but on-chain timing and amounts allow statistical correlation. | Medium (privacy) | Documented limit; normalized-denomination pools on the roadmap. |
| R6 | **Testnet shortcuts.** Assets may be configured with no oracle pair (staleness check skipped), and the money-market destination is a `MockLendingPool` until LayerBank pools are validated. | Low (testnet-only) | Both are explicit and gated: Mainnet requires a real oracle pair; adapter is swapped to LayerBank via `Router.setAdapter` after the liquidity spike (PRD assumption A1). |
| R7 | **ZK toolchain / SRS trust.** UltraHonk relies on a universal structured reference string and pinned `noir`/`bb.js` versions. | Low | Versions pinned; verifier regenerated deterministically in CI; SRS is the standard Aztec universal setup (not a NoirLend-specific ceremony). |

No **critical** (fund-loss) findings are open.

## Declared trust assumptions

1. **Nibiru precompiles** (BN254 at native addresses, Wasm at `0x802`) are part
   of the chain's trusted computing base.
2. **LayerBank** is the counterparty risk of the destination market (audited by
   third parties; NoirLend does not re-audit it).
3. **Admin multisig** (once in place) is trusted for parameter changes.
4. **KYC issuer** is honest for whitelist composition (can censor, not steal).

## Path to production hardening (pre-Mainnet)

1. Transfer `DEFAULT_ADMIN_ROLE` / `PAUSER_ROLE` to a Gnosis-style multisig with
   a timelock (closes R1).
2. External security audit of the EVM contracts + circuit (closes R2).
3. Run and document the EVM→Wasm interop spike; activate the MultiVM bridge or
   stay on the EVM registry with the router fee (resolves R3).
4. Replace the mock market with validated LayerBank pools; require real oracle
   pairs with conservative staleness windows (resolves R6).
5. Add monitoring/alerting on pause events, root rotations, and nullifier
   rejection rates (the security KPI from the PRD).
