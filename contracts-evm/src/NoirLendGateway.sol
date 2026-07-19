// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IVerifier} from "./interfaces/IVerifier.sol";
import {IComplianceRegistry} from "./interfaces/IComplianceRegistry.sol";
import {NoirLendRouter} from "./NoirLendRouter.sol";

/// @title NoirLendGateway
/// @notice Puerta de entrada única de NoirLend: una institución demuestra con
/// una prueba UltraHonk (circuito Noir `kyc_membership`) que pertenece a la
/// lista blanca KYC del emisor — sin revelar su identidad — y su capital se
/// enruta atómicamente al money market destino.
///
/// Diseño de seguridad:
///  - La prueba queda ligada a `(msg.sender, asset, amount, chainid, gateway)`
///    vía el public input `action_binding` ⇒ imposible reutilizarla en otra
///    transacción, monto, cadena o despliegue (anti-replay / front-running).
///  - El nullifier `H(secret_id, epoch)` se consume ANTES de mover fondos
///    (checks-effects-interactions) ⇒ una credencial, una operación por época.
///  - Los retiros solo regresan a la dirección que probó cumplimiento y
///    funcionan incluso en pausa (el capital nunca queda cautivo).
contract NoirLendGateway is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Verificador UltraHonk autogenerado por Noir (BN254, keccak).
    IVerifier public immutable VERIFIER;
    /// @notice Router que custodia el flujo hacia LayerBank.
    NoirLendRouter public immutable ROUTER;
    /// @notice Registro de cumplimiento (raíz, épocas, nullifiers).
    IComplianceRegistry public registry;

    event RegistryUpdated(address indexed registry);
    event ProofVerified(
        address indexed depositor,
        bytes32 indexed nullifier,
        uint64 indexed epoch,
        bytes32 merkleRoot
    );
    event DepositRouted(
        address indexed depositor, address indexed asset, uint256 amount, uint256 shares
    );
    event WithdrawalRouted(
        address indexed depositor, address indexed asset, uint256 shares, uint256 amount
    );

    error ZeroAddress();
    error ZeroAmount();
    error StaleRoot(bytes32 provided);
    error WrongEpoch(uint64 provided, uint64 current);
    error InvalidProof();

    constructor(
        address admin,
        IVerifier verifier_,
        NoirLendRouter router_,
        IComplianceRegistry registry_
    ) {
        if (
            address(verifier_) == address(0) || address(router_) == address(0)
                || address(registry_) == address(0)
        ) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        VERIFIER = verifier_;
        ROUTER = router_;
        registry = registry_;
        emit RegistryUpdated(address(registry_));
    }

    // ── Administración ───────────────────────────────────────────────

    /// @notice Cambia la implementación del registro (p. ej. contingencia
    /// EvmRegistry ↔ WasmRegistryBridge). Restringido al admin (multisig).
    function setRegistry(IComplianceRegistry newRegistry)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (address(newRegistry) == address(0)) revert ZeroAddress();
        registry = newRegistry;
        emit RegistryUpdated(address(newRegistry));
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ── Flujo institucional ─────────────────────────────────────────

    /// @notice Deposita capital demostrando membresía KYC con una prueba ZK.
    /// @param proof Prueba UltraHonk generada client-side (bb.js).
    /// @param merkleRoot Raíz del árbol del emisor contra la que se probó.
    /// @param nullifier `H(secret_id, epoch)` — se consume en esta tx.
    /// @param epoch Época vigente del registro.
    /// @param asset Token ERC-20 a depositar (p. ej. USDC).
    /// @param amount Monto a depositar.
    function depositWithProof(
        bytes calldata proof,
        bytes32 merkleRoot,
        bytes32 nullifier,
        uint64 epoch,
        address asset,
        uint256 amount
    ) external nonReentrant whenNotPaused returns (uint256 shares) {
        if (asset == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();

        // ── Checks ──
        if (!registry.isValidRoot(merkleRoot)) revert StaleRoot(merkleRoot);
        uint64 currentEpoch = registry.currentEpoch();
        if (epoch != currentEpoch) revert WrongEpoch(epoch, currentEpoch);

        bytes32[] memory publicInputs = new bytes32[](4);
        publicInputs[0] = merkleRoot;
        publicInputs[1] = nullifier;
        publicInputs[2] = bytes32(uint256(epoch));
        publicInputs[3] = bytes32(_actionBinding(msg.sender, asset, amount));
        if (!VERIFIER.verify(proof, publicInputs)) revert InvalidProof();

        // ── Effects ──
        // Consume el nullifier antes de cualquier movimiento de fondos.
        // Revierte con NullifierAlreadyUsed/WrongEpoch si corresponde.
        registry.consumeNullifier(nullifier, epoch);
        emit ProofVerified(msg.sender, nullifier, epoch, merkleRoot);

        // ── Interactions ──
        IERC20(asset).safeTransferFrom(msg.sender, address(ROUTER), amount);
        shares = ROUTER.deposit(msg.sender, asset, amount);
        emit DepositRouted(msg.sender, asset, amount, shares);
    }

    /// @notice Retira participaciones de la posición propia. Los fondos SOLO
    /// pueden volver a la dirección que probó cumplimiento (`msg.sender`).
    /// @dev Deliberadamente sin `whenNotPaused` — ver nota de diseño arriba.
    function withdraw(address asset, uint256 shares)
        external
        nonReentrant
        returns (uint256 amount)
    {
        if (shares == 0) revert ZeroAmount();
        amount = ROUTER.withdraw(msg.sender, asset, shares, msg.sender);
        emit WithdrawalRouted(msg.sender, asset, shares, amount);
    }

    // ── Vistas ───────────────────────────────────────────────────────

    /// @notice Binding que el circuito exige como input público — espejo de
    /// `actionBinding()` en scripts/src/zk.ts. El shift de 8 bits encaja el
    /// hash en el campo BN254 (248 < 254 bits).
    function actionBindingFor(address depositor, address asset, uint256 amount)
        external
        view
        returns (uint256)
    {
        return _actionBinding(depositor, asset, amount);
    }

    function _actionBinding(address depositor, address asset, uint256 amount)
        internal
        view
        returns (uint256)
    {
        return uint256(
            keccak256(abi.encode(depositor, asset, amount, block.chainid, address(this)))
        ) >> 8;
    }
}
