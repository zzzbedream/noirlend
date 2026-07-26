# PRD — NoirLend: Middleware de Liquidez Institucional ZK sobre Nibiru

| Campo | Valor |
|---|---|
| Versión | 1.0 |
| Fecha | 2026-07-18 |
| Estado | Borrador validado por investigación — listo para revisión del equipo |
| Autores | Equipo NoirLend |
| Documentos relacionados | [architecture.md](architecture.md) · [task_list.md](task_list.md) · [grant-one-pager.md](grant-one-pager.md) |

---

## 1. Resumen Ejecutivo y Alcance Estratégico

### 1.1 Visión

NoirLend es un **middleware de liquidez institucional** que permite a entidades corporativas (fondos, mesas OTC, tesorerías de DAOs) participar en los mercados de préstamos de Nibiru comprobando su cumplimiento normativo (KYC/AML) mediante **pruebas de conocimiento cero (ZK)**, sin revelar públicamente su identidad ni su historial financiero.

### 1.2 Tesis de producto

El capital institucional exige dos cosas que hoy son mutuamente excluyentes en DeFi: **cumplimiento verificable** y **privacidad operacional**. NoirLend resuelve esa tensión con un gateway ZK: la institución demuestra on-chain que pertenece a una lista blanca KYC emitida por un auditor autorizado (membresía en un Árbol de Merkle), sin exponer cuál entrada de la lista es.

### 1.3 Alineación con el ecosistema Nibiru

NoirLend **no construye un motor de préstamos desde cero**. Actúa como capa de enrutamiento ZK (gateway) sobre infraestructura ya existente y auditada:

