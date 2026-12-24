#!/bin/sh
# Compile la peau pour le site. Demande Rust 1.97 et la cible web : rustup target add wasm32-unknown-unknown
set -e
cd "$(dirname "$0")"
cargo test --release
cargo build --release --target wasm32-unknown-unknown $CAO_CARGO
cp target/wasm32-unknown-unknown/release/peau.wasm ../docs/peau.wasm
