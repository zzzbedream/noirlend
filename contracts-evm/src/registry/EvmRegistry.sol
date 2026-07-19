// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IComplianceRegistry} from "../interfaces/IComplianceRegistry.sol";

/// @title EvmRegistry
/// @notice Implementación EVM-nativa del registro de cumplimiento. Cumple dos
/// papeles: (1) registro para tests locales/anvil, y (2) plan de contingencia
/// documentado en architecture.md si la interop EVM→Wasm no resulta atómica
/// (se sacrifica x/devgas y se activa el fee propio del Router).
contract EvmRegistry is AccessControl, IComplianceRegistry {
    /// @notice Rol del emisor KYC: rota la raíz y avanza la época.
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    /// @notice Rol del Gateway: único autorizado a consumir nullifiers.
    bytes32 public constant GATEWAY_ROLE = keccak256("GATEWAY_ROLE");

    /// @notice Ventana de gracia de la raíz anterior tras una rotación, para
    /// no revertir pruebas generadas segundos antes del cambio.
    uint256 public constant ROOT_GRACE_PERIOD = 1 hours;

    bytes32 private _root;
    bytes32 private _previousRoot;
    uint256 private _previousRootValidUntil;
    uint64 private _epoch;
    mapping(bytes32 nullifier => uint64 epochUsed) private _usedAt;
    mapping(bytes32 nullifier => bool used) private _used;

    event RootUpdated(bytes32 indexed newRoot, bytes32 indexed previousRoot, uint256 graceUntil);
    event EpochAdvanced(uint64 indexed newEpoch);
    event NullifierConsumed(bytes32 indexed nullifier, uint64 indexed epoch);

    error ZeroRoot();
    error WrongEpoch(uint64 provided, uint64 current);
    error NullifierAlreadyUsed(bytes32 nullifier);

    constructor(address admin, address issuer, bytes32 initialRoot, uint64 initialEpoch) {
        if (initialRoot == bytes32(0)) revert ZeroRoot();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, issuer);
        _root = initialRoot;
        _epoch = initialEpoch;
        emit RootUpdated(initialRoot, bytes32(0), 0);
    }

    // ── Emisor KYC ───────────────────────────────────────────────────

    /// @notice Rota la raíz de Merkle. La anterior sigue siendo válida durante
    /// `ROOT_GRACE_PERIOD` para pruebas en vuelo.
    function updateMerkleRoot(bytes32 newRoot) external onlyRole(ISSUER_ROLE) {
        if (newRoot == bytes32(0)) revert ZeroRoot();
        _previousRoot = _root;
        _previousRootValidUntil = block.timestamp + ROOT_GRACE_PERIOD;
        _root = newRoot;
        emit RootUpdated(newRoot, _previousRoot, _previousRootValidUntil);
    }

    /// @notice Avanza la época. Los nullifiers son de un solo uso por época,
    /// así que esto rehabilita a las credenciales para una nueva operación.
    function advanceEpoch() external onlyRole(ISSUER_ROLE) {
        _epoch += 1;
        emit EpochAdvanced(_epoch);
    }

    // ── IComplianceRegistry ─────────────────────────────────────────

    /// @inheritdoc IComplianceRegistry
    function isValidRoot(bytes32 root) public view returns (bool) {
        if (root == _root) return true;
        return root == _previousRoot && root != bytes32(0)
            && block.timestamp <= _previousRootValidUntil;
    }

    /// @inheritdoc IComplianceRegistry
    function currentRoot() external view returns (bytes32) {
        return _root;
    }

    /// @inheritdoc IComplianceRegistry
    function currentEpoch() external view returns (uint64) {
        return _epoch;
    }

    /// @inheritdoc IComplianceRegistry
    function isNullifierUsed(bytes32 nullifier) external view returns (bool) {
        return _used[nullifier];
    }

    /// @inheritdoc IComplianceRegistry
    function consumeNullifier(bytes32 nullifier, uint64 epoch)
        external
        onlyRole(GATEWAY_ROLE)
    {
        if (epoch != _epoch) revert WrongEpoch(epoch, _epoch);
        if (_used[nullifier]) revert NullifierAlreadyUsed(nullifier);
        _used[nullifier] = true;
        _usedAt[nullifier] = epoch;
        emit NullifierConsumed(nullifier, epoch);
    }

    /// @notice Época en la que se consumió un nullifier (0 si no se usó).
    function nullifierEpoch(bytes32 nullifier) external view returns (uint64) {
        return _usedAt[nullifier];
    }
}
