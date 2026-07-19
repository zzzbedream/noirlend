// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {NoirLendRouter} from "../src/NoirLendRouter.sol";
import {EvmRegistry} from "../src/registry/EvmRegistry.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockLendingPool} from "../src/mocks/MockLendingPool.sol";

/// @notice Handler acotado que juega el papel del Gateway contra Router y
/// Registry con acciones aleatorias.
contract ProtocolHandler is Test {
    NoirLendRouter public immutable ROUTER;
    EvmRegistry public immutable REGISTRY;
    MockERC20 public immutable USDC;

    address[3] public actors;
    mapping(bytes32 nullifier => uint256 timesConsumed) public consumed;
    uint256 public maxConsumesForOneNullifier;
    uint256 public ghostTotalPrincipal;
    mapping(address actor => uint256) public ghostPrincipal;

    constructor(NoirLendRouter router_, EvmRegistry registry_, MockERC20 usdc_) {
        ROUTER = router_;
        REGISTRY = registry_;
        USDC = usdc_;
        actors[0] = makeAddr("fondoA");
        actors[1] = makeAddr("mesaOTC");
        actors[2] = makeAddr("tesoreriaDAO");
    }

    function deposit(uint256 actorSeed, uint96 rawAmount) external {
        address actor = actors[actorSeed % 3];
        uint256 amount = bound(uint256(rawAmount), 1, 1e13);
        USDC.mint(address(ROUTER), amount);
        ROUTER.deposit(actor, address(USDC), amount);
        ghostPrincipal[actor] += amount;
        ghostTotalPrincipal += amount;
    }

    function withdraw(uint256 actorSeed, uint96 rawShares) external {
        address actor = actors[actorSeed % 3];
        uint256 shares = ROUTER.positionShares(actor, address(USDC));
        if (shares == 0) return;
        uint256 toWithdraw = bound(uint256(rawShares), 1, shares);
        uint256 principalBefore = ROUTER.principalOf(actor, address(USDC));
        ROUTER.withdraw(actor, address(USDC), toWithdraw, actor);
        uint256 principalAfter = ROUTER.principalOf(actor, address(USDC));
        uint256 reduction = principalBefore - principalAfter;
        ghostPrincipal[actor] -= reduction;
        ghostTotalPrincipal -= reduction;
    }

    function consumeNullifier(bytes32 nullifier) external {
        uint64 epoch = REGISTRY.currentEpoch();
        try REGISTRY.consumeNullifier(nullifier, epoch) {
            consumed[nullifier] += 1;
            if (consumed[nullifier] > maxConsumesForOneNullifier) {
                maxConsumesForOneNullifier = consumed[nullifier];
            }
        } catch {
            // doble uso rechazado — exactamente lo que exige el invariante
        }
    }

    function actorCount() external pure returns (uint256) {
        return 3;
    }
}

contract InvariantsTest is Test {
    NoirLendRouter internal router;
    EvmRegistry internal registry;
    MockLendingPool internal pool;
    MockOracle internal oracle;
    MockERC20 internal usdc;
    ProtocolHandler internal handler;

    string internal constant PAIR = "uusdc:uusd";

    function setUp() public {
        pool = new MockLendingPool();
        oracle = new MockOracle();
        oracle.setPrice(PAIR, 1e8, block.timestamp);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        router = new NoirLendRouter(address(this), pool, oracle);
        registry =
            new EvmRegistry(address(this), address(this), bytes32(uint256(0xaaaa)), 1);

        handler = new ProtocolHandler(router, registry, usdc);
        router.grantRole(router.GATEWAY_ROLE(), address(handler));
        registry.grantRole(registry.GATEWAY_ROLE(), address(handler));
        router.configureAsset(address(usdc), true, 0, PAIR, 0, 0.85e18);

        targetContract(address(handler));
    }

    /// @notice Un nullifier jamás se consume dos veces.
    function invariant_nullifierDeUnSoloUso() public view {
        assertLe(handler.maxConsumesForOneNullifier(), 1);
    }

    /// @notice El pool siempre custodia exactamente el valor de todas las
    /// posiciones (rate 1:1 en el mock ⇒ balance == Σ principal).
    function invariant_solvencia() public view {
        assertEq(usdc.balanceOf(address(pool)), handler.ghostTotalPrincipal());
    }

    /// @notice La contabilidad on-chain coincide con la contabilidad fantasma.
    function invariant_contabilidadConsistente() public view {
        assertEq(router.totalPrincipal(address(usdc)), handler.ghostTotalPrincipal());
        uint256 sum;
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            address actor = handler.actors(i);
            assertEq(router.principalOf(actor, address(usdc)), handler.ghostPrincipal(actor));
            sum += router.principalOf(actor, address(usdc));
        }
        assertEq(sum, router.totalPrincipal(address(usdc)));
    }
}