- **Liquidez**: enrutamiento directo a [LayerBank](https://nibiru.fi/ecosystem/apps/layerbank), protocolo de lending ya desplegado en Nibiru (sobre Nibiru EVM).
- **Oráculos**: el Health Factor del colateral se calcula con el [módulo nativo `x/oracle`](https://nibiru.fi/docs/ecosystem/oracle) (validadores votan tasas por VotePeriod; mediana ponderada) complementado con los feeds de [Band Protocol](https://blog.bandprotocol.com/enhancing-nibiru-with-band-oracle/).
- **Ingresos**: el contrato de registro se inscribe en el [módulo `x/devgas`](https://pkg.go.dev/github.com/NibiruChain/nibiru/v2/x/devgas/v1), que reparte por defecto el **50% de las comisiones de gas de los Execute Msgs Wasm** al desarrollador del contrato (registro permissionless).
- **MultiVM**: Nibiru unifica Wasm VM y EVM en un solo entorno sin puentes ni L2, con interoperabilidad entre ambas VMs y finality < 2 segundos ([Nibiru EVM](https://nibiru.fi/docs/evm)).

### 1.4 Objetivos del negocio (MVP)

1. Procesar **$1M en TVL institucional** (simulado en Testnet / real en Mainnet) enrutado a través del gateway.
2. Verificación de prueba ZK on-chain dentro de **un solo bloque de Nibiru** (finality < 1.8–2 s según [documentación oficial](https://nibiru.fi/docs/evm); el borrador original citaba 1.4 s — corregido).
3. Asegurar el grant de **$20,000** del [programa de grants de Nibiru](https://nibiru.fi/ecosystem/grants) ($15M totales, tramos de $5k–$50k en NIBI, desembolso por hitos/KPIs).

### 1.5 Fuera de alcance (Out of Scope del MVP)

- Motores de liquidación propios.
- Pools de préstamos aislados u propios.
- Interoperabilidad cross-chain (IBC) compleja.
- Emisión de credenciales KYC propia (se integran emisores existentes — ver §2).
- Oráculos propios: **expresamente prohibido** construirlos. Todo el capital se enruta a contratos de terceros ya auditados.

---

## 2. Análisis de Mercado y Competencia

*(Sección nueva respecto al borrador original.)*

| Actor | Qué hace | Relación con NoirLend |
|---|---|---|
| [zkMe](https://www.zk.me/) | zkKYC reutilizable, FATF-compliant (lanzado ene 2025); verificación en el dispositivo del usuario | **Emisor potencial**: NoirLend puede consumir sus credenciales como hoja del Árbol de Merkle en lugar de operar un emisor propio |
| [Keyring Network](https://www.keyring.network/) | Permissioning institucional con privacidad ZK para protocolos DeFi | Competidor conceptual en EVM L1/L2; no tiene presencia en Nibiru |
| Aave Arc / Maple (históricos) | Pools permisionados con KYC tradicional (identidad expuesta al operador del pool) | Validan la demanda de DeFi permisionado; carecen de la capa de privacidad ZK |

**Posicionamiento**: NoirLend no compite en emisión de identidad — compite en **distribución de crédito**. Es el primer gateway de crédito ZK-gated del ecosistema Nibiru, con un modelo de ingresos nativo del protocolo (`x/devgas`) que ningún competidor multichain puede replicar sin desplegarse en Nibiru.

**Diferenciador defendible**: la combinación (a) circuitos Noir + verificador barato vía precompilados EVM, (b) captura de fees a nivel de protocolo con `x/devgas`, y (c) acceso a liquidez existente de LayerBank sin fragmentarla.

---

## 3. Historias de Usuario (Formato Ágil MVP)

| Prioridad | Actor | Historia de Usuario | Criterios de Aceptación (DoD) |
|---|---|---|---|
| Alta | Auditor KYC | Como emisor de KYC, quiero publicar la raíz de un Árbol de Merkle on-chain para actualizar la lista de instituciones aprobadas. | Transacción CosmWasm exitosa que modifica la variable de estado `merkle_root` en `NoirLend_Registry`, restringida por firma criptográfica del emisor autorizado. Evento emitido con la raíz nueva y el bloque de vigencia. |
| Alta | Fondo Institucional | Como fondo, quiero generar una prueba ZK en mi navegador que demuestre que mi identificador está en el Árbol de Merkle. | El circuito Noir (`kyc_membership.nr`) ejecuta en el cliente vía WebAssembly (`noir_wasm` + `bb.js`) en **< 5 segundos** en hardware corporativo estándar, generando una prueba **UltraHonk** válida. La clave privada nunca abandona la infraestructura del fondo. |
| Alta | Fondo Institucional | Como fondo, quiero enviar mi capital a NoirLend junto con la prueba ZK para depositarlo en LayerBank. | El contrato `Verifier.sol` (Nibiru EVM) verifica la prueba usando los precompilados BN254. Si es válida y el nullifier no fue usado, el `Router` transfiere el capital al pool de LayerBank; si no, la transacción se revierte con error explícito. |
| Media | Proveedor de Liquidez | Como protocolo, quiero reinvertir automáticamente el rendimiento generado para maximizar el APY institucional. | Contrato que compone intereses usando precios del módulo `x/oracle` de Nibiru. Denominación primaria en **USDC puenteado** (NUSD queda como opcional — ver §8, supuestos abiertos). |

> **Cambio vs. borrador**: el DoD de la historia 3 ya no referencia `noir_rs` dentro de CosmWasm. La verificación se hace en el verificador Solidity autogenerado por Noir sobre Nibiru EVM. Justificación en §4 y en [architecture.md](architecture.md).

---

## 4. Arquitectura y Requerimientos Técnicos en Nibiru

### 4.1 Decisión central: arquitectura híbrida MultiVM

La investigación técnica invalidó la premisa del borrador original (verificador `noir_rs` dentro de CosmWasm como plan A):

- [`noir_rs`](https://github.com/zkpassport/noir_rs) depende de bindings al backend **Barretenberg (C++)**. Ese FFI nativo **no compila** al target determinista `wasm32-unknown-unknown` del sandbox CosmWasm. No existe prior art público de verificación UltraPlonk/UltraHonk dentro de un contrato CosmWasm.
- En cambio, Nibiru EVM adopta el set [`PrecompiledContractsBerlin`](https://nibiru.fi/docs/evm/precompiles/ethereum.html): incluye `ecAdd`, `ecMul` y `ecPairing` sobre BN254 (EIP-196/197/1108) — **exactamente las operaciones que usa el verificador Solidity que Noir autogenera** (`bb write_solidity_verifier`).

**Conclusión**: el "plan B" del borrador es en realidad el camino de menor riesgo. La arquitectura del MVP es:

| Capa | VM | Componente | Responsabilidad |
|---|---|---|---|
| Cliente | Navegador (WASM) | React + `noir_wasm` + `bb.js` | Generación local de la prueba UltraHonk; la clave privada nunca sale de la infraestructura del fondo |
| Verificación | Nibiru EVM | `Verifier.sol` (autogenerado por Noir) | Verificación de la prueba con precompilados BN254 |
| Negocio | CosmWasm | `NoirLend_Registry` | `merkle_root` del emisor KYC, registro de nullifiers (anti doble-uso), registro en `x/devgas` para captura del 50% de fees Wasm |
| Enrutamiento | Nibiru EVM | `NoirLend_Router.sol` | Depósito/retiro contra pools de LayerBank; cálculo de Health Factor con `x/oracle` |

El detalle de interfaces, flujo de mensajes e interop Wasm↔EVM está en [architecture.md](architecture.md).

### 4.2 Generación de pruebas (off-chain / client-side)

- Circuito en DSL Noir: `kyc_membership.nr` — prueba de membresía en Árbol de Merkle + derivación de **nullifier** (hash de la clave secreta del miembro + época), que impide reutilizar el mismo identificador ZK.
- Frontend React con artefactos compilados a WebAssembly (`noir_wasm`); proving con `bb.js` en el navegador.
- Requisito de rendimiento: generación de prueba **< 5 s** en laptop corporativa estándar.

### 4.3 Verificación on-chain

- `Verifier.sol` autogenerado desde el circuito, desplegado en Nibiru EVM (Mainnet RPC `https://evm-rpc.nibiru.fi`, Chain ID 6900).
- Presupuesto de gas objetivo: dentro del límite de bloque de Nibiru EVM, medido empíricamente en el Tramo 1 (los verificadores UltraHonk en EVM rondan cientos de miles a ~2M de gas según circuito).
- La lógica de negocio en CosmWasm evita los vectores clásicos de reentrada de redes puramente EVM y conserva el modelo de ingresos `x/devgas`.

### 4.4 Integración de ecosistema (money legos)

- **Oráculos**: Health Factor consultando `x/oracle` (consenso de validadores, mediana ponderada por VotePeriod, con incentivos/slashing para los oráculos). Ecuación rectora:

  $$\text{Health Factor} = \frac{\text{Valor Colateral} \times \text{Factor de Liquidación}}{\text{Deuda Total}}$$

- **Sostenibilidad (`x/devgas`)**: `NoirLend_Registry` se registra en el módulo de regalías. Cada interacción Wasm (actualización de raíz, registro de nullifier, gestión de posiciones) devuelve a la tesorería de NoirLend el 50% del gas pagado en NIBI. Ingreso complementario opcional: fee propio en puntos básicos sobre depósitos enrutados (parámetro de gobernanza, apagado en el MVP).

---

## 5. Hoja de Ruta de Financiación (Tramos del Grant de $20k)

Cuatro hitos alineados con la política de desembolso por hitos/KPIs del [programa de grants de Nibiru](https://nibiru.fi/ecosystem/grants). El desglose de tareas por tramo está en [task_list.md](task_list.md).

| Tramo | Monto | Hito | Entregable verificable |
|---|---|---|---|
| **0 (pre-grant)** | $0 | Reality check de mercado | ≥ 2 Cartas de Intención (LOIs) de mesas OTC; medición de liquidez/slippage real de LayerBank en Nibiru; spike de interop Wasm↔EVM en testnet |
| **1** | $5,000 (25%) | Prueba de concepto ZK en Nibiru | Circuito `kyc_membership.nr` + `Verifier.sol` autogenerado desplegado en Nibiru Testnet EVM verificando pruebas reales; reporte de costo de gas por verificación. Investigación paralela (time-boxed) de verificación en CosmWasm — solo como informe, sin comprometer el tramo |
| **2** | $5,000 (25%) | Integración LayerBank + oráculo | `Router.sol` depositando/retirando contra pools de prueba de LayerBank; lectura en vivo de precios de `x/oracle`/Band; Health Factor funcional |
| **3** | $5,000 (25%) | Auditoría interna + Mainnet | `NoirLend_Registry` (CosmWasm) con nullifiers y registro `x/devgas` activo; revisión de seguridad interna; despliegue en Mainnet |
| **4** | $5,000 (25%) | Tracción institucional (KPI) | 3 entidades (fondos, mesas OTC o tesorerías de DAOs) operando capital a través de NoirLend con cero exposición pública de sus historiales |

---

## 6. Estrategia de Medición (Analytics)

| Métrica | Definición | Target MVP |
|---|---|---|
| **KPI principal** | Volumen institucional enrutado (USDC puenteado; NUSD opcional) | $1M TVL |
| **KPI de eficiencia** | Costo medio de gas en NIBI por verificación UltraHonk on-chain | ✅ **Medido en Nibiru testnet-2 real: 2,533,882 gas** por depósito (verify + nullifier + routing) — [tx on-chain](https://testnet.nibiscan.io/tx/0xd06b503d9ea85bd0c8479173beea35278d7d3238ff45324a512a844810507b84) |
| **Métrica de seguridad** | Ratio de transacciones rechazadas por fallo criptográfico en la validación del nullifier (anti doble-uso del identificador ZK) | 100% de dobles usos rechazados; 0 falsos positivos |
| **Métrica de ingresos** | NIBI acumulado en tesorería vía `x/devgas` por mes | Baseline post-Mainnet (Tramo 3) |
| **Métrica de adopción** | Entidades institucionales activas | 3 (Tramo 4) |

---

## 7. Análisis de Riesgos y "Reality Check" (Perspectiva VC)

### 7.1 Riesgo técnico (mitigado por rediseño)

**Original**: la verificación ZK (emparejamientos de curvas elípticas) podía exceder el límite de gas de la VM CosmWasm, con fallos silenciosos.
**Estado actual**: el rediseño híbrido elimina el riesgo de raíz — la verificación usa los precompilados BN254 de Nibiru EVM, la ruta estándar y barata de la industria. El riesgo residual (costo de gas del verificador UltraHonk concreto vs. límite de bloque de Nibiru EVM) se mide empíricamente en el Tramo 1 antes de comprometer los tramos 2–4.

### 7.2 Riesgo de interoperabilidad MultiVM (nuevo)

El flujo requiere coordinación entre el verificador (EVM) y el registro (Wasm). La dirección EVM→Wasm está soportada vía el precompilado Wasm de Nibiru; la dirección inversa y sus garantías de atomicidad deben validarse en el spike de Fase 0. **Mitigación**: si la interop resulta frágil, el fallback es consolidar registro y nullifiers en el propio contrato EVM (sacrificando `x/devgas` a cambio de un fee propio en el Router).

### 7.3 Riesgo de sobre-construcción (el problema del oráculo)

Muchos equipos gastan el 50% de su grant construyendo oráculos y motores de liquidación. NoirLend lo tiene **expresamente prohibido**. Si LayerBank u otro money market de Nibiru carece de liquidez, NoirLend fracasa independientemente de su tecnología ZK. El valor del equipo reside en el **middleware de privacidad**, no en reinventar DeFi.

### 7.4 Suposición arriesgada de mercado (gating de todo el proyecto)

Asumimos que el capital institucional no entra a Nibiru por falta de privacidad. La realidad puede ser más dura: quizá no entra porque la profundidad de liquidez no permite operaciones de $5M sin un slippage del 10%. **Mitigación obligatoria (Fase 0, costo $0)**: el CFO debe conseguir **al menos 2 LOIs** de mesas OTC dispuestas a inyectar liquidez condicionada al entorno ZK, **antes de escribir la primera línea de Rust o Solidity**. Sin LOIs, el proyecto no avanza al Tramo 1.

### 7.5 Riesgo de dependencia de terceros

- **LayerBank**: su TVL multichain (~$400M) no garantiza profundidad en Nibiru específicamente — medir en Fase 0.
- **NUSD**: documentado por Nibiru pero listado en secciones "future" de la documentación; liquidez real incierta. KPIs denominados en USDC puenteado.
- **Emisores KYC**: el MVP arranca con un emisor único (auditor partner); integración con zkMe/Keyring como roadmap post-MVP.

---

## 8. Supuestos Abiertos a Validar

| # | Supuesto | Cómo se valida | Cuándo |
|---|---|---|---|
| A1 | LayerBank en Nibiru tiene liquidez suficiente para tickets institucionales | Medición on-chain de profundidad de pools y slippage simulado | Fase 0 |
| A2 | La interop Wasm↔EVM soporta el flujo verificador→registro con atomicidad aceptable | Contrato trivial de prueba en Testnet | Fase 0 |
| A3 | El verificador UltraHonk cabe con margen en el límite de gas de bloque de Nibiru EVM | Despliegue y medición en Testnet | Tramo 1 |
| A4 | Existe demanda institucional real condicionada a privacidad ZK | ≥ 2 LOIs firmadas | Fase 0 |
| A5 | NUSD es utilizable como denominación secundaria | Verificar pools activos y redimibilidad | Tramo 2 |
| A6 | El grant de $20k encaja en la ventana vigente del programa ($5k–$50k) | Contacto directo con Nibiru Ventures / formulario de grants | Fase 0 |

> **Actualización 2026-07-19** — resultados de la construcción del MVP:
> **A3 RESUELTO ✅**: el verificador UltraHonk cuesta 2,627,976 gas (margen ~91%
> frente a un bloque de 30M) y pesa 18,178 bytes (< EIP-170). **A2 preparado**:
> el `WasmRegistryBridge` (precompilado 0x802) está implementado y el spike de
> atomicidad en Testnet tiene checklist en [runbook.md](runbook.md) §4; la
> contingencia (`EvmRegistry`) está construida y es un swap de configuración.
> El flujo completo de los Tramos 1–2 está demostrado E2E en local (prueba real
> → verificación → depósito → anti-replay → retiro). Estado detallado en
> [architecture.md §7](architecture.md).

---

## 9. Fuentes

- [Módulo x/devgas — pkg.go.dev (NibiruChain/nibiru/v2)](https://pkg.go.dev/github.com/NibiruChain/nibiru/v2/x/devgas/v1)
- [Nibiru Oracle Module — nibiru.fi/docs](https://nibiru.fi/docs/ecosystem/oracle)
- [Band Protocol en Nibiru — blog.bandprotocol.com](https://blog.bandprotocol.com/enhancing-nibiru-with-band-oracle/)
- [LayerBank en el ecosistema Nibiru — nibiru.fi](https://nibiru.fi/ecosystem/apps/layerbank)
- [LayerBank docs](https://docs.layerbank.finance/protocol/lending)
- [Nibiru EVM — nibiru.fi/docs/evm](https://nibiru.fi/docs/evm)
- [Precompilados Ethereum en Nibiru (set Berlin) — nibiru.fi](https://nibiru.fi/docs/evm/precompiles/ethereum.html)
- [Wasm VM y EVM (MultiVM) — nibiru.fi](https://nibiru.fi/docs/ecosystem/wasm/wasm-vs-evm.html)
- [Programa de grants de Nibiru — nibiru.fi/ecosystem/grants](https://nibiru.fi/ecosystem/grants)
- [Nibiru: $15M en grants para desarrolladores — CryptoBriefing](https://cryptobriefing.com/nibiru-developer-grants-program/)
- [zkpassport/noir_rs — GitHub](https://github.com/zkpassport/noir_rs)
- [Noir (Aztec) — noir-lang.org](https://noir-lang.org/docs/)
- [zkMe zkKYC](https://www.zk.me/)
- [Keyring Network](https://www.keyring.network/)
