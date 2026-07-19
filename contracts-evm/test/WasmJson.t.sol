// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {WasmJson} from "../src/libs/WasmJson.sol";

contract WasmJsonHarness {
    function toHexString(bytes32 v) external pure returns (string memory) {
        return WasmJson.toHexString(v);
    }

    function toDecimalString(uint64 v) external pure returns (string memory) {
        return WasmJson.toDecimalString(v);
    }

    function parseHex32(bytes memory r) external pure returns (bytes32) {
        return WasmJson.parseHex32(r);
    }

    function parseBool(bytes memory r) external pure returns (bool) {
        return WasmJson.parseBool(r);
    }

    function parseUint(bytes memory r) external pure returns (uint256) {
        return WasmJson.parseUint(r);
    }
}

contract WasmJsonTest is Test {
    WasmJsonHarness internal lib;

    function setUp() public {
        lib = new WasmJsonHarness();
    }

    function testFuzz_roundtripHex(bytes32 value) public view {
        string memory hexStr = lib.toHexString(value);
        // Envuelto como respuesta JSON del contrato Wasm.
        bytes memory response = bytes(string.concat('"', hexStr, '"'));
        assertEq(lib.parseHex32(response), value);
    }

    function test_toHexStringConocido() public view {
        assertEq(
            lib.toHexString(bytes32(uint256(0xdeadbeef))),
            "0x00000000000000000000000000000000000000000000000000000000deadbeef"
        );
    }

    function testFuzz_toDecimalString(uint64 v) public view {
        assertEq(lib.toDecimalString(v), vm.toString(uint256(v)));
    }

    function test_parseBool() public view {
        assertTrue(lib.parseBool(bytes("true")));
        assertTrue(lib.parseBool(bytes('{"result":true}')));
        assertFalse(lib.parseBool(bytes("false")));
        assertFalse(lib.parseBool(bytes('{"result":false}')));
        assertFalse(lib.parseBool(bytes("")));
    }

    function test_parseUint() public view {
        assertEq(lib.parseUint(bytes("7")), 7);
        assertEq(lib.parseUint(bytes('"42"')), 42);
        assertEq(lib.parseUint(bytes('{"epoch":123}')), 123);
    }

    function test_parseUintSinDigitosRevierte() public {
        vm.expectRevert();
        lib.parseUint(bytes('"sin numeros"'));
    }

    function test_parseHex32MalformadoRevierte() public {
        vm.expectRevert();
        lib.parseHex32(bytes('"0xzz"'));
    }
}
