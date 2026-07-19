// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {NoirLendRouter} from "../src/NoirLendRouter.sol";
import {ILendingAdapter} from "../src/interfaces/ILendingAdapter.sol";
import {IOracle} from "../src/vendor/nibiru/IOracle.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockLendingPool} from "../src/mocks/MockLendingPool.sol";

contract NoirLendRouterTest is Test {
    string internal constant PAIR = "uusdc:uusd";

    NoirLendRouter internal router;
    MockLendingPool internal pool;
    MockOracle internal oracle;
    MockERC20 internal usdc;
    address internal user = makeAddr("institucion");

    function setUp() public {
        pool = new MockLendingPool();
        oracle = new MockOracle();
        oracle.setPrice(PAIR, 1e8, block.timestamp);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        router = new NoirLendRouter(address(this), pool, oracle);
        // El propio test actúa como Gateway.
        router.grantRole(router.GATEWAY_ROLE(), address(this));
        router.configureAsset(address(usdc), true, 0, PAIR, 1 hours, 0.85e18);
    }

    function _fund(uint256 amount) internal {
        // Mimetiza al Gateway: los fondos llegan al Router antes de deposit().
        usdc.mint(address(router), amount);
    }

    // ── Control de acceso ───────────────────────────────────────────

    function test_depositSoloGateway() public {
        address intruso = makeAddr("intruso");
        vm.prank(intruso);
        vm.expectRevert();
        router.deposit(user, address(usdc), 1e6);
    }

    function test_withdrawSoloGateway() public {
        address intruso = makeAddr("intruso");
        vm.prank(intruso);
        vm.expectRevert();
        router.withdraw(user, address(usdc), 1, user);
    }

    function test_configureAssetSoloAdmin() public {
        address intruso = makeAddr("intruso");
        vm.prank(intruso);
        vm.expectRevert();
        router.configureAsset(address(usdc), false, 0, PAIR, 0, 0);
    }

    function test_settersValidanCeroYAutorizan() public {
        vm.expectRevert(NoirLendRouter.ZeroAddress.selector);
        router.setAdapter(ILendingAdapter(address(0)));
        vm.expectRevert(NoirLendRouter.ZeroAddress.selector);
        router.setOracle(IOracle(address(0)));

        MockLendingPool otroPool = new MockLendingPool();
        router.setAdapter(otroPool);
        assertEq(address(router.adapter()), address(otroPool));
    }

    // ── Configuración de activos ────────────────────────────────────

    function test_activoNoHabilitadoRevierte() public {
        MockERC20 dai = new MockERC20("DAI", "DAI", 18);
        _fund(1e6);
        vm.expectRevert(
            abi.encodeWithSelector(NoirLendRouter.AssetNotEnabled.selector, address(dai))
        );
        router.deposit(user, address(dai), 1e6);
    }

    function test_pausaBloqueaDepositosPeroNoRetiros() public {
        _fund(5e6);
        uint256 shares = router.deposit(user, address(usdc), 5e6);

        router.pause();
        _fund(1e6);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        router.deposit(user, address(usdc), 1e6);

        // El retiro sigue vivo en pausa.
        uint256 amount = router.withdraw(user, address(usdc), shares, user);
        assertEq(amount, 5e6);
        assertEq(usdc.balanceOf(user), 5e6);
    }

    // ── Contabilidad ─────────────────────────────────────────────────

    function testFuzz_depositoYRetiroConservanContabilidad(uint96 rawAmount) public {
        uint256 amount = bound(uint256(rawAmount), 1, 1e15);
        _fund(amount);
        uint256 shares = router.deposit(user, address(usdc), amount);

        assertEq(router.positionShares(user, address(usdc)), shares);
        assertEq(router.principalOf(user, address(usdc)), amount);
        assertEq(router.totalPrincipal(address(usdc)), amount);

        uint256 withdrawn = router.withdraw(user, address(usdc), shares, user);
        assertEq(withdrawn, amount);
        assertEq(router.positionShares(user, address(usdc)), 0);
        assertEq(router.principalOf(user, address(usdc)), 0);
        assertEq(router.totalPrincipal(address(usdc)), 0);
    }

    function test_healthFactorSinDeudaEsInfinito() public view {
        assertEq(router.healthFactor(address(usdc)), type(uint256).max);
    }

    function test_parVacioOmiteElChequeoDePrecio() public {
        // Config sin feed (testnet): el depósito no consulta el oráculo.
        router.configureAsset(address(usdc), true, 0, "", 1 hours, 0.85e18);
        vm.warp(block.timestamp + 30 days); // cualquier precio estaría obsoleto
        _fund(1e6);
        uint256 shares = router.deposit(user, address(usdc), 1e6);
        assertEq(shares, 1e6);
    }

    function test_precioDelActivo() public view {
        (int256 answer, uint256 updatedAt) = router.assetPrice(address(usdc));
        assertEq(answer, 1e8);
        assertEq(updatedAt, block.timestamp);
    }
}
