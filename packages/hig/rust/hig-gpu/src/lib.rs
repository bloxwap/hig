//! Unified `wgpu` viewport renderer crate (`hig-gpu`).

pub mod atlas;
pub mod pipeline;

#[cfg(not(target_arch = "wasm32"))]
pub mod ffi;

#[cfg(target_arch = "wasm32")]
pub mod wasm;
