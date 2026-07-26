# Despliegue en Nibiru Testnet-2 — Evidencia on-chain

> **NoirLend está vivo en Nibiru testnet-2 (EVM chain id 6911).** El flujo
> institucional completo — prueba ZK generada en el navegador → verificación
> UltraHonk on-chain → consumo de nullifier → enrutamiento de capital → retiro
> — está demostrado con transacciones reales. Fecha: 2026-07-19.

## Contratos desplegados

| Contrato | Dirección | Bytecode |
|---|---|---|
| `NoirLendGateway` | [`0x416B8855BEEB01F460b66F898A43A0b3f7eF6dEe`](https://testnet.nibiscan.io/address/0x416B8855BEEB01F460b66F898A43A0b3f7eF6dEe) | 4,425 B |
| `NoirLendRouter` | [`0x2Cc0b28781682C059AF8085d53A8296A7260D851`](https://testnet.nibiscan.io/address/0x2Cc0b28781682C059AF8085d53A8296A7260D851) | 8,021 B |
| `EvmRegistry` | [`0x058bB98Ac58c236933bc201E0394f6961D21623A`](https://testnet.nibiscan.io/address/0x058bB98Ac58c236933bc201E0394f6961D21623A) | 2,266 B |
| `HonkVerifier` (UltraHonk, autogenerado) | [`0x20d770e1e88499e54785B4B9819f3D18add58799`](https://testnet.nibiscan.io/address/0x20d770e1e88499e54785B4B9819f3D18add58799) | 18,520 B |
| `MockERC20` (nUSD, 6 dec) | [`0xc7624150c28bF26cdF920A0715a7c0ba614faE16`](https://testnet.nibiscan.io/address/0xc7624150c28bF26cdF920A0715a7c0ba614faE16) | 1,960 B |

Red: `https://evm-rpc.testnet-2.nibiru.fi` · Deployer/admin: `0x4e5A7B9F7F66c208bDDeD352356B33a3A634AD6D`
Raíz de Merkle del emisor (demo): `0x250cbe4b5f7bf506d31c7011c33320fbc561db21a3587f88887b8573bd7a2187`

## Flujo E2E verificado on-chain

| Paso | Tx hash | Status | Gas |
|---|---|---|---|
| **Depósito con prueba ZK** | [`0xd06b503d…10507b84`](https://testnet.nibiscan.io/tx/0xd06b503d9ea85bd0c8479173beea35278d7d3238ff45324a512a844810507b84) | ✅ 1 (éxito) | **2,533,882** |
| **Replay del nullifier** | [`0x9c6f8461…8c045980`](https://testnet.nibiscan.io/tx/0x9c6f8461fe2b2cfbd1d9901a8d7d87f698af21c804891fe8768a1deb8c045980) | ✅ 0 (revertido) | 2,325,268 |
| **Retiro** | [`0x7a1972fe…6ccc01d`](https://testnet.nibiscan.io/tx/0x7a1972fe366431e18305bd1c4bf8dbe231475722fe7d964b12dc6856c6ccc01d) | ✅ 1 (éxito) | 71,508 |

Lo que prueba cada transacción:
- **Depósito**: la EVM de Nibiru verificó una prueba UltraHonk real (generada
  client-side en ~0.35 s, 6,848 bytes) usando los precompilados BN254, consumió
  el nullifier en el registro y enrutó 250,000 nUSD al money market — en 2.53M
  de gas, holgadamente dentro del bloque.
- **Replay**: reenviar la misma prueba revierte on-chain (status 0). El nullifier
  es de un solo uso por época: el doble gasto es imposible por construcción.
- **Retiro**: el capital regresó a la dirección que probó cumplimiento.

## Reproducir

```bash
# .env con DEPLOYER_PRIVATE_KEY fondeada (faucet)
pnpm --filter @noirlend/scripts run preflight:testnet   # todo GO
cd contracts-evm && ROSTER_ROOT=0x250c… forge script script/DeployTestnet.s.sol \
  --rpc-url https://evm-rpc.testnet-2.nibiru.fi --private-key $DEPLOYER_PRIVATE_KEY --broadcast --slow
# publicar config y correr el E2E contra testnet:
cp deployments/testnet.json ../app/public/deployment.json
E2E_RPC=https://evm-rpc.testnet-2.nibiru.fi pnpm --filter @noirlend/scripts run e2e:local
```

## Notas de compatibilidad con la EVM de Nibiru

1. **`evm_version = "paris"`** (fijado en `foundry.toml`): la EVM de Nibiru es
   pre-Shanghai; el bytecode Cancun por defecto (PUSH0/MCOPY) falla on-chain.
2. **`--slow`**: el mempool basado en Cosmos descarta ráfagas de nonces
   consecutivos; hay que enviar una tx por bloque.
3. **`eth_estimateGas` hace timeout** en el nodo público al simular la
   verificación ZK (~2.5M gas) → el cliente pasa gas explícito y sube el timeout
   del transporte (ver `scripts/src/e2e-local.ts`).
4. **El gas se cobra** (~1 μNIBI/gas) aunque `eth_gasPrice` devuelva 0.

## Pendiente (lado Wasm — Tramo 3)

El Registry CosmWasm (`contracts-wasm/registry`, ya construido y testeado) y su
registro en `x/devgas` se despliegan con `nibid` en el hito de Mainnet; el
`WasmRegistryBridge` (0x802) reemplaza al `EvmRegistry` vía `Gateway.setRegistry`
tras el spike de interop. Procedimiento en [runbook.md](runbook.md) §3–4.
