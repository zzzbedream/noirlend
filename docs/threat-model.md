# Modelo de Amenazas — NoirLend

> Metodología: STRIDE sobre los 4 componentes del sistema + análisis específico
> de la capa ZK. Estado: MVP pre-auditoría externa. Complementa a
> [SECURITY.md](../SECURITY.md) y [architecture.md](architecture.md).

## Activos a proteger

| Activo | Impacto si se compromete |
|---|---|
| A1. Capital institucional enrutado | Pérdida directa de fondos |
| A2. Anonimato de las instituciones | Daño reputacional/regulatorio a clientes — la propuesta de valor central |
| A3. Integridad de la lista blanca KYC | Acceso de entidades no verificadas → riesgo regulatorio del protocolo |
| A4. Ingresos devgas de la tesorería | Sostenibilidad del equipo |

## Adversarios considerados

- **Observador de cadena** (pasivo): indexa todas las txs públicas.
- **Front-runner/MEV** (activo): observa el mempool y reordena/copia txs.
- **Institución maliciosa**: miembro legítimo del roster que intenta abusar.
- **Externo no verificado**: intenta entrar sin credencial.
- **Emisor comprometido**: control de la clave del emisor KYC.
- **Insider operacional**: control parcial de claves admin.

## Amenazas y mitigaciones

### Capa ZK (circuito + verificador)

| # | Amenaza | Mitigación | Verificación |
|---|---|---|---|
| Z1 | Prueba falsa (soundness) | Verificador UltraHonk autogenerado por Barretenberg, sin ediciones manuales | Tests: prueba adulterada/inputs ajenos rechazados (Foundry + JS) |
| Z2 | Robo de prueba del mempool (replay) | `action_binding` liga sender/asset/amount/chainid/gateway dentro de la prueba | `test_pruebaDeOtroSenderRevierte`, `test_pruebaLigadaAOtroMontoRevierte` |
| Z3 | Doble uso de credencial | Nullifier por época consumido pre-fondos; unicidad garantizada por Poseidon2 | Invariante `nullifierDeUnSoloUso` (2048 llamadas) + tests Wasm |
| Z4 | Path indices fuera de {0,1} (malleabilidad del árbol) | Constraint de booleanness explícita en el circuito | `assert(bit·(bit−1)==0)` en main.nr |
| Z5 | Fuga del secreto | Proving 100% client-side (Web Worker); el secreto nunca se serializa fuera | Revisión del worker + nota en UI |
| Z6 | Correlación estadística de depósitos (A2) | Nullifiers ciegos por época; sin montos fijos el timing-analysis sigue siendo posible → documentado como límite; roadmap: montos normalizados | Documentado |
| Z7 | Trusted setup / toolchain comprometido | Versiones pineadas (noir beta.22 / bb.js 5.0.1); regeneración determinista del verificador en CI | Header del Verifier.sol + CI |

### Gateway + Router (EVM)

| # | Amenaza | Mitigación |
|---|---|---|
| E1 | Reentrada en depósito/retiro | CEI + `ReentrancyGuard`; nullifier consumido antes de tocar fondos |
| E2 | Raíz obsoleta tras rotación del emisor | `isValidRoot` con ventana de gracia acotada (1 h) |
| E3 | Manipulación/staleness del oráculo | `answer > 0` + `updatedAt` dentro de ventana; par vacío solo permitido en testnet (documentado) |
| E4 | Retiro hacia dirección ajena | `withdraw` fuerza `to = msg.sender` (la dirección que probó cumplimiento) |
| E5 | Congelamiento malicioso (censura por pausa) | Retiros sin `whenNotPaused` — el capital nunca queda cautivo |
| E6 | Adapter malicioso (admin comprometido) | `setAdapter` solo admin → requisito de multisig+timelock para Mainnet (ver supuestos de confianza) |
| E7 | Overflow/contabilidad | Solidity 0.8 checked math + invariantes de solvencia y consistencia contable |

### Registry (CosmWasm) y puente MultiVM

| # | Amenaza | Mitigación |
|---|---|---|
| W1 | Consumo de nullifiers por un no-gateway | Guard `sender == config.gateway` (bech32 del bridge) |
| W2 | No-atomicidad EVM→Wasm (consume sin depósito o viceversa) | Spike de testnet obligatorio antes de activar el bridge (runbook §4.2); contingencia EvmRegistry |
| W3 | Respuestas JSON malformadas al bridge | Parsers estrictos (`MalformedHexResponse`…) + formatos de query diseñados para el bridge; fuzz roundtrip |
| W4 | Emisor comprometido (A3) | El emisor no custodia fondos; rotación por admin multisig; los miembros existentes no pierden capital |

### Operacional

| # | Amenaza | Mitigación |
|---|---|---|
| O1 | Claves en el repo | `.gitignore` de `.env`; scripts leen solo env vars; sin defaults de claves salvo anvil local |
| O2 | Verifier.sol editado a mano | Header AUTOGENERADO + regeneración en CI + diff en PRs |
| O3 | Drift circuito↔fixtures↔contratos | `gen-fixtures` valida constantes espejo; `ZkFixtureTest` revierte si el chainid/direcciones no coinciden |

## Riesgos aceptados (registro)

1. **Timing correlation** (Z6): mitigación completa requiere pools de montos
   normalizados — fuera del alcance del MVP, en roadmap.
2. **Confianza en el emisor único** del MVP — multi-emisor (zkMe/Keyring) en
   roadmap post-grant.
3. **Sin auditoría externa** hasta asegurar financiamiento (el grant cubre la
   interna del Tramo 3).
