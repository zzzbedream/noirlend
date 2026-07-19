// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IComplianceRegistry} from "../interfaces/IComplianceRegistry.sol";
import {IWasm} from "../vendor/nibiru/Wasm.sol";
import {INibiruEvm} from "../vendor/nibiru/NibiruEvmUtils.sol";
import {WasmJson} from "../libs/WasmJson.sol";

/// @title WasmRegistryBridge
/// @notice Implementación MultiVM de `IComplianceRegistry`: delega el estado
/// canónico (raíz, épocas, nullifiers) en el Registry CosmWasm de NoirLend a
/// través del precompilado Wasm de Nibiru (0x0000...0802). Así el estado de
/// cumplimiento vive en la Wasm VM — donde el módulo x/devgas devuelve el 50%
/// de las fees de ejecución a la tesorería de NoirLend.
///
/// @dev Puntos que valida el spike de Testnet (Fase E, supuesto A2 del PRD):
///  1. Atomicidad: si `consumeNullifier` (Wasm) tiene éxito pero el depósito
///     posterior revierte, toda la tx EVM+Wasm debe revertir junta.
///  2. Autenticación: el Registry Wasm ve como sender la dirección bech32
///     derivada de ESTE contrato — su Config.gateway debe apuntar aquí.
///  3. Gas del salto EVM→Wasm por operación.
/// Contingencia si falla: `EvmRegistry` (swap vía `Gateway.setRegistry`).
contract WasmRegistryBridge is AccessControl, IComplianceRegistry {
    using WasmJson for *;

    bytes32 public constant GATEWAY_ROLE = keccak256("GATEWAY_ROLE");

    IWasm public constant WASM = IWasm(0x0000000000000000000000000000000000000802);

    /// @notice Dirección bech32 (nibi1...) del Registry CosmWasm.
    string public registryAddr;

    event RegistryAddrUpdated(string registryAddr);
    event NullifierForwarded(bytes32 indexed nullifier, uint64 indexed epoch);

    error EmptyRegistryAddr();

    constructor(address admin, string memory registryAddr_) {
        if (bytes(registryAddr_).length == 0) revert EmptyRegistryAddr();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        registryAddr = registryAddr_;
        emit RegistryAddrUpdated(registryAddr_);
    }

    function setRegistryAddr(string calldata newAddr) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bytes(newAddr).length == 0) revert EmptyRegistryAddr();
        registryAddr = newAddr;
        emit RegistryAddrUpdated(newAddr);
    }

    // ── IComplianceRegistry (lecturas vía WasmQuery::Smart) ─────────

    /// @inheritdoc IComplianceRegistry
    function isValidRoot(bytes32 root) external view returns (bool) {
        bytes memory response = WASM.query(
            registryAddr,
            bytes(
                string.concat(
                    '{"is_valid_root":{"root":"', WasmJson.toHexString(root), '"}}'
                )
            )
        );
        return WasmJson.parseBool(response);
    }

    /// @inheritdoc IComplianceRegistry
    function currentRoot() external view returns (bytes32) {
        bytes memory response = WASM.query(registryAddr, bytes('{"current_root":{}}'));
        return WasmJson.parseHex32(response);
    }

    /// @inheritdoc IComplianceRegistry
    function currentEpoch() external view returns (uint64) {
        bytes memory response = WASM.query(registryAddr, bytes('{"current_epoch":{}}'));
        return uint64(WasmJson.parseUint(response));
    }

    /// @inheritdoc IComplianceRegistry
    function isNullifierUsed(bytes32 nullifier) external view returns (bool) {
        bytes memory response = WASM.query(
            registryAddr,
            bytes(
                string.concat(
                    '{"is_nullifier_used":{"nullifier":"',
                    WasmJson.toHexString(nullifier),
                    '"}}'
                )
            )
        );
        return WasmJson.parseBool(response);
    }

    // ── Escritura (MsgExecuteContract vía precompile) ───────────────

    /// @inheritdoc IComplianceRegistry
    /// @dev El Registry Wasm revierte si el nullifier ya fue usado o la época
    /// no es la vigente — el revert se propaga y aborta toda la tx EVM.
    function consumeNullifier(bytes32 nullifier, uint64 epoch)
        external
        onlyRole(GATEWAY_ROLE)
    {
        INibiruEvm.BankCoin[] memory funds = new INibiruEvm.BankCoin[](0);
        // Éxito == no-revert; la respuesta JSON del execute no aporta nada aquí.
        // slither-disable-next-line unused-return
        WASM.execute(
            registryAddr,
            bytes(
                string.concat(
                    '{"consume_nullifier":{"nullifier":"',
                    WasmJson.toHexString(nullifier),
                    '","epoch":',
                    WasmJson.toDecimalString(epoch),
                    "}}"
                )
            ),
            funds
        );
        emit NullifierForwarded(nullifier, epoch);
    }
}
