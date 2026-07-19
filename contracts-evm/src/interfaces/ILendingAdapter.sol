// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @title ILendingAdapter
/// @notice Abstracción del money market destino. NoirLend NO construye lending:
/// enruta capital a protocolos existentes (LayerBank en Nibiru) detrás de esta
/// interfaz, con un mock local para tests.
interface ILendingAdapter {
    /// @notice Deposita `amount` del `asset` en el money market subyacente.
    /// El adapter hace pull de los fondos desde el llamante (Router).
    /// @return shares Participaciones internas que representan el depósito.
    function deposit(address asset, uint256 amount) external returns (uint256 shares);

    /// @notice Redime `shares` y envía el subyacente resultante a `to`.
    /// @return amount Cantidad de subyacente efectivamente retirada.
    function withdraw(address asset, uint256 shares, address to) external returns (uint256 amount);

    /// @notice Valor actual en subyacente de `shares` del `asset`.
    function underlyingBalance(address asset, uint256 shares) external view returns (uint256);

    /// @notice Deuda del adapter en el money market para `asset` (0 en el MVP
    /// supply-only; alimenta el Health Factor del Router).
    function borrowBalance(address asset) external view returns (uint256);
}
