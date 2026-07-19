# Política de Seguridad — NoirLend

## Reporte de vulnerabilidades

Reportes privados a **security@noirlend.xyz** (no abrir issues públicos para
vulnerabilidades). Respuesta objetivo: 48 h. Alcance: contratos de
`contracts-evm/src`, `contracts-wasm/registry`, circuito `circuits/kyc_membership`
y toolchain de generación del verificador.

## Modelo de seguridad (resumen)

Análisis completo en [docs/threat-model.md](docs/threat-model.md).

### Garantías criptográficas
- **Membresía KYC sin identidad**: prueba UltraHonk (Noir/BN254) de pertenencia
  al Árbol de Merkle Poseidon2 del emisor. El `secret_id` jamás sale del
  navegador de la institución.
- **Anti doble-uso**: `nullifier = Poseidon2(secret_id, epoch)` de un solo uso
  por época, consumido on-chain ANTES de mover fondos.
- **Anti-replay/front-running**: cada prueba liga `action_binding =
  keccak(sender, asset, amount, chainid, gateway) >> 8` como input público —
  una prueba robada del mempool es inservible para cualquier otro
  (sender, monto, cadena o despliegue).

### Controles on-chain
- Checks-effects-interactions estricto + `ReentrancyGuard` en Gateway y Router.
- `AccessControl` con roles separados (admin/emisor/gateway/pauser).
- `Pausable` en depósitos; **los retiros nunca se pausan** (capital no cautivo).
- Oráculo con chequeo de staleness y sanity (`answer > 0`).
- Caps de depósito por activo; rotación de raíz con ventana de gracia acotada.
- El Registry (Wasm o EVM) jamás custodia fondos.

## Verificación continua

| Superficie | Herramienta | Estado actual |
|---|---|---|
| Circuito Noir | `nargo test` (4 tests) + roundtrip prove/verify en JS (7 tests) | ✅ verde |
| Contratos EVM | Foundry: 58 tests (unit + fuzz + invariantes con 2048 llamadas) | ✅ verde |
| Análisis estático EVM | Slither (perfil sin el verificador autogenerado) | ✅ 0 hallazgos |
| Registry CosmWasm | cw-multi-test (13 tests) + clippy `-D warnings` | ✅ verde |
| E2E | anvil: prueba real → depósito → anti-replay → retiro | ✅ verde |

## Supuestos de confianza declarados

1. **Emisor KYC**: honesto para la composición de la lista blanca (no puede
   robar fondos; sí puede censurar altas/bajas).
2. **Admin (multisig)**: puede cambiar registry/adapter/oracle — debe ser una
   multisig con timelock antes de Mainnet.
3. **LayerBank**: riesgo de contraparte del money market destino (auditado por
   terceros; NoirLend no lo re-audita).
4. **Precompilados de Nibiru** (0x801/0x802): parte de la TCB de la cadena.
5. El verificador `src/Verifier.sol` es **autogenerado** por Barretenberg y
   nunca se edita a mano (header con instrucciones de regeneración).

## Límites conocidos del MVP

- Una operación por credencial por época (mitigado con cadencia de épocas).
- Auditoría externa pendiente (post-grant; la interna está en el Tramo 3).
- La atomicidad del salto EVM→Wasm se valida en el spike de testnet antes de
  activar el puente en Mainnet (contingencia: `EvmRegistry`).
