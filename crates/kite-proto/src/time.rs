// SPDX-License-Identifier: Apache-2.0
//! Zero-dependency cross-platform monotonic timer and wall-clock helpers safe on `wasm32-unknown-unknown`.

use std::time::Duration;

#[cfg(target_arch = "wasm32")]
use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(target_arch = "wasm32")]
static WASM_EPOCH_MS: AtomicU64 = AtomicU64::new(0);

/// Sets the browser-supplied Unix epoch timestamp (milliseconds) on `wasm32` hosts so
/// `.kiteproj` timestamps and session IDs carry real wall-clock values without external crates.
#[cfg(target_arch = "wasm32")]
pub fn set_wasm_epoch_ms(ms: u64) {
    WASM_EPOCH_MS.store(ms, Ordering::Relaxed);
}

/// No-op on native targets (native uses `std::time::SystemTime` directly).
#[cfg(not(target_arch = "wasm32"))]
pub fn set_wasm_epoch_ms(_ms: u64) {}

/// Returns the current Unix epoch timestamp in milliseconds without panicking on `wasm32`.
#[inline]
pub fn safe_epoch_ms() -> u64 {
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }
    #[cfg(target_arch = "wasm32")]
    {
        WASM_EPOCH_MS.load(Ordering::Relaxed)
    }
}

/// Returns the current Unix epoch timestamp in seconds without panicking on `wasm32`.
#[inline]
pub fn safe_epoch_secs() -> u64 {
    safe_epoch_ms() / 1_000
}

/// Drop-in `std::time::Instant` replacement for `compute_ms` timings that never panics on `wasm32`.
#[derive(Debug, Clone, Copy)]
pub struct SafeInstant {
    #[cfg(not(target_arch = "wasm32"))]
    inner: std::time::Instant,
    #[cfg(target_arch = "wasm32")]
    start_ms: u64,
}

impl SafeInstant {
    #[inline]
    pub fn now() -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        {
            Self {
                inner: std::time::Instant::now(),
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            Self {
                start_ms: safe_epoch_ms(),
            }
        }
    }

    #[inline]
    pub fn elapsed(&self) -> Duration {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.inner.elapsed()
        }
        #[cfg(target_arch = "wasm32")]
        {
            Duration::from_millis(safe_epoch_ms().saturating_sub(self.start_ms))
        }
    }
}
