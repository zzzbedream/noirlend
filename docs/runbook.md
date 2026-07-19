# Runbook Operacional — NoirLend

> Procedimientos de despliegue, operación del emisor y respuesta a incidentes.
> Convenciones: comandos EVM con `forge`/`cast`; lado Wasm con `nibid` (CLI de
> Nibiru, disponible en WSL/Linux). Nunca commitear claves — todo por env vars.

---

## 1. Entorno local (desarrollo y demo)

```bash
pnpm install
pnpm --filter @noirlend/scripts run build:circuit   # nargo (WSL en Windows)
pnpm --filter @noirlend/scripts run gen:verifier    # → contracts-evm/src/Verifier.sol
pnpm --filter @noirlend/scripts run gen:fixtures    # → fixtures para Foundry
pnpm --filter @noirlend/scripts run deploy:local    # anvil + contratos + roster demo
pnpm --filter @noirlend/scripts run e2e:local       # E2E headless completo
pnpm --filter @noirlend/app dev                     # dApp en http://localhost:5173
```

Resultados medidos (2026-07-19, laptop corporativa estándar):

| Métrica | Valor |
|---|---|
| Prueba UltraHonk (target EVM, ZK) | 6,848 bytes |
| Proving en Node (1 hilo) | ~0.4 s |
| Gas `HonkVerifier.verify()` | **2,627,976** |
| Gas depósito E2E (verify + nullifier + routing) | **3,583,446** |
| Tamaño runtime del verificador | 18,178 bytes (< EIP-170) |

## 2. Despliegue en Nibiru Testnet-2 (EVM, chain id 6911)

**Prerrequisito (paso humano)**: clave con **≥ 25 NIBI** del faucet
[app.nibiru.fi/faucet](https://app.nibiru.fi/faucet) (pedir varias veces si
dispensa de a 10), exportada como `DEPLOYER_PRIVATE_KEY` (`.env`).

**Lecciones de la cadena (aprendidas en el primer despliegue, 2026-07-19):**
1. **`evm_version = "paris"` es obligatorio** (ya fijado en foundry.toml): la
   EVM de Nibiru es pre-Shanghai — el bytecode Cancun por defecto de solc
   (PUSH0/MCOPY) muere on-chain con opcode inválido quemando todo el gas.
2. **`--slow` es obligatorio**: el mempool Cosmos descarta ráfagas de txs con
   nonces consecutivos; hay que enviar de a una esperando cada recibo.
3. **El gas NO es gratis** aunque `eth_gasPrice` devuelva 0: el nodo cobra
   ~1 μNIBI/gas como precio mínimo interno. Deploy completo ≈ 16M gas ≈ 16 NIBI.

```bash
cd contracts-evm
# La raíz del roster real la publica el emisor; para el piloto usar la demo:
# (el preflight la imprime: pnpm --filter @noirlend/scripts run preflight:testnet)
ROSTER_ROOT=0x<raiz> forge script script/DeployTestnet.s.sol \
  --rpc-url https://evm-rpc.testnet-2.nibiru.fi \
  --private-key $DEPLOYER_PRIVATE_KEY --broadcast --slow
# → deployments/testnet.json (commitear: son direcciones públicas)
```

Publicar para la dApp: copiar `deployments/testnet.json` →
`app/public/deployment.json` y generar `app/public/roster.json` con el roster
del emisor.

## 3. Despliegue del Registry CosmWasm + x/devgas (lado Wasm)

```bash
# 3.1 Artefacto reproducible (requiere Docker):
cd contracts-wasm
docker run --rm -v "$(pwd)":/code \
  --mount type=volume,source=registry_cache,target=/target \
  --mount type=volume,source=registry_registry,target=/usr/local/cargo/registry \
  cosmwasm/optimizer:0.16.0
# → artifacts/noirlend_registry.wasm + checksums.txt

# 3.2 Subir e instanciar (nibid en WSL; chain-id cosmos del testnet: verificar
#     con `nibid status` — se espera nibiru-testnet-2):
nibid tx wasm store artifacts/noirlend_registry.wasm \
  --from deployer --gas auto --gas-adjustment 1.3 -y
CODE_ID=<del evento store>

nibid tx wasm instantiate $CODE_ID \
  '{"issuer":"<bech32 emisor>","initial_root":"0x<raiz>","initial_epoch":1,"root_grace_period_seconds":3600}' \
  --label "noirlend-registry" --admin <bech32 admin> --from deployer -y
REGISTRY_ADDR=<del evento instantiate>

# 3.3 Registrar en x/devgas (el 50% de las fees de cada ExecuteMsg → tesorería):
nibid tx devgas register-feeshare $REGISTRY_ADDR <bech32 tesorería> --from deployer -y
```

