// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {HonkVerifier} from "../src/Verifier.sol";
import {NoirLendGateway} from "../src/NoirLendGateway.sol";
import {NoirLendRouter} from "../src/NoirLendRouter.sol";
import {EvmRegistry} from "../src/registry/EvmRegistry.sol";
import {IComplianceRegistry} from "../src/interfaces/IComplianceRegistry.sol";
import {IVerifier} from "../src/interfaces/IVerifier.sol";
import {IOracle} from "../src/vendor/nibiru/IOracle.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockLendingPool} from "../src/mocks/MockLendingPool.sol";

/// @notice Despliegue en Nibiru Testnet-2 (EVM testnet-2, chain id 6911 — verificado contra el RPC en vivo).
///
/// Decisiones de testnet (documentadas en docs/runbook.md):
///  - USDC de prueba propio (MockERC20) — no hay USDC canónico en testnet.
///  - MockLendingPool como money market hasta validar los pools de LayerBank
///    en testnet (spike A1 del PRD); swap vía Router.setAdapter.
///  - Oráculo: precompilado REAL 0x…0801. El asset de prueba se configura sin
///    par (chequeo omitido) hasta confirmar qué pares publica el testnet;
///    la integración se demuestra vía Router.assetPrice con par real.
///  - Registro: EvmRegistry primero (contingencia operativa); el swap al
///    WasmRegistryBridge ocurre tras el spike de interop (Gateway.setRegistry).
///
/// Env requerido: ROSTER_ROOT, y la clave via --private-key/$DEPLOYER_PRIVATE_KEY.
contract DeployTestnet is Script {
    IOracle internal constant ORACLE_PRECOMPILE =
        IOracle(0x0000000000000000000000000000000000000801);

    function run() external {
        bytes32 root = vm.envBytes32("ROSTER_ROOT");

        vm.startBroadcast();
        address admin = msg.sender;

        MockERC20 usdc = new MockERC20("NoirLend Test USD", "nUSD", 6);
        MockLendingPool pool = new MockLendingPool();

        HonkVerifier verifier = new HonkVerifier();
        NoirLendRouter router = new NoirLendRouter(admin, pool, ORACLE_PRECOMPILE);
        EvmRegistry registry = new EvmRegistry(admin, admin, root, 1);
        NoirLendGateway gateway = new NoirLendGateway(
            admin, IVerifier(address(verifier)), router, IComplianceRegistry(address(registry))
        );

        router.grantRole(router.GATEWAY_ROLE(), address(gateway));
        registry.grantRole(registry.GATEWAY_ROLE(), address(gateway));
        // Par vacío: sin feed para el USD de prueba (ver nota arriba).
        router.configureAsset(address(usdc), true, 0, "", 0, 0.85e18);

        usdc.mint(admin, 1_000_000e6);

        vm.stopBroadcast();

        string memory json = string.concat(
            '{"chainId":', vm.toString(block.chainid), ',',
            '"gateway":"', vm.toString(address(gateway)),
            '","router":"', vm.toString(address(router)),
            '","registry":"', vm.toString(address(registry)),
            '","verifier":"', vm.toString(address(verifier)),
            '","usdc":"', vm.toString(address(usdc)),
            '","usdcDecimals":6}'
        );
        vm.writeFile("deployments/testnet.json", json);
        console2.log("Despliegue testnet completo:");
        console2.log(json);
    }
}
