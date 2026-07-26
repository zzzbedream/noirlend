# Arquitectura Técnica — NoirLend (Híbrida MultiVM sobre Nibiru)

> Documento de diseño que acompaña al [PRD.md](PRD.md). Nivel: especificación — no hay código todavía; las interfaces aquí definidas son el contrato de diseño para el Tramo 1–3.

---

## 1. Principios de diseño

1. **No reinventar DeFi**: liquidez de [LayerBank](https://nibiru.fi/ecosystem/apps/layerbank), precios de [`x/oracle`](https://nibiru.fi/docs/ecosystem/oracle), ingresos de [`x/devgas`](https://pkg.go.dev/github.com/NibiruChain/nibiru/v2/x/devgas/v1). NoirLend solo aporta la capa de privacidad.
2. **Cada componente en la VM donde es nativo**: verificación ZK donde hay precompilados BN254 (EVM); lógica de negocio y captura de fees donde existe `x/devgas` (Wasm).
3. **Las claves privadas nunca salen del cliente**: proving 100% local en el navegador.
4. **Fallar ruidosamente**: toda prueba inválida o nullifier repetido revierte la transacción con error explícito; nada de fallos silenciosos.

---

## 2. Vista general del sistema

```mermaid
flowchart TB
    subgraph Cliente["Cliente institucional (navegador)"]
        UI["React dApp"]
        NW["noir_wasm + bb.js<br/>(proving local UltraHonk)"]
        UI --> NW
    end

    subgraph EVM["Nibiru EVM (Chain ID 6900)"]
        V["Verifier.sol<br/>(autogenerado por Noir,<br/>precompiles BN254: ecAdd/ecMul/ecPairing)"]
        R["NoirLend_Router.sol<br/>(depósitos/retiros, Health Factor)"]
        LB["LayerBank pools<br/>(terceros, auditado)"]
        V --> R
        R --> LB
    end

    subgraph Wasm["Nibiru Wasm VM"]
        REG["NoirLend_Registry (CosmWasm)<br/>- merkle_root por emisor<br/>- nullifiers usados<br/>- registrado en x/devgas"]
    end

    subgraph Modulos["Módulos nativos de Nibiru"]
        ORA["x/oracle<br/>(validadores + Band Protocol)"]
        DG["x/devgas<br/>(50% fees Wasm → tesorería)"]
    end

    KYC["Auditor KYC<br/>(emisor de credenciales)"]

    NW -- "1· prueba + inputs públicos<br/>(root, nullifier)" --> V
    KYC -- "0· publica merkle_root<br/>(tx firmada)" --> REG
    V <-- "2· valida root vigente y<br/>registra nullifier (interop MultiVM)" --> REG
    R -- "3· consulta precios" --> ORA
    REG -. "fees Wasm" .-> DG
```

Flujo numerado:

0. El auditor KYC mantiene off-chain la lista de instituciones aprobadas y publica su raíz de Merkle en `NoirLend_Registry` (transacción CosmWasm firmada por la clave del emisor).
1. La institución genera localmente la prueba UltraHonk de membresía (`kyc_membership.nr`) y la envía junto con el depósito a la capa EVM.
2. `Verifier.sol` verifica la prueba; el gateway comprueba contra el Registry que la raíz usada está vigente y que el nullifier no fue consumido, y lo marca como usado.
3. Con la prueba aceptada, `NoirLend_Router.sol` deposita el capital en LayerBank y calcula el Health Factor con precios de `x/oracle`.

---

## 3. Componentes

### 3.1 Circuito Noir — `circuits/kyc_membership.nr`

**Inputs privados**

| Input | Descripción |
|---|---|
| `secret_id` | Identificador secreto de la institución (entregado por el emisor KYC al pasar el onboarding) |
| `merkle_path` | Camino de Merkle desde la hoja `hash(secret_id)` hasta la raíz |
| `path_indices` | Bits de posición del camino |

**Inputs públicos**

| Input | Descripción |
|---|---|
| `merkle_root` | Raíz vigente publicada por el emisor |
| `nullifier` | `hash(secret_id, epoch)` — impide reutilizar el identificador dentro de una época |
| `epoch` | Época vigente (permite re-verificación periódica sin quemar el identificador para siempre) |
| `action_binding` | Hash del payload de la acción (dirección destino, monto) — liga la prueba a la transacción concreta y evita front-running/replay de la prueba |

**Restricciones del circuito**: (a) la hoja pertenece al árbol con la raíz dada; (b) el nullifier se deriva correctamente del secreto y la época; (c) el binding coincide con el input público.

**Toolchain**: Noir (`nargo`) + Barretenberg. Artefactos: ACIR + verification key + `Verifier.sol` autogenerado (`bb write_solidity_verifier`).

### 3.2 `Verifier.sol` + `NoirLend_Gateway.sol` (Nibiru EVM)

- `Verifier.sol`: contrato autogenerado, sin modificaciones manuales (regenerable en CI ante cambios del circuito). Usa los precompilados BN254 del set [Berlin de Nibiru EVM](https://nibiru.fi/docs/evm/precompiles/ethereum.html).
- `NoirLend_Gateway.sol` (envoltorio): API de entrada del usuario.

```solidity
interface INoirLendGateway {
    /// Verifica la prueba, consume el nullifier y enruta el depósito a LayerBank.
    /// Revierte con errores tipados si la prueba es inválida, la raíz no está
    /// vigente o el nullifier ya fue usado.
    function depositWithProof(
        bytes calldata proof,
        bytes32 merkleRoot,
        bytes32 nullifier,
        uint64 epoch,
        address asset,
        uint256 amount
    ) external;

    function withdraw(address asset, uint256 amount) external;

    /// Health Factor de la posición agregada del gateway (precios de x/oracle).
    function healthFactor() external view returns (uint256);
}

error InvalidProof();
error StaleRoot(bytes32 provided, bytes32 current);
error NullifierAlreadyUsed(bytes32 nullifier);
error HealthFactorTooLow(uint256 hf);
```

### 3.3 `NoirLend_Registry` (CosmWasm, Rust)

Estado y mensajes a nivel de especificación:

```rust
// Estado
pub struct Config {
    pub kyc_issuer: Addr,        // única dirección autorizada a rotar la raíz
    pub gateway_evm: String,     // dirección EVM del gateway autorizado
    pub current_epoch: u64,
}
pub const MERKLE_ROOT: Item<[u8; 32]>;
pub const USED_NULLIFIERS: Map<&[u8; 32], u64>; // nullifier -> epoch de consumo

// ExecuteMsg
pub enum ExecuteMsg {
    UpdateMerkleRoot { new_root: [u8; 32] },        // solo kyc_issuer
    ConsumeNullifier { nullifier: [u8; 32], epoch: u64 }, // solo gateway_evm (vía interop)
    AdvanceEpoch {},                                 // solo kyc_issuer
    UpdateConfig { .. },                             // gobernanza/multisig
}

// QueryMsg
pub enum QueryMsg {
    CurrentRoot {},
    IsNullifierUsed { nullifier: [u8; 32] },
    Config {},
}
```

- Registrado en `x/devgas` (transacción de registro permissionless) con withdraw address = multisig de tesorería NoirLend → 50% de las fees de cada `ExecuteMsg` vuelve a la tesorería.
- Sin lógica financiera: el Registry nunca custodia fondos. Superficie de ataque mínima.

### 3.4 Integración LayerBank (`NoirLend_Router.sol`)

- Adaptador fino sobre los pools de LayerBank en Nibiru EVM (interfaz tipo Compound/cToken según [docs de LayerBank](https://docs.layerbank.finance/protocol/lending)).
- Denominación primaria: USDC puenteado. NUSD detrás de un feature flag (supuesto A5 del PRD).
- Health Factor: $HF = \dfrac{\text{Valor Colateral} \times \text{Factor de Liquidación}}{\text{Deuda Total}}$ con precios del oráculo; el Router **no** ejecuta liquidaciones (las hace LayerBank) — solo bloquea retiros/préstamos que dejarían HF < umbral.

### 3.5 Cliente (React)

- `noir_wasm` para ejecutar el circuito y `bb.js` para el proving en navegador (< 5 s objetivo).
- El `secret_id` vive solo en el almacenamiento del cliente institucional (o su HSM); la dApp jamás lo transmite.
- Firma de la transacción EVM con la wallet corporativa (MetaMask institucional / custodio con soporte EVM; Chain ID 6900).

---

## 4. Punto abierto crítico: dirección de la interop MultiVM

La [documentación MultiVM de Nibiru](https://nibiru.fi/docs/ecosystem/wasm/wasm-vs-evm.html) confirma interoperabilidad entre VMs y un **precompilado Wasm** que permite a contratos EVM invocar contratos Wasm (dirección EVM→Wasm: la que necesita el paso 2 del flujo, `Gateway.sol` → `ConsumeNullifier`).

**A validar en Fase 0 (spike, ver [task_list.md](task_list.md))**:

1. Atomicidad: si `ConsumeNullifier` (Wasm) tiene éxito pero el depósito en LayerBank revierte, ¿revierte todo el flujo EVM+Wasm como una sola transacción? (Esperado: sí, misma tx; confirmar empíricamente.)
2. Costo de gas del salto EVM→Wasm.
3. Autenticación: cómo se representa la identidad del contrato EVM llamante dentro del contrato Wasm (para el guard `only gateway_evm`).

**Plan de contingencia** (si la interop resulta frágil o no atómica): mover raíz y nullifiers al propio `Gateway.sol` (todo-EVM). Se pierde `x/devgas`; se compensa activando un fee propio del Router (bps sobre depósitos). El Registry CosmWasm quedaría solo como espejo para ingresos devgas sobre operaciones administrativas.

---

## 5. Modelo de ingresos

| Fuente | Mecanismo | Estado |
|---|---|---|
| `x/devgas` | 50% del gas de cada `ExecuteMsg` sobre `NoirLend_Registry` → multisig tesorería (registro permissionless en el módulo) | MVP (Tramo 3) |
| Fee de enrutamiento | bps sobre depósitos en `Router.sol`, parámetro de gobernanza | Apagado en MVP; contingencia si cae devgas |
| Servicios de emisor | Onboarding de emisores KYC adicionales (zkMe, Keyring) | Post-MVP |

---

## 6. Seguridad

- **Reentrada**: lógica de estado sensible (nullifiers) en CosmWasm — modelo actor sin reentrada; en EVM, patrón checks-effects-interactions + `ReentrancyGuard` en Router.
- **Replay de pruebas**: `action_binding` liga cada prueba a destino+monto+chain; nullifier por época impide doble uso.
- **Rotación de raíz**: `UpdateMerkleRoot` solo por el emisor; las pruebas contra raíces viejas se rechazan (`StaleRoot`) con ventana de gracia de N bloques para txs en vuelo.
- **Custodia**: NoirLend nunca custodia más allá del tránsito atómico dentro de la tx; los fondos viven en LayerBank.
- **Auditoría**: revisión interna en Tramo 3 (checklist OWASP + herramientas estáticas: `cargo audit`, Slither para Solidity); auditoría externa queda post-grant (fuera de presupuesto de $20k).

---

## 7. Estado de implementación (actualizado 2026-07-19)

> **🟢 DESPLEGADO EN NIBIRU TESTNET-2 (chain id 6911).** El flujo completo está
> demostrado con transacciones reales — depósito con prueba ZK verificada
> on-chain ([`0xd06b503d…`](https://testnet.nibiscan.io/tx/0xd06b503d9ea85bd0c8479173beea35278d7d3238ff45324a512a844810507b84),
> 2,533,882 gas), replay revertido y retiro. Direcciones y evidencia completas
> en [deployment-testnet.md](deployment-testnet.md).

La arquitectura de este documento está **construida y verificada** en el monorepo:

| Componente | Implementación | Verificación |
|---|---|---|
| Circuito `kyc_membership.nr` (DEPTH=16, Poseidon2, nullifier por época, action binding) | [circuits/kyc_membership](../circuits/kyc_membership/) | `nargo test` 4/4 + roundtrip prove/verify JS 7/7 |
| `Verifier.sol` UltraHonk autogenerado | [contracts-evm/src/Verifier.sol](../contracts-evm/src/Verifier.sol) | **2,627,976 gas** por `verify()` · 18,178 bytes runtime (< EIP-170) |
| Gateway + Router + adapter LayerBank + mocks | [contracts-evm/src](../contracts-evm/src/) | Foundry 58/58 (unit+fuzz+invariantes) · Slither 0 hallazgos |
| Registry CosmWasm | [contracts-wasm/registry](../contracts-wasm/registry/) | cw-multi-test 13/13 + 2 unit · clippy limpio |
| Puente MultiVM `WasmRegistryBridge` (0x802) + `EvmRegistry` (contingencia) | [contracts-evm/src/registry](../contracts-evm/src/registry/) | Compilado + WasmJson fuzz; spike de interop pendiente de testnet |
| dApp institucional (proving en Web Worker) | [app/](../app/) | tsc + build de producción ✅ |
| E2E completo en anvil | [scripts/src/e2e-local.ts](../scripts/src/e2e-local.ts) | Prueba real 6,848 bytes en ~0.4 s → depósito **3,583,446 gas** → anti-replay → retiro ✅ |

**Decisiones tomadas durante la construcción** (refinan §4):

1. El despliegue en testnet arranca con `EvmRegistry` (la contingencia) y el
   swap al `WasmRegistryBridge` ocurre vía `Gateway.setRegistry` tras aprobar
   el spike de interop — la migración es un parámetro, no una reescritura.
2. Poseidon2 se vendorizó desde noir-lang/poseidon v0.3.0 (el stdlib de Noir
   1.0.0-beta ya no expone `Poseidon2::hash`); bb.js provee la misma hash para
   emisor/tests/dApp — un solo código de árbol en [tools/merkle](../tools/merkle/).
3. En testnet los assets pueden configurarse sin par de oráculo (chequeo
   omitido, explícito y documentado); Mainnet exige par real con staleness.
4. Los retiros no se pausan nunca (decisión de diseño anti-cautiverio, ver
   [threat-model.md](threat-model.md) E5).

Procedimientos de operación y despliegue: [runbook.md](runbook.md).

## 8. Referencias

- [Nibiru EVM y MultiVM](https://nibiru.fi/docs/evm) · [Precompilados Berlin](https://nibiru.fi/docs/evm/precompiles/ethereum.html) · [Wasm vs EVM](https://nibiru.fi/docs/ecosystem/wasm/wasm-vs-evm.html)
- [x/devgas](https://pkg.go.dev/github.com/NibiruChain/nibiru/v2/x/devgas/v1) · [x/oracle](https://nibiru.fi/docs/ecosystem/oracle) · [Band en Nibiru](https://blog.bandprotocol.com/enhancing-nibiru-with-band-oracle/)
- [Noir](https://noir-lang.org/docs/) · [zkpassport/noir_rs](https://github.com/zkpassport/noir_rs) (evaluado y descartado para verificación in-CosmWasm)
- [LayerBank](https://docs.layerbank.finance/protocol/lending)
