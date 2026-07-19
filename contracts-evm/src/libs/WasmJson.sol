// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @title WasmJson
/// @notice Utilidades mínimas para hablar JSON con el Registry CosmWasm a
/// través del precompilado Wasm de Nibiru (0x802). Los mensajes de query del
/// Registry están diseñados para que sus respuestas sean triviales de parsear
/// desde Solidity (hex fijo, booleanos y enteros planos).
library WasmJson {
    bytes16 private constant HEX_DIGITS = "0123456789abcdef";

    error MalformedHexResponse(bytes response);
    error MalformedUintResponse(bytes response);

    /// @notice bytes32 → "0x<64 hex minúsculas>".
    function toHexString(bytes32 value) internal pure returns (string memory) {
        bytes memory buffer = new bytes(66);
        buffer[0] = "0";
        buffer[1] = "x";
        for (uint256 i = 0; i < 32; i++) {
            buffer[2 + i * 2] = HEX_DIGITS[uint8(value[i]) >> 4];
            buffer[3 + i * 2] = HEX_DIGITS[uint8(value[i]) & 0x0f];
        }
        return string(buffer);
    }

    /// @notice uint64 → decimal ASCII.
    function toDecimalString(uint64 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint64 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    /// @notice Extrae el primer literal `0x` + 64 hex de una respuesta JSON
    /// (p. ej. `"0xabc...def"`).
    function parseHex32(bytes memory response) internal pure returns (bytes32 result) {
        uint256 len = response.length;
        for (uint256 i = 0; i + 65 < len; i++) {
            if (response[i] == "0" && response[i + 1] == "x") {
                uint256 value = 0;
                for (uint256 j = 0; j < 64; j++) {
                    uint256 digit = _hexDigit(response[i + 2 + j]);
                    if (digit == type(uint256).max) revert MalformedHexResponse(response);
                    value = (value << 4) | digit;
                }
                return bytes32(value);
            }
        }
        revert MalformedHexResponse(response);
    }

    /// @notice ¿La respuesta JSON contiene el literal `true`?
    function parseBool(bytes memory response) internal pure returns (bool) {
        uint256 len = response.length;
        for (uint256 i = 0; i + 3 < len; i++) {
            if (
                response[i] == "t" && response[i + 1] == "r" && response[i + 2] == "u"
                    && response[i + 3] == "e"
            ) return true;
        }
        return false;
    }

    /// @notice Parsea el primer entero decimal de la respuesta (p. ej. `7`).
    function parseUint(bytes memory response) internal pure returns (uint256 value) {
        uint256 len = response.length;
        bool found = false;
        for (uint256 i = 0; i < len; i++) {
            bytes1 c = response[i];
            if (c >= "0" && c <= "9") {
                found = true;
                value = value * 10 + uint256(uint8(c) - 48);
            } else if (found) {
                break;
            }
        }
        if (!found) revert MalformedUintResponse(response);
    }

    function _hexDigit(bytes1 c) private pure returns (uint256) {
        if (c >= "0" && c <= "9") return uint8(c) - 48;
        if (c >= "a" && c <= "f") return uint8(c) - 87;
        if (c >= "A" && c <= "F") return uint8(c) - 55;
        return type(uint256).max;
    }
}
