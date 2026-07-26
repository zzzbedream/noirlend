# NoirLend

**Middleware de liquidez institucional con privacidad de conocimiento cero sobre [Nibiru](https://nibiru.fi).**

Una institución (fondo, mesa OTC, tesorería de DAO) demuestra on-chain que está
en la lista blanca KYC de un emisor autorizado — mediante una prueba **UltraHonk**
generada con **Noir** en su propio navegador — y su capital se enruta a los
mercados de préstamo existentes de Nibiru. Cumplimiento verificable, identidad
reservada.

```
Cliente (React + noir_js/bb.js en Web Worker)
  │  prueba UltraHonk (~0.4 s, 6.8 KB) — el secreto jamás sale del navegador
  ▼
[Nibiru EVM]  Verifier.sol (autogenerado, precompiles BN254) ─ 2.63M gas/verify
  │           NoirLendGateway ── nullifier + action-binding anti-replay
  ▼
[Wasm VM]     noirlend-registry (raíz Merkle, épocas, nullifiers) ── x/devgas 50% fees
  ▼
[Nibiru EVM]  NoirLendRouter ── LayerBank (adapter) + x/oracle (0x801)
```

## Estado (2026-07)

**🟢 Vivo en Nibiru testnet-2 (chain id 6911)** — flujo institucional completo
demostrado on-chain: depósito con prueba ZK verificada ([tx, 2.53M gas](https://testnet.nibiscan.io/tx/0xd06b503d9ea85bd0c8479173beea35278d7d3238ff45324a512a844810507b84)),
replay revertido y retiro. Direcciones y evidencia: [docs/deployment-testnet.md](docs/deployment-testnet.md).

| Superficie | Verificación | Resultado |
|---|---|---|
| Circuito `kyc_membership.nr` | `nargo test` + roundtrip JS prove/verify | ✅ 4 + 7 tests |
| Árbol Poseidon2 compartido | vitest | ✅ 12 tests |
| Contratos EVM | Foundry unit+fuzz+invariantes · Slither | ✅ 58 tests · 0 hallazgos |
| Registry CosmWasm | cw-multi-test + clippy `-D warnings` | ✅ 15 tests |
| **E2E en testnet real** | prueba ZK → depósito → anti-replay → retiro | ✅ **2.53M gas on-chain** |
| dApp | tsc + build de producción | ✅ |

## Quickstart

Requisitos: Node ≥ 20, pnpm, Rust, [Foundry](https://getfoundry.sh). En Windows,
`nargo` corre vía WSL (`noirup --version 1.0.0-beta.22`).

```bash
pnpm install
pnpm --filter @noirlend/scripts run build:circuit   # compila el circuito (nargo)
pnpm --filter @noirlend/scripts run gen:verifier    # genera Verifier.sol
pnpm --filter @noirlend/scripts run gen:fixtures    # pruebas reales para Foundry

# Tests
pnpm --filter @noirlend/merkle test
pnpm --filter @noirlend/scripts test
(cd contracts-evm && forge test)
(cd contracts-wasm && cargo test)

# Demo completa en local
pnpm --filter @noirlend/scripts run deploy:local    # anvil + contratos + roster
pnpm --filter @noirlend/scripts run e2e:local       # E2E headless
pnpm --filter @noirlend/app dev                     # dApp → http://localhost:5173
```

## Estructura

| Ruta | Qué es |
|---|---|
| [circuits/kyc_membership](circuits/kyc_membership/) | Circuito Noir: membresía Merkle + nullifier por época + action binding |
| [tools/merkle](tools/merkle/) | Árbol Poseidon2 TS compartido (emisor/tests/dApp — misma hash que el circuito) |
| [scripts](scripts/) | Toolchain ZK: compilación, verificador, fixtures, deploy, E2E |
| [contracts-evm](contracts-evm/) | Gateway, Router, adaptador LayerBank, registros (EVM + puente MultiVM), Verifier autogenerado |
| [contracts-wasm](contracts-wasm/) | Registry CosmWasm (raíz/épocas/nullifiers) — captura fees vía `x/devgas` |
| [app](app/) | dApp institucional (React + Vite; proving en Web Worker) |
| [docs](docs/) | [PRD](docs/PRD.md) · [Arquitectura](docs/architecture.md) · [Tareas](docs/task_list.md) · [Runbook](docs/runbook.md) · [Threat model](docs/threat-model.md) · [One-pager del grant](docs/grant-one-pager.md) |

## Seguridad

Ver [SECURITY.md](SECURITY.md) y [docs/threat-model.md](docs/threat-model.md).
Propiedades clave: proving 100% client-side, nullifiers de un solo uso por
época, pruebas ligadas a `(sender, asset, amount, chainid, gateway)` — una
prueba intercept­ada es inservible para terceros — y retiros que **nunca** se
pausan.

## Licencia

Apache-2.0
