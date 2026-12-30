# What can a reviewer establish?

TokenFlow serves AI inference providers and automated API clients that need predictable interruption billing. The application binds model, prompt digest, session, channel, token IDs, output, recipient and cumulative price to acknowledgments. The upstream contract enforces monetary vouchers. It does not measure the inference.

## Independent archive check

From the root after installing verify dependencies run `node verify/validate.mjs`. Eight retained SUCCESS records cover three opens, two cooperative closes and the fixture's close initiation, watcher settlement and refund. The verifier reconstructs Stellar testnet transaction hashes and checks source signatures, recorded fees, opening envelope presence of the original WASM digest, open event fields, commitment key, ACK and monetary signatures, batch sequence, text digests, ID counts and signed ID hashes, cumulative price, cap, payout and refund transfer events and recorded balance arithmetic. Amounts are integer stroops. The manifest's generated and accepted fields count batches.

For the original digest see evidence/manifest.json. The three excluded upload IDs remain there for explorer lookup. No upload envelope, original binary, upload signature or upload fee can be independently verified from this subset. The story's 260789 retained fee stroops plus 57512 reported upload fee give 318301. No envelope has been rewritten. Public testnet records may expose the original build path even though this copy omits it.

Transaction signatures authenticate transaction inputs. RPC results, events, balances, timestamps and unsigned offers are archived observations. The offline check cannot prove consensus, actual delivery, inference provenance, tokenizer reconstruction, or independent receipt of the final 18 tokens. Cross-check Explorer while history is available. Never supply signing keys to a reviewer.

## Comparison

See evidence/bench.jsonl and aggregate.json. compare.ts replayed the same 25/25/18 story unit counts through local SQLite WAL and signatures with alternating policy order, six repetitions per policy per case. Advance signed the maximum up front and replaced it on completion. Batch signed cumulative usage after each accepted offer. Restart reopened SQLite after one batch and retried the insert. This tests idempotence, not full process recovery.

|Scenario|Advance / batch median ms|Excess XLM, advance / batch|Unpaid delivered tokens, advance / batch|
|---|---|---|---|
|Complete|10.88 / 15.27|0 / 0|0 / 0|
|Stop after 25|5.34 / 4.45|0.975 / 0|0 / 0|
|Second ACK withheld|5.36 / 4.49|0.975 / 0|0 / 25|
|Reopen|14.77 / 21.88|0 / 0|0 / 0|

48 local observations. Excess compares authorization with acknowledged value. Actual settlement may be lower. The [documented fallback](https://github.com/stellar-experimental/stellar-mpp-demo/blob/a3e2d4f5a9d1233c384a50228479016d1467114d/SPEC.md#phase-3-channel-close--settlement) inspired the harness. It never ran the upstream service. No model or chain time, network fees or overhead of a production client were measured here. Generation ahead of delivery can still cost the provider. No evidence of savings or market demand.

## Licensing and scope

Original TokenFlow source is licensed under [MIT](../LICENSE). Third-party notices remain separate. The MPP pin in setup.sh declares MIT in package.json and the README License section. No standalone license, copyright notice file or full grant text was found in that tree. No fetched code is included. Setup fetches commit 59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1 and adds only the export keyword to async function buildClose at sdk/src/channel/server/Channel.ts line 1676. The local subset is checked by vendor.sha256. Hold vendoring until exact notice and rights are confirmed. If the pin becomes unavailable, use the static recording and released-SDK verifier. Do not substitute another payment protocol. See THIRD_PARTY_NOTICES.md and SECURITY.md.