## 4. Activación del puente MultiVM (spike de interop — supuesto A2 del PRD)

```bash
cd contracts-evm
WASM_REGISTRY_ADDR=$REGISTRY_ADDR GATEWAY_ADDR=<gateway 0x…> \
  forge script script/DeployBridge.s.sol \
  --rpc-url https://evm-rpc.testnet-2.nibiru.fi \
  --private-key $DEPLOYER_PRIVATE_KEY --broadcast
BRIDGE=<dirección impresa>

# 4.1 El Registry Wasm debe aceptar al bridge como gateway.
#     La bech32 del bridge se deriva de su dirección EVM (mapeo de Nibiru):
nibid q evm ... # (consultar el mapeo EVM→bech32 del bridge; ver docs de Nibiru)
nibid tx wasm execute $REGISTRY_ADDR '{"set_gateway":{"gateway":"<bech32 bridge>"}}' --from admin -y

# 4.2 Checklist del spike (responde el punto abierto de architecture.md §4):
cast call $BRIDGE "currentRoot()(bytes32)"      --rpc-url $RPC   # lectura vía 0x802
cast call $BRIDGE "currentEpoch()(uint64)"      --rpc-url $RPC
# consumo + atomicidad: un depositWithProof real y uno que revierta tras el
# consume (p. ej. cap excedido) — verificar que el nullifier NO quede consumido:
cast call $BRIDGE "isNullifierUsed(bytes32)(bool)" <nullifier> --rpc-url $RPC
# medir gas del salto EVM→Wasm comparando contra el flujo con EvmRegistry.

# 4.3 Si el spike PASA → activar la ruta MultiVM:
cast send <gateway> "setRegistry(address)" $BRIDGE --private-key $DEPLOYER_PRIVATE_KEY --rpc-url $RPC
# Si FALLA → permanecer en EvmRegistry (contingencia documentada; activar fee
# propio del Router como reemplazo de devgas).
```

## 5. Operación del emisor KYC

| Operación | Vía EvmRegistry | Vía Registry Wasm |
|---|---|---|
| Rotar raíz | `cast send <registry> "updateMerkleRoot(bytes32)" 0x<raiz>` | `nibid tx wasm execute … '{"update_merkle_root":{"new_root":"0x…"}}'` |
| Avanzar época (cadencia recomendada: diaria) | `cast send <registry> "advanceEpoch()"` | `'{"advance_epoch":{}}'` |
| Alta de institución | regenerar roster → nueva raíz → rotar | ídem |

La raíz anterior vale durante **1 hora** tras cada rotación (pruebas en vuelo).

## 6. Respuesta a incidentes

| Escenario | Acción inmediata | Nota |
|---|---|---|
| Sospecha de bug en verificador/circuito | `Gateway.pause()` + `Router.pause()` | **Los retiros siguen operativos por diseño** — el capital nunca queda cautivo |
| Emisor comprometido | `UpdateConfig{issuer}` (admin multisig) + rotar raíz | Nullifiers ya consumidos no se revierten |
| Oráculo sin publicar precios | Los depósitos revierten solos (`StalePrice`) | Retiros no dependen del oráculo |
| Adapter/LayerBank comprometido | `Router.pause()` + `setAdapter` a un adapter de rescate | Evaluar retiro masivo coordinado |
| Clave de deploy expuesta | Rotar roles `DEFAULT_ADMIN_ROLE` desde la multisig y revocar la vieja | Los roles, no la clave, controlan el protocolo |

## 7. Regeneración tras cambios del circuito

Cualquier cambio en `circuits/kyc_membership/src/main.nr` exige, en orden:

```bash
pnpm --filter @noirlend/scripts run build:circuit
pnpm --filter @noirlend/scripts run gen:verifier   # nuevo Verifier.sol
pnpm --filter @noirlend/scripts run gen:fixtures   # nuevas pruebas de test
pnpm --filter @noirlend/scripts test && (cd contracts-evm && forge test)
# redeploy del verificador + Gateway nuevo (VERIFIER es immutable)
```
