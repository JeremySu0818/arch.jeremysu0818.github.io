# Wasm TCG integer correctness

`0001-wasm-integer-semantics.patch` combines reviewed fixes from:

- https://github.com/ktock/qemu-wasm/pull/53 — POPCNT operand selection and i32 result extension.
- https://github.com/ktock/qemu-wasm/pull/54 — i32 carry/borrow, signed multiplication, extraction, count operations, and Wasm type correctness. Reviewed snapshot: `c0b14ae64a68022541156b8fe01429c475a99dec`.

The patch is checked into this repository so builds do not fetch mutable pull request heads. It applies to the pinned QEMU revision. A failed application stops the build. Original QEMU/contributor licenses apply.

These patches are not a claim that the experimental emulator is production validated. Browser guest acceptance tests remain required before deployment.
