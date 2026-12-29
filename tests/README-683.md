# UI v6.8.3 corrective candidate

Start at the immutable release 60 revision 36445c112d8ed23b94a824faf4638987a20344e8.
Create a separate checkout for the candidate. The database fixture uses the Node 24
SQLite adapter and migrations through 0024. Run these from the candidate root
with the project's jsdom and Playwright dependencies available.

```
mkdir -p .tmp
npm test
node tests/charter.test.mjs
node scripts/verify-overview.mjs
node tests/sweep682.cjs
node tests/acceptance683.cjs
```

To rerun the original cases, build the v6.8.1 reference at eea21051f6f39bfeac21a76d4445140548dcb729 in a separate checkout.
Run these in the candidate directory. Supply the original exception file as CSV.
Set HQ_TEST_CHROMIUM to an installed Chromium executable for the browser checks.

```
node tests/archive682.cjs "$HQ_681" --baseline
python tests/exceptions682.py "$HQ_CSV" "$(git rev-parse HEAD)"
E="$HQ_681" node tests/priors682.cjs
node tests/acceptance683.cjs "$HQ_682"
```

The first invocation of acceptance683.cjs checks the candidate using an isolated
database. The optional directory argument records the previous bundled app
for comparison. These tests do not reach production, sign live jobs, send
notifications, certify a reader study or replace physical-device review.

On a future authorized rollout, apply the additive 0024 migration before the
new worker starts. Keep the existing schedules. A claim with no matching
durable outcome must stay unresolved. Do not delete the claim or repeat
settlement. For rollback, use the saved release 60 worker and retain the
database, audit trace, receipts and ledger. Review any open correction first.
