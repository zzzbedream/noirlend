// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";

/// @notice Base de test que carga las pruebas ZK REALES generadas por
/// `pnpm gen:fixtures` (scripts/src/gen-fixtures.ts). Las constantes espejo
/// DEBEN coincidir con las del script generador.
abstract contract ZkFixtureTest is Test {
    // ── Constantes espejo de gen-fixtures.ts ────────────────────────
    address internal constant SENDER = 0x1111111111111111111111111111111111111111;
    address internal constant ASSET_ADDR = 0x2222222222222222222222222222222222222222;
    address internal constant GATEWAY_ADDR = 0x3333333333333333333333333333333333333333;

    uint256 internal fxAmount;
    uint64 internal fxEpoch;
    bytes32 internal fxRoot;
    bytes32 internal fxNullifier;
    bytes32 internal fxBinding;
    bytes internal fxProof;
    bytes32[] internal fxPublicInputs;
    bytes internal fxProofTampered;
    bytes internal fxProofWrongAmount;
    bytes32[] internal fxPublicInputsWrongAmount;

    function _loadZkFixture() internal {
        string memory json =
            vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/kyc_deposit.json"));
        require(
            vm.parseJsonUint(json, ".chainId") == block.chainid,
            "fixture generada para otro chainid"
        );
        require(
            vm.parseJsonAddress(json, ".sender") == SENDER
                && vm.parseJsonAddress(json, ".asset") == ASSET_ADDR
                && vm.parseJsonAddress(json, ".gateway") == GATEWAY_ADDR,
            "constantes espejo desincronizadas con gen-fixtures.ts"
        );
        fxAmount = vm.parseJsonUint(json, ".amount");
        fxEpoch = uint64(vm.parseJsonUint(json, ".epoch"));
        fxRoot = vm.parseJsonBytes32(json, ".root");
        fxNullifier = vm.parseJsonBytes32(json, ".nullifier");
        fxBinding = vm.parseJsonBytes32(json, ".binding");
        fxProof = vm.parseJsonBytes(json, ".proof");
        fxPublicInputs = vm.parseJsonBytes32Array(json, ".publicInputs");
        fxProofTampered = vm.parseJsonBytes(json, ".proofTampered");
        fxProofWrongAmount = vm.parseJsonBytes(json, ".proofWrongAmount");
        fxPublicInputsWrongAmount =
            vm.parseJsonBytes32Array(json, ".publicInputsWrongAmount");
    }
}
