// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ColbyteBalance} from "../src/ColbyteBalance.sol";

/// A 6-decimal token that can keep a part of a transfer or call back, for hostile tests.
contract TestUsdg is ERC20("Test dollar", "TUSD") {
    uint256 public skim;
    address public hook;
    bytes public hookData;

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setSkim(uint256 v) external {
        skim = v;
    }

    function setHook(address target, bytes calldata data) external {
        (hook, hookData) = (target, data);
    }

    function _update(address from, address to, uint256 amount) internal override {
        super._update(from, to, amount);
        if (skim != 0 && from != address(0) && to != address(0)) {
            uint256 s = skim;
            skim = 0;
            _burn(to, s);
            skim = s;
        }
        if (hook != address(0)) {
            (bool ok, bytes memory out) = hook.call(hookData);
            if (!ok) {
                assembly {
                    revert(add(out, 32), mload(out))
                }
            }
        }
    }
}

abstract contract Base is Test {
    ColbyteBalance bank;
    TestUsdg usdg;
    address owner = makeAddr("owner");
    address operator = makeAddr("operator");
    address payee = makeAddr("payee");
    address user;
    uint256 userKey;
    bytes32 constant KEY = keccak256("first key");
    bytes32 constant KEY2 = keccak256("second key");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usdg = new TestUsdg();
        bank = new ColbyteBalance(address(usdg), owner, operator, payee);
        vm.prank(owner);
        bank.setDepositsOpen(true);
        (user, userKey) = makeAddrAndKey("user");
        _fund(user);
    }

    function _fund(address who) internal {
        usdg.mint(who, 1_000e6);
        vm.prank(who);
        usdg.approve(address(bank), type(uint256).max);
    }

    function budgetFor(address who, bytes32 key, uint64 max) internal view returns (ColbyteBalance.KeyBudget memory) {
        return ColbyteBalance.KeyBudget(
            who,
            key,
            max,
            uint64(vm.getBlockTimestamp() + 30 days),
            bank.accountOf(who).epoch,
            bank.operator(),
            bank.payee()
        );
    }

    function sign(uint256 pk, ColbyteBalance.KeyBudget memory b) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, bank.budgetDigest(b));
        return abi.encodePacked(r, s, v);
    }

    function put(address who, uint256 amount) internal {
        vm.prank(who);
        bank.deposit(amount);
    }

    function settle(ColbyteBalance.KeyBudget memory b, uint64 total, bytes memory sig) internal {
        vm.prank(operator);
        bank.settle(b, total, sig);
    }

    function refuse(bytes4 why, ColbyteBalance.KeyBudget memory b, uint64 total, bytes memory sig) internal {
        vm.prank(operator);
        vm.expectRevert(why);
        bank.settle(b, total, sig);
    }

    function left(address who) internal view returns (uint256) {
        return bank.accountOf(who).balance;
    }
}
