// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title ColbyteBalance
/// @notice Prepaid USDG for API requests on Robinhood Chain, with one spending budget per API key.
///
/// A person puts in a small amount and signs a budget for each key. The budget is the most that key can ever cost over its whole
/// life. The operator can settle what a key has used, up to its signed budget and up to what is in the account, never more. What is
/// left can be taken out by its owner after a fixed wait, without anyone's agreement.
///
/// A budget names the operator that may use it and the payee whose requests it pays for. The owner of this contract can replace both
/// and can stop new deposits, but a budget signed for one pair is worthless for any other. No function here lets the owner move, lock
/// or delay the balance of a user. Whoever holds the current operator key can settle up to the signed budgets: that is the trust a
/// signature gives, and the reason to keep budgets small.
contract ColbyteBalance is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------------------------------------ fixed rules

    /// @notice Most one wallet can hold here (USDG has 6 decimals).
    uint256 public constant WALLET_CAP = 25e6;
    /// @notice Most all wallets together can hold here.
    uint256 public constant TOTAL_CAP = 1_000e6;
    /// @notice Wait between asking for the balance and taking it. Past use can be settled during the wait and not after it.
    uint256 public constant EXIT_DELAY = 1 hours;
    /// @notice After a key is cancelled, use from before can be settled for this long and then never again.
    uint256 public constant CANCEL_WINDOW = 1 hours;
    /// @notice A budget can never be used more than this far ahead of its own end.
    uint256 public constant MAX_BUDGET_LIFE = 90 days;

    bytes32 public constant KEY_BUDGET_TYPEHASH = keccak256(
        "KeyBudget(address user,bytes32 keyHash,uint64 maxTotal,uint64 validUntil,uint32 epoch,address operator,address payee)"
    );

    IERC20 public immutable USDG;

    // ------------------------------------------------------------------------------------------------ state

    struct Account {
        /// USDG units left.
        uint128 balance;
        /// When a requested exit can be taken; 0 when none was requested.
        uint64 exitAt;
        /// Goes up with every exit. A budget names the epoch it belongs to, so an exit ends every budget signed before.
        uint32 epoch;
    }

    struct KeyUse {
        /// Settled over the whole life of the key, in USDG units. Never goes down.
        uint64 settled;
        /// When the key was cancelled; 0 while it is not.
        uint64 cancelledAt;
    }

    /// What a user signs (EIP-712; the domain adds this chain and this contract). `keyHash` is the SHA-256 of the API key.
    /// `maxTotal` is the most the key can cost over its whole life, not an extra amount.
    struct KeyBudget {
        address user;
        bytes32 keyHash;
        uint64 maxTotal;
        uint64 validUntil;
        uint32 epoch;
        address operator;
        address payee;
    }

    mapping(address user => Account) private _accounts;
    mapping(address user => mapping(bytes32 keyHash => KeyUse)) private _keys;
    /// @notice Sum of all user balances.
    uint256 public totalBalance;
    /// @notice Settled and not collected yet.
    uint256 public uncollected;

    address public owner;
    address public pendingOwner;
    address public operator;
    address public payee;
    /// @notice Starts closed. The owner opens deposits once machines are running.
    bool public depositsOpen;

    event Deposited(address indexed user, uint256 amount);
    event Settled(address indexed user, bytes32 indexed keyHash, uint64 total, uint256 amount);
    event KeyCancelled(address indexed user, bytes32 indexed keyHash, uint64 lastSettleAt);
    event ExitRequested(address indexed user, uint64 exitAt);
    event ExitCancelled(address indexed user);
    event Exited(address indexed user, address to, uint256 amount, uint32 newEpoch);
    event Collected(address indexed payee, uint256 amount);
    event OperatorChanged(address operator);
    event PayeeChanged(address payee);
    event DepositsOpen(bool open);
    event OwnershipOffered(address to);
    event OwnershipTaken(address owner);

    error NotOwner();
    error NotOperator();
    error ZeroAddress();
    error ZeroAmount();
    error DepositsClosed();
    error OverWalletCap();
    error OverTotalCap();
    error WrongAmountReceived();
    error ExitPending();
    error NoExitRequested();
    error StillWaiting();
    error ExitReady();
    error AlreadyCancelled();
    error KeyIsCancelled();
    error WrongEpoch();
    error BudgetExpired();
    error BudgetTooLong();
    error OverBudget();
    error OverBalance();
    error NothingNew();
    error BadSignature();
    error WrongPair();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address usdg, address owner_, address operator_, address payee_) EIP712("ColbyteBalance", "1") {
        if (usdg == address(0) || owner_ == address(0) || operator_ == address(0) || payee_ == address(0)) {
            revert ZeroAddress();
        }
        USDG = IERC20(usdg);
        owner = owner_;
        operator = operator_;
        payee = payee_;
    }

    // ------------------------------------------------------------------------------------------------ for users

    /// @notice Adds USDG to the caller's own balance. Needs an allowance for this amount.
    function deposit(uint256 amount) external nonReentrant {
        if (!depositsOpen) revert DepositsClosed();
        if (amount == 0) revert ZeroAmount();
        Account storage a = _accounts[msg.sender];
        if (a.exitAt != 0) revert ExitPending();
        if (amount > WALLET_CAP || a.balance + amount > WALLET_CAP) revert OverWalletCap();
        if (totalBalance + amount > TOTAL_CAP) revert OverTotalCap();
        a.balance += uint128(amount);
        totalBalance += amount;
        emit Deposited(msg.sender, amount);
        uint256 before = USDG.balanceOf(address(this));
        USDG.safeTransferFrom(msg.sender, address(this), amount);
        if (USDG.balanceOf(address(this)) != before + amount) revert WrongAmountReceived();
    }

    /// @notice Ends a key for good. Use from before can still be settled for CANCEL_WINDOW, within its budget.
    function cancelKey(bytes32 keyHash) external {
        KeyUse storage k = _keys[msg.sender][keyHash];
        if (k.cancelledAt != 0) revert AlreadyCancelled();
        k.cancelledAt = uint64(block.timestamp);
        emit KeyCancelled(msg.sender, keyHash, uint64(block.timestamp + CANCEL_WINDOW));
    }

    /// @notice Starts the wait for taking out everything that is left.
    function requestExit() external {
        Account storage a = _accounts[msg.sender];
        if (a.exitAt != 0) revert ExitPending();
        a.exitAt = uint64(block.timestamp + EXIT_DELAY);
        emit ExitRequested(msg.sender, a.exitAt);
    }

    /// @notice Keeps the balance here after all.
    function cancelExit() external {
        Account storage a = _accounts[msg.sender];
        if (a.exitAt == 0) revert NoExitRequested();
        a.exitAt = 0;
        emit ExitCancelled(msg.sender);
    }

    /// @notice Pays out all that is left once the wait is over, and ends every budget signed before.
    /// @param to Receives it. USDG has an issuer that can freeze addresses, so another address can be named.
    function exit(address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        Account storage a = _accounts[msg.sender];
        if (a.exitAt == 0) revert NoExitRequested();
        if (block.timestamp < a.exitAt) revert StillWaiting();
        uint256 amount = a.balance;
        a.balance = 0;
        a.exitAt = 0;
        a.epoch += 1;
        totalBalance -= amount;
        emit Exited(msg.sender, to, amount, a.epoch);
        if (amount != 0) USDG.safeTransfer(to, amount);
    }

    // ------------------------------------------------------------------------------------------------ settling

    /// @notice Settles what a key has used. `total` is the new total of the key's whole life, so sending it twice changes nothing.
    function settle(KeyBudget calldata budget, uint64 total, bytes calldata signature) external nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        checkBudget(budget, signature);
        if (total > budget.maxTotal) revert OverBudget();
        KeyUse storage k = _keys[budget.user][budget.keyHash];
        if (total <= k.settled) revert NothingNew();
        Account storage a = _accounts[budget.user];
        uint256 amount = total - k.settled;
        if (amount > a.balance) revert OverBalance();
        k.settled = total;
        a.balance -= uint128(amount);
        totalBalance -= amount;
        uncollected += amount;
        emit Settled(budget.user, budget.keyHash, total, amount);
    }

    /// @notice Sends settled money to the payee of this moment. Anyone can call it. Settled money is no longer a user's balance.
    function collect() external nonReentrant {
        uint256 amount = uncollected;
        if (amount == 0) revert ZeroAmount();
        uncollected = 0;
        emit Collected(payee, amount);
        USDG.safeTransfer(payee, amount);
    }

    // ------------------------------------------------------------------------------------------------ owner

    /// @notice Works at once. Budgets signed for the operator before cannot be used by the new one; people have to sign again.
    function setOperator(address operator_) external onlyOwner {
        if (operator_ == address(0)) revert ZeroAddress();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    /// @notice Switches the operator off at once, for a lost or stolen key. Nothing can be settled until a new one is set.
    function removeOperator() external onlyOwner {
        operator = address(0);
        emit OperatorChanged(address(0));
    }

    /// @notice Works at once. A budget signed for another payee cannot be settled until its user signs again.
    function setPayee(address payee_) external onlyOwner {
        if (payee_ == address(0)) revert ZeroAddress();
        payee = payee_;
        emit PayeeChanged(payee_);
    }

    /// @notice Opens or stops new deposits. Balances, settling and exits are not affected.
    function setDepositsOpen(bool open) external onlyOwner {
        depositsOpen = open;
        emit DepositsOpen(open);
    }

    function offerOwnership(address to) external onlyOwner {
        pendingOwner = to;
        emit OwnershipOffered(to);
    }

    function takeOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTaken(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------ reading

    function accountOf(address user) external view returns (Account memory) {
        return _accounts[user];
    }

    function keyOf(address user, bytes32 keyHash) external view returns (KeyUse memory) {
        return _keys[user][keyHash];
    }

    /// @notice The EIP-712 digest a user signs for a budget.
    function budgetDigest(KeyBudget calldata b) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    KEY_BUDGET_TYPEHASH, b.user, b.keyHash, b.maxTotal, b.validUntil, b.epoch, b.operator, b.payee
                )
            )
        );
    }

    /// @notice Reverts with the reason when this budget could not be settled right now, whatever the amount.
    function checkBudget(KeyBudget calldata b, bytes calldata signature) public view {
        if (b.operator == address(0) || b.operator != operator || b.payee != payee) revert WrongPair();
        Account storage a = _accounts[b.user];
        if (b.epoch != a.epoch) revert WrongEpoch();
        if (a.exitAt != 0 && block.timestamp >= a.exitAt) revert ExitReady();
        if (block.timestamp > b.validUntil) revert BudgetExpired();
        if (b.validUntil > block.timestamp + MAX_BUDGET_LIFE) revert BudgetTooLong();
        uint256 cancelledAt = _keys[b.user][b.keyHash].cancelledAt;
        if (cancelledAt != 0 && block.timestamp >= cancelledAt + CANCEL_WINDOW) revert KeyIsCancelled();
        if (!_signed(b.user, budgetDigest(b), signature)) revert BadSignature();
    }

    // ------------------------------------------------------------------------------------------------ internal

    /// Only a signature made by the wallet's own key counts (also right for wallets with delegated code): 65 bytes, low s, v 27 or 28.
    /// Contract wallets are left out on purpose. They can change their answer after the use, so a budget of theirs would promise nothing.
    function _signed(address user, bytes32 digest, bytes calldata signature) private pure returns (bool) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        return err == ECDSA.RecoverError.NoError && signer != address(0) && signer == user;
    }
}
