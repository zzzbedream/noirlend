// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {IOracle} from "../vendor/nibiru/IOracle.sol";

/// @notice Mock del precompilado Oracle de Nibiru (0x801) para tests locales.
/// Replica `chainLinkLatestRoundData(pair)` con precios configurables.
contract MockOracle is IOracle {
    struct Price {
        int256 answer;
        uint256 updatedAt;
        uint80 roundId;
    }

    mapping(string pair => Price) private _prices;

    function setPrice(string calldata pair, int256 answer, uint256 updatedAt) external {
        Price storage p = _prices[pair];
        p.roundId += 1;
        p.answer = answer;
        p.updatedAt = updatedAt;
    }

    function queryExchangeRate(string memory pair)
        external
        view
        returns (uint256 price, uint64 blockTimeMs, uint64 blockHeight)
    {
        Price memory p = _prices[pair];
        return (uint256(p.answer), uint64(p.updatedAt * 1000), uint64(block.number));
    }

    function chainLinkLatestRoundData(string memory pair)
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        Price memory p = _prices[pair];
        return (p.roundId, p.answer, p.updatedAt, p.updatedAt, p.roundId);
    }
}
