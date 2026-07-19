# NoirLend — Grant Proposal One-Pager

**Para**: Comité de Grants de Nibiru / Nibiru Ventures
**Solicitud**: $20,000 en NIBI · 4 hitos de $5,000 · duración estimada 4–6 meses
**Categoría**: DeFi / Infraestructura de privacidad ZK

---

## El problema

El capital institucional (fondos, mesas OTC, tesorerías de DAOs) no opera en DeFi público porque cada depósito expone su identidad, tamaño de posición y estrategia. Las soluciones actuales de "DeFi permisionado" resuelven el cumplimiento KYC/AML revelando la identidad al operador del pool — inaceptable para una mesa institucional.

## La solución

**NoirLend**: un gateway ZK sobre Nibiru. La institución demuestra con una prueba de conocimiento cero (circuito en Noir) que está en la lista blanca KYC de un auditor autorizado — sin revelar quién es — y su capital se enruta a los mercados de préstamo existentes de Nibiru. Cumplimiento verificable on-chain, privacidad operacional total.

## Por qué Nibiru (y solo Nibiru)

| Capacidad nativa | Uso en NoirLend |
|---|---|
| **MultiVM (Wasm + EVM, sin puentes)** | Verificador ZK en Solidity sobre Nibiru EVM (precompilados BN254 del set Berlin = verificación barata) + lógica de negocio en CosmWasm |
| **`x/devgas`** | 50% de las fees de ejecución Wasm vuelven al equipo → modelo de ingresos sostenible sin token propio |
| **`x/oracle` + Band Protocol** | Health Factor con precios asegurados por los validadores de la red |
| **LayerBank ya desplegado** | Liquidez existente — NoirLend no fragmenta ni reinventa el lending |

**No construimos** motores de préstamo, oráculos ni liquidadores. Solo el middleware de privacidad que le falta al ecosistema.

## Hitos y desembolso

| Hito | $ | Entregable verificable |
|---|---|---|
| 1 — PoC ZK | $5,000 | Verificador UltraHonk (autogenerado por Noir) en Nibiru Testnet EVM verificando pruebas generadas en navegador + reporte de costo de gas |
| 2 — Integración | $5,000 | Flujo E2E en Testnet: prueba ZK → verificación → depósito en LayerBank; Health Factor en vivo con `x/oracle` |
| 3 — Mainnet | $5,000 | Registry CosmWasm (nullifiers anti doble-uso) + registro en `x/devgas` + auditoría interna + despliegue en Mainnet |
| 4 — Tracción | $5,000 | **3 entidades institucionales** operando capital real con cero exposición de sus historiales |

## KPIs

- **$1M TVL institucional** enrutado (denominado en USDC).
- Verificación ZK on-chain dentro de un bloque (< 2 s de finality).
- 100% de intentos de doble uso de identificador (nullifier) rechazados.
- Ingresos recurrentes a tesorería vía `x/devgas` desde el hito 3.

## Gestión de riesgo (lo que ya validamos antes de pedir un dólar)

- **Demanda real**: exigimos ≥ 2 Cartas de Intención de mesas OTC — con liquidez condicionada al entorno ZK — *antes* de escribir código (Fase 0, costo $0).
- **Viabilidad técnica**: descartamos por investigación la verificación ZK dentro de CosmWasm (Barretenberg/C++ no compila al sandbox Wasm determinista) y adoptamos la ruta probada: verificador Solidity de Noir + precompilados BN254 de Nibiru EVM.
- **Liquidez**: medimos profundidad y slippage reales de LayerBank en Nibiru antes del hito 1; si es insuficiente, lo reportamos y ajustamos el protocolo destino.

## Lo que el ecosistema gana

La primera puerta de entrada de capital institucional con privacidad ZK en Nibiru: más TVL para los money markets existentes, más volumen de gas, y un caso de referencia de la arquitectura MultiVM (EVM + Wasm + devgas) que ningún otro L1 puede replicar.

---

*Documentación completa: [PRD.md](PRD.md) · [architecture.md](architecture.md) · [task_list.md](task_list.md)*
