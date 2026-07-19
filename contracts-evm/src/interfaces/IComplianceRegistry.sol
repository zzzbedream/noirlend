// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @title IComplianceRegistry
/// @notice Registro de cumplimiento KYC de NoirLend: raíz de Merkle vigente del
/// emisor, época actual y contabilidad de nullifiers (anti doble-uso).
/// @dev Dos implementaciones:
///  - `EvmRegistry`: nativa EVM (tests locales y plan de contingencia).
///  - `WasmRegistryBridge`: puente al Registry CosmWasm vía el precompilado
///    Wasm de Nibiru (0x802) — conserva los ingresos x/devgas.
interface IComplianceRegistry {
    /// @notice ¿Es `root` una raíz aceptable? (vigente, o la anterior dentro
    /// de la ventana de gracia tras una rotación).
    function isValidRoot(bytes32 root) external view returns (bool);

    /// @notice Raíz de Merkle vigente publicada por el emisor KYC.
    function currentRoot() external view returns (bytes32);

    /// @notice Época vigente. El nullifier es `H(secret_id, epoch)`, de un solo
    /// uso por época.
    function currentEpoch() external view returns (uint64);

    /// @notice ¿Fue consumido ya este nullifier?
    function isNullifierUsed(bytes32 nullifier) external view returns (bool);

    /// @notice Consume un nullifier. Revierte si ya fue usado o la época no es
    /// la vigente. Solo invocable por el Gateway autorizado.
    function consumeNullifier(bytes32 nullifier, uint64 epoch) external;
}
