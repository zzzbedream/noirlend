// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {HonkVerifier} from "../src/Verifier.sol";
import {NoirLendGateway} from "../src/NoirLendGateway.sol";
import {NoirLendRouter} from "../src/NoirLendRouter.sol";
import {EvmRegistry} from "../src/registry/EvmRegistry.sol";
import {IComplianceRegistry} from "../src/interfaces/IComplianceRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockLendingPool} from "../src/mocks/MockLendingPool.sol";
import {ZkFixtureTest} from "./ZkFixtureTest.sol";

/// @notice E2E del flujo institucional completo con pruebas UltraHonk REALES:
/// prueba → verificación on-chain → consumo de nullifier → enrutamiento del
/// capital al money market.
contract NoirLendGatewayTest is ZkFixtureTest {
    string internal constant PAIR = "uusdc:uusd";

    HonkVerifier internal verifier;
    NoirLendGateway internal gateway;
    NoirLendRouter internal router;
    EvmRegistry internal registry;
    MockLendingPool internal pool;
    MockOracle internal oracle;
    MockERC20 internal usdc;

    function setUp() public {
        _loadZkFixture();

        verifier = new HonkVerifier();
        pool = new MockLendingPool();
        oracle = new MockOracle();
        oracle.setPrice(PAIR, 1e8, block.timestamp);
        router = new NoirLendRouter(address(this), pool, oracle);
        registry = new EvmRegistry(address(this), address(this), fxRoot, fxEpoch);

        // El Gateway y el asset viven en las direcciones fijas contra las que
        // se generaron las pruebas (action_binding las incluye).
        deployCodeTo("MockERC20.sol:MockERC20", abi.encode("USD Coin", "USDC", uint8(6)), ASSET_ADDR);
        usdc = MockERC20(ASSET_ADDR);
        deployCodeTo(
            "NoirLendGateway.sol:NoirLendGateway",
            abi.encode(address(this), address(verifier), address(router), address(registry)),
            GATEWAY_ADDR
        );
        gateway = NoirLendGateway(GATEWAY_ADDR);

        router.grantRole(router.GATEWAY_ROLE(), GATEWAY_ADDR);
        registry.grantRole(registry.GATEWAY_ROLE(), GATEWAY_ADDR);
        router.configureAsset(ASSET_ADDR, true, 0, PAIR, 1 hours, 0.85e18);

        usdc.mint(SENDER, 10 * fxAmount);
        vm.prank(SENDER);
        usdc.approve(GATEWAY_ADDR, type(uint256).max);
    }

    function _depositFixture() internal returns (uint256 shares) {
        vm.prank(SENDER);
        shares = gateway.depositWithProof(
            fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount
        );
    }

    // ── Camino feliz ─────────────────────────────────────────────────

    function test_depositoConPruebaExitoso() public {
        uint256 shares = _depositFixture();

        assertEq(shares, fxAmount, "shares 1:1 con rate inicial");
        assertEq(router.positionShares(SENDER, ASSET_ADDR), shares);
        assertEq(router.principalOf(SENDER, ASSET_ADDR), fxAmount);
        assertEq(router.totalPrincipal(ASSET_ADDR), fxAmount);
        assertEq(usdc.balanceOf(address(pool)), fxAmount, "capital en el money market");
        assertTrue(registry.isNullifierUsed(fxNullifier));
    }

    function test_actionBindingCoincideConElFixture() public view {
        assertEq(
            bytes32(gateway.actionBindingFor(SENDER, ASSET_ADDR, fxAmount)), fxBinding
        );
    }

    function test_emiteEventos() public {
        vm.expectEmit(true, true, true, true, GATEWAY_ADDR);
        emit NoirLendGateway.ProofVerified(SENDER, fxNullifier, fxEpoch, fxRoot);
        vm.expectEmit(true, true, false, true, GATEWAY_ADDR);
        emit NoirLendGateway.DepositRouted(SENDER, ASSET_ADDR, fxAmount, fxAmount);
        _depositFixture();
    }

    // ── Anti doble-uso (nullifier) ──────────────────────────────────

    function test_replayDeLaMismaPruebaRevierte() public {
        _depositFixture();
        vm.prank(SENDER);
        vm.expectRevert(
            abi.encodeWithSelector(EvmRegistry.NullifierAlreadyUsed.selector, fxNullifier)
        );
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    // ── Rechazos criptográficos ─────────────────────────────────────

    function test_pruebaAdulteradaRevierte() public {
        vm.prank(SENDER);
        vm.expectRevert();
        gateway.depositWithProof(
            fxProofTampered, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount
        );
    }

    function test_pruebaLigadaAOtroMontoRevierte() public {
        // Prueba válida… pero ligada a fxAmount+1: el binding on-chain no coincide.
        vm.prank(SENDER);
        vm.expectRevert();
        gateway.depositWithProof(
            fxProofWrongAmount, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount
        );
    }

    function test_pruebaDeOtroSenderRevierte() public {
        address intruso = makeAddr("intruso");
        // El front-runner roba la prueba del mempool… y el binding lo delata.
        vm.prank(intruso);
        vm.expectRevert();
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    // ── Raíz y época ─────────────────────────────────────────────────

    function test_raizAnteriorValeDentroDeLaVentanaDeGracia() public {
        registry.updateMerkleRoot(bytes32(uint256(0xbeef)));
        // La prueba contra la raíz vieja sigue entrando durante la gracia.
        uint256 shares = _depositFixture();
        assertGt(shares, 0);
    }

    function test_raizExpiradaRevierte() public {
        registry.updateMerkleRoot(bytes32(uint256(0xbeef)));
        vm.warp(block.timestamp + registry.ROOT_GRACE_PERIOD() + 1);
        vm.prank(SENDER);
        vm.expectRevert(abi.encodeWithSelector(NoirLendGateway.StaleRoot.selector, fxRoot));
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    function test_epocaIncorrectaRevierte() public {
        registry.advanceEpoch();
        vm.prank(SENDER);
        vm.expectRevert(
            abi.encodeWithSelector(NoirLendGateway.WrongEpoch.selector, fxEpoch, fxEpoch + 1)
        );
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    // ── Pausa ────────────────────────────────────────────────────────

    function test_pausaBloqueaDepositos() public {
        gateway.pause();
        vm.prank(SENDER);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    function test_retiroFuncionaAunEnPausa() public {
        uint256 shares = _depositFixture();
        gateway.pause();
        router.pause();

        uint256 balanceAntes = usdc.balanceOf(SENDER);
        vm.prank(SENDER);
        uint256 amount = gateway.withdraw(ASSET_ADDR, shares);
        assertEq(amount, fxAmount);
        assertEq(usdc.balanceOf(SENDER), balanceAntes + fxAmount);
    }

    // ── Retiros ──────────────────────────────────────────────────────

    function test_retiroConRendimiento() public {
        uint256 shares = _depositFixture();
        // El pool acumuló 5% de rendimiento.
        pool.setExchangeRate(ASSET_ADDR, 1.05e18);
        usdc.mint(address(pool), fxAmount * 5 / 100 + 1);

        vm.prank(SENDER);
        uint256 amount = gateway.withdraw(ASSET_ADDR, shares);
        assertEq(amount, fxAmount * 105 / 100, "principal + 5% de rendimiento");
        assertEq(router.positionShares(SENDER, ASSET_ADDR), 0);
        assertEq(router.principalOf(SENDER, ASSET_ADDR), 0);
        assertEq(router.totalPrincipal(ASSET_ADDR), 0);
    }

    function test_retiroParcialReduceElPrincipalProporcionalmente() public {
        uint256 shares = _depositFixture();
        vm.prank(SENDER);
        gateway.withdraw(ASSET_ADDR, shares / 2);
        assertEq(router.positionShares(SENDER, ASSET_ADDR), shares - shares / 2);
        assertEq(router.principalOf(SENDER, ASSET_ADDR), fxAmount - fxAmount / 2);
    }

    function test_retirarMasDeLoPropioRevierte() public {
        uint256 shares = _depositFixture();
        vm.prank(SENDER);
        vm.expectRevert(
            abi.encodeWithSelector(
                NoirLendRouter.InsufficientShares.selector, shares + 1, shares
            )
        );
        gateway.withdraw(ASSET_ADDR, shares + 1);
    }

    function test_unTerceroNoPuedeRetirarPosicionAjena() public {
        _depositFixture();
        address intruso = makeAddr("intruso");
        vm.prank(intruso);
        vm.expectRevert(
            abi.encodeWithSelector(NoirLendRouter.InsufficientShares.selector, 1, 0)
        );
        gateway.withdraw(ASSET_ADDR, 1);
    }

    // ── Guardas del Router en el flujo ──────────────────────────────

    function test_capDeDepositoRevierte() public {
        router.configureAsset(ASSET_ADDR, true, uint128(fxAmount - 1), PAIR, 1 hours, 0.85e18);
        vm.prank(SENDER);
        vm.expectRevert(
            abi.encodeWithSelector(
                NoirLendRouter.DepositCapExceeded.selector, ASSET_ADDR, fxAmount, fxAmount - 1
            )
        );
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    function test_precioObsoletoRevierte() public {
        vm.warp(block.timestamp + 2 hours);
        vm.prank(SENDER);
        vm.expectRevert();
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    function test_precioInvalidoRevierte() public {
        oracle.setPrice(PAIR, 0, block.timestamp);
        vm.prank(SENDER);
        vm.expectRevert(
            abi.encodeWithSelector(NoirLendRouter.InvalidPrice.selector, ASSET_ADDR, int256(0))
        );
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, fxAmount);
    }

    // ── Validaciones básicas ────────────────────────────────────────

    function test_montoCeroRevierte() public {
        vm.prank(SENDER);
        vm.expectRevert(NoirLendGateway.ZeroAmount.selector);
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, ASSET_ADDR, 0);
    }

    function test_activoCeroRevierte() public {
        vm.prank(SENDER);
        vm.expectRevert(NoirLendGateway.ZeroAddress.selector);
        gateway.depositWithProof(fxProof, fxRoot, fxNullifier, fxEpoch, address(0), fxAmount);
    }

    // ── Administración ──────────────────────────────────────────────

    function test_setRegistrySoloAdmin() public {
        EvmRegistry otro = new EvmRegistry(address(this), address(this), fxRoot, fxEpoch);
        address intruso = makeAddr("intruso");
        vm.prank(intruso);
        vm.expectRevert();
        gateway.setRegistry(IComplianceRegistry(address(otro)));

        vm.expectEmit(true, false, false, true, GATEWAY_ADDR);
        emit NoirLendGateway.RegistryUpdated(address(otro));
        gateway.setRegistry(IComplianceRegistry(address(otro)));
        assertEq(address(gateway.registry()), address(otro));
    }
}
