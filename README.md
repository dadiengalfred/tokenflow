# TokenFlow | What gets paid when a stream stops?

[Open the recorded demo](https://dadiengalfred.github.io/tokenflow/) · [Source](https://github.com/dadiengalfred/tokenflow) · [Archived proof](evidence/manifest.json)

## 1. Play the recording without a wallet

From the repository root run

```sh
python3 -m http.server 8766 --bind 127.0.0.1 --directory static
```

Open [the replay](http://127.0.0.1:8766/) and expand the two signed ACKs. Stop the server with Ctrl+C. You can also open [static/index.html](static/index.html) offline. Only the recorded testnet evidence is served. No model, signing or funding occurs.

Of 68 generated tokens, the buyer acknowledged 50. Two acknowledged batches paid 0.050 XLM. The unacknowledged third offer added nothing. [Testnet close](https://stellar.expert/explorer/testnet/tx/999a62a0ffeaae46be122eed958906d5316ec9825c911ad87cdc44e179712c27).

### Two separate Stellar testnet runs

|Run|Generated tokens|Acknowledged tokens|Paid XLM|Refunded XLM|Total fees XLM|
|---|---:|---:|---:|---:|---:|
|Archived viewer|68|50|0.050|0.950|0.0318301|
|Fresh reproduction|75|50|0.050|0.950|2.3693405|

The fresh run interrupted the third batch after two signed acknowledgments. The other 25 generated tokens remained unsigned. See the [fresh close](https://stellar.expert/explorer/testnet/tx/e2f6ce18e827573333be9003908d6bb82be507cb34832d49bce8a6d34b779e79) and [channel CC7PZOQISCMKO6IEPGDVE5OXXDLKMUFRTO7WCONJKUF6YFKF4IUGI4MF](https://stellar.expert/explorer/testnet/contract/CC7PZOQISCMKO6IEPGDVE5OXXDLKMUFRTO7WCONJKUF6YFKF4IUGI4MF).

**The cap covers inference only.** Network fees are additional. The [fresh contract upload](https://stellar.expert/explorer/testnet/tx/c47ab0ff4cbfaf2424343ada3e9ddcb2d52459fbcd0badd21b8c91ba947851f8) alone cost 2.3421943 test XLM. Neither run establishes production costs or savings. The offline verifier covers the archived sessions only. Historical testnet uploads may reveal a local build path.

## 2. Verify the recording

From the candidate root on Intel macOS with Node 26.14.0 and npm 11.21.3 run

```sh
(cd verify && npm ci --ignore-scripts) && node verify/validate.mjs
```

Only the released Stellar JS SDK 17.5.0 and its locked dependencies are needed. Repeat the node command offline. Expect PASS for watch, story and cut. [Verification scope](docs/REVIEW.md) · [Manifest](evidence/manifest.json) · [Recovery](docs/SECURITY.md) · [Attribution](THIRD_PARTY_NOTICES.md). For the inert viewer alone, open static/index.html. The original WASM and three uploads are excluded. External links require internet.

## 3. Reproduce a supervised live testnet interruption

Use a disposable copy. Linux untested. From the root run `sh setup.sh` with Git and network access. This fetches and verifies the experimental MPP pin, builds, typechecks and tests. No model or contract required for tests. Run `node compare.ts` with the supplied evidence for a new local policy sample. Keep the archived samples unchanged.

Live sessions also require a channel binary. Build from [the pinned channel instructions](THIRD_PARTY_NOTICES.md) in a separate directory with Rust 1.100.1. In that shell, run `export CHANNEL_BUILD="$PWD/target/wasm32v1-none/release/channel.wasm"` from one-way-channel, then return to the disposable TokenFlow root. Check the binary for embedded personal paths before upload.

```sh
test -f "$CHANNEL_BUILD" && cp "$CHANNEL_BUILD" channel.wasm &&
python3 -c 'import pathlib,sys,re; b=pathlib.Path("channel.wasm").read_bytes(); sys.exit(bool(re.search(rb"[/\\](Users|home|private|Volumes)[/\\]",b)))' &&
shasum -a 256 channel.wasm > channel.sha256
```

The documented remapped build on Intel macOS with Rust 1.100.1 produced SHA-256 `9d8afc5e2764848498f7d0b4c944ff208f79561e7a37aa0adcaa25365791c4a9`. This is a new build. Compare your result and investigate any difference before uploading.

Stop on any failure. Review any other sensitive paths before funding. This changes the local pin in the disposable copy only. A new build can differ from the recorded binary. Never label it as the original. The independent verifier always uses the archived digest. Store fresh experiment results separately. Before running new live experiments move the original evidence directory to an unused name and create an empty evidence directory. Use these commands once in a disposable copy.

```sh
test ! -e recorded && mv evidence recorded && mkdir evidence && cp recorded/model.sha256 recorded/server.sha256 evidence/
```

Download the official model and runtime into the .review directory created by setup. The checks below use recorded SHA-256 hashes from the release metadata and the Qwen LFS record.

```sh
mkdir -p .review
curl -fLsS https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf -o .review/model.gguf
curl -fLsS https://github.com/ggml-org/llama.cpp/releases/download/b8500/llama-b8500-bin-macos-x64.tar.gz -o .review/bin.tgz
shasum -a 256 -c evidence/model.sha256 evidence/server.sha256 && tar xzf .review/bin.tgz -C .review
```

Start the CPU model from the project root if it is not running. Avoid running a second server.

```sh
.review/llama-b8500/llama-server -m .review/model.gguf -ngl 0 -t 2 -np 1 -c 2048 --host 127.0.0.1 --port 8091 --no-webui
```

In a second terminal at the disposable project root, run these steps once. The first command checks the model. The second funds **one new Stellar testnet channel** with 1 test XLM, authorizes local signatures and interrupts before the third ACK if the model reaches that offer. The 1 XLM cap covers inference only. Network fees are additional and can exceed the deposit. A fresh testnet upload of the remapped build alone cost 2.3421943 test XLM. The recording shows a different upload and different fees. Record the printed UUID. Output length can vary.

```sh
node token-test.ts &&
TF_PROMPT='Write a lyrical ten-line poem about a lighthouse that dreams of sailing past the moon.' node live.ts story
```

After confirmed settlement, export the new receipt and fetch the RPC records while available.

```sh
node evidence.ts --export --tokens --rpc && node archive.mjs
```

If interrupted or uncertain, keep the journal and use `node live.ts story RUN_UUID` with the same UUID. Never start another funded run to recover a pending one. Keep .private, logs and new receipts out of published files. See [recovery](docs/SECURITY.md).

## Optional dashboard

Install and build first from the project root with `(cd web && npm ci --ignore-scripts && NEXT_TELEMETRY_DISABLED=1 node_modules/.bin/next build --webpack)`.

In a second terminal start the dashboard, then open http://127.0.0.1:3064. Use Fund & start to authorize fresh testnet funding and local automatic signatures up to the displayed cap. Every session deposits 1 test XLM regardless of the lower optional spend cap. Network fees are additional. Fixture uses deterministic Unicode units. Never enter sensitive prompts.

```sh
cd web
NEXT_TELEMETRY_DISABLED=1 node_modules/.bin/next start -H 127.0.0.1 -p 3064
```

With the dashboard stopped run `(cd web && node browser.mjs)` to execute the Chrome test on the same port. This funds a fresh testnet session.

The separate gateway-offline fixture uses `sh offline.sh` and funds another test session. Never rerun it to recover a prior attempt.

## License

Dadieng Alfred Gabriel licenses the original TokenFlow source under [MIT](LICENSE). Third-party materials retain [their own terms](THIRD_PARTY_NOTICES.md).
