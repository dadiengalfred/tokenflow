# TokenFlow — Pay for the Output, Not the Interruption

> **Interruption-safe, batch-acknowledged AI inference payments settled over Stellar Soroban one-way payment channels.**
>
> **Built on Stellar · Designed for the agentic economy.**

[Recorded Replay Demo](https://dadiengalfred.github.io/tokenflow/) · [Public Source](https://github.com/dadiengalfred/tokenflow) · [Archived Proof Manifest](evidence/manifest.json) · [Verification Scope](docs/REVIEW.md) · [Security & Recovery](docs/SECURITY.md) · [Third-Party Attribution](THIRD_PARTY_NOTICES.md)

---

## Table of Contents

1. [Problem Statement & Solution](#1-problem-statement--solution)
2. [System Architecture](#2-system-architecture)
3. [Protocol Interaction & Browser Acknowledgment Handshake](#3-protocol-interaction--browser-acknowledgment-handshake)
4. [Complete Mathematical Specification](#4-complete-mathematical-specification)
   - [4.1 Integer Stroop Pricing & Cumulative Recurrence](#41-integer-stroop-pricing--cumulative-recurrence)
   - [4.2 Settlement Conservation & Account Balance Identities](#42-settlement-conservation--account-balance-identities)
   - [4.3 Buyer & Provider Risk Bounds](#43-buyer--provider-risk-bounds)
   - [4.4 Dual Ed25519 & Soroban XDR Commitment Math](#44-dual-ed25519--soroban-xdr-commitment-math)
   - [4.5 Cloud Logprob-Byte Metering & UTF-8 Stream Invariants](#45-cloud-logprob-byte-metering--utf-8-stream-invariants)
   - [4.6 Unilateral Close & Offline Watcher Deadline Math](#46-unilateral-close--offline-watcher-deadline-math)
5. [State Machines & Failure Journaling](#5-state-machines--failure-journaling)
6. [Visual Benchmarks & Empirical Policy Analysis](#6-visual-benchmarks--empirical-policy-analysis)
7. [Verified Stellar Testnet Proof Matrix](#7-verified-stellar-testnet-proof-matrix)
8. [Security Model, Isolation & Limitations](#8-security-model-isolation--limitations)
9. [User Interfaces (Landing Page, 3-Pane Dashboard & Static Replay)](#9-user-interfaces-landing-page-3-pane-dashboard--static-replay)
10. [Quickstart, Offline Verification & Live Reproduction](#10-quickstart-offline-verification--live-reproduction)
11. [Repository Map](#11-repository-map)
12. [License & Attribution](#12-license--attribution)

---

## 1. Problem Statement & Solution

### The Problem: The Streaming Payment Mismatch

AI inference streams fail in production — connections drop, clients cancel mid-response, spend caps are reached, or provider processes crash. Conventional payment architectures force one party to absorb the entire failure:

| Payment Model | What Happens on Mid-Stream Interruption | Who Absorbs Unbounded Risk |
|---|---|---|
| **Advance Maximum Authorization** | Buyer signs the full cap ($1.000\ \text{XLM}$) upfront. If the stream breaks after 50 tokens ($0.050\ \text{XLM}$), a maximum fallback authorization still covers up to $1.000\ \text{XLM}$. | **Buyer** (up to $95\%$ excess authorization) |
| **Pay-After-Completion** | Provider generates and streams the entire response with no payment claim until EOF. If the client disconnects, the provider holds zero enforceable vouchers. | **Provider** (up to $100\%$ unpaid compute) |
| **TokenFlow (Bounded Batch ACKs)** | Buyer escrows once on Soroban and signs cumulative off-chain vouchers every $\le 25$ verified tokens. Channel closes at the highest accepted ACK and refunds unused XLM. | **Bounded symmetrically**: $0$ excess buyer auth; $\le 1$ batch ($\le 0.025\ \text{XLM}$) max unpaid provider offer |

### The Solution

**Pay for the intelligence you receive, not the output you never get.**

TokenFlow layers deterministic token metering, dual Ed25519 content-and-voucher commitments, durable SQLite WAL state transitions, process-isolated verification, and restart-safe transaction journaling on top of Stellar's Machine Payments Protocol (MPP) and experimental Soroban one-way payment channel:

1. **Single On-Chain Escrow**: The buyer deposits $1.000\ \text{test XLM}$ once into a Soroban one-way channel contract — zero per-token blockchain transactions.
2. **Sequential Verified Batches**: The provider streams an initial batch of up to $6$ tokens (local fast-start) followed by batches of up to $25$ tokens. Each batch carries exact token evidence (local Qwen2.5 token IDs or cloud `logprobs` raw byte arrays) and a SHA-256 content digest.
3. **Incremental Off-Chain Commitments**: After verifying output integrity (and, in the local web dashboard, receiving a session-scoped browser display approval ticket), the client signs a cumulative Ed25519 voucher advancing authorization monotonically ($0.025 \to 0.050\ \text{XLM}$).
4. **Interruption-Safe Settlement & Refund**: If the buyer cancels or disconnects at any point, the gateway freezes issuance, settles the highest accepted voucher on Stellar, and returns the exact unspent balance to the buyer. If the gateway goes offline, an independent watcher (`watch.ts`) settles the highest durable voucher before the refund deadline expires.

---

## 2. System Architecture

```mermaid
flowchart TD
    subgraph UI["User & Operator Surfaces"]
        B["Browser UI (/ Landing & /dashboard 3-Pane Workspace)"]
        CLI["TypeScript CLI (live.ts / watch.ts / verify/validate.mjs)"]
    end

    subgraph Web["Local Supervised Web Tier (127.0.0.1:3064)"]
        API["Next.js API (/api/info, /api/session)<br/>HttpOnly SameSite Cookie + Host/Origin Guard"]
        DEL["Browser Display Approval (web/lib/delivery.ts)<br/>Single-Offer UUID Ticket · 450ms Review · 20s Timeout"]
        SUP["Detached Supervisor (supervisor.ts)<br/>Exclusive SQLite Lock + Coalesced 50ms View Snapshots"]
    end

    subgraph Core["TokenFlow Metering & Payment Core"]
        ORCH["Session Orchestrator (live.ts)<br/>Idempotent XDR Journal (journal.ts) + Vault (vault.ts)"]
        GW["Merchant HTTP Gateway (api.ts + meter.ts)<br/>SQLite WAL · synchronous=FULL · CAS Transitions"]
        ISO["Isolated Verifier Subprocess (boundary.ts + verifier.ts)<br/>Node --permission FS Allowlist · Empty Env · Public Inputs Only"]
        CL["Buyer Commitment Client (meter.ts)<br/>Monotonic Local SQLite + Dual Ed25519 Signer"]
    end

    subgraph Inf["Multi-Provider Inference Layer (model.ts)"]
        NV["NVIDIA NIM Cloud<br/>nemotron-3-ultra-550b-a55b<br/>Logprobs Byte-Array Metering"]
        OAI["OpenAI-Compatible Adapter<br/>Tested in cloud.test.ts<br/>Logprobs Byte-Array Metering"]
        QW["Local CPU Fallback<br/>Qwen2.5-0.5B-Instruct GGUF<br/>Pinned Token IDs + /detokenize"]
    end

    subgraph Chain["Stellar Testnet · Protocol 30"]
        SOR["Soroban One-Way Payment Channel<br/>channel.wasm (Pinned Upstream Revision)"]
        RPC["Stellar RPC + Horizon / Explorer<br/>Contract Storage & Native Transfer Events"]
        W["Independent Offline Watcher (watch.ts)<br/>Durable Voucher Settle Before Deadline"]
    end

    B <-->|"Adaptive Poll / Display Ticket"| API
    API --> DEL
    API -->|"Spawn Detached"| SUP
    SUP --> ORCH
    CLI --> ORCH

    ORCH -->|"1. Open / Close / Refund"| SOR
    ORCH -->|"2. Stream Batches"| GW
    GW <-->|"Generate"| NV
    GW <-->|"Adapter"| OAI
    GW <-->|"Fallback"| QW
    GW <-->|"402 Challenge + ACK"| CL
    GW <-->|"IPC Verify"| ISO
    CL -.->|"Await Display Approval"| DEL

    SOR <--> RPC
    W -->|"Poll CloseEffectiveAtLedger & Settle"| SOR
```

### Component Ownership Boundary

| Layer | Provided By | Responsibility |
|---|---|---|
| **Escrow & Monetary Voucher Enforcement** | Stellar Soroban (`one-way-channel`) + `@stellar/mpp` + `@stellar/stellar-sdk` | Holds escrowed native XLM, verifies cumulative Ed25519 channel commitments, enforces cooperative close, unilateral close waiting period, and refund. |
| **Inference Metering & Application Protocol** | **TokenFlow** (`meter.ts`, `api.ts`, `model.ts`, `rail.ts`) | Canonical billable units, batch sizing ($6 \to 25$), content SHA-256 binding, dual signatures, HTTP 402 MPP challenge/credential binding, durable monotonic SQLite WAL state. |
| **Safety, Isolation & Recovery** | **TokenFlow** (`boundary.ts`, `journal.ts`, `vault.ts`, `watch.ts`, `delivery.ts`) | Process-isolated `--permission` signature verifier, pre-broadcast XDR journaling, exclusive SQLite run locks, AES-256-GCM role key wrapping, browser display approval, offline watcher. |
| **Independent Audit & Presentation** | **TokenFlow** (`verify/validate.mjs`, `viewer.py`, `web/`) | Zero-wallet offline proof verification, dark monochrome landing page & proof explorer (`/`), 3-pane dual-mode dashboard (`/dashboard`), zero-JS static replay (`static/index.html`). |

---

## 3. Protocol Interaction & Browser Acknowledgment Handshake

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser (/dashboard)
    participant Buyer as Buyer Client (meter.ts)
    participant GW as Merchant Gateway (api.ts)
    participant Verifier as Isolated Verifier (--permission)
    participant Model as Inference Provider (NVIDIA / Qwen2.5)
    participant Stellar as Stellar Soroban Channel

    Buyer->>Stellar: Upload WASM + Create Channel (Deposit D = 1.000 XLM)
    Stellar-->>Buyer: Confirmed Channel ID (balance = 10,000,000 stroops)

    loop Batch k = 1, 2, ... while ACTIVE & !cancelled & A_k <= L*p
        GW->>Stellar: Guard Check (CloseEffectiveAtLedger == null)
        GW->>Model: Request next batch (u_k <= 6 on k=1, else <= 25)
        Model-->>GW: Output bytes/token IDs + text + eof
        GW->>GW: Persist immutable batch k in SQLite WAL (a IS NULL)
        GW-->>Buyer: HTTP 200 Batch Offer (text, digest, u_k, A_k, MPP challenge)
        Buyer->>Browser: Stream FRAME pieces + Offer Ticket (450ms review)
        alt User clicks "Cancel & settle" before approval
            Browser-->>Buyer: Cancel signal (freezes approval & aborts upstream)
            Buyer->>GW: Stop session (batch k stays UNACKNOWLEDGED)
        else Approved within 20s
            Browser-->>Buyer: Approve Ticket (ticket UUID, units)
            Buyer->>Buyer: Verify digest, token bytes/IDs, monotonic A_k <= cap
            Buyer->>GW: POST /ack (no Authorization)
            GW-->>Buyer: HTTP 402 Payment Required (WWW-Authenticate: MPP challenge)
            Buyer->>Buyer: Sign binding sig + Soroban voucher sig (Ed25519) & persist
            Buyer->>GW: POST /ack (Authorization + X-Binding)
            GW->>Verifier: IPC {op: "verify", terms, batch, ack}
            Verifier-->>GW: {valid: true}
            GW->>GW: BEGIN IMMEDIATE — re-verify & CAS update (revision+1)
            GW-->>Buyer: HTTP 200 Receipt {index: k, digest, amount: A_k}
        end
    end

    GW->>Stellar: buildClose(channel, A_k*, voucher_sig_k*)
    Stellar-->>GW: Confirmed Transfer Events: Payout A_k* to Provider, Refund (D - A_k*) to Buyer
    GW-->>Browser: Verified Receipt + Stellar Expert Ledger Links
```

---

## 4. Complete Mathematical Specification

Every monetary quantity in TokenFlow is represented strictly as an exact integer (`BigInt`) in **stroops** to eliminate IEEE-754 floating-point drift.

### 4.1 Integer Stroop Pricing & Cumulative Recurrence

Let the native Stellar asset unit conversion be:

$$1\ \text{XLM} = 10^7\ \text{stroops} = 10{,}000{,}000\ \text{stroops}$$

The pinned protocol constants defined in [web/lib/protocol.ts](web/lib/protocol.ts) and enforced in [rail.ts](rail.ts) and [meter.ts](meter.ts) are:

| Symbol | Code Identifier | Exact Value | Human Equivalent |
|---|---|---|---|
| $D$ | `deposit` | $10{,}000{,}000\ \text{stroops}$ | $1.000\ \text{XLM}$ |
| $p$ | `unitPrice` | $10{,}000\ \text{stroops/token}$ | $0.001\ \text{XLM/token}$ |
| $b_1$ | `firstBatch` | $6\ \text{tokens}$ | $0.006\ \text{XLM}$ (local fast-start first batch) |
| $b_{\max}$ | `maxBatch` | $25\ \text{tokens}$ | $0.025\ \text{XLM}$ per full batch |
| $L_{\max}$ | `deposit / unitPrice` | $1{,}000\ \text{tokens}$ | Maximum billable tokens per $1\ \text{XLM}$ channel |
| $B_{\text{prompt}}$ | `promptBytes` | $512\ \text{bytes}$ | Maximum UTF-8 prompt length |

For a user-selected spend cap $\beta \in (0, 1.000]$ XLM (validated by regex `/^(1(\.0{1,3})?|0\.\d{1,3})$/`), the integer token cap $L$ is:

$$L = \text{round}\!\left(\beta \cdot \frac{D}{p}\right) = \text{round}(1000\beta) \in \{1, 2, \dots, 1000\}$$

For sequential batches $k = 1, 2, \dots, N$, let $u_k$ be the billable units in batch $k$ and $A_k$ be the cumulative authorized payment in stroops (`quote(previous, units)` in [rail.ts](rail.ts)):

$$A_0 = 0$$

$$A_k = A_{k-1} + u_k \cdot p = p \sum_{j=1}^{k} u_j$$

Subject to the strict invariants enforced on **both** client and merchant:

$$1 \le u_k \le b_{\max} = 25, \qquad A_{k-1} \ge 0, \qquad A_k > A_{k-1}, \qquad A_k \le L \cdot p \le D$$

The maximum number of batches $N_{\max}$ needed to exhaust the entire $L = 1000$ token cap without dropping final tokens (verified in [core.test.ts](core.test.ts)) is:

$$N_{\max} = \begin{cases} 1 + \left\lceil \dfrac{L_{\max} - b_1}{b_{\max}} \right\rceil = 1 + \left\lceil \dfrac{1000 - 6}{25} \right\rceil = 1 + 40 = 41 & \text{if short first batch } (b_1 = 6) \\[10pt] \left\lceil \dfrac{L_{\max}}{b_{\max}} \right\rceil = \left\lceil \dfrac{1000}{25} \right\rceil = 40 & \text{if uniform } 25\text{-token batches} \end{cases}$$

---

### 4.2 Settlement Conservation & Account Balance Identities

Let $k^* \in \{0, 1, \dots, N\}$ be the index of the **highest durably acknowledged and verified batch** before channel freeze. Let $U_{\text{gen}}$ be total generated tokens, $U_{\text{ack}} = \sum_{j=1}^{k^*} u_j$ be acknowledged tokens, and $U_{\text{unack}} = U_{\text{gen}} - U_{\text{ack}}$ be unacknowledged tokens.

On channel close, the Soroban contract executes exact stroop conservation:

$$\text{Payout} = A_{k^*} = U_{\text{ack}} \cdot p$$

$$\text{Refund} = D - A_{k^*} = D - U_{\text{ack}} \cdot p$$

$$\text{ChannelBalance}_{\text{final}} = D - \text{Payout} - \text{Refund} = 0$$

Network transaction fees are **strictly separate** from the inference cap $L \cdot p$ and escrow deposit $D$. Let $B_a(t)$ denote the on-chain native XLM balance of account $a \in \{\text{buyer}, \text{merchant}\}$ at snapshot $t \in \{\text{before}, \text{funded}, \text{after}\}$. Both [live.ts](live.ts) and the offline verifier [verify/validate.mjs](verify/validate.mjs) assert the exact ledger balance identities:

1. **Funding identity** (after contract upload fee $f_{\text{upload}}$ and open fee $f_{\text{open}}$):

$$B_{\text{buyer}}(\text{before}) - B_{\text{buyer}}(\text{funded}) = D + f_{\text{upload}} + f_{\text{open}}$$

$$B_{\text{merchant}}(\text{before}) = B_{\text{merchant}}(\text{funded})$$

2. **Settlement & refund identity** (given post-funding buyer fees $F_{\text{buyer}}$ and merchant settlement fees $F_{\text{merchant}}$):

$$B_{\text{merchant}}(\text{after}) - B_{\text{merchant}}(\text{funded}) + F_{\text{merchant}} = \text{Payout} = A_{k^*}$$

$$B_{\text{buyer}}(\text{after}) - B_{\text{buyer}}(\text{funded}) + F_{\text{buyer}} = \text{Refund} = D - A_{k^*}$$

3. **Native SAC transfer event multiset equality**:

$$\mathcal{E}_{\text{transfers}} = \bigl[\, (\text{buyer} \to c,\, D),\; (c \to \text{merchant},\, A_{k^*}),\; (c \to \text{buyer},\, D - A_{k^*}) \,\bigr]$$

*(Omitting the merchant transfer if $A_{k^*} = 0$, or the refund transfer if $D - A_{k^*} = 0$.)*

#### Worked Proof — Recorded `story` Run (`44363a3e`)

| Variable | Exact Stroops | XLM Equivalent | Formula Check |
|---|---:|---:|---|
| $D$ (Escrow Deposit) | `10,000,000` | `1.0000000` | $1000 \times 10{,}000$ |
| $U_{\text{gen}}$ / $U_{\text{ack}}$ / $U_{\text{unack}}$ | `68` / `50` / `18` tok | — | $25 + 25 + 18 = 68$; $25 + 25 = 50$ |
| $A_1$ (Batch 1 ACK) | `250,000` | `0.0250000` | $0 + 25 \times 10{,}000$ |
| $A_2 = A_{k^*}$ (Batch 2 ACK) | `500,000` | `0.0500000` | $250{,}000 + 25 \times 10{,}000$ |
| Batch 3 (18 tok, Interrupted) | `0` added | `0.0000000` | Unsigned; excluded from close |
| $\text{Refund} = D - A_{k^*}$ | `9,500,000` | `0.9500000` | $10{,}000{,}000 - 500{,}000$ |
| $B_{\text{buyer}}(\text{funded}) \to B_{\text{buyer}}(\text{after})$ | `99,989,710,822` $\to$ `99,999,210,822` | `+0.9500000` | $\Delta + 0 = 9{,}500{,}000$ ✓ |
| $B_{\text{merchant}}(\text{funded}) \to B_{\text{merchant}}(\text{after})$ | `100,000,000,000` $\to$ `100,000,470,877` | `+0.0470877` | $\Delta + 29{,}123 = 500{,}000$ ✓ |
| Total Fees ($f_{\text{upload}} + f_{\text{open}} + f_{\text{close}}$) | `57,512 + 231,666 + 29,123 = 318,301` | `0.0318301` | Separate from $D$ ✓ |

---

### 4.3 Buyer & Provider Risk Bounds

Define **Excess Authorization** $E$ as the monetary gap between what the buyer has cryptographically authorized ($A_{\text{auth}}$) and the value of output the buyer actually acknowledged ($U_{\text{ack}} \cdot p$):

$$E = A_{\text{auth}} - U_{\text{ack}} \cdot p$$

- **Under Advance Maximum Fallback** ($A_{\text{auth}} = D$ when interrupted before final commitment):

$$E_{\text{advance}} = D - U_{\text{ack}} \cdot p$$

  For $U_{\text{ack}} = 50$ (`story`): $E_{\text{advance}} = 9{,}500{,}000\ \text{stroops} = 0.950\ \text{XLM}$ ($95\%$ excess).
  For $U_{\text{ack}} = 25$ (`cut` & benchmark `interrupt`): $E_{\text{advance}} = 9{,}750{,}000\ \text{stroops} = 0.975\ \text{XLM}$ ($97.5\%$ excess).

- **Under TokenFlow Batch Billing** ($A_{\text{auth}} = A_{k^*} = U_{\text{ack}} \cdot p$):

$$E_{\text{TokenFlow}} = A_{k^*} - U_{\text{ack}} \cdot p = 0 \quad \forall\, k^* \in \{0, \dots, N\}$$

Define **Provider Unpaid Delivered Exposure** $R_{\text{provider}}$ when the client receives batch $k^* + 1$ ($U_{\text{deliv}} = U_{\text{ack}} + u_{k^*+1}$) and withholds its ACK. Because SQLite enforces a partial unique index `CREATE UNIQUE INDEX outstanding ON batches((1)) WHERE a IS NULL`, **at most one unacknowledged batch can ever exist**:

$$0 \le U_{\text{deliv}} - U_{\text{ack}} \le b_{\max} = 25 \implies R_{\text{provider}} \le b_{\max} \cdot p = 250{,}000\ \text{stroops} = 0.025\ \text{XLM}$$

*(Note: Upstream provider compute expenditure for generation ahead of delivery is a separate operational cost not bounded by list-price token value.)*

---

### 4.4 Dual Ed25519 & Soroban XDR Commitment Math

Every accepted batch $k$ requires **two distinct Ed25519 signatures** from the buyer's dedicated commitment keypair $(sk, pk)$ registered as `CommitmentKey` in the Soroban channel's instance storage.

#### 1. Canonical Content & Output Digests

Let $T_k$ be the well-formed UTF-8 string of batch $k$, and $\text{SHA-256}(\cdot)$ output lowercase 64-character hex:

$$d_k = \text{SHA-256}\!\left(\text{UTF-8}(T_k)\right)$$

$$h^{\text{out}}_k = \begin{cases} \bigl[\text{SHA-256}(\text{JSON}(\text{ids}_k)),\; \text{eof}_k\bigr] & \text{local pinned Qwen2.5 } (\forall\, x \in \text{ids}_k,\; 0 \le x < 151{,}643) \\[6pt] \bigl[\text{SHA-256}(\text{JSON}(\text{cloud}_k)),\; \text{eof}_k\bigr] & \text{cloud logprobs-v1 } (\text{bytes}, \text{offset}, \text{completionTokens}, \text{emptyStop}) \\[6pt] \text{"fixture-unicode-v1"} & \text{deterministic Unicode fixture} \end{cases}$$

#### 2. Application-Level Binding Signature ($\sigma^{\text{bind}}_k$)

Binds protocol version, immutable session terms $\Theta$, batch index $k$, text digest $d_k$, output commitment $h^{\text{out}}_k$, unit count $u_k$, previous and cumulative stroops $(A_{k-1}, A_k)$, and the serialized HTTP 402 MPP challenge $C_k$:

$$m^{\text{bind}}_k = \text{UTF-8}\!\Bigl(\text{JSON}\bigl[\,\text{"TokenFlow/3:stellar:testnet:25:10000"},\; \Theta,\; k,\; d_k,\; h^{\text{out}}_k,\; u_k,\; A_{k-1},\; A_k,\; C_k\,\bigr]\Bigr)$$

$$\sigma^{\text{bind}}_k = \text{Ed25519\_Sign}_{sk}\!\left(m^{\text{bind}}_k\right) \in \{0,1\}^{512}$$

#### 3. Soroban On-Chain Channel Voucher Commitment ($\sigma^{\text{vouch}}_k$)

Must match the Soroban contract's `prepare_commitment(amount)` retval **byte-for-byte** (verified live in [live.ts](live.ts) via `simulateTransaction` and offline in [verify/validate.mjs](verify/validate.mjs)):

$$N_{\text{hash}} = \text{SHA-256}\!\left(\text{"Test SDF Network ; September 2015"}\right) \in \{0,1\}^{256}$$

$$M_{\text{chan}}(c, A_k) = \text{ScVal::Map}_{\text{XDR}}\!\left(\begin{aligned}
\text{"amount"} &\mapsto \text{ScVal::I128}(A_k) \\
\text{"channel"} &\mapsto \text{ScVal::Address}(c) \\
\text{"domain"} &\mapsto \text{ScVal::Symbol}(\text{"chancmmt"}) \\
\text{"network"} &\mapsto \text{ScVal::Bytes}(N_{\text{hash}})
\end{aligned}\right)$$

$$\sigma^{\text{vouch}}_k = \text{Ed25519\_Sign}_{sk}\!\left(M_{\text{chan}}(c, A_k)\right) \in \{0,1\}^{512}$$

Because $M_{\text{chan}}$ domain-separates `network`, `channel`, and `domain`, any voucher replayed across channels or networks (e.g. Testnet vs. Pubnet) fails signature verification unconditionally (`rail.test.ts` & `core.test.ts`).

---

### 4.5 Cloud Logprob-Byte Metering & UTF-8 Stream Invariants

For OpenAI-compatible and NVIDIA NIM cloud streaming ([model.ts](model.ts), [cloud.test.ts](cloud.test.ts)), TokenFlow **never invents synthetic token counts or fake vocabulary IDs**. Instead, every request enables `logprobs: true` and `stream_options: { include_usage: true }` (plus `chat_template_kwargs: { enable_thinking: false }` for NVIDIA Nemotron 3):

1. **Provider Descriptor Binding**:
   $$\text{tokenizer}_{\text{cloud}} = \text{"cloud:"} \mathbin{\|} \text{provider} \mathbin{\|} \text{":logprobs-v1:"} \mathbin{\|} \text{model} \mathbin{\|} \text{":"} \mathbin{\|} \text{SHA-256}(\text{response\_id})$$
   $$\text{modelHash}_{\text{cloud}} = \text{SHA-256}(\text{tokenizer}_{\text{cloud}})$$

2. **Exact Byte-Array Unit Accounting**:
   Each sampled token record $r_j$ provides raw byte array $\mathbf{b}_j \in \{0, \dots, 255\}^{m_j}$ ($1 \le m_j \le 4096$). Across batch $k$:
   $$u_k = \left|\text{cloud.bytes}_k\right| \in \{1, \dots, 25\}, \qquad \text{offset}_k = \frac{A_{k-1}}{p} = \sum_{j=1}^{k-1} u_j$$

3. **UTF-8 Multibyte BPE Reconstruction**:
   Because BPE tokens can split partway through a multi-byte UTF-8 scalar (such as emojis or CJK characters), each token byte array is decoded incrementally via `TextDecoder('utf-8', { fatal: true, ignoreBOM: true })` with `{ stream: true }`, asserting exact byte-for-byte equality against the streamed `delta.content` before signing.

4. **Final Usage Reconciliation & NVIDIA Empty-Stop Handling**:
   On stream termination (`eof = true`), TokenFlow verifies:
   $$\text{offset}_k + u_k + \mathbb{1}_{\text{emptyStop}} = \text{completion\_tokens}$$
   If NVIDIA emits one trailing empty stop record (`bytes: null` on `finish_reason: "stop"`), `emptyStop = true` is signed into the cryptographic evidence for reconciliation, while billing **$0\ \text{stroops}$** for it. Any midstream empty record, missing logprob byte, mismatched `completion_tokens`, or missing `[DONE]` freezes billing for the affected output.

---

### 4.6 Unilateral Close & Offline Watcher Deadline Math

If the merchant gateway goes offline while holding signed vouchers, the buyer can recover unused escrow via unilateral close, while an independent watcher ([watch.ts](watch.ts)) protects the merchant's earned payout within the contract waiting window $W$:

$$L_{\text{due}} = L_{\text{close\_start}} + W$$

| Event | Ledger Constraint | Contract Action |
|---|---|---|
| Buyer calls `close_start()` | $L = L_{\text{close\_start}}$ | Sets `CloseEffectiveAtLedger` $= L_{\text{due}}$; freezes new batch issuance |
| Watcher calls `settle`$(A_{k^*}, \sigma^{\text{vouch}}_{k^*})$ | $L_{\text{close\_start}} < L_{\text{settle}} < L_{\text{due}}$ | Pays $A_{k^*}$ to merchant before deadline expires |
| Buyer calls `refund()` | $L_{\text{refund}} \ge L_{\text{due}}$ | Returns $D - A_{k^*}$ to buyer; channel balance becomes $0$ |

In the recorded `watch` testnet proof ($W = 16$ ledgers):

$$L_{\text{close\_start}} = 6{,}506{,}634 \implies L_{\text{due}} = 6{,}506{,}650$$
$$L_{\text{settle}} = 6{,}506{,}635 \quad (\text{15 ledgers of safety margin before } L_{\text{due}})$$
$$L_{\text{refund}} = 6{,}506{,}652 \ge 6{,}506{,}650 \quad \checkmark$$

---

## 5. State Machines & Failure Journaling

### Gateway Metering State Machine (`meter.ts` — SQLite WAL + Optimistic CAS)

Every state change executes inside `BEGIN IMMEDIATE` with `WHERE revision = ? AND total = ? AND state = ?` so concurrent HTTP acknowledgments can never double-commit:

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : Channel Opened (i=0, total=0, rev=0)

    ACTIVE --> ACTIVE : offer(i+1) persisted (a IS NULL, unique outstanding)
    ACTIVE --> ACTIVE : ack(i+1) verified — i=i+1, total=A_(i+1), rev=rev+1

    ACTIVE --> COMPLETE : ack hits eof == true or i == count
    ACTIVE --> CAP : ack hits A_i == limit * 10000
    ACTIVE --> CANCELLED : User / browser cancel before ACK
    ACTIVE --> DISCONNECTED : HTTP response stream severed mid-batch
    ACTIVE --> CLOSING : On-chain CloseEffectiveAtLedger detected
    ACTIVE --> PROVIDER_ERROR : Upstream inference error / malformed logprobs
    ACTIVE --> EOF : Provider returns 0 tokens

    COMPLETE --> [*] : Close & settle highest valid ACK (A_k*)
    CAP --> [*] : Close & settle A_k* == cap
    CANCELLED --> [*] : Close & settle A_k*, refund (D - A_k*)
    DISCONNECTED --> [*] : Close & settle A_k*, refund (D - A_k*)
    CLOSING --> [*] : Watcher settles A_k* before L_due
    PROVIDER_ERROR --> [*] : Close & settle prior valid A_k*
    EOF --> [*] : Close & settle A_k*
```

### Idempotent Transaction Journal (`journal.ts`)

Every Soroban transaction envelope is signed and persisted **before broadcast**, latching settlement intent (`close` vs `close_start`) so crashes or network timeouts never replace an uncertain transaction with a conflicting envelope:

```mermaid
flowchart LR
    P["Prepare & Sign Tx<br/>Compute Hash H"] --> S["Persist XDR in Vault<br/>Mark UNKNOWN"]
    S --> Q["getTransaction(H)"]
    Q -->|"SUCCESS"| OK["Mark SUCCESS<br/>Extract Fee & Ledger"]
    Q -->|"NOT_FOUND"| EXP{"TimeBounds<br/>maxTime > now?"}
    EXP -->|"No / Expired"| STOP["Mark EXPIRED_OR_PRUNED_UNKNOWN<br/>Halt for Manual Reconciliation<br/>(Never Resubmit Replacement)"]
    EXP -->|"Yes (Valid)"| SEND["sendTransaction(identical XDR)<br/>Mark PENDING"]
    SEND --> POLL["Poll getTransaction(H)<br/>up to 40 × 2s"]
    POLL -->|"SUCCESS"| OK
    POLL -->|"Timeout / FAILED"| HALT["Fail Safe: Retain Journal<br/>Resume Same UUID Only"]
```

---

## 6. Visual Benchmarks & Empirical Policy Analysis

[compare.ts](compare.ts) replayed the exact `25 / 25 / 18` token structure from the recorded `story` session through real local SQLite WAL persistence and Ed25519 signing, alternating policy order (`batch` vs `advance`), **6 repetitions per policy across 4 scenarios = 48 local observations** ([evidence/bench.jsonl](evidence/bench.jsonl), [evidence/aggregate.json](evidence/aggregate.json)).

### Chart 1 — Excess Buyer Authorization (XLM): Advance Max vs. TokenFlow Batch Billing

```mermaid
xychart-beta
    title "Excess Buyer Authorization on Interruption (XLM — Lower is Better)"
    x-axis ["Complete", "Interrupt @ 25 tok", "ACK Withheld", "SQLite Restart"]
    y-axis "Excess Authorization (XLM)" 0 --> 1.05
    bar [0.000, 0.975, 0.975, 0.000]
    bar [0.000, 0.000, 0.000, 0.000]
```

> **Legend**: First bar = Reference `advance` maximum fallback ($0.975\ \text{XLM}$ excess on `interrupt` and `unpaid`). Second bar = **TokenFlow `batch` ACK policy ($0.000\ \text{XLM}$ excess across all 4 scenarios)**.

### Chart 2 — Local Metering Overhead (Median Milliseconds, 48 Observations)

```mermaid
xychart-beta
    title "Median Local SQLite WAL + Ed25519 Latency (ms)"
    x-axis ["complete/batch", "complete/adv", "interrupt/batch", "interrupt/adv", "unpaid/batch", "unpaid/adv", "restart/batch", "restart/adv"]
    y-axis "Median Latency (ms)" 0 --> 25
    bar [15.27, 10.88, 4.45, 5.34, 4.49, 5.36, 21.88, 14.77]
```

### Full 48-Observation Benchmark Table (`evidence/aggregate.json`)

| Scenario / Policy | Runs ($n$) | Excess Auth (stroops) | Excess Auth (XLM) | Unpaid Delivered Tokens | Median Local Time |
|---|---:|---:|---:|---:|---:|
| `complete / batch` | 6 | `0` | `0.000` | `0` | `15.27 ms` |
| `complete / advance` | 6 | `0` | `0.000` | `0` | `10.88 ms` |
| `interrupt / batch` | 6 | **`0`** | **`0.000`** | `0` | `4.45 ms` |
| `interrupt / advance` | 6 | `9,750,000` | `0.975` | `0` | `5.34 ms` |
| `unpaid / batch` | 6 | **`0`** | **`0.000`** | `25` *(bounded $\le 1$ batch)* | `4.49 ms` |
| `unpaid / advance` | 6 | `9,750,000` | `0.975` | `0` | `5.36 ms` |
| `restart / batch` | 6 | `0` | `0.000` | `0` | `21.88 ms` |
| `restart / advance` | 6 | `0` | `0.000` | `0` | `14.77 ms` |

*Scope note: Models a documented advance-fallback policy locally without executing any upstream third-party service. Excludes model inference time, Stellar RPC latency, and network fees. The `interrupt` harness stops after 25 acknowledged tokens (earlier than the 50-token recorded Qwen run).*

---

## 7. Verified Stellar Testnet Proof Matrix

### Chart 3 — Recorded Stellar Testnet Escrow Split (1.000 XLM Deposit per Channel)

```mermaid
xychart-beta
    title "Settled to Provider vs. Refunded to Buyer (XLM per 1.000 XLM Deposit)"
    x-axis ["story (50/68 tok)", "cut (25/50 tok)", "watch (75/75 fixture)", "fresh repro (50/75 tok)"]
    y-axis "Amount (test XLM)" 0 --> 1.05
    bar [0.050, 0.025, 0.075, 0.050]
    bar [0.950, 0.975, 0.925, 0.950]
```

> **Legend**: First bar = Paid to Provider (`0.050`, `0.025`, `0.075`, `0.050` XLM). Second bar = Refunded to Buyer (`0.950`, `0.975`, `0.925`, `0.950` XLM). Every channel closed with `balance = 0`.

### Verified On-Chain Runs Summary

| Run | Mode | Generated | Acknowledged | Paid (XLM) | Refunded (XLM) | Total Fees (XLM, Separate) | Soroban Channel Contract |
|---|---|---:|---:|---:|---:|---:|---|
| **story** *(archived viewer)* | Real Qwen2.5 CPU | `68` tok | `50` tok (2 ACKs) | `0.050` | `0.950` | `0.0318301` | [`CAUA6H…JVJHEP`](https://stellar.expert/explorer/testnet/contract/CAUA6HSFGARGLPQ3RGCGMJ4TIIMLRN6K3JTQQMEOCPJCK34MD3JVJHEP) |
| **cut** *(archived)* | Real Qwen2.5 CPU | `50` tok | `25` tok (1 ACK) | `0.025` | `0.975` | `0.0318301` | [`CBXZ3I…VO7MN2A`](https://stellar.expert/explorer/testnet/contract/CBXZ3IXNDL4PQDLQT6LB5KWLMKKGY4GHMQY3WZNWYWKB27TBEVO7MN2A) |
| **watch** *(archived)* | Offline Watcher Fixture | `75` units | `75` units (3 ACKs) | `0.075` | `0.925` | `0.0325029` | [`CBW3OY…ILVWVVK`](https://stellar.expert/explorer/testnet/contract/CBW3OYEETBM6ZDEJKZO6VVXFMLXXXWTPB7I5VIBCXV7RJMXLQILVWVVK) |
| **fresh** *(separate preflight)* | Real Qwen2.5 CPU (remapped WASM) | `75` tok | `50` tok (2 ACKs) | `0.050` | `0.950` | `2.3693405` *(incl. `2.3421943` upload)* | [`CC7PZO…4IUGI4MF`](https://stellar.expert/explorer/testnet/contract/CC7PZOQISCMKO6IEPGDVE5OXXDLKMUFRTO7WCONJKUF6YFKF4IUGI4MF) |

### Clickable Stellar Expert Transaction Links

- **`story` (Qwen2.5 · 68 generated, 50 paid)**
  - Upload (ID only, ledger `6,506,647`): [`90487e1c…47482a181a`](https://stellar.expert/explorer/testnet/tx/90487e1c9127ef073bfdc4b44e91df763867e9210c6869eb038a9e47482a181a)
  - Open (ledger `6,506,648`): [`ce1b9e37…c70452d4e3bf0`](https://stellar.expert/explorer/testnet/tx/ce1b9e3783f0d6e909358825a91177628b50fa2169e20efb1cac70452d4e3bf0)
  - Close & Refund (ledger `6,506,652`): [`999a62a0…c44e179712c27`](https://stellar.expert/explorer/testnet/tx/999a62a0ffeaae46be122eed958906d5316ec9825c911ad87cdc44e179712c27)
- **`cut` (Qwen2.5 · early interrupt after 25 tokens)**
  - Upload (ID only, ledger `6,506,627`): [`4efdb018…6ad8c2fc073878`](https://stellar.expert/explorer/testnet/tx/4efdb0180260a98b8c75c754cd6aa69b825afd485338cb2fa26ad8c2fc073878)
  - Open (ledger `6,506,628`): [`e6cc07fb…9c044f0c8b0ac23`](https://stellar.expert/explorer/testnet/tx/e6cc07fb82e008843f46333ee5f0ba027166396c2553710439c044f0c8b0ac23)
  - Close & Refund (ledger `6,506,631`): [`6ea0e0ad…63ced84d08ccccb`](https://stellar.expert/explorer/testnet/tx/6ea0e0ade9af5b4bb61c06d1c49d73ca6cc418d0542f4b87f63ced84d08ccccb)
- **`watch` (Gateway offline · independent watcher deadline recovery)**
  - Upload (ID only, ledger `6,506,627`): [`4062e035…a78e1e43456862`](https://stellar.expert/explorer/testnet/tx/4062e035731f63b2e1420898b4c97462fe124fceb1b01ac9d7a78e1e43456862)
  - Open (ledger `6,506,628`): [`3620d454…7f9e397ce2e48a`](https://stellar.expert/explorer/testnet/tx/3620d454cfd910682105bae509432e21f48b69b2f1f501d9847f9e397ce2e48a)
  - Buyer Initiates Close (ledger `6,506,634`): [`860b8357…5023bc558f0abbd`](https://stellar.expert/explorer/testnet/tx/860b83574e5a840ff885409e8ffdcaef9cda45c503af4ee85f023bc558f0abbd)
  - Watcher Settlement `0.075 XLM` (ledger `6,506,635`): [`b98afc8b…bd2d5bdfd03e40`](https://stellar.expert/explorer/testnet/tx/b98afc8bca44890136761b5baf5afde46050b6813f50bfbe86bd2d5bdfd03e40)
  - Buyer Refund `0.925 XLM` (ledger `6,506,652`): [`7f75f4c6…4e0934771a5d5ece`](https://stellar.expert/explorer/testnet/tx/7f75f4c65dcbd72269e21260a1618f59955d35ebeee44e5c4e0934771a5d5ece)
- **`fresh` (Separate clean remapped WASM reproduction)**
  - Upload (ledger `6,513,579`): [`c47ab0ff…91ba947851f8`](https://stellar.expert/explorer/testnet/tx/c47ab0ff4cbfaf2424343ada3e9ddcb2d52459fbcd0badd21b8c91ba947851f8)
  - Open (ledger `6,513,580`): [`1b193332…9c33a9c56c205f4f`](https://stellar.expert/explorer/testnet/tx/1b1933327da3a49c1cd5d7cbd570e74249e984cf7ca8c51e9c33a9c56c205f4f)
  - Close & Refund (ledger `6,513,584`): [`e2f6ce18…49bce8a6d34b779e79`](https://stellar.expert/explorer/testnet/tx/e2f6ce18e827573333be9003908d6bb82be507cb34832d49bce8a6d34b779e79)

**Transparency Note**: The spend cap covers inference only; Stellar network fees are separate and can exceed the deposit (as demonstrated by the `2.3421943 XLM` fresh contract upload). Original WASM and archived upload envelopes are withheld for build-path privacy; historical testnet Explorer uploads remain externally viewable. Neither run makes production pricing or savings claims.

---

## 8. Security Model, Isolation & Limitations

| Control | Implementation | What It Prevents |
|---|---|---|
| **Process-Isolated Verifier** | [boundary.ts](boundary.ts) + [verifier.ts](verifier.ts) launched with Node `--permission` explicit `--allow-fs-read` allowlist and empty `env: {}` | Verifier cannot read `.private` keys or secrets; startup self-probe rejects a read of `.private/buyer.wrap`. |
| **Atomic Replay & Race Guard** | [meter.ts](meter.ts) SQLite `WAL`, `synchronous=FULL`, `fullfsync=ON`, partial unique index `outstanding`, optimistic CAS `revision` | Concurrent ACK races, duplicate over-billing, stale replay, and >1 unacknowledged outstanding batch. |
| **Role Key Wrapping** | [vault.ts](vault.ts) encrypts buyer and merchant keys with distinct AES-256-GCM wrapping keys (`0o600` files, `0o700` dirs) | Accidental plaintext key exposure in logs, web bundles, or snapshots. |
| **Local Web Guardrails** | [web/pages/api/session.ts](web/pages/api/session.ts) enforces `Host: 127.0.0.1:3064`, `Origin`, `x-tokenflow: local`, `HttpOnly; SameSite=Strict` cookie | Cross-origin CSRF, DNS rebinding, and public unauthenticated signing. |
| **Browser Display Ticket** | [web/lib/delivery.ts](web/lib/delivery.ts) binds each signing step to a session-scoped UUID ticket after a `450ms` display review window (`20s` timeout) | Signing unrendered offers or approving offers after the user clicks Cancel. |
| **Idempotent XDR Journal** | [journal.ts](journal.ts) persists signed envelopes before broadcast and latches close intent | Double-spending or submitting conflicting replacement transactions after network uncertainty. |

### Honest Scope Limitations

- **Testnet only**: No mainnet funds, no production SLA, no formal contract audit claimed (`one-way-channel` is upstream experimental Apache-2.0 software).
- **Same-user local custody**: The local orchestrator runs under one OS user; Node permissions do not defend against a compromised local root/same-user attacker.
- **No public server-held signing keys**: Hosted deployments (Vercel / GitHub Pages) operate exclusively in **zero-wallet Verified Replay Mode**; live testnet signing is restricted to supervised local sessions (`127.0.0.1:3064` or CLI).
- **Cloud inference trust boundary**: Cloud logprob metering relies on the provider honestly reporting `logprobs` content bytes and `completion_tokens`; providers do not cryptographically sign inference. See [docs/SECURITY.md](docs/SECURITY.md).

---

## 9. User Interfaces (Landing Page, 3-Pane Dashboard & Static Replay)

TokenFlow ships two cohesive monochrome dark interfaces plus a zero-JavaScript archival viewer:

1. **Unified Next.js App (`web/`) — Ready for Vercel or Local (`127.0.0.1:3064`)**:
   - **`/` ([web/pages/index.tsx](web/pages/index.tsx))**: Sculptural dark monochrome landing page (`Pay for the output. Not the interruption.`), Problem & Solution breakdown, 4-step *How it Works*, 3+2 Bento proof showcase, and expandable on-chain ACK ledger & 48-observation policy table.
   - **`/dashboard` ([web/pages/dashboard.tsx](web/pages/dashboard.tsx))**: Codex/ChatGPT-style 3-pane workspace:
     - **Left Pane**: `+ New Chat`, protocol navigation, persistent `Your Chats` session history, and `Soroban Channel Escrow` status card.
     - **Center Pane**: Interactive model switcher (`Auto`, `NVIDIA Nemotron 3 Ultra`, `Local Qwen2.5-0.5B`), right-aligned user prompt bubble, left-aligned full-width streaming response prose, and pinned composer with inline spend cap & crimson `Cancel & settle` interrupt button.
     - **Right Pane**: Real-time `Channel State` 6-step stepper, `Token Accounting` 6-cell telemetry, `Escrow Meter`, and `Verified Settlement & Soroban Channel` receipts.
     - **Dual-Mode Detection**: Automatically runs live local inference + Stellar Testnet signing on `127.0.0.1:3064`, and switches cleanly to **Hosted Verified Replay Mode** (replaying the 3 real archived testnet sessions step-by-step with real Stellar Expert links) when hosted on Vercel.
2. **Zero-JS Static Archival Viewer ([static/index.html](static/index.html) generated by [viewer.py](viewer.py))**:
   - Self-contained offline HTML enforcing `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'` with zero scripts, zero forms, and zero external requests.

---

## 10. Quickstart, Offline Verification & Live Reproduction

### 10.1 Play the Zero-Wallet Static Recording

```sh
python3 -m http.server 8766 --bind 127.0.0.1 --directory static
```

Open `http://127.0.0.1:8766/` (or open `static/index.html` directly offline). No model, wallet, or signing runs here.

### 10.2 Independently Verify Archived Cryptographic Proofs Offline

Requires Node `26.14.0` and npm `11.21.3` (uses only released `@stellar/stellar-sdk@17.5.0`):

```sh
shasum -a 256 -c SHA256SUMS
(cd verify && npm ci --ignore-scripts) && node verify/validate.mjs
```

Expected output: `PASS` for `watch` (`3 ACKs`), `story` (`2 ACKs`), and `cut` (`1 ACK`), checking every Ed25519 binding/voucher signature, RPC envelope hash, native transfer event, and stroop conservation identity.

### 10.3 Setup & Run the Full Automated Test Suite

From a disposable copy with Git and network access:

```sh
sh setup.sh
npm run check
npm test
```

`setup.sh` fetches and verifies the pinned `@stellar/mpp` commit (`59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1`) against `vendor.sha256`, applies the minimal `buildClose` export patch, builds, typechecks, and runs `rail.test.ts`, `core.test.ts`, and `cloud.test.ts` (including deterministic logprob-byte cloud streaming, crash/kill recovery across 3 Node processes, concurrent ACK races, and isolated verifier probes — zero provider API keys required).

### 10.4 Run the Unified Next.js App (Local Dashboard or Vercel)

**Local supervised dashboard (`http://127.0.0.1:3064`)**:

```sh
(cd web && npm ci --ignore-scripts && NEXT_TELEMETRY_DISABLED=1 npm run build)
cd web && NEXT_TELEMETRY_DISABLED=1 node_modules/.bin/next start -H 127.0.0.1 -p 3064
```

- Open `http://127.0.0.1:3064/` for the landing page and `http://127.0.0.1:3064/dashboard` for the 3-pane live dashboard.
- Optional cloud acceleration: place `NVIDIA_API_KEY` (and optional `NVIDIA_MODEL`) in a gitignored `mode 600` `.env.local` file; never commit credentials.
- **Deploy to Vercel**: Import the repository on Vercel and set **Root Directory** to `web` (`web/vercel.json` is preconfigured; no environment variables needed for Hosted Verified Replay Mode).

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
   Copy and verify no personal paths exist in the binary before funding:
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

3. **Execute one fresh testnet interruption & archive its proof** (preserve original `evidence/` in `recorded/` first):
   ```sh
   test ! -e recorded && mv evidence recorded && mkdir evidence && cp recorded/model.sha256 recorded/server.sha256 evidence/
   node token-test.ts &&
   TF_PROMPT='Write a lyrical ten-line poem about a lighthouse that dreams of sailing past the moon.' node live.ts story
   node evidence.ts --export --tokens --rpc && node archive.mjs
   ```
   If interrupted or uncertain, keep `.private/` and resume with `node live.ts story <RUN_UUID>` — never fund a duplicate session to recover a pending one. For the offline-watcher fixture, run `sh offline.sh`.

---

## 11. Repository Map

```text
tokenflow/
├── README.md                  # Full technical specification, protocol math, graphs & reproduction
├── LICENSE                    # MIT license for original TokenFlow code
├── LICENSE-channel            # Upstream Apache-2.0 license for experimental one-way-channel
├── THIRD_PARTY_NOTICES.md     # Exact upstream pins, revisions & attributions
├── SHA256SUMS                 # SHA-256 manifest covering every tracked repository file
├── release-manifest.json      # Structured checksum & proof index
├── setup.sh                   # Reproducible pinned @stellar/mpp fetch, patch, build & test script
│
├── rail.ts                    # Integer stroop quote() & Soroban ScVal commitment builder
├── meter.ts                   # Durable SQLite WAL gateway & buyer ACK state machine
├── api.ts                     # HTTP 402 MPP challenge/credential server & batch delivery loop
├── model.ts                   # NVIDIA/OpenAI logprob-byte SSE engine + local Qwen2.5 adapter
├── live.ts                    # End-to-end Stellar Testnet Soroban channel orchestrator
├── journal.ts                 # Pre-broadcast XDR journal & idempotent submission/recovery
├── vault.ts                   # AES-256-GCM wrapped per-role key storage & exclusive run locks
├── boundary.ts / verifier.ts  # Node --permission process-isolated signature verifier
├── supervisor.ts              # Detached web run supervisor with coalesced view snapshots
├── watch.ts / offline.sh      # Independent offline watcher for unilateral close deadline recovery
├── compare.ts / benchmark.ts  # 48-observation local advance-vs-batch policy harness
├── evidence.ts / archive.mjs  # Receipt exporter & Stellar RPC envelope archiver
├── viewer.py                  # Static zero-JS dark HTML generator -> static/index.html
├── rail.test.ts / core.test.ts / cloud.test.ts  # Vitest verification suites
│
├── verify/                    # Standalone offline cryptographic verifier (validate.mjs)
├── evidence/                  # Public verified receipts, proofs, RPC archives & bench.jsonl
├── static/index.html          # Zero-JS CSP-locked recorded replay explorer (GitHub Pages)
├── docs/                      # REVIEW.md (audit scope) & SECURITY.md (recovery & cloud metering)
└── web/                       # Unified Next.js 16 + Tailwind dark app (/ landing + /dashboard)
    ├── pages/index.tsx        # Monochrome dark landing page & on-chain proof explorer
    ├── pages/dashboard.tsx    # 3-pane Codex-style workspace (Local Live + Hosted Replay)
    ├── pages/api/             # Local-only /api/info & /api/session endpoints
    ├── components/            # DiamondMark, SessionSidebar, PipelineRail, TelemetryGrid, EscrowMeter, ReceiptCard
    ├── lib/                   # protocol.ts, provider.ts, delivery.ts, recorded-data.json
    ├── public/images/         # Local bespoke dark 3D architectural visuals
    └── vercel.json            # Zero-config Vercel deployment specification
```

---

## 12. License & Attribution

Dadieng Alfred Gabriel licenses the original TokenFlow source code under the [MIT License](LICENSE). Third-party dependencies — including Stellar's experimental `one-way-channel` contract (Apache-2.0), `@stellar/mpp` (pinned setup-time fetch), `@stellar/stellar-sdk`, `Qwen2.5-0.5B-Instruct-GGUF`, and `llama.cpp` — retain their respective licenses as documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
