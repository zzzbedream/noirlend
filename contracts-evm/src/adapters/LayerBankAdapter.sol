// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ILendingAdapter} from "../interfaces/ILendingAdapter.sol";

/// @notice Superficie mínima del Core de LayerBank (estilo Compound v2).
/// Firmas según layerbank-foundation/v2-contracts; se validan contra el
/// despliegue real de Nibiru en el spike de Testnet (Fase E) antes de Mainnet.
interface ILayerBankCore {
    function supply(address lToken, uint256 uAmount) external payable returns (uint256);
    function redeemToken(address lToken, uint256 lAmount) external returns (uint256);
}

/// @notice lToken de LayerBank (interés vía exchangeRate creciente).
interface ILToken {
    function underlying() external view returns (address);
    function balanceOf(address account) external view returns (uint256);
    function exchangeRate() external view returns (uint256);
}

/// @title LayerBankAdapter
/// @notice Adapter de producción: enruta capital de NoirLend a los pools de
/// LayerBank en Nibiru EVM. Las shares del adapter son lTokens 1:1.
contract LayerBankAdapter is AccessControl, ILendingAdapter {
    using SafeERC20 for IERC20;

    bytes32 public constant ROUTER_ROLE = keccak256("ROUTER_ROLE");

    ILayerBankCore public immutable CORE;
    mapping(address asset => address lToken) public lTokenOf;

    event MarketSet(address indexed asset, address indexed lToken);

    error ZeroAddress();
    error MarketNotSet(address asset);
    error UnderlyingMismatch(address asset, address lTokenUnderlying);

    constructor(address admin, ILayerBankCore core_) {
        if (address(core_) == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        CORE = core_;
    }

    /// @notice Mapea un activo a su mercado lToken de LayerBank.
    function setMarket(address asset, address lToken) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (asset == address(0) || lToken == address(0)) revert ZeroAddress();
        address underlying = ILToken(lToken).underlying();
        if (underlying != asset) revert UnderlyingMismatch(asset, underlying);
        lTokenOf[asset] = lToken;
        emit MarketSet(asset, lToken);
    }

    /// @inheritdoc ILendingAdapter
    function deposit(address asset, uint256 amount)
        external
        onlyRole(ROUTER_ROLE)
        returns (uint256 shares)
    {
        address lToken = _market(asset);
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);
        IERC20(asset).forceApprove(address(CORE), amount);
        uint256 balanceBefore = ILToken(lToken).balanceOf(address(this));
        // El delta de balance es más robusto que confiar en el valor de retorno.
        // slither-disable-next-line unused-return
        CORE.supply(lToken, amount);
        shares = ILToken(lToken).balanceOf(address(this)) - balanceBefore;
    }

    /// @inheritdoc ILendingAdapter
    function withdraw(address asset, uint256 shares, address to)
        external
        onlyRole(ROUTER_ROLE)
        returns (uint256 amount)
    {
        address lToken = _market(asset);
        uint256 balanceBefore = IERC20(asset).balanceOf(address(this));
        // El delta de balance es más robusto que confiar en el valor de retorno.
        // slither-disable-next-line unused-return
        CORE.redeemToken(lToken, shares);
        amount = IERC20(asset).balanceOf(address(this)) - balanceBefore;
        IERC20(asset).safeTransfer(to, amount);
    }

    /// @inheritdoc ILendingAdapter
    function underlyingBalance(address asset, uint256 shares) external view returns (uint256) {
        address lToken = _market(asset);
        // exchangeRate en WAD, convención Compound/LayerBank.
        return shares * ILToken(lToken).exchangeRate() / 1e18;
    }

    /// @inheritdoc ILendingAdapter
    /// @dev MVP supply-only: NoirLend no toma deuda en LayerBank.
    function borrowBalance(address) external pure returns (uint256) {
        return 0;
    }

    function _market(address asset) internal view returns (address lToken) {
        lToken = lTokenOf[asset];
        if (lToken == address(0)) revert MarketNotSet(asset);
    }
}
