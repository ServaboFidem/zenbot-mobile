# Phonon on the phone

`libptts_ffi.so` is the C interface of Phonon (`gradium-ai/xn-ptts`, licence MIT OR Apache-2.0), built at commit
`5032ecc` by `scripts/build-phonon.sh`, which runs xn-ptts's own `android/build.sh`:

- arm64-v8a: `-C target-cpu=generic -C target-feature=+dotprod,+fp16 -C strip=symbols -C link-arg=-Wl,-z,max-page-size=16384`.
  It runs only on a CPU with dotprod and fp16 (ARMv8.2, about every phone since 2019) and dies with SIGILL elsewhere,
  so the app loads it only where every core's `Features` in `/proc/cpuinfo` lists `asimddp` and `fphp` (`Cpu.kt`).
- x86_64 (the emulator): `-C target-cpu=x86-64 -C strip=symbols -C link-arg=-Wl,-z,max-page-size=16384`.
- Built with cargo-ndk and NDK 27.1.12297006 on Windows, 2026-12-02. Both export `ptts_new`, `ptts_speak`,
  `ptts_set_voice` and `ptts_free`, and their `LOAD` segments are aligned to 16 KB (`0x4000`).

| ABI | SHA-256 |
| --- | --- |
| arm64-v8a | `7a1473d7f82268a16d337443ef3b8f3dd9adf9aa5378e87f59cc87c675b8ac9e` |
| x86_64 | `73b661c4fb96d4e08d83ee9e891f86ced025afb9b6e493f292fc61d9e812104e` |

`PhononTTS.kt` is xn-ptts's `android/PhononTTS.kt` at the same commit with its package changed.

To rebuild: `rustup target add aarch64-linux-android x86_64-linux-android`, `cargo install cargo-ndk`, then
`ANDROID_NDK_HOME=<ndk> bash scripts/build-phonon.sh <folder for the xn-ptts checkout>`, and put the new hashes here.
Rust builds are not byte-for-byte repeatable across toolchains, so a rebuild changes the hashes.
