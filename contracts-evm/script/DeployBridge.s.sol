// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {WasmRegistryBridge} from "../src/registry/WasmRegistryBridge.sol";

/// @notice Fase 2 del despliegue en testnet/mainnet: una vez instanciado el
/// Registry CosmWasm (ver docs/runbook.md), despliega el puente MultiVM y
/// deja listo el swap del Gateway.
///
/// Env requerido:
///   WASM_REGISTRY_ADDR — dirección bech32 (nibi1…) del Registry CosmWasm
///   GATEWAY_ADDR       — NoirLendGateway ya desplegado (para el rol)
///
/// Pasos posteriores (runbook):
///   1. En el Registry Wasm: SetGateway(<bech32 derivada del bridge>).
///   2. Gateway.setRegistry(bridge) — activa la ruta MultiVM (devgas).
contract DeployBridge is Script {
    function run() external {
        string memory wasmAddr = vm.envString("WASM_REGISTRY_ADDR");
        address gateway = vm.envAddress("GATEWAY_ADDR");

        vm.startBroadcast();
        WasmRegistryBridge bridge = new WasmRegistryBridge(msg.sender, wasmAddr);
        bridge.grantRole(bridge.GATEWAY_ROLE(), gateway);
        vm.stopBroadcast();

        console2.log("WasmRegistryBridge:", address(bridge));
        console2.log("Registry Wasm:", wasmAddr);
        console2.log("Siguiente paso: Gateway.setRegistry(bridge) + SetGateway en el lado Wasm");
    }
}
