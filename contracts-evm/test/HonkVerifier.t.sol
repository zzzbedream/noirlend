// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {console2} from "forge-std/console2.sol";
import {HonkVerifier} from "../src/Verifier.sol";
import {ZkFixtureTest} from "./ZkFixtureTest.sol";

/// @notice Tests del verificador UltraHonk autogenerado contra pruebas reales.
/// El test de gas alimenta el KPI de eficiencia del PRD (§6).
contract HonkVerifierTest is ZkFixtureTest {
    HonkVerifier internal verifier;

    function setUp() public {
        verifier = new HonkVerifier();
        _loadZkFixture();
    }

    function _tryVerify(bytes memory proof, bytes32[] memory inputs)
        internal
        view
        returns (bool ok)
    {
        try verifier.verify(proof, inputs) returns (bool result) {
            ok = result;
        } catch {
            ok = false;
        }
    }

    function test_pruebaValidaVerifica() public view {
        assertTrue(verifier.verify(fxProof, fxPublicInputs));
    }

    function test_gasDeVerificacion() public view {
        uint256 gasBefore = gasleft();
        bool ok = verifier.verify(fxProof, fxPublicInputs);
        uint256 gasUsed = gasBefore - gasleft();
        assertTrue(ok);
        // KPI: margen ≥ 50% respecto a un límite de bloque de 30M de gas.
        assertLt(gasUsed, 15_000_000, "verificacion excede el presupuesto de gas");
        console2.log("gas verify():", gasUsed);
    }

    function test_pruebaAdulteradaNoVerifica() public view {
        assertFalse(_tryVerify(fxProofTampered, fxPublicInputs));
    }

    function test_publicInputIncorrectoNoVerifica() public view {
        bytes32[] memory inputs = new bytes32[](4);
        inputs[0] = fxPublicInputs[0];
        inputs[1] = fxPublicInputs[1];
        inputs[2] = fxPublicInputs[2];
        inputs[3] = bytes32(uint256(fxPublicInputs[3]) ^ 1); // binding alterado
        assertFalse(_tryVerify(fxProof, inputs));
    }

    function test_nullifierAjenoNoVerifica() public view {
        bytes32[] memory inputs = new bytes32[](4);
        inputs[0] = fxPublicInputs[0];
        inputs[1] = bytes32(uint256(fxPublicInputs[1]) + 1);
        inputs[2] = fxPublicInputs[2];
        inputs[3] = fxPublicInputs[3];
        assertFalse(_tryVerify(fxProof, inputs));
    }

    function test_pruebaDeOtroMontoConInputsPropiosNoVerifica() public view {
        // La prueba wrongAmount es válida para SUS inputs, no para los nuestros.
        assertFalse(_tryVerify(fxProofWrongAmount, fxPublicInputs));
        // Y sí verifica con los suyos (sanidad del fixture).
        assertTrue(_tryVerify(fxProofWrongAmount, fxPublicInputsWrongAmount));
    }
}
