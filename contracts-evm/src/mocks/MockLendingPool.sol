// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ILendingAdapter} from "../interfaces/ILendingAdapter.sol";

/// @notice Money market simulado para tests locales: implementa
/// `ILendingAdapter` directamente, con exchangeRate manipulable para simular
/// rendimiento (estilo Compound: shares = amount / rate).
contract MockLendingPool is ILendingAdapter {
    using SafeERC20 for IERC20;

    uint256 private constant WAD = 1e18;

    /// @notice exchangeRate por activo en WAD (1e18 = 1:1).
    mapping(address asset => uint256) public exchangeRate;
    mapping(address asset => uint256) public totalShares;

    /// @notice Simula rendimiento acumulado subiendo el exchangeRate.
    function setExchangeRate(address asset, uint256 newRate) external {
        exchangeRate[asset] = newRate;
    }

    function _rate(address asset) internal view returns (uint256) {
        uint256 r = exchangeRate[asset];
        return r == 0 ? WAD : r;
    }

    function deposit(address asset, uint256 amount) external returns (uint256 shares) {
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);
        shares = amount * WAD / _rate(asset);
        totalShares[asset] += shares;
    }

    function withdraw(address asset, uint256 shares, address to)
        external
        returns (uint256 amount)
    {
        amount = shares * _rate(asset) / WAD;
        totalShares[asset] -= shares;
        IERC20(asset).safeTransfer(to, amount);
    }

    function underlyingBalance(address asset, uint256 shares) external view returns (uint256) {
        return shares * _rate(asset) / WAD;
    }

    function borrowBalance(address) external pure returns (uint256) {
        return 0;
    }
}
