// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Base, TestUsdg} from "./Base.sol";
import {ColbyteBalance as CB} from "../src/ColbyteBalance.sol";
import {Test} from "forge-std/Test.sol";

/// Random deposits, budgets, settlements, cancellations, exits, time and owner actions by four wallets with two keys each.
/// A failed assert inside a handler only counts as a reverted call, so a broken rule is remembered in `broken`.
contract Handler is Test {
    CB public bank;
    TestUsdg usdg;
    address owner;
    address firstOperator;
    address firstPayee;
    address[4] public users;
    uint256[4] keys;
    mapping(address => uint256) public putIn;
    mapping(address => uint256) public takenOut;
    mapping(address => uint256) public settledFrom;
    /// Highest budget a user ever signed for a key.
    mapping(address => mapping(bytes32 => uint64)) public highest;
    CB.KeyBudget[] budgets;
    bytes[] signatures;
    bool public broken;
    uint256 public settles;
    uint256 public exits;
    uint256 public refusedAfterCancel;

    constructor(CB b, TestUsdg u, address o, address op) {
        (bank, usdg, owner, firstOperator, firstPayee) = (b, u, o, op, b.payee());
        for (uint256 i = 0; i < 4; i++) {
            (users[i], keys[i]) = makeAddrAndKey(string(abi.encodePacked("h", i)));
            usdg.mint(users[i], 1e12);
            vm.prank(users[i]);
            usdg.approve(address(b), type(uint256).max);
        }
    }

    function _must(bool ok) private {
        if (!ok) broken = true;
    }

    function keyHash(uint8 k) public pure returns (bytes32) {
        return keccak256(abi.encode(k % 2));
    }

    function deposit(uint8 who, uint64 amount) external {
        address u = users[who % 4];
        amount = uint64(bound(amount, 1, 25e6));
        vm.prank(u);
        bank.deposit(amount);
        putIn[u] += amount;
    }

    function signBudget(uint8 who, uint8 k, uint64 max, uint32 life) public {
        address u = users[who % 4];
        CB.KeyBudget memory b = CB.KeyBudget(
            u,
            keyHash(k),
            uint64(bound(max, 1, 30e6)),
            uint64(block.timestamp + bound(life, 1 hours, 100 days)),
            bank.accountOf(u).epoch,
            bank.operator(),
            bank.payee()
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[who % 4], bank.budgetDigest(b));
        budgets.push(b);
        signatures.push(abi.encodePacked(r, s, v));
        if (b.maxTotal > highest[u][b.keyHash]) highest[u][b.keyHash] = b.maxTotal;
    }

    /// The operator of the moment tries any budget ever signed with any total, also absurd ones.
    function settle(uint256 which, uint64 total, uint8 who, uint8 k, uint64 max) external {
        if (budgets.length == 0 || which % 3 == 0) signBudget(who, k, max, 10 days);
        which = which % 3 == 0 ? budgets.length - 1 : which % budgets.length;
        CB.KeyBudget memory b = budgets[which];
        total = uint64(bound(total, 1, total % 4 == 0 ? 35e6 : 4e6));
        CB.Account memory a = bank.accountOf(b.user);
        CB.KeyUse memory use = bank.keyOf(b.user, b.keyHash);
        address op = bank.operator();
        vm.prank(op);
        (bool ok,) = address(bank).call(abi.encodeCall(bank.settle, (b, total, signatures[which])));
        uint256 lost = a.balance - bank.accountOf(b.user).balance;
        settledFrom[b.user] += lost;
        if (!ok) {
            _must(lost == 0);
            if (use.cancelledAt != 0) refusedAfterCancel++;
            return;
        }
        settles++;
        _must(lost == total - use.settled && total <= b.maxTotal);
        _must(b.epoch == a.epoch && block.timestamp <= b.validUntil);
        _must(b.operator == op && b.payee == bank.payee());
        _must(use.cancelledAt == 0 || block.timestamp < use.cancelledAt + 1 hours);
        _must(a.exitAt == 0 || block.timestamp < a.exitAt);
    }

    function cancelKey(uint8 who, uint8 k) external {
        if (who < 120) return; // not too often, or every key would soon be gone
        vm.prank(users[who % 4]);
        bank.cancelKey(keyHash(k));
    }

    function ask(uint8 who) external {
        vm.prank(users[who % 4]);
        bank.requestExit();
    }

    function keep(uint8 who) external {
        vm.prank(users[who % 4]);
        bank.cancelExit();
    }

    function leave(uint8 who) external {
        address u = users[who % 4];
        uint256 amount = bank.accountOf(u).balance;
        uint256 before = usdg.balanceOf(u);
        uint32 epoch = bank.accountOf(u).epoch;
        vm.prank(u);
        bank.exit(u);
        _must(usdg.balanceOf(u) - before == amount);
        _must(bank.accountOf(u).epoch == epoch + 1);
        takenOut[u] += amount;
        exits++;
    }

    function collect() external {
        bank.collect();
    }

    function time(uint16 secs) external {
        vm.warp(block.timestamp + secs);
    }

    function ownerActs(uint8 what, address any) external {
        vm.startPrank(owner);
        if (what < 20) bank.setOperator(any);
        else if (what < 40) bank.setPayee(any);
        else if (what < 60) bank.setDepositsOpen(false);
        else {
            bank.setOperator(firstOperator);
            bank.setPayee(firstPayee);
            bank.setDepositsOpen(true);
        }
        vm.stopPrank();
    }
}

contract InvariantTest is Base {
    Handler h;

    function setUp() public override {
        super.setUp();
        h = new Handler(bank, usdg, owner, operator);
        targetContract(address(h));
    }

    function invariant_books_match_the_money() public view {
        uint256 sum;
        for (uint256 i = 0; i < 4; i++) {
            address u = h.users(i);
            uint256 bal = left(u);
            sum += bal;
            assertLe(bal, 25e6);
            assertEq(h.putIn(u), bal + h.takenOut(u) + h.settledFrom(u), "every unit is accounted for");
            uint256 perKey;
            for (uint8 k = 0; k < 2; k++) {
                uint64 s = bank.keyOf(u, h.keyHash(k)).settled;
                assertLe(s, h.highest(u, h.keyHash(k)), "never above what was signed");
                perKey += s;
            }
            assertEq(perKey, h.settledFrom(u));
        }
        assertEq(sum, bank.totalBalance());
        assertLe(sum, 1_000e6);
        assertEq(usdg.balanceOf(address(bank)), sum + bank.uncollected());
    }

    function invariant_no_rule_was_broken() public view {
        assertFalse(h.broken());
    }

    /// Whatever happened, everyone can leave with exactly what is left.
    function afterInvariant() public {
        for (uint256 i = 0; i < 4; i++) {
            address u = h.users(i);
            uint256 bal = left(u);
            if (bank.accountOf(u).exitAt == 0) {
                vm.prank(u);
                bank.requestExit();
            }
            vm.warp(vm.getBlockTimestamp() + 1 hours);
            uint256 before = usdg.balanceOf(u);
            vm.prank(u);
            bank.exit(u);
            assertEq(usdg.balanceOf(u) - before, bal);
        }
    }
}
