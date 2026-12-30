# Upstream components
Stellar Experimental [one-way-channel](https://github.com/stellar-experimental/one-way-channel/tree/25dea1b303495a7a4184af7605bbb7671ff08da6) is Apache-2.0. See LICENSE-channel. The withheld original channel.wasm was an unchanged local build with locked Soroban SDK 25.3.0, Rust 1.100.1 on Intel macOS. No upstream release binary was used.

From an empty scratch directory with the same toolchain, make a new build with neutral source paths using the following commands. The remapping is a proposed privacy measure and may change the digest. Inspect output before any upload

```sh
git clone https://github.com/stellar-experimental/one-way-channel.git
cd one-way-channel
git checkout --detach 25dea1b303495a7a4184af7605bbb7671ff08da6
rustup target add wasm32v1-none
RUSTFLAGS="--remap-path-prefix=$HOME=/builder --remap-path-prefix=$PWD=/workspace" cargo build --locked -p channel --release --target wasm32v1-none
shasum -a 256 target/wasm32v1-none/release/channel.wasm
```

[Stellar MPP SDK source](https://github.com/stellar/stellar-mpp-sdk/tree/59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1) is MIT per vendor/package.json. The pinned tree supplies no top-level LICENSE file. See docs/REVIEW.md for the single export change. Tests and the unused channel integration fixture were omitted. Confirm attribution and permissions before any distribution.

[Stellar JS SDK 17.5.0](https://github.com/stellar/js-stellar-sdk) is Apache-2.0. See the lockfile and installed npm packages for dependency licenses. TokenFlow uses the existing channel protocol and does not claim authorship. The local policy experiment is based on the [Stellar MPP demo close design](https://github.com/stellar-experimental/stellar-mpp-demo/blob/a3e2d4f5a9d1233c384a50228479016d1467114d/SPEC.md#phase-3-channel-close--settlement).

[Qwen2.5-0.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67) declares Apache-2.0 in its model card. [llama.cpp b8500](https://github.com/ggml-org/llama.cpp/tree/342d6125bcda31f8bbda5df4a74afcf4b2d8c681) is MIT. See evidence/llama-LICENSE. Neither the runtime archive nor the model is part of the tracked snapshot.

Browser inference uses [@wllama/wllama 4.1.0](https://www.npmjs.com/package/@wllama/wllama/v/4.1.0), including a WebAssembly build of llama.cpp. See the [llama.cpp license](evidence/llama-LICENSE) and the wllama license below.

MIT License

Copyright (c) 2024 Xuan Son NGUYEN

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
