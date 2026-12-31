![TokenFlow on Stellar testnet. Of 31 tokens received, 6 were billed. The merchant received 0.006 test XLM and the buyer recovered 0.994.](docs/images/tokenflow.png)

# TokenFlow

**What should an AI provider collect when the user stops a response?** TokenFlow lets the buyer authorize small batches of verified output. A Stellar payment channel holds the deposit while the response streams. The merchant settles the latest accepted total and the buyer recovers the balance.

**[Visit the live website](https://tokenflow-delta.vercel.app/)** · **[Chat with Nemotron](https://tokenflow-delta.vercel.app/dashboard)** · [Watch the recorded payment](https://dadiengalfred.github.io/tokenflow/) · [Check the math](#4-payment-math-and-verification) · [Verify the archive](#10-quickstart-offline-verification--live-reproduction)

**Try the live chat.** New conversations use NVIDIA Nemotron 3 Ultra with no model download. Choose a starter card to draft a prompt or type your own. The hosted chat creates no Stellar transactions. Receipts in the side panel are separate recorded sessions.

[![TokenFlow with Nemotron 3 Ultra selected and four editable prompt starters](docs/images/new-chat.png)](https://tokenflow-delta.vercel.app/dashboard)

**Stellar testnet only.** The banner shows a [Qwen cancellation](https://stellar.expert/explorer/testnet/tx/0f4a6622f1772d173e5109a4fa83ff64d8869dcebb61af446d5d1748f13367a5). The public recording shows a separate session with 68 generated tokens and 50 acknowledged. Network fees are additional in both cases.

## Contents

1. [The streaming payment problem](#1-the-streaming-payment-problem)
2. [System architecture](#2-system-architecture)
3. [Browser acknowledgment](#3-browser-acknowledgment)
4. [Payment math and verification](#4-payment-math-and-verification)
   * [Price, cap and batch size](#41-price-cap-and-batch-size)
   * [Payout, refund and account balances](#42-payout-refund-and-account-balances)
   * [What the limit of one batch covers](#43-what-the-limit-of-one-batch-covers)
   * [What the two signatures cover](#44-what-the-two-signatures-cover)
   * [Model token accounting](#45-count-model-tokens-across-stream-boundaries)
   * [Watcher deadlines](#46-unilateral-close-and-watcher-deadlines)
5. [Session state and recovery](#5-session-state-and-recovery)
6. [Policy benchmarks](#6-policy-benchmarks)
7. [Testnet receipts](#7-testnet-receipts)
8. [Security and limitations](#8-security-and-limitations)
9. [Dashboard walkthrough](#9-dashboard-walkthrough)
10. [Quickstart and reproduction](#10-quickstart-offline-verification--live-reproduction)
11. [Repository map](#11-repository-map)
12. [License and attribution](#12-license--attribution)

## 1. The streaming payment problem

Suppose a buyer reserves 1 test XLM and stops after accepting 50 tokens worth 0.050. A provider may already have generated the next batch. Three payment policies give the parties different claims at that moment.

| Policy | What the merchant holds at interruption | What remains at risk |
|---|---|---|
| Sign the maximum in advance | A voucher for 1.000 until replaced | The buyer has authorized 0.950 above accepted usage. |
| Pay only at completion | No interim voucher | The provider may have delivered the entire response without a claim. |
| TokenFlow | A cumulative voucher for 0.050 | Up to one delivered batch awaits approval. Remote computation can run further ahead. |

TokenFlow uses Stellar’s experimental unidirectional channel for escrow and settlement. The application measures output, validates the content and stores signed acknowledgments locally. Individual tokens require no ledger transactions. The price applies to **accepted output**. A model provider’s own invoice is separate.

## 2. System Architecture

```mermaid
flowchart TD
    Browser["Dashboard"] <-->|Session and approval| API["Local Next.js API"]
    API --> Supervisor["Session supervisor"]
    Supervisor --> Worker["Payment worker"]
    CLI["Live CLI"] --> Worker
    Worker <-->|Output| Model["Qwen or NVIDIA"]
    Worker --> Client["Buyer signer"]
    Client <-->|Offer and signed ACK| Gateway["Merchant gateway"]
    Gateway --> Verifier["Isolated verifier"]
    Gateway --> Meter["SQLite meter"]
    Worker --> Journal["Transaction journal"]
    Journal -->|Open, close, refund| Channel["Stellar testnet channel"]
    Watcher["Fixture watcher"] -.->|Settle before deadline| Channel
```

### Component Ownership Boundary

| Layer | Provided By | Responsibility |
|---|---|---|
| **Escrow & Monetary Voucher Enforcement** | Stellar Soroban (`one-way-channel`) + `@stellar/mpp` + `@stellar/stellar-sdk` | Holds escrowed native XLM, verifies cumulative Ed25519 channel commitments, enforces cooperative close, unilateral close waiting period, and refund. |
| **Inference Metering & Application Protocol** | **TokenFlow** (`meter.ts`, `api.ts`, `model.ts`, `rail.ts`) | Canonical billable units, batch sizing ($6 \to 25$), content SHA-256 binding, dual signatures, HTTP 402 MPP challenge/credential binding, durable monotonic SQLite WAL state. |
| **Safety, Isolation & Recovery** | **TokenFlow** (`boundary.ts`, `journal.ts`, `vault.ts`, `watch.ts`, `delivery.ts`) | Signature verification in a separate process with `--permission`, XDR journaling before broadcast, exclusive SQLite run locks, AES-256-GCM role key wrapping, browser display approval, offline watcher. |
| **Independent Audit & Presentation** | **TokenFlow** (`verify/validate.mjs`, `viewer.py`, `web/`) | Offline proof verification without a wallet, dark monochrome landing page & proof explorer (`/`), dashboard with three panes (`/dashboard`), static replay without JavaScript (`static/index.html`). |


## 3. Browser acknowledgment

**Fund & send** authorizes supervised local signing up to the selected inference cap. The browser automatically acknowledges a validated offer after a short review window. The user can stop further approvals. Signing keys stay on the local server.

```mermaid
sequenceDiagram
    participant B as Browser
    participant C as Local client
    participant G as Merchant gateway
    participant S as Stellar testnet
    B->>C: Fund and send with prompt and cap
    C->>S: Open channel and deposit 1 test XLM
    S-->>C: Channel ID
    loop While active and below the cap
        G->>G: Persist one offer before delivery
        G-->>C: Batch, token evidence and challenge
        C-->>B: Stream response pieces
        C->>G: Request ACK challenge
        G-->>C: HTTP 402 with MPP challenge
        C->>C: Check challenge, channel and reconstructed text
        C-->>B: Offer ticket and cumulative token count
        alt Stop before display approval or timeout
            B-->>C: Stop or no approval
            C->>G: Freeze delivery and leave offer unsigned
        else Browser acknowledges the offer
            B->>C: Approve ticket for this session and count
            C->>C: Check channel again, sign and persist
            C->>G: Submit payment credential and content signature
            G->>G: Verify and atomically commit once
            G-->>C: Accepted cumulative amount
        end
    end
    alt Cooperative settlement
        G->>S: Close with highest accepted voucher
    else No accepted voucher
        C->>S: Initiate close, wait for eligibility and refund
    end
    S-->>C: Transfer events and transaction result
    C-->>B: Receipt after balance checks
```

The [dashboard](web/pages/dashboard.tsx) waits approximately 450 ms in a visible tab before displaying approval. [The worker](web/lib/delivery.ts) waits up to 20 seconds for a matching ticket. Stop can carry the **same already displayed approval** if its request is in flight. It cannot revoke an existing signature. Use one active tab per session. The CLI does not use this browser handshake.

## 4. Payment math and verification

The [protocol constants](web/lib/protocol.ts) set the price per accepted output token. A new voucher **replaces the previous total**. For batches of 6 and 2 tokens, the client signs 0.006 and then 0.008 test XLM. The merchant can claim 0.008 in total. Adding the signatures would count the first six tokens twice.

### 4.1 Price, cap and batch size

One test XLM equals 10,000,000 stroops. The [dashboard](web/pages/api/session.ts) parses a decimal cap and converts it to a token limit. [Payment arithmetic](rail.ts) then uses integer stroops, with decimal strings for amounts in signed JSON.

| Symbol | Meaning | Value in this build |
|---|---|---:|
| $D$ | Channel deposit | 10,000,000 stroops |
| $p$ | Price per acknowledged output token | 10,000 stroops |
| $C$ | Inference cap in stroops | 10,000 to 10,000,000 |
| $L$ | Token limit | 1 to 1,000 |
| $u_k$ | Output tokens in offer $k$ | 1 to 25 |
| $A_k$ | Cumulative amount if offer $k$ is accepted | Integer stroops |

The budget $\beta$ ranges from 0.001 to 1.000 test XLM with at most three decimal places. Valid budgets are exact multiples of the price, so the conversion below has no fractional token remainder. The request handler uses `Math.round(1000 * Number(budget))` after validation.

```math
C = 10^7 \beta, \qquad L = C/p = 1000\beta, \qquad C \le D
```

Starting at zero, each accepted offer advances the total once. A duplicate ACK returns the stored receipt. An unsigned offer changes neither the accepted count nor the payable total.

```math
A_0 = 0, \qquad A_k = A_{k-1} + p u_k = p \sum_{j=1}^{k} u_j
```

```math
1 \le u_k \le \min\left(b_k, L - A_{k-1}/p\right), \qquad A_{k-1} < A_k \le C
```

The [dashboard delivery loop](api.ts) targets $b_1=6$ and $b_k=25$ thereafter. With full batches except for the last, the number needed to reach the cap is

```math
N_{\mathrm{web}}(L)=1+\left\lceil\frac{\max(0,L-6)}{25}\right\rceil,
\qquad N_{\mathrm{uniform}}(L)=\left\lceil\frac{L}{25}\right\rceil .
```

For 1,000 tokens the dashboard schedule is **6 + 39 × 25 + 19 = 1,000**, or 41 offers. The uniform CLI schedule needs 40. These are also the respective offer limits in [live.ts](live.ts). Early end of sequence, cancellation or a shortened UTF-8 batch can change how many tokens are actually delivered.

### 4.2 Payout, refund and account balances

Let $m$ be the last consecutively accepted, verified batch after reconciliation. Use $m=0$ if nothing was accepted. Let $U$ be the accepted token count. On successful settlement, the merchant receives $P$ and the buyer recovers $R$.

```math
U=\sum_{j=1}^{m}u_j, \qquad P=A_m=pU, \qquad R=D-P, \qquad D-P-R=0
```

**Unused budget and refund answer different questions.** In the [Qwen cancellation](https://stellar.expert/explorer/testnet/tx/0f4a6622f1772d173e5109a4fa83ff64d8869dcebb61af446d5d1748f13367a5), the client accepted 6 of 31 delivered tokens with a limit of 40 tokens.

| Calculation | Test XLM |
|---|---:|
| Inference cap, 40 × 0.001 | 0.040 |
| Payout, 6 × 0.001 | 0.006 |
| Unused inference budget, 0.040 − 0.006 | 0.034 |
| Refund from escrow, 1.000 − 0.006 | **0.994** |

At zero accepted tokens the full deposit returns after a successful refund. At the full limit of 1,000 tokens the payout can consume the entire deposit. A zero transfer can be absent from the event log.

#### Check the account balances after fees

Take snapshots immediately before opening operations, after funding, and after settlement. The buyer pays the upload and opening fees $F_o$. Let $F_b$ and $F_m$ be the buyer’s and merchant’s additional settlement fees. With no unrelated account activity, [live.ts](live.ts) and the [archive verifier](verify/validate.mjs) can reconcile these changes.

| Interval | Buyer balance change | Merchant balance change |
|---|---:|---:|
| Before → funded | $-D-F_o$ | $0$ |
| Funded → after | $R-F_b$ | $P-F_m$ |
| Before → after | $-P-F_o-F_b$ | $P-F_m$ |

```math
\Delta B_{\mathrm{buyer}} + \Delta B_{\mathrm{merchant}} = -(F_o+F_b+F_m)
```

For the Qwen stop, the buyer lost 0.0381868 and the merchant gained 0.0028346 test XLM. The difference is exactly **0.0353522** in fees. The merchant’s gross payout was still 0.006.

#### Reproduce the archived story by hand

The [story receipt](evidence/44363a3e-542d-4fba-a0f6-fa3730c3343e.json) and [batch proof](evidence/44363a3e-542d-4fba-a0f6-fa3730c3343e.proof.json) describe a different run. The client signed twice.

| Offer | Generated tokens | Accepted increment in stroops | Running accepted total |
|---|---:|---:|---:|
| 1 | 25 | 250,000 | 250,000 |
| 2 | 25 | 250,000 | 500,000 |
| 3, interrupted | 18 | 0 | 500,000 |

The buyer recovered **9,500,000 stroops**. The merchant balance rose by 470,877 stroops after the close fee of 29,123 stroops. Reported fees were 57,512 for upload, 231,666 for open and 29,123 for close, totaling **318,301 stroops**. The public archive omits the upload envelope.

### 4.3 What the limit of one batch covers

Separate the model’s generated count $G$, the application’s delivered count $H$ and the accepted count $U$ at the same interruption. When all three are observable,

```math
G-U=\underbrace{(G-H)}_{\text{computed ahead}}+\underbrace{(H-U)}_{\text{delivered but unaccepted}} .
```

[SQLite permits one outstanding offer](meter.ts) and the worker waits for acceptance before delivering the next. In this sequential flow, the outstanding delivery has a maximum **list price** of 0.025 test XLM.

```math
0\le H-U\le25, \qquad 0\le p(H-U)\le250{,}000\ \text{stroops}
```

In the NVIDIA stop, **40 − 6 = (40 − 31) + (31 − 6) = 9 + 25**. The final 25 were delivered without an ACK. The other 9 were computed ahead. The bound says nothing about upstream costs or failure to collect an already signed voucher.

#### Compare authorization policies

Let $S$ be the maximum amount covered by a valid signed voucher at the comparison point. Excess authorization relative to accepted usage is

```math
E=\max(0,S-pU).
```

The [advance policy harness](compare.ts) signs the full cap first. If interrupted before replacement, $E=C-pU$. For a 1.000 cap and 25 accepted tokens this is **0.975 test XLM**, or 97.5% of the cap. The benchmark’s batch policy has $S=pU$ at the measured checkpoints, so $E=0$. Excess authorization measures what the signature covers, not a confirmed overpayment.

Browser approval, signing, merchant acceptance and settlement are distinct events. A signature can be in flight when a process fails. Reconcile the original session before comparing totals.

### 4.4 What the two signatures cover

Each accepted batch has an acknowledgment bound to its content and a monetary voucher. The application checks the content. The channel contract checks the payment commitment. Both use the buyer’s dedicated Ed25519 commitment key.

#### Content and token evidence

Let $H_{256}$ return lowercase SHA-256 hex and let $J$ denote the UTF-8 bytes of JavaScript `JSON.stringify` in the implementation’s field order. For text $T_k$, the digest is $d_k=H_{256}(\mathrm{UTF8}(T_k))$. [meter.ts](meter.ts) builds the output field as follows.

| Source | Signed output field |
|---|---|
| Qwen | `[sha(JSON.stringify(output.ids)), output.eof]` |
| NVIDIA | `[sha(JSON.stringify(output.cloud)), output.eof]` |
| Deterministic fixture | Literal `fixture-unicode-v1` |

The binding signs the following ordered array. The amounts are decimal **strings** in stroops. Field order, data types and serialization matter when reproducing the bytes.

```js
const message = JSON.stringify([
  "TokenFlow/3:stellar:testnet:25:10000",
  terms, index, textDigest, outputField, units,
  previousAmount, cumulativeAmount, serializedChallenge
])
```

The terms bind the request and session to the channel, recipient, signer, token and limit. Real inference adds model identity, tokenizer descriptor, prompt digest and price.

#### Monetary commitment

[rail.ts](rail.ts) encodes a Soroban `ScVal` map in XDR with symbol keys in the order below. The network digest uses raw bytes.

| Key | Value |
|---|---|
| `amount` | Signed integer of 128 bits containing the cumulative stroop amount |
| `channel` | Soroban address for this channel |
| `domain` | Symbol `chancmmt` |
| `network` | SHA-256 of the Stellar testnet network passphrase |

For the binding array $M_k$ and channel map $V_k$, the two messages differ even when the amount is identical.

```math
\sigma_k^{\mathrm{ack}}=\mathrm{Sign}_{sk}(J(M_k)), \qquad
\sigma_k^{\mathrm{pay}}=\mathrm{Sign}_{sk}(\mathrm{XDR}(V_k)).
```

The worker compares the commitment bytes with the simulated contract call `prepare_commitment`. The [offline verifier](verify/validate.mjs) reconstructs the archived messages and checks their signatures. Changing the channel or network changes the payment message.

### 4.5 Count model tokens across stream boundaries

[model.ts](model.ts) counts **model records**, independent of how the transport splits the text.

* **Qwen** returns token IDs from llama.cpp with `return_tokens` enabled. The client checks ID bounds, detokenizes the sequence and compares the reconstructed text with the delivered text.
* **NVIDIA** streams content records with `logprobs` and final usage enabled. A record carries its original byte array. A network event can contain zero, one or many token records. The model descriptor binds provider, returned model name and a hash of the response ID.

For NVIDIA batch $k$, the signed offset counts preceding tokens. Its size counts byte **arrays**, independent of how many bytes each token contains.

```math
\mathrm{offset}_k=A_{k-1}/p, \qquad u_k=\mathrm{length}(\mathrm{cloud.bytes}_k)
```

A UTF-8 character can span token boundaries. The decoder retains byte boundaries and selects a complete text prefix. The client checks that the decoded prefix matches the streamed text before signing. On a complete stream, final usage must satisfy

```math
\mathrm{completion\_tokens}=\mathrm{offset}_k+u_k+s,\qquad s\in\{0,1\}.
```

Here $s=1$ only for a validated empty NVIDIA stop record. It reconciles usage and adds **zero** to the bill. A truncated stream or inconsistent final usage blocks acceptance of the affected output. A cancelled stream may have no final usage record. The provider’s own computation then remains uncertain. See [cloud regression tests](cloud.test.ts).

### 4.6 Unilateral close and watcher deadlines

The buyer can initiate close with `close_start`. A separate [watcher](watch.ts) in the offline fixture attempts to settle the highest durable voucher before the refund becomes eligible. The deadline uses ledger numbers, independent of clock estimates.

```math
\ell_{\mathrm{due}}=\ell_{\mathrm{start}}+W, \qquad
\ell_{\mathrm{settle}}<\ell_{\mathrm{due}}\le\ell_{\mathrm{refund}}
```

| Recorded watcher event | Ledger | Check |
|---|---:|---|
| Buyer starts close | 6,506,634 | Waiting period is 16 ledgers |
| Watcher settles | 6,506,635 | 15 ledgers before eligibility |
| Refund becomes eligible | 6,506,650 | Start plus 16 |
| Buyer receives refund | 6,506,652 | 2 ledgers after eligibility |

This fixture demonstrates a successful recovery. Dashboard sessions have no independent watcher running continuously. Process failure or congestion can still cause the merchant to miss the deadline.


## 5. Session state and recovery

### Merchant state

[The gateway](meter.ts) uses SQLite WAL, a unique index for outstanding offers and a transaction that rechecks the current revision before committing. A repeated valid ACK returns the original receipt. A conflicting ACK cannot advance the same batch twice.

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : Channel Opened (i=0, total=0, rev=0)

    ACTIVE --> ACTIVE : offer(i+1) persisted (a IS NULL, unique outstanding)
    ACTIVE --> ACTIVE : ack(i+1) verified, i=i+1, total=A_(i+1), rev=rev+1

    ACTIVE --> COMPLETE : ack hits eof == true or i == count
    ACTIVE --> CAP : ack hits A_i == limit * 10000
    ACTIVE --> CANCELLED : User / browser cancel before ACK
    ACTIVE --> DISCONNECTED : HTTP response stream interrupted during a batch
    ACTIVE --> CLOSING : Stellar CloseEffectiveAtLedger detected
    ACTIVE --> PROVIDER_ERROR : Upstream inference error / malformed logprobs
    ACTIVE --> EOF : Provider returns 0 tokens

    COMPLETE --> [*] : Close & settle highest valid ACK (A_k*)
    CAP --> [*] : Close & settle A_k* == cap
    CANCELLED --> [*] : Close & settle A_k*, refund (D - A_k*)
    DISCONNECTED --> [*] : Close & settle A_k*, refund (D - A_k*)
    CLOSING --> [*] : Reconcile existing close and deadline
    PROVIDER_ERROR --> [*] : Close & settle prior valid A_k*
    EOF --> [*] : Close & settle A_k*
```

### Idempotent Transaction Journal (`journal.ts`)

Every Soroban transaction envelope is signed and persisted **before broadcast**, latching settlement intent (`close` vs `close_start`) so crashes or network timeouts never replace an uncertain transaction with a conflicting envelope:

```mermaid
flowchart TD
    P["Prepare & Sign Tx<br/>Compute Hash H"] --> S["Persist XDR in Vault<br/>Mark UNKNOWN"]
    S --> Q["getTransaction(H)"]
    Q -->|"SUCCESS"| OK["Mark SUCCESS<br/>Extract Fee & Ledger"]
    Q -->|"NOT_FOUND"| EXP{"No prior success and<br/>unexpired time bounds?"}
    EXP -->|"No / Expired"| STOP["Mark EXPIRED_OR_PRUNED_UNKNOWN<br/>Halt for Manual Reconciliation<br/>(Never Resubmit Replacement)"]
    EXP -->|"Yes (Valid)"| SEND["sendTransaction(identical XDR)<br/>Mark PENDING"]
    SEND --> POLL["Poll getTransaction(H)<br/>up to 40 × 2s"]
    POLL -->|"SUCCESS"| OK
    POLL -->|"Timeout / FAILED"| HALT["Fail Safe: Retain Journal<br/>Resume Same UUID Only"]
```


## 6. Policy benchmarks

[compare.ts](compare.ts) replays the archived story’s 25 / 25 / 18 token counts through local SQLite persistence and Ed25519 signing. It alternates policy order with six repetitions per policy in four scenarios. The [48 samples](evidence/bench.jsonl) and [aggregate results](evidence/aggregate.json) measure local metering and recovery only.

### Excess authorization at interruption

```mermaid
xychart-beta
    title "Excess Buyer Authorization on Interruption (XLM, lower is better)"
    x-axis ["Complete", "Interrupt @ 25 tok", "ACK Withheld", "SQLite Restart"]
    y-axis "Excess Authorization (XLM)" 0 --> 1.05
    bar [0.000, 0.975, 0.975, 0.000]
    bar [0.000, 0.000, 0.000, 0.000]
```

> The advance policy authorizes 0.975 test XLM above usage in two scenarios. All four values for the batch policy are zero.

### Median local metering time

Each pair shows batch billing (B) followed by advance authorization (A). End means completion, Stop means interruption after 25 tokens, Held means the second ACK was withheld, and Retry means the database was reopened.

```mermaid
xychart-beta
    title "Median Local SQLite WAL + Ed25519 Latency (ms)"
    x-axis ["End B", "End A", "Stop B", "Stop A", "Held B", "Held A", "Retry B", "Retry A"]
    y-axis "Median Latency (ms)" 0 --> 25
    bar [15.27, 10.88, 4.45, 5.34, 4.49, 5.36, 21.88, 14.77]
```

### Summary of 48 observations

| Scenario / Policy | Runs ($n$) | Excess Auth (stroops) | Excess Auth (XLM) | Unpaid Delivered Tokens | Median Local Time |
|---|---:|---:|---:|---:|---:|
| `complete / batch` | 6 | `0` | `0.000` | `0` | `15.27 ms` |
| `complete / advance` | 6 | `0` | `0.000` | `0` | `10.88 ms` |
| `interrupt / batch` | 6 | **`0`** | **`0.000`** | `0` | `4.45 ms` |
| `interrupt / advance` | 6 | `9,750,000` | `0.975` | `0` | `5.34 ms` |
| `unpaid / batch` | 6 | **`0`** | **`0.000`** | `25` ($\le 1$ batch) | `4.49 ms` |
| `unpaid / advance` | 6 | `9,750,000` | `0.975` | `0` | `5.36 ms` |
| `restart / batch` | 6 | `0` | `0.000` | `0` | `21.88 ms` |
| `restart / advance` | 6 | `0` | `0.000` | `0` | `14.77 ms` |

*Scope note: Models a documented advance authorization policy locally without executing any external service. Excludes model inference time, Stellar RPC latency, and network fees. The `interrupt` harness stops after 25 acknowledged tokens (earlier than the recorded Qwen run with 50 acknowledged tokens).*


## 7. Testnet receipts

### Dashboard runs

Each row represents a separate Chrome session with a 1.000 test XLM deposit. The two completions reached their cap of eight tokens. Both interruptions had a cap of 40 tokens. The browser recorded six acknowledged tokens at Stop. These newer receipts are separate from the public verifier’s three archived runs.

| Model and close transaction | Generated | Received | Billed | Paid | Refunded | Fees |
|---|---:|---:|---:|---:|---:|---:|
| [Qwen complete](https://stellar.expert/explorer/testnet/tx/89bad82f6e67c0e602e4005703245a4784a2e09f6c216a727da28bac04e0b103) | 8 | 8 | 8 | 0.008 | 0.992 | 0.0353522 |
| [Qwen cancel](https://stellar.expert/explorer/testnet/tx/0f4a6622f1772d173e5109a4fa83ff64d8869dcebb61af446d5d1748f13367a5) | 31 | 31 | 6 | 0.006 | 0.994 | 0.0353522 |
| [NVIDIA complete](https://stellar.expert/explorer/testnet/tx/330bf882ffa4e1822ac6b2bb1f1edd0ca45d8bc7dcc38b3f6e5b759fcd95048b) | 8 | 8 | 8 | 0.008 | 0.992 | 0.0352216 |
| [NVIDIA cancel](https://stellar.expert/explorer/testnet/tx/969d952a405d881c2a856289ac0c3de840899fd5a0302ab56e432237672082bf) | 40 | 31 | 6 | 0.006 | 0.994 | 0.0352205 |

Generated, received and billed count tokens. All money columns use test XLM. NVIDIA generation comes from the provider’s completion usage. The browser’s Generated counter tracks output collected by TokenFlow and can lag provider computation.

### Archived runs and separate preflight

| Run | Mode | Generated | Acknowledged | Paid (XLM) | Refunded (XLM) | Total Fees (XLM, Separate) | Soroban Channel Contract |
|---|---|---:|---:|---:|---:|---:|---|
| **story** *(archived viewer)* | Real Qwen2.5 CPU | `68` tok | `50` tok (2 ACKs) | `0.050` | `0.950` | `0.0318301` | [`CAUA6H…JVJHEP`](https://stellar.expert/explorer/testnet/contract/CAUA6HSFGARGLPQ3RGCGMJ4TIIMLRN6K3JTQQMEOCPJCK34MD3JVJHEP) |
| **cut** *(archived)* | Real Qwen2.5 CPU | `50` tok | `25` tok (1 ACK) | `0.025` | `0.975` | `0.0318301` | [`CBXZ3I…VO7MN2A`](https://stellar.expert/explorer/testnet/contract/CBXZ3IXNDL4PQDLQT6LB5KWLMKKGY4GHMQY3WZNWYWKB27TBEVO7MN2A) |
| **watch** *(archived)* | Offline Watcher Fixture | `75` units | `75` units (3 ACKs) | `0.075` | `0.925` | `0.0325029` | [`CBW3OY…ILVWVVK`](https://stellar.expert/explorer/testnet/contract/CBW3OYEETBM6ZDEJKZO6VVXFMLXXXWTPB7I5VIBCXV7RJMXLQILVWVVK) |
| **fresh** *(separate preflight)* | Real Qwen2.5 CPU (remapped WASM) | `75` tok | `50` tok (2 ACKs) | `0.050` | `0.950` | `2.3693405` *(incl. `2.3421943` upload)* | [`CC7PZO…4IUGI4MF`](https://stellar.expert/explorer/testnet/contract/CC7PZOQISCMKO6IEPGDVE5OXXDLKMUFRTO7WCONJKUF6YFKF4IUGI4MF) |

### Clickable Stellar Expert Transaction Links

* **`story` (Qwen2.5 · 68 generated, 50 paid)**
  * Upload (ID only, ledger `6,506,647`): [`90487e1c…47482a181a`](https://stellar.expert/explorer/testnet/tx/90487e1c9127ef073bfdc4b44e91df763867e9210c6869eb038a9e47482a181a)
  * Open (ledger `6,506,648`): [`ce1b9e37…c70452d4e3bf0`](https://stellar.expert/explorer/testnet/tx/ce1b9e3783f0d6e909358825a91177628b50fa2169e20efb1cac70452d4e3bf0)
  * Close & Refund (ledger `6,506,652`): [`999a62a0…c44e179712c27`](https://stellar.expert/explorer/testnet/tx/999a62a0ffeaae46be122eed958906d5316ec9825c911ad87cdc44e179712c27)
* **`cut` (Qwen2.5 · early interrupt after 25 tokens)**
  * Upload (ID only, ledger `6,506,627`): [`4efdb018…6ad8c2fc073878`](https://stellar.expert/explorer/testnet/tx/4efdb0180260a98b8c75c754cd6aa69b825afd485338cb2fa26ad8c2fc073878)
  * Open (ledger `6,506,628`): [`e6cc07fb…9c044f0c8b0ac23`](https://stellar.expert/explorer/testnet/tx/e6cc07fb82e008843f46333ee5f0ba027166396c2553710439c044f0c8b0ac23)
  * Close & Refund (ledger `6,506,631`): [`6ea0e0ad…63ced84d08ccccb`](https://stellar.expert/explorer/testnet/tx/6ea0e0ade9af5b4bb61c06d1c49d73ca6cc418d0542f4b87f63ced84d08ccccb)
* **`watch` (Gateway offline · independent watcher deadline recovery)**
  * Upload (ID only, ledger `6,506,627`): [`4062e035…a78e1e43456862`](https://stellar.expert/explorer/testnet/tx/4062e035731f63b2e1420898b4c97462fe124fceb1b01ac9d7a78e1e43456862)
  * Open (ledger `6,506,628`): [`3620d454…7f9e397ce2e48a`](https://stellar.expert/explorer/testnet/tx/3620d454cfd910682105bae509432e21f48b69b2f1f501d9847f9e397ce2e48a)
  * Buyer Initiates Close (ledger `6,506,634`): [`860b8357…5023bc558f0abbd`](https://stellar.expert/explorer/testnet/tx/860b83574e5a840ff885409e8ffdcaef9cda45c503af4ee85f023bc558f0abbd)
  * Watcher Settlement `0.075 XLM` (ledger `6,506,635`): [`b98afc8b…bd2d5bdfd03e40`](https://stellar.expert/explorer/testnet/tx/b98afc8bca44890136761b5baf5afde46050b6813f50bfbe86bd2d5bdfd03e40)
  * Buyer Refund `0.925 XLM` (ledger `6,506,652`): [`7f75f4c6…4e0934771a5d5ece`](https://stellar.expert/explorer/testnet/tx/7f75f4c65dcbd72269e21260a1618f59955d35ebeee44e5c4e0934771a5d5ece)
* **`fresh` (Separate clean remapped WASM reproduction)**
  * Upload (ledger `6,513,579`): [`c47ab0ff…91ba947851f8`](https://stellar.expert/explorer/testnet/tx/c47ab0ff4cbfaf2424343ada3e9ddcb2d52459fbcd0badd21b8c91ba947851f8)
  * Open (ledger `6,513,580`): [`1b193332…9c33a9c56c205f4f`](https://stellar.expert/explorer/testnet/tx/1b1933327da3a49c1cd5d7cbd570e74249e984cf7ca8c51e9c33a9c56c205f4f)
  * Close & Refund (ledger `6,513,584`): [`e2f6ce18…49bce8a6d34b779e79`](https://stellar.expert/explorer/testnet/tx/e2f6ce18e827573333be9003908d6bb82be507cb34832d49bce8a6d34b779e79)

**Fee and privacy note.** The cap covers inference only. Network fees can exceed the deposit. The fresh contract upload alone cost 2.3421943 test XLM. The original WASM and archived upload envelopes are withheld for privacy. Historical testnet records may still expose a local build path. These measurements do not establish production pricing or savings.


## 8. Security and limitations

| Control | Implementation | Purpose |
|---|---|---|
| **Isolated Verifier Process** | [boundary.ts](boundary.ts) + [verifier.ts](verifier.ts) launched with Node `--permission` explicit `--allow-fs-read` allowlist and empty `env: {}` | Verifier cannot read `.private` keys or secrets; startup check rejects a read of `.private/buyer.wrap`. |
| **Atomic Replay & Race Guard** | [meter.ts](meter.ts) SQLite `WAL`, `synchronous=FULL`, `fullfsync=ON`, partial unique index `outstanding`, optimistic CAS `revision` | Concurrent ACK races, duplicate charges, stale replay, and >1 unacknowledged outstanding batch. |
| **Role Key Wrapping** | [vault.ts](vault.ts) encrypts buyer and merchant keys with distinct AES-256-GCM wrapping keys (`0o600` files, `0o700` dirs) | Accidental plaintext key exposure in logs, web bundles, or snapshots. |
| **Local Web Guardrails** | [web/pages/api/session.ts](web/pages/api/session.ts) enforces `Host: 127.0.0.1:3064`, `Origin`, `x-tokenflow: local`, `HttpOnly; SameSite=Strict` cookie | CSRF, DNS rebinding, and public unauthenticated signing. |
| **Browser Display Ticket** | [web/lib/delivery.ts](web/lib/delivery.ts) binds each signing step to a UUID ticket for that session after a `450ms` display review window (`20s` timeout) | Restricts signing to one approved offer. A displayed approval may already be in flight at cancellation. |
| **Idempotent XDR Journal** | [journal.ts](journal.ts) persists signed envelopes before broadcast and latches close intent | Double spending or submitting conflicting replacement transactions after network uncertainty. |

### Limits of the demonstration

* **Testnet only**: No mainnet funds, no production SLA, no formal contract audit claimed (`one-way-channel` is upstream experimental Apache-2.0 software).
* **Local key custody**: The local orchestrator runs under one OS user; Node permissions do not defend against an attacker with root access or control of that account.
* **Local signing only**. The public GitHub Pages payload is a static recording. Keep the signing API, model server, keys, journals and databases private and on loopback.
* **Recovery limits**. No independent watcher continuously protects every dashboard run. A lost cookie can require manual recovery. See [security and recovery](docs/SECURITY.md).
* **Cloud inference trust boundary**: Cloud logprob metering relies on the provider honestly reporting `logprobs` content bytes and `completion_tokens`; providers do not cryptographically sign inference. See [docs/SECURITY.md](docs/SECURITY.md).


## 9. Dashboard walkthrough

**[Start a conversation](https://tokenflow-delta.vercel.app/dashboard)**

1. Choose **Build an app**, **Explain a concept**, **Write a message** or **Plan a project**. Edit the draft before pressing **Enter**. Use **Shift+Enter** for a new line.
2. Ask another question in the same thread. Choose **Stop** to interrupt a reply.
3. Choose **New Chat** to bring back the four starters. Select a conversation in the sidebar to resume it with its original model.

![Nemotron recalling the project name Aurora in a second reply](docs/images/browser-chat.png)

**Privacy and storage.** Cloud chat sends your prompt and recent conversation through TokenFlow to NVIDIA. Avoid sensitive data. For local inference, select **Qwen2.5** before sending the first message. Qwen downloads about 491 MB from Hugging Face on first use. Its prompts stay on your device. The browser saves up to 30 conversations across both modes. Anyone sharing that browser profile can read them.

Choose **View replay** to inspect a recorded Stellar session. Choose **Back to chat** to return. The [standalone recording](https://dadiengalfred.github.io/tokenflow/) also works without a model download.

**Local testnet walkthrough**. Open the [workspace](web/pages/dashboard.tsx) at `http://127.0.0.1:3064/dashboard` after completing the local setup below. **Fund & send** creates a new testnet session.

![TokenFlow dashboard with model selection, prompt composer, token counters and settlement panel](docs/images/dashboard.png)

1. Choose **Qwen** for local CPU inference or **NVIDIA** for cloud inference. Auto tries NVIDIA first, with Qwen as a fallback before the stream starts.
2. Enter a prompt of up to 512 UTF-8 bytes. Leave out sensitive data. Set the inference cap to `0.040` for up to 40 output tokens. The channel deposits 1.000 test XLM regardless of the lower cap.
3. Click **Fund & send** once. Watch Received, Acknowledged, Signed and Accepted. The counters can advance at different times.
4. Click **Cancel & settle** during delivery. In the captured Qwen session below, 31 tokens had arrived, 6 were acknowledged and 25 remained unsigned.

![Qwen cancellation with 31 received, 6 acknowledged, 25 unacknowledged and 0.006 test XLM accepted](docs/images/cancellation.png)

5. Wait for **Verified settlement**. The receipt on the right shows the payout, explicit refund, network fees and links to the Stellar ledgers. Here, the channel closed at ledger 6517790.

![Confirmed Qwen settlement showing 0.006 paid, 0.994 refunded, 0.0353522 in fees and zero channel balance](docs/images/settlement.png)

If the outcome is **Unknown** or **Refund pending**, keep the session ID and journal. Use **Reconcile** on the original run when available. Never open a second payment to recover an uncertain transaction.


## 10. Quickstart, Offline Verification & Live Reproduction

### 10.1 Play the Static Recording Without a Wallet

```sh
python3 -m http.server 8766 --bind 127.0.0.1 --directory static
```

Open `http://127.0.0.1:8766/` (or open `static/index.html` directly offline). No model, wallet, or signing runs here.

### 10.2 Verify the archived proofs

Tested with Node `26.14.0` and npm `11.21.3`. Install the locked Stellar SDK dependencies once. After that, `node verify/validate.mjs` runs offline.

```sh
shasum -a 256 -c SHA256SUMS
(cd verify && npm ci --ignore-scripts) && node verify/validate.mjs
```

Expect `PASS` for `watch` (`3 ACKs`), `story` (`2 ACKs`), and `cut` (`1 ACK`), checking signed ACKs, retained envelopes, transfer events and balance arithmetic. The [proof manifest](evidence/manifest.json) lists the three excluded uploads. Offline checks cannot establish consensus or prove human delivery. See [verification scope](docs/REVIEW.md).

### 10.3 Setup & Run the Full Automated Test Suite

From a disposable copy with Git and network access:

```sh
sh setup.sh
```

`setup.sh` fetches and verifies the pinned `@stellar/mpp` commit (`59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1`) against `vendor.sha256`, applies the minimal `buildClose` export patch, builds, typechecks, and runs `rail.test.ts`, `core.test.ts`, `cloud.test.ts`, and `chat.test.ts` (including deterministic cloud streaming with logprob bytes, crash/kill recovery across 3 Node processes, concurrent ACK races, and isolated verifier probes without provider API keys).

### 10.4 Run the local dashboard

Complete section 10.3 first. For live funding, build and inspect the channel in step 1 of section 10.5. For Qwen, also start the model in step 2. Return to the project root in another terminal before starting the dashboard.

```sh
(cd web && npm ci --ignore-scripts && NEXT_TELEMETRY_DISABLED=1 npm run build)
(cd web && NEXT_TELEMETRY_DISABLED=1 node_modules/.bin/next start -H 127.0.0.1 -p 3064)
```

* Open `http://127.0.0.1:3064/` for the landing page and `http://127.0.0.1:3064/dashboard` for the live dashboard with three panes.
* For cloud inference, configure `NVIDIA_API_KEY` and optionally `NVIDIA_MODEL` in a private, gitignored `.env.local` file before starting the server. Set file permissions to `600`. Never commit credentials.

### 10.5 Reproduce a Supervised Live Stellar Testnet Interruption (CLI)

1. **Build the pinned Soroban channel contract** (in a separate directory with Rust `1.100.1`, per [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)):
   ```sh
   git clone https://github.com/stellar-experimental/one-way-channel.git
   cd one-way-channel
   git checkout --detach 25dea1b303495a7a4184af7605bbb7671ff08da6
   rustup target add wasm32v1-none
   RUSTFLAGS="--remap-path-prefix=$HOME=/builder --remap-path-prefix=$PWD=/workspace" \
     cargo build --locked -p channel --release --target wasm32v1-none
   export CHANNEL_BUILD="$PWD/target/wasm32v1-none/release/channel.wasm"
   ```
   Return to the disposable TokenFlow root in the same shell. This scan catches common personal paths only. Inspect the binary and stop if the digest or paths are unexpected.
   ```sh
   test -f "$CHANNEL_BUILD" && cp "$CHANNEL_BUILD" channel.wasm &&
   python3 -c 'import pathlib,sys,re; b=pathlib.Path("channel.wasm").read_bytes(); sys.exit(bool(re.search(rb"[/\\](Users|home|private|Volumes)[/\\]",b)))' &&
   shasum -a 256 channel.wasm > channel.sha256
   ```
   *(Documented remapped Intel macOS build SHA-256: `9d8afc5e2764848498f7d0b4c944ff208f79561e7a37aa0adcaa25365791c4a9`.)*

2. **Download & verify local Qwen2.5-0.5B CPU runtime**:
   ```sh
   mkdir -p .review
   curl -fLsS https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf -o .review/model.gguf
   curl -fLsS https://github.com/ggml-org/llama.cpp/releases/download/b8500/llama-b8500-bin-macos-x64.tar.gz -o .review/bin.tgz
   shasum -a 256 -c evidence/model.sha256 evidence/server.sha256 && tar xzf .review/bin.tgz -C .review
   .review/llama-b8500/llama-server -m .review/model.gguf -ngl 0 -t 2 -np 1 -c 2048 --host 127.0.0.1 --port 8091 --no-webui
   ```

3. **Fund one new testnet channel**. In a second terminal at the disposable project root, preserve the archive first. Stop on any error. The CLI interrupts before the third ACK if the model reaches that offer.
   ```sh
   test ! -e recorded && mv evidence recorded && mkdir evidence && cp recorded/model.sha256 recorded/server.sha256 evidence/ &&
   node token-test.ts &&
   TF_PROMPT='Write a lyrical poem in ten lines about a lighthouse that dreams of sailing past the moon.' node live.ts story &&
   node evidence.ts --export --tokens --rpc && node archive.mjs
   ```
   If interrupted, keep `.private/` and run `node live.ts story RUN_UUID` with the original UUID. Never fund another session to recover a pending one. The separate fixture `sh offline.sh` funds another testnet session.


## 11. Repository Map

```text
tokenflow/
├── README.md                  # Full technical specification, protocol math, graphs & reproduction
├── LICENSE                    # MIT license for original TokenFlow code
├── LICENSE-channel            # Upstream Apache-2.0 license for experimental one-way-channel
├── THIRD_PARTY_NOTICES.md     # Exact upstream pins, revisions & attributions
├── SHA256SUMS                 # Checksums for release files and the manifest
├── release-manifest.json      # Structured checksum & proof index
├── setup.sh                   # Reproducible pinned @stellar/mpp fetch, patch, build & test script
│
├── rail.ts                    # Integer stroop quote() & Soroban ScVal commitment builder
├── meter.ts                   # Durable SQLite WAL gateway & buyer ACK state machine
├── api.ts                     # HTTP 402 MPP challenge/credential server & batch delivery loop
├── model.ts                   # NVIDIA metering using token bytes + local Qwen2.5 adapter
├── live.ts                    # Full Stellar Testnet Soroban channel orchestrator
├── journal.ts                 # XDR journal before broadcast & idempotent submission/recovery
├── vault.ts                   # AES-256-GCM wrapped key storage for each role & exclusive run locks
├── boundary.ts / verifier.ts  # Node --permission isolated signature verifier
├── supervisor.ts              # Detached web run supervisor with coalesced view snapshots
├── watch.ts / offline.sh      # Independent offline watcher for unilateral close deadline recovery
├── compare.ts / benchmark.ts  # Compare advance and batch policies across 48 observations
├── evidence.ts / archive.mjs  # Receipt exporter & Stellar RPC envelope archiver
├── viewer.py                  # Static HTML generator without JavaScript -> static/index.html
├── rail.test.ts / core.test.ts / cloud.test.ts / chat.test.ts  # Vitest verification suites
│
├── verify/                    # Standalone offline cryptographic verifier (validate.mjs)
├── evidence/                  # Public verified receipts, proofs, RPC archives & bench.jsonl
├── static/index.html          # Static CSP restricted recorded replay explorer (GitHub Pages)
├── docs/                      # Review scope, security notes and README images
└── web/                       # Unified Next.js 16 + Tailwind dark app (/ landing + /dashboard)
    ├── pages/index.tsx        # Monochrome dark landing page & Stellar proof explorer
    ├── pages/dashboard.tsx    # Local testnet, browser chat and proof replays
    ├── components/BrowserChat.tsx # Local conversation history and streaming
    ├── lib/browserModel.ts    # Pinned Qwen download, verification and inference
    ├── pages/api/             # Local /api/info & /api/session endpoints
    ├── components/            # DiamondMark, SessionSidebar, PipelineRail, TelemetryGrid, EscrowMeter, ReceiptCard
    ├── lib/                   # protocol.ts, provider.ts, delivery.ts, recorded-data.json
    ├── public/images/         # Local bespoke dark 3D architectural visuals
    └── vercel.json            # Vercel deployment settings
```


## 12. License & Attribution

Dadieng Alfred Gabriel licenses the original TokenFlow source code under the [MIT License](LICENSE). External dependencies, including Stellar's experimental `one-way-channel` contract (Apache-2.0), `@stellar/mpp` (pinned version fetched during setup), `@stellar/stellar-sdk`, `Qwen2.5-0.5B-Instruct-GGUF`, and `llama.cpp`, retain their respective licenses as documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
