// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EvmRegistry} from "../src/registry/EvmRegistry.sol";

contract EvmRegistryTest is Test {
    bytes32 internal constant ROOT = bytes32(uint256(0xaaaa));
    bytes32 internal constant ROOT2 = bytes32(uint256(0xbbbb));
    uint64 internal constant EPOCH = 1;

    EvmRegistry internal registry;
    address internal issuer = makeAddr("issuer");
    address internal gateway = makeAddr("gateway");

    function setUp() public {
        registry = new EvmRegistry(address(this), issuer, ROOT, EPOCH);
        registry.grantRole(registry.GATEWAY_ROLE(), gateway);
    }

    function test_estadoInicial() public view {
        assertEq(registry.currentRoot(), ROOT);
        assertEq(registry.currentEpoch(), EPOCH);
        assertTrue(registry.isValidRoot(ROOT));
        assertFalse(registry.isValidRoot(ROOT2));
    }

    function test_raizCeroEnConstructorRevierte() public {
        vm.expectRevert(EvmRegistry.ZeroRoot.selector);
        new EvmRegistry(address(this), issuer, bytes32(0), EPOCH);
    }

    // ── Rotación de raíz ────────────────────────────────────────────

    function test_soloElEmisorRotaLaRaiz() public {
        vm.expectRevert();
        registry.updateMerkleRoot(ROOT2);

        vm.prank(issuer);
        registry.updateMerkleRoot(ROOT2);
        assertEq(registry.currentRoot(), ROOT2);
    }

    function test_raizCeroEnRotacionRevierte() public {
        vm.prank(issuer);
        vm.expectRevert(EvmRegistry.ZeroRoot.selector);
        registry.updateMerkleRoot(bytes32(0));
    }

    function test_ventanaDeGraciaDeLaRaizAnterior() public {
        vm.prank(issuer);
        registry.updateMerkleRoot(ROOT2);

        // Dentro de la ventana: ambas raíces valen.
        assertTrue(registry.isValidRoot(ROOT2));
        assertTrue(registry.isValidRoot(ROOT));

        // Justo al borde sigue valiendo; pasada la ventana, no.
        vm.warp(block.timestamp + registry.ROOT_GRACE_PERIOD());
        assertTrue(registry.isValidRoot(ROOT));
        vm.warp(block.timestamp + 1);
        assertFalse(registry.isValidRoot(ROOT));
        assertTrue(registry.isValidRoot(ROOT2));
    }

    // ── Épocas ───────────────────────────────────────────────────────

    function test_soloElEmisorAvanzaLaEpoca() public {
        vm.expectRevert();
        registry.advanceEpoch();

        vm.prank(issuer);
        registry.advanceEpoch();
        assertEq(registry.currentEpoch(), EPOCH + 1);
    }

    // ── Nullifiers ───────────────────────────────────────────────────

    function test_soloElGatewayConsume() public {
        vm.expectRevert();
        registry.consumeNullifier(bytes32(uint256(1)), EPOCH);
    }

    function test_consumoYDobleConsumo(bytes32 nullifier) public {
        vm.prank(gateway);
        registry.consumeNullifier(nullifier, EPOCH);
        assertTrue(registry.isNullifierUsed(nullifier));
        assertEq(registry.nullifierEpoch(nullifier), EPOCH);

        vm.prank(gateway);
        vm.expectRevert(
            abi.encodeWithSelector(EvmRegistry.NullifierAlreadyUsed.selector, nullifier)
        );
        registry.consumeNullifier(nullifier, EPOCH);
    }

    function test_epocaIncorrectaAlConsumirRevierte() public {
        vm.prank(gateway);
        vm.expectRevert(
            abi.encodeWithSelector(EvmRegistry.WrongEpoch.selector, EPOCH + 5, EPOCH)
        );
        registry.consumeNullifier(bytes32(uint256(1)), EPOCH + 5);
    }

    function testFuzz_nullifiersIndependientes(bytes32 a, bytes32 b) public {
        vm.assume(a != b);
        vm.startPrank(gateway);
        registry.consumeNullifier(a, EPOCH);
        assertFalse(registry.isNullifierUsed(b));
        registry.consumeNullifier(b, EPOCH);
        vm.stopPrank();
        assertTrue(registry.isNullifierUsed(a));
        assertTrue(registry.isNullifierUsed(b));
    }
}
