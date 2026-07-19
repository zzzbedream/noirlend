# Task List — NoirLend

> Desglose ejecutable de la hoja de ruta del [PRD.md](PRD.md) §5, alineado con los 4 tramos del grant ($5,000 c/u = $20,000). Diseño técnico de referencia: [architecture.md](architecture.md).
>
> **Regla de avance**: ningún tramo arranca sin cerrar los criterios de salida del anterior. La Fase 0 es bloqueante y no consume grant.

---

## Fase 0 — Reality Check (pre-código, costo $0) 🔒 BLOQUEANTE

*Objetivo: validar mercado e infraestructura antes de escribir Rust/Solidity. Sin estos resultados, el proyecto no solicita el Tramo 1.*

| # | Tarea | Responsable | DoD |
|---|---|---|---|
| 0.1 | Conseguir ≥ 2 Cartas de Intención (LOIs) de mesas OTC / fondos, condicionadas al entorno ZK | CFO | 2 LOIs firmadas con monto indicativo de liquidez |
| 0.2 | Medir liquidez y profundidad real de LayerBank en Nibiru (no su TVL multichain) | Eng | Reporte: TVL por pool en Nibiru, slippage simulado para tickets de $100k / $1M / $5M |
| 0.3 | Spike de interop MultiVM: contrato EVM trivial invocando un contrato Wasm trivial en Testnet | Eng | Respuesta a las 3 preguntas de [architecture.md §4](architecture.md): atomicidad, gas del salto, autenticación del caller |
| 0.4 | Confirmar encaje del grant ($20k / 4 hitos) con Nibiru Ventures y proceso de aplicación vigente | BD | Confirmación escrita del programa (supuesto A6 del PRD) |
| 0.5 | Seleccionar auditor/emisor KYC partner para el MVP (o acuerdo preliminar con zkMe/Keyring) | BD | Emisor identificado y formato de credencial acordado |
| 0.6 | Simular la economía del sistema: ingresos devgas proyectados por volumen de txs vs. costos operativos | CFO | Hoja de cálculo con escenarios pesimista/base/optimista; punto de equilibrio identificado |

**Criterio de salida**: 0.1 y 0.3 exitosos (mercado + viabilidad interop). Si 0.3 falla → activar plan de contingencia todo-EVM de architecture.md antes de aplicar al grant.

---

## Tramo 1 — Prueba de Concepto ZK en Nibiru ($5,000)

*Objetivo: pruebas UltraHonk generadas en navegador y verificadas on-chain en Nibiru Testnet EVM.*

| # | Tarea | DoD |
|---|---|---|
| 1.1 | Setup del repo: workspace `circuits/` (Noir), `contracts-evm/` (Foundry), `contracts-wasm/` (CosmWasm), `app/` (React), CI | Build verde de los 4 workspaces |
| 1.2 | Circuito `kyc_membership.nr`: membresía Merkle + nullifier por época + action binding | Tests de circuito (casos válidos e inválidos) pasando con `nargo test` |
| 1.3 | Generar `Verifier.sol` (`bb write_solidity_verifier`) y desplegarlo en Nibiru Testnet EVM | Verificación exitosa on-chain de una prueba real generada con el circuito |
| 1.4 | Cliente mínimo: página React con `noir_wasm` + `bb.js` generando la prueba localmente | Prueba generada en < 5 s en laptop estándar; el secreto nunca sale del navegador (verificado en network tab) |
| 1.5 | Benchmark de gas: costo de `verify()` vs. límite de bloque de Nibiru EVM | Reporte publicado (supuesto A3): gas medido, margen ≥ 50% respecto al límite |
| 1.6 | *(Time-boxed, 3 días máx.)* Informe de investigación: verificación en CosmWasm puro (estado del arte, bloqueos de `noir_rs`/Barretenberg) | Documento corto; **no** condiciona el tramo |

**Entregable al comité**: contrato verificador en Testnet + video/demo de flujo prueba→verificación + reporte de gas.

---

## Tramo 2 — Integración LayerBank + Oráculo ($5,000)

*Objetivo: capital de prueba fluyendo hacia pools reales con Health Factor en vivo.*

