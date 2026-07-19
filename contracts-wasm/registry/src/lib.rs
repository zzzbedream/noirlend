//! NoirLend Registry — registro de cumplimiento KYC en la Wasm VM de Nibiru.
//!
//! Guarda la raíz de Merkle del emisor KYC, la época vigente y los nullifiers
//! consumidos. Lo consulta y ejecuta el `WasmRegistryBridge` (EVM) a través
//! del precompilado Wasm de Nibiru (0x…0802). Vivir en la Wasm VM permite
//! registrar el contrato en `x/devgas` y capturar el 50% de las fees de cada
//! ejecución para la tesorería de NoirLend.

pub mod contract;
pub mod error;
pub mod msg;
pub mod state;
