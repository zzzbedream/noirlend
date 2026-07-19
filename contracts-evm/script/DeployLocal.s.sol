// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {HonkVerifier} from "../src/Verifier.sol";
import {NoirLendGateway} from "../src/NoirLendGateway.sol";
import {NoirLendRouter} from "../src/NoirLendRouter.sol";
import {EvmRegistry} from "../src/registry/EvmRegistry.sol";
import {IComplianceRegistry} from "../src/interfaces/IComplianceRegistry.sol";
import {IVerifier} from "../src/interfaces/IVerifier.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockLendingPool} from "../src/mocks/MockLendingPool.sol";

/// @notice Despliegue local (anvil) para desarrollo y demo E2E.
/// Env requerido:
///   ROSTER_ROOT   — raíz de Merkle del roster demo ("0x…64hex")
///   DEMO_ACCOUNT  — (opcional) dirección a fondear con USDC de prueba
/// Escribe las direcciones en deployments/local.json.
contract DeployLocal is Script {
    string internal constant PAIR = "uusdc:uusd";

    function run() external {
        bytes32 root = vm.envBytes32("ROSTER_ROOT");
        address demoAccount = vm.envOr("DEMO_ACCOUNT", address(0));

        vm.startBroadcast();
        address admin = msg.sender;

        MockERC20 usdc = new MockERC20("USD Coin (prueba)", "USDC", 6);
        MockOracle oracle = new MockOracle();
        oracle.setPrice(PAIR, 1e8, block.timestamp);
        MockLendingPool pool = new MockLendingPool();

        HonkVerifier verifier = new HonkVerifier();
        NoirLendRouter router = new NoirLendRouter(admin, pool, oracle);
        EvmRegistry registry = new EvmRegistry(admin, admin, root, 1);
        NoirLendGateway gateway = new NoirLendGateway(
            admin, IVerifier(address(verifier)), router, IComplianceRegistry(address(registry))
        );

        router.grantRole(router.GATEWAY_ROLE(), address(gateway));
        registry.grantRole(registry.GATEWAY_ROLE(), address(gateway));
        router.configureAsset(address(usdc), true, 0, PAIR, 1 hours, 0.85e18);

        if (demoAccount != address(0)) {
            usdc.mint(demoAccount, 1_000_000e6); // 1M USDC de prueba
        }

        vm.stopBroadcast();

        string memory json = string.concat(
            '{"chainId":31337,"rpcUrl":"http://127.0.0.1:8545",',
            '"gateway":"', vm.toString(address(gateway)),
            '","router":"', vm.toString(address(router)),
            '","registry":"', vm.toString(address(registry)),
            '","verifier":"', vm.toString(address(verifier)),
            '","usdc":"', vm.toString(address(usdc)),
            '","usdcDecimals":6}'
        );
        vm.writeFile("deployments/local.json", json);
        console2.log("Despliegue local completo:");
        console2.log(json);
    }
}
