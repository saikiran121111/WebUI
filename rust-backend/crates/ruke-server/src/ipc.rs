//! ipc.rs — the neutral home of the internal-bridge trust constants
//! (2026-11-03 TS-ownership rollback). These used to live in
//! `ruke-websearch::browser_bridge` — a web-search module — even though
//! they serve every Rust⇄Next loopback leg (web research bridge,
//! attachment embedder, internal RPC auth, and their tests). They now
//! belong to the server itself: the crate they configure is gone; the
//! secret handshake is not.
//!
//! Rule 17: log the boolean wiring outcome, never the secret value.

/// Supervisor-exported base URL of the Next process (loopback).
pub const ENV_BASE_URL: &str = "RUKE_BROWSER_BRIDGE_BASE_URL";
/// Supervisor-generated per-run shared secret (process env, never logged).
pub const ENV_SECRET: &str = "RUKE_BROWSER_BRIDGE_SECRET";
/// Header carrying the secret on every internal RPC leg. NEVER
/// browser-visible (loopback-only in practice).
pub const SECRET_HEADER: &str = "x-ruke-internal-secret";

/// Some(secret configured) / None(dev mode: loopback bind is the guard).
/// Never log the value — Rule 17.
fn bridge_secret() -> Option<String> {
    std::env::var(ENV_SECRET).ok().filter(|s| !s.is_empty())
}

/// Bridge-secret gate shared by the internal completion bridge and the
/// ML job RPC (2026-12-09: moved here from the retired `browser_routes`;
/// the loopback-only stance is unchanged). Rule 17: log a boolean, never
/// the secret or the presented header value.
pub(crate) fn bridge_ok(headers: &axum::http::HeaderMap) -> bool {
    let Some(expected) = bridge_secret() else {
        return true; // dev mode: the loopback bind is the guard
    };
    let presented = headers
        .get(axum::http::HeaderName::from_static(SECRET_HEADER))
        .and_then(|v| v.to_str().ok());
    if presented != Some(expected.as_str()) {
        tracing::warn!("internal RPC rejected: bridge secret mismatch");
        return false;
    }
    true
}

/// Rule-17-safe boolean view of the same fact, for logs on other
/// bridge-gated surfaces.
pub(crate) fn bridge_secret_present() -> bool {
    bridge_secret().is_some()
}

/// Test-only serialization of the ONE process-global bridge-secret env var.
/// Cargo runs this binary's tests on parallel threads and `set_var` mutates
/// process state, so an unguarded writer used to flip an unrelated bridge
/// test's gate mid-request (the "returns 401 and calls that a pass" defect
/// in `internal_completion`'s tests). Every test that READS the gate while
/// issuing a bridge request, and every test that WRITES the var, holds this
/// lock for the whole request.
#[cfg(test)]
pub(crate) mod test_guard {
    use super::ENV_SECRET;
    use tokio::sync::{Mutex, MutexGuard};

    static SECRET_ENV: Mutex<()> = Mutex::const_new(());

    /// Pins the secret for the duration of one test's bridge traffic.
    /// `value == ""` means dev mode (loopback bind is the guard).
    pub(crate) async fn pin_bridge_secret(value: &str) -> MutexGuard<'static, ()> {
        let guard = SECRET_ENV.lock().await;
        std::env::set_var(ENV_SECRET, value);
        guard
    }
}
