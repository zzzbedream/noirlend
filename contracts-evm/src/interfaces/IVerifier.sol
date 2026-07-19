// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @title IVerifier
/// @notice Interfaz del verificador UltraHonk autogenerado (src/Verifier.sol).
/// Se declara aparte para que los consumidores no dependan del contrato
/// generado (2.5k líneas) y para poder excluirlo del análisis estático.
interface IVerifier {
    function verify(bytes calldata _proof, bytes32[] calldata _publicInputs)
        external
        view
        returns (bool);
}