| # | Tarea | DoD |
|---|---|---|
| 2.1 | `NoirLend_Router.sol`: depósito/retiro contra pools de LayerBank en Testnet | Depósito y retiro exitosos de USDC de prueba, verificables en explorer |
| 2.2 | Lectura de precios de `x/oracle` / Band desde la capa EVM | Precio en vivo consumido en una tx; desviación contra fuente < tolerancia definida |
| 2.3 | Cálculo de Health Factor y bloqueo de operaciones con HF < umbral | Tests: operación bloqueada cuando HF cae bajo el umbral con precios manipulados en fork local |
| 2.4 | `NoirLend_Gateway.sol`: integrar Verifier + Router (`depositWithProof`) | Flujo E2E en Testnet: prueba ZK → verificación → depósito en LayerBank en una sola tx |
| 2.5 | Validar supuesto A5 (NUSD): pools activos y redimibilidad | Decisión documentada: NUSD habilitado u oficialmente pospuesto |

**Entregable al comité**: demo E2E en Testnet con hash de transacciones.

---

## Tramo 3 — Registry CosmWasm, Auditoría Interna y Mainnet ($5,000)

*Objetivo: sistema completo con nullifiers, ingresos devgas activos y despliegue en Mainnet.*

| # | Tarea | DoD |
|---|---|---|
| 3.1 | `NoirLend_Registry` (CosmWasm): `merkle_root`, `USED_NULLIFIERS`, épocas, guards de autorización | Cobertura de tests ≥ 80% (`cargo tarpaulin`); doble uso de nullifier siempre rechazado |
| 3.2 | Conectar Gateway EVM → Registry Wasm vía interop (según resultados del spike 0.3) | `ConsumeNullifier` invocado desde EVM en la misma tx del depósito; rollback atómico verificado |
| 3.3 | Registro del Registry en `x/devgas` con withdraw address = multisig de tesorería | Fees acumulándose en la multisig tras txs de prueba |
| 3.4 | Auditoría interna: checklist de seguridad, `cargo audit`, Slither, revisión de pares del circuito | Reporte con 0 issues CRITICAL/HIGH abiertos |
| 3.5 | Despliegue en Mainnet (EVM + Wasm) + runbook operacional (rotación de raíz, pausa de emergencia) | Contratos verificados en Mainnet; runbook publicado |

**Entregable al comité**: direcciones en Mainnet + reporte de auditoría interna + evidencia de fees devgas.

---

## Tramo 4 — Tracción Institucional ($5,000)

*Objetivo: KPI de adopción — capital real de 3 entidades operando con privacidad.*

| # | Tarea | DoD |
|---|---|---|
| 4.1 | Onboarding del emisor KYC partner en producción (publicación de la raíz real) | Raíz de producción publicada; proceso de alta documentado para instituciones |
| 4.2 | Convertir las LOIs de Fase 0 en operaciones reales | ≥ 2 de las entidades con LOI depositando en Mainnet |
| 4.3 | Incorporar tercera entidad (fondo, mesa OTC o tesorería de DAO) | 3 entidades activas con cero exposición pública de sus historiales |
| 4.4 | Dashboard de métricas del PRD §6 (volumen enrutado, gas por verificación, rechazos de nullifier, ingresos devgas) | Dashboard público (o para el comité) con datos en vivo |
| 4.5 | Informe final del grant + roadmap post-MVP (multi-emisor, zkMe/Keyring, más money markets) | Informe entregado a Nibiru Ventures |

**Entregable al comité**: métricas de $TVL enrutado hacia el objetivo de $1M + 3 entidades activas.

---

## Dependencias entre tramos

```mermaid
flowchart LR
    F0["Fase 0<br/>LOIs + spike interop"] --> T1["Tramo 1<br/>PoC verificador"]
    T1 --> T2["Tramo 2<br/>LayerBank + oráculo"]
    T2 --> T3["Tramo 3<br/>Registry + Mainnet"]
    T3 --> T4["Tramo 4<br/>Tracción"]
    F0 -. "si spike falla:<br/>contingencia todo-EVM" .-> T1
```
