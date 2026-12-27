// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ColbyteBalance as CB} from "../src/ColbyteBalance.sol";

/// Runs only with --fork-url of Robinhood Chain, against the real USDG contract.
contract ForkTest is Test {
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    bytes32 constant KEY = keccak256("a key");
    CB bank;
    address user;
    uint256 key;
    address payee = makeAddr("payee");

    function setUp() public {
        vm.skip(block.chainid != 4663 || USDG.code.length == 0);
        (user, key) = makeAddrAndKey("fork user");
        bank = new CB(USDG, address(this), address(this), payee);
        bank.setDepositsOpen(true);
        deal(USDG, user, 25e6);
        vm.startPrank(user);
        IERC20(USDG).approve(address(bank), 25e6);
        bank.deposit(25e6);
        vm.stopPrank();
    }

    function _budget(uint64 max) internal view returns (CB.KeyBudget memory b, bytes memory sig) {
        b = CB.KeyBudget(user, KEY, max, uint64(block.timestamp + 1 days), 0, address(this), payee);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, bank.budgetDigest(b));
        sig = abi.encodePacked(r, s, v);
    }

    function test_fork_deposit_settle_exit() public {
        (CB.KeyBudget memory b, bytes memory sig) = _budget(3e6);
        bank.settle(b, 1_234_567, sig);
        vm.expectRevert(CB.OverBudget.selector);
        bank.settle(b, 3e6 + 1, sig);
        bank.collect();
        vm.startPrank(user);
        bank.requestExit();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        bank.exit(user);
        vm.stopPrank();
        assertEq(IERC20(USDG).balanceOf(user), 25e6 - 1_234_567);
        assertEq(IERC20(USDG).balanceOf(payee), 1_234_567);
        assertEq(IERC20(USDG).balanceOf(address(bank)), 0);
    }

    function test_fork_cancelled_key_stops() public {
        (CB.KeyBudget memory b, bytes memory sig) = _budget(3e6);
        bank.settle(b, 1e6, sig);
        vm.prank(user);
        bank.cancelKey(KEY);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        vm.expectRevert(CB.KeyIsCancelled.selector);
        bank.settle(b, 2e6, sig);
    }
}
