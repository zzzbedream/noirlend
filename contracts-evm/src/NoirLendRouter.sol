// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ILendingAdapter} from "./interfaces/ILendingAdapter.sol";
import {IOracle} from "./vendor/nibiru/IOracle.sol";

/// @title NoirLendRouter
/// @notice Enruta el capital verificado hacia el money market destino
/// (LayerBank vía adapter) y lleva la contabilidad de posiciones por
/// institución. Los precios provienen del oráculo nativo de Nibiru
/// (precompilado 0x801, formato ChainLink) con chequeo de staleness.
/// @dev Solo el Gateway puede mover posiciones. El Router nunca es llamado
/// directamente por usuarios finales.
contract NoirLendRouter is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant GATEWAY_ROLE = keccak256("GATEWAY_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @notice Health Factor mínimo (en WAD) para permitir retiros cuando
    /// exista deuda. Con deuda cero el HF es infinito y no aplica.
    uint256 public constant MIN_HEALTH_FACTOR = 1e18;
    uint256 private constant WAD = 1e18;

    struct AssetConfig {
        bool enabled;
        /// @dev Cap de depósitos totales en unidades del subyacente (0 = sin cap).
        uint128 depositCap;
        /// @dev Par del oráculo de Nibiru, p. ej. "uusdc:uusd".
        string oraclePair;
        /// @dev Antigüedad máxima aceptable del precio, en segundos.
        uint32 maxPriceStaleness;
        /// @dev Factor de liquidación en WAD (p. ej. 0.85e18) para el HF.
        uint64 liquidationFactor;
    }

    ILendingAdapter public adapter;
    IOracle public oracle;

    mapping(address asset => AssetConfig) public assetConfig;
    /// @notice Participaciones del adapter por institución y activo.
    mapping(address user => mapping(address asset => uint256)) public positionShares;
    /// @notice Principal depositado por institución y activo (para caps y métricas).
    mapping(address user => mapping(address asset => uint256)) public principalOf;
    mapping(address asset => uint256) public totalPrincipal;

    event AssetConfigured(
        address indexed asset, bool enabled, uint128 depositCap, string oraclePair
    );
    event AdapterUpdated(address indexed adapter);
    event OracleUpdated(address indexed oracle);
    event Deposited(
        address indexed user, address indexed asset, uint256 amount, uint256 shares
    );
    event Withdrawn(
        address indexed user,
        address indexed asset,
        uint256 shares,
        uint256 amount,
        address indexed to
    );

    error AssetNotEnabled(address asset);
    error DepositCapExceeded(address asset, uint256 attempted, uint256 cap);
    error StalePrice(address asset, uint256 updatedAt, uint256 maxStaleness);
    error InvalidPrice(address asset, int256 answer);
    error InsufficientShares(uint256 requested, uint256 available);
    error HealthFactorTooLow(uint256 healthFactor);
    error ZeroAddress();
    error ZeroAmount();

    constructor(address admin, ILendingAdapter adapter_, IOracle oracle_) {
        if (address(adapter_) == address(0) || address(oracle_) == address(0)) {
            revert ZeroAddress();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        adapter = adapter_;
        oracle = oracle_;
        emit AdapterUpdated(address(adapter_));
        emit OracleUpdated(address(oracle_));
    }

    // ── Administración ───────────────────────────────────────────────

    function configureAsset(
        address asset,
        bool enabled,
        uint128 depositCap,
        string calldata oraclePair,
        uint32 maxPriceStaleness,
        uint64 liquidationFactor
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (asset == address(0)) revert ZeroAddress();
        assetConfig[asset] = AssetConfig({
            enabled: enabled,
            depositCap: depositCap,
            oraclePair: oraclePair,
            maxPriceStaleness: maxPriceStaleness,
            liquidationFactor: liquidationFactor
        });
        emit AssetConfigured(asset, enabled, depositCap, oraclePair);
    }

    function setAdapter(ILendingAdapter newAdapter) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (address(newAdapter) == address(0)) revert ZeroAddress();
        adapter = newAdapter;
        emit AdapterUpdated(address(newAdapter));
    }

    function setOracle(IOracle newOracle) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (address(newOracle) == address(0)) revert ZeroAddress();
        oracle = newOracle;
        emit OracleUpdated(address(newOracle));
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ── Flujo de capital (solo Gateway) ─────────────────────────────

    /// @notice Deposita capital ya verificado. El Gateway transfirió antes los
    /// fondos a este contrato; aquí se empujan al money market.
    function deposit(address user, address asset, uint256 amount)
        external
        onlyRole(GATEWAY_ROLE)
        nonReentrant
        whenNotPaused
        returns (uint256 shares)
    {
        if (amount == 0) revert ZeroAmount();
        AssetConfig memory config = assetConfig[asset];
        if (!config.enabled) revert AssetNotEnabled(asset);
        if (config.depositCap != 0 && totalPrincipal[asset] + amount > config.depositCap) {
            revert DepositCapExceeded(asset, totalPrincipal[asset] + amount, config.depositCap);
        }
        _requireFreshPrice(asset, config);

        // Effects primero (CEI): el principal se conoce antes de la llamada.
        principalOf[user][asset] += amount;
        totalPrincipal[asset] += amount;

        IERC20(asset).forceApprove(address(adapter), amount);
        shares = adapter.deposit(asset, amount);

        // Las shares dependen del retorno del adapter (confiable: lo fija el
        // admin) y la función es nonReentrant + onlyRole(GATEWAY_ROLE).
        // slither-disable-next-line reentrancy-no-eth
        positionShares[user][asset] += shares;
        emit Deposited(user, asset, amount, shares);
    }

    /// @notice Retira `shares` de la posición de `user` hacia `to`.
    /// @dev Sin `whenNotPaused` deliberadamente: el capital institucional nunca
    /// queda cautivo por una pausa (ver runbook).
    function withdraw(address user, address asset, uint256 shares, address to)
        external
        onlyRole(GATEWAY_ROLE)
        nonReentrant
        returns (uint256 amount)
    {
        if (shares == 0) revert ZeroAmount();
        uint256 userShares = positionShares[user][asset];
        if (shares > userShares) revert InsufficientShares(shares, userShares);

        uint256 healthFactorAfter = _healthFactorAfterWithdraw(asset, shares);
        if (healthFactorAfter < MIN_HEALTH_FACTOR) {
            revert HealthFactorTooLow(healthFactorAfter);
        }

        // Reducción proporcional del principal (el excedente es rendimiento).
        uint256 principal = principalOf[user][asset];
        uint256 principalReduction = principal * shares / userShares;
        positionShares[user][asset] = userShares - shares;
        principalOf[user][asset] = principal - principalReduction;
        totalPrincipal[asset] -= principalReduction;

        amount = adapter.withdraw(asset, shares, to);
        emit Withdrawn(user, asset, shares, amount, to);
    }

    // ── Vistas ───────────────────────────────────────────────────────

    /// @notice Valor actual (subyacente) de la posición de una institución.
    function positionValue(address user, address asset) external view returns (uint256) {
        return adapter.underlyingBalance(asset, positionShares[user][asset]);
    }

    /// @notice Health Factor global del activo:
    /// HF = valorColateral × factorLiquidación / deudaTotal (WAD).
    /// Sin deuda (MVP supply-only) devuelve `type(uint256).max`.
    function healthFactor(address asset) public view returns (uint256) {
        uint256 debt = adapter.borrowBalance(asset);
        if (debt == 0) return type(uint256).max;
        AssetConfig memory config = assetConfig[asset];
        uint256 collateral = adapter.underlyingBalance(
            asset, positionShares[address(this)][asset]
        );
        return collateral * config.liquidationFactor / debt;
    }

    /// @notice Precio del oráculo nativo (formato ChainLink) para un activo.
    function assetPrice(address asset) external view returns (int256 answer, uint256 updatedAt) {
        AssetConfig memory config = assetConfig[asset];
        if (!config.enabled) revert AssetNotEnabled(asset);
        // slither-disable-next-line unused-return — solo answer/updatedAt importan
        (, answer,, updatedAt,) = oracle.chainLinkLatestRoundData(config.oraclePair);
    }

    // ── Internas ─────────────────────────────────────────────────────

    function _requireFreshPrice(address asset, AssetConfig memory config) internal view {
        // Par vacío ⇒ activo sin feed (p. ej. USDC de prueba en Testnet donde
        // el módulo x/oracle aún no publica ese par). Mainnet exige par real.
        if (bytes(config.oraclePair).length == 0) return;
        // slither-disable-next-line unused-return — solo answer/updatedAt importan
        (, int256 answer,, uint256 updatedAt,) =
            oracle.chainLinkLatestRoundData(config.oraclePair);
        if (answer <= 0) revert InvalidPrice(asset, answer);
        if (
            config.maxPriceStaleness != 0
                && block.timestamp > updatedAt + config.maxPriceStaleness
        ) {
            revert StalePrice(asset, updatedAt, config.maxPriceStaleness);
        }
    }

    function _healthFactorAfterWithdraw(address asset, uint256 /*shares*/ )
        internal
        view
        returns (uint256)
    {
        // MVP supply-only: sin deuda el retiro no puede degradar el HF.
        // Cuando se habilite borrowing, aquí se simula el HF post-retiro.
        return healthFactor(asset);
    }
}
