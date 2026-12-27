// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base, TestUsdg} from "./Base.sol";
import {ColbyteBalance as CB} from "../src/ColbyteBalance.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// A contract wallet that agrees to everything, as a hostile one would at the moment of registering.
contract YesWallet {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return this.isValidSignature.selector;
    }

    function run(address to, bytes calldata data) external {
        (bool ok,) = to.call(data);
        require(ok);
    }
}

contract ColbyteBalanceTest is Base {
    CB.KeyBudget b;
    bytes sig;

    function setUp() public override {
        super.setUp();
        put(user, 20e6);
        b = budgetFor(user, KEY, 5e6);
        sig = sign(userKey, b);
    }

    // ---- deposits

    function test_deposits_start_closed() public {
        CB fresh = new CB(address(usdg), owner, operator, payee);
        assertFalse(fresh.depositsOpen());
        vm.startPrank(user);
        usdg.approve(address(fresh), 1e6);
        vm.expectRevert(CB.DepositsClosed.selector);
        fresh.deposit(1e6);
    }

    function test_deposit_books_and_caps() public {
        assertEq(left(user), 20e6);
        assertEq(bank.totalBalance(), 20e6);
        put(user, 5e6);
        vm.startPrank(user);
        vm.expectRevert(CB.OverWalletCap.selector);
        bank.deposit(1);
        vm.expectRevert(CB.OverWalletCap.selector);
        bank.deposit(type(uint256).max);
        vm.expectRevert(CB.ZeroAmount.selector);
        bank.deposit(0);
    }

    function test_total_cap() public {
        for (uint160 i = 1; i < 40; i++) {
            _fund(address(i + 1000));
            put(address(i + 1000), 25e6);
        }
        put(user, 5e6);
        assertEq(bank.totalBalance(), 1_000e6);
        _fund(address(5));
        vm.prank(address(5));
        vm.expectRevert(CB.OverTotalCap.selector);
        bank.deposit(1);
    }

    function test_token_that_keeps_a_part_is_refused() public {
        usdg.setSkim(1);
        vm.prank(user);
        vm.expectRevert(CB.WrongAmountReceived.selector);
        bank.deposit(1e6);
    }

    // ---- settling

    function test_settle_moves_only_the_difference() public {
        settle(b, 1e6, sig);
        assertEq(left(user), 19e6);
        settle(b, 1_500_000, sig);
        assertEq(left(user), 18_500_000);
        assertEq(bank.uncollected(), 1_500_000);
        assertEq(bank.keyOf(user, KEY).settled, 1_500_000);
        refuse(CB.NothingNew.selector, b, 1_500_000, sig);
        refuse(CB.NothingNew.selector, b, 1, sig);
        bank.collect();
        assertEq(usdg.balanceOf(payee), 1_500_000);
        vm.expectRevert(CB.ZeroAmount.selector);
        bank.collect();
    }

    function test_budget_is_the_ceiling_for_the_whole_life() public {
        settle(b, 5e6, sig);
        refuse(CB.OverBudget.selector, b, 5e6 + 1, sig);
        CB.KeyBudget memory more = budgetFor(user, KEY, 6e6);
        settle(more, 6e6, sign(userKey, more));
        assertEq(left(user), 14e6, "a raised budget counts from the start of the key, it is not extra");
    }

    function test_budgets_of_two_keys_are_separate() public {
        CB.KeyBudget memory c = budgetFor(user, KEY2, 2e6);
        bytes memory s2 = sign(userKey, c);
        settle(b, 5e6, sig);
        settle(c, 2e6, s2);
        assertEq(left(user), 13e6);
        refuse(CB.BadSignature.selector, c, 2e6, sig);
        c.keyHash = keccak256("never signed");
        refuse(CB.BadSignature.selector, c, 1, s2);
    }

    function test_never_more_than_the_balance() public {
        CB.KeyBudget memory big = budgetFor(user, KEY, 100e6);
        bytes memory s = sign(userKey, big);
        refuse(CB.OverBalance.selector, big, 20e6 + 1, s);
        settle(big, 20e6, s);
        assertEq(left(user), 0);
    }

    function test_only_the_operator_settles() public {
        address[3] memory others = [owner, payee, user];
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(others[i]);
            vm.expectRevert(CB.NotOperator.selector);
            bank.settle(b, 1, sig);
        }
    }

    function test_every_signed_field_is_bound() public {
        CB.KeyBudget memory c = b;
        c.maxTotal += 1;
        refuse(CB.BadSignature.selector, c, 1, sig);
        c = budgetFor(user, KEY, 5e6);
        c.validUntil += 1;
        refuse(CB.BadSignature.selector, c, 1, sig);
        c = budgetFor(makeAddr("other"), KEY, 5e6);
        refuse(CB.BadSignature.selector, c, 1, sig);
        c = budgetFor(user, KEY, 5e6);
        c.epoch = 1;
        refuse(CB.WrongEpoch.selector, c, 1, sig);
        c.epoch = 0;
        c.operator = makeAddr("x");
        refuse(CB.WrongPair.selector, c, 1, sig);
        c.operator = operator;
        c.payee = makeAddr("x");
        refuse(CB.WrongPair.selector, c, 1, sig);
    }

    function test_signature_belongs_to_one_chain_and_one_contract() public {
        CB twin = new CB(address(usdg), owner, operator, payee);
        vm.prank(operator);
        vm.expectRevert(CB.BadSignature.selector);
        twin.settle(b, 1, sig);
        vm.chainId(4664);
        refuse(CB.BadSignature.selector, b, 1, sig);
    }

    function test_odd_signature_forms_are_refused() public {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(userKey, bank.budgetDigest(b));
        bytes32 high = bytes32(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141 - uint256(s));
        refuse(CB.BadSignature.selector, b, 1, abi.encodePacked(r, high, v == 27 ? uint8(28) : uint8(27)));
        refuse(CB.BadSignature.selector, b, 1, abi.encodePacked(r, s, v - 27));
        refuse(CB.BadSignature.selector, b, 1, abi.encodePacked(r, s));
        refuse(CB.BadSignature.selector, b, 1, "");
    }

    function test_expiry_to_the_second() public {
        vm.warp(b.validUntil);
        settle(b, 1, sig);
        vm.warp(uint256(b.validUntil) + 1);
        refuse(CB.BudgetExpired.selector, b, 2, sig);
    }

    function test_budget_cannot_reach_too_far() public {
        CB.KeyBudget memory c = b;
        c.validUntil = uint64(block.timestamp + 90 days + 1);
        bytes memory s = sign(userKey, c);
        refuse(CB.BudgetTooLong.selector, c, 1, s);
        vm.warp(vm.getBlockTimestamp() + 1);
        settle(c, 1, s);
    }

    // ---- cancelling a key

    function test_cancel_leaves_one_hour_for_past_use() public {
        settle(b, 1e6, sig);
        vm.prank(user);
        bank.cancelKey(KEY);
        vm.warp(vm.getBlockTimestamp() + 1 hours - 1);
        settle(b, 2e6, sig);
        vm.warp(vm.getBlockTimestamp() + 1);
        refuse(CB.KeyIsCancelled.selector, b, 3e6, sig);
        CB.KeyBudget memory again = budgetFor(user, KEY, 9e6);
        refuse(CB.KeyIsCancelled.selector, again, 3e6, sign(userKey, again));
        vm.prank(user);
        vm.expectRevert(CB.AlreadyCancelled.selector);
        bank.cancelKey(KEY);
    }

    function test_nobody_can_cancel_for_someone_else() public {
        vm.prank(makeAddr("other"));
        bank.cancelKey(KEY);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        settle(b, 1, sig);
    }

    // ---- leaving

    function test_exit_boundary_both_sides() public {
        vm.prank(user);
        vm.expectRevert(CB.NoExitRequested.selector);
        bank.exit(user);
        vm.prank(user);
        bank.requestExit();
        uint256 at = bank.accountOf(user).exitAt;
        vm.warp(at - 1);
        settle(b, 1e6, sig);
        vm.prank(user);
        vm.expectRevert(CB.StillWaiting.selector);
        bank.exit(user);
        vm.warp(at);
        refuse(CB.ExitReady.selector, b, 2e6, sig);
        uint256 before = usdg.balanceOf(user);
        vm.prank(user);
        bank.exit(user);
        assertEq(usdg.balanceOf(user) - before, 19e6);
        assertEq(bank.totalBalance(), 0);
    }

    function test_exit_ends_every_budget() public {
        vm.startPrank(user);
        bank.requestExit();
        vm.expectRevert(CB.ExitPending.selector);
        bank.requestExit();
        vm.expectRevert(CB.ExitPending.selector);
        bank.deposit(1);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        vm.expectRevert(CB.ZeroAddress.selector);
        bank.exit(address(0));
        bank.exit(makeAddr("elsewhere"));
        bank.deposit(10e6);
        vm.stopPrank();
        refuse(CB.WrongEpoch.selector, b, 1, sig);
        assertEq(usdg.balanceOf(makeAddr("elsewhere")), 20e6);
    }

    function test_exit_can_be_taken_back() public {
        vm.startPrank(user);
        vm.expectRevert(CB.NoExitRequested.selector);
        bank.cancelExit();
        bank.requestExit();
        bank.cancelExit();
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.expectRevert(CB.NoExitRequested.selector);
        bank.exit(user);
        vm.stopPrank();
        settle(b, 1, sig);
    }

    function test_exit_works_whatever_the_owner_does() public {
        vm.startPrank(owner);
        bank.setDepositsOpen(false);
        bank.removeOperator();
        bank.setPayee(makeAddr("p2"));
        vm.stopPrank();
        vm.startPrank(user);
        bank.requestExit();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        bank.exit(user);
        assertEq(usdg.balanceOf(user), 1_000e6);
    }

    // ---- owner

    function test_a_new_pair_cannot_use_old_budgets() public {
        address thief = makeAddr("thief");
        vm.prank(owner);
        bank.setOperator(thief);
        vm.startPrank(thief);
        vm.expectRevert(CB.WrongPair.selector);
        bank.settle(b, 1, sig);
        CB.KeyBudget memory c = b;
        c.operator = thief;
        vm.expectRevert(CB.BadSignature.selector);
        bank.settle(c, 1, sig);
        vm.stopPrank();
        vm.prank(owner);
        bank.removeOperator();
        c.operator = address(0);
        vm.prank(address(0));
        vm.expectRevert(CB.WrongPair.selector);
        bank.settle(c, 1, sig);
    }

    function test_owner_functions_are_the_owners() public {
        vm.startPrank(operator);
        vm.expectRevert(CB.NotOwner.selector);
        bank.setOperator(user);
        vm.expectRevert(CB.NotOwner.selector);
        bank.removeOperator();
        vm.expectRevert(CB.NotOwner.selector);
        bank.setPayee(user);
        vm.expectRevert(CB.NotOwner.selector);
        bank.setDepositsOpen(true);
        vm.expectRevert(CB.NotOwner.selector);
        bank.offerOwnership(user);
        vm.expectRevert(CB.NotOwner.selector);
        bank.takeOwnership();
        vm.stopPrank();
        vm.startPrank(owner);
        vm.expectRevert(CB.ZeroAddress.selector);
        bank.setOperator(address(0));
        vm.expectRevert(CB.ZeroAddress.selector);
        bank.setPayee(address(0));
        bank.offerOwnership(user);
        vm.stopPrank();
        assertEq(bank.owner(), owner);
        vm.prank(user);
        bank.takeOwnership();
        assertEq(bank.owner(), user);
        assertEq(bank.pendingOwner(), address(0));
    }

    function test_constructor_refuses_empty_names() public {
        vm.expectRevert(CB.ZeroAddress.selector);
        new CB(address(0), owner, operator, payee);
        vm.expectRevert(CB.ZeroAddress.selector);
        new CB(address(usdg), address(0), operator, payee);
        vm.expectRevert(CB.ZeroAddress.selector);
        new CB(address(usdg), owner, address(0), payee);
        vm.expectRevert(CB.ZeroAddress.selector);
        new CB(address(usdg), owner, operator, address(0));
    }

    // ---- hostile parties

    function test_reentry_from_the_token() public {
        vm.prank(user);
        bank.requestExit();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        bytes[3] memory calls =
            [abi.encodeCall(bank.exit, (user)), abi.encodeCall(bank.deposit, (1)), abi.encodeCall(bank.collect, ())];
        for (uint256 i = 0; i < 3; i++) {
            usdg.setHook(address(bank), calls[i]);
            vm.prank(user);
            vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
            bank.exit(user);
        }
        usdg.setHook(address(0), "");
        vm.prank(user);
        bank.exit(user);
    }

    /// Fails on the version that asked contract wallets: they could say yes when registering and no when settling.
    function test_contract_wallet_cannot_sign_and_can_leave() public {
        YesWallet w = new YesWallet();
        usdg.mint(address(w), 10e6);
        w.run(address(usdg), abi.encodeCall(usdg.approve, (address(bank), 10e6)));
        w.run(address(bank), abi.encodeCall(bank.deposit, (10e6)));
        CB.KeyBudget memory c = budgetFor(address(w), KEY, 5e6);
        bytes memory byOther = sign(userKey, c);
        vm.expectRevert(CB.BadSignature.selector);
        bank.checkBudget(c, byOther);
        refuse(CB.BadSignature.selector, c, 1e6, byOther);
        refuse(CB.BadSignature.selector, c, 1e6, hex"01");
        w.run(address(bank), abi.encodeCall(bank.requestExit, ()));
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        w.run(address(bank), abi.encodeCall(bank.exit, (address(w))));
        assertEq(usdg.balanceOf(address(w)), 10e6);
    }

    /// A wallet whose address carries delegated code (EIP-7702) still signs with its own key.
    function test_delegated_wallet_signs_with_its_own_key() public {
        YesWallet w = new YesWallet();
        vm.etch(user, abi.encodePacked(hex"ef0100", address(w)));
        settle(b, 1e6, sig);
        (, uint256 stranger) = makeAddrAndKey("stranger");
        refuse(CB.BadSignature.selector, b, 2e6, sign(stranger, b));
    }

    function test_zero_signature_and_zero_user() public {
        bytes memory zero = new bytes(65);
        refuse(CB.BadSignature.selector, b, 1, zero);
        zero[64] = bytes1(uint8(27));
        refuse(CB.BadSignature.selector, b, 1, zero);
        CB.KeyBudget memory nobody = budgetFor(address(0), KEY, 5e6);
        refuse(CB.BadSignature.selector, nobody, 1, zero);
        refuse(CB.BadSignature.selector, nobody, 1, new bytes(65));
    }

    function test_checkBudget_agrees_with_settle() public {
        bank.checkBudget(b, sig);
        vm.expectRevert(CB.BadSignature.selector);
        bank.checkBudget(b, "");
    }

    // ---- fuzz

    function testFuzz_settle_never_passes_budget_or_balance(uint64 max, uint64 x, uint64 y, uint256 put_) public {
        put_ = bound(put_, 1, 25e6);
        (address u, uint256 k) = makeAddrAndKey("fuzz");
        _fund(u);
        put(u, put_);
        CB.KeyBudget memory c = budgetFor(u, KEY, max);
        bytes memory s = sign(k, c);
        vm.startPrank(operator);
        try bank.settle(c, x, s) {} catch {}
        try bank.settle(c, y, s) {} catch {}
        vm.stopPrank();
        uint256 taken = put_ - left(u);
        assertLe(taken, max);
        assertEq(taken, bank.keyOf(u, KEY).settled);
        assertEq(taken, bank.uncollected());
    }

    function testFuzz_a_random_signature_is_worth_nothing(bytes calldata junk) public {
        vm.prank(operator);
        vm.expectRevert(CB.BadSignature.selector);
        bank.settle(b, 1, junk);
    }
}
