# Spark WebAssembly

The popup and both workers load the same files. Each context has its own module instance.

## Reproduce the packaged files

From the repository root with Node 22 and local Git history including [the original import](https://github.com/enkryptcom/enKrypt/commit/7e82d655928eb6cfc2cd97e34b85a22cfd0d5138), run

```sh
node scripts/prepare-spark.mjs
yarn workspace @enkryptcom/extension test firo-spark-address firo-mint-size
```

The script checks the original SHA-256 hashes before removing the name and DWARF sections, six unused spend-key accessors and their JS bindings. It copies all executable code and data unchanged. Normal extension builds use the checked-in output.

| File | Packaged SHA-256 |
| --- | --- |
| spark.wasm | `e962576bee57a9e019ce6dfbf7d60bb2e789af6d22eb4b8a47432a21296384c7` |
| spark.js | `de1efdae59645a99ecd3ba4e8a96c1f6274b42f9a0d189da83fe0297e9635258` |

## Native build provenance

The original binary's debug records identify Clang 20.0.0git at LLVM revision `a32e36faf84bd7da3df0c7d50bb9020568128417`. The [Spark V2 WASM source at 02c8c06](https://github.com/gevorgvoskanyan/sparkmobile_enkrypt/tree/02c8c06fdeede624ce579b2dd49ec262aee87796) from [sparkmobile PR 13](https://github.com/firoorg/sparkmobile/pull/13) matches the interface and the source line locations checked in the debug records.

For that reference revision, initialize the Git submodules, activate Emscripten, build OpenSSL as described in [BUILD_OPENSSL.txt](https://github.com/gevorgvoskanyan/sparkmobile_enkrypt/blob/02c8c06fdeede624ce579b2dd49ec262aee87796/wasm/BUILD_OPENSSL.txt) and run `cd wasm && bash make.sh`. The reference script uses emcc with C++17, optimization level 3, exceptions, memory growth and modular ES6 output. It includes debug information and the accessors.

The import lacks a signed build record or a lock for the native sources, Emscripten and OpenSSL. The exact build inputs remain unverified. Before replacing the native binary, record those revisions and the build environment, remove debug output and unused exports at build time, then compare independent clean builds and rerun the compatibility tests.
