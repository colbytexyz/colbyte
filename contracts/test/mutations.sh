#!/usr/bin/env bash
# Plants one bug at a time in a copy of the contract and checks that the tests notice. Prints one line per bug; exits 1 if one slips through.
#   bash test/mutations.sh        (from contracts/, after setup.sh)
# The first six are looked for by the invariant tests alone, the last two (signatures) by the unit tests.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -R foundry.toml src test "$work/"; ln -s "$PWD/lib" "$work/lib"
bugs=(
  "settle ignores the signed budget|if (total > budget.maxTotal) revert OverBudget();||Invariant"
  "the balance is not reduced|a.balance -= uint128(amount);||Invariant"
  "a cancelled key can be settled for ever|if (cancelledAt != 0 \&\& block.timestamp >= cancelledAt + CANCEL_WINDOW) revert KeyIsCancelled();||Invariant"
  "an exit does not end old budgets|a.epoch += 1;||Invariant"
  "settling goes on after the exit is ready|if (a.exitAt != 0 \&\& block.timestamp >= a.exitAt) revert ExitReady();||Invariant"
  "a repeated total is charged again|uint256 amount = total - k.settled;|uint256 amount = total;|Invariant"
  "any signer is accepted|\&\& signer == user||ColbyteBalanceTest"
  "the signature is not checked|if (!_signed(b.user, budgetDigest(b), signature)) revert BadSignature();||ColbyteBalanceTest"
)
missed=0
for row in "${bugs[@]}"; do
  IFS='|' read -r name from to suite <<<"$row"
  python3 - "$PWD/src/ColbyteBalance.sol" "$work/src/ColbyteBalance.sol" "${from//\\&/&}" "$to" <<'PY'
import sys
src, out, a, b = sys.argv[1:]
s = open(src).read()
assert s.count(a) == 1, f"pattern found {s.count(a)} times: {a}"
open(out, "w").write(s.replace(a, b))
PY
  # A bug that does not even compile proves nothing, so the build has to pass first.
  (cd "$work" && forge build >/dev/null 2>&1) || { echo "ERROR does not compile: $name"; missed=1; continue; }
  if (cd "$work" && forge test --match-contract "$suite" >/dev/null 2>&1); then echo "MISSED $name"; missed=1; else echo "found  $name"; fi
done
exit $missed
