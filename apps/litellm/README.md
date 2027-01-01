# LiteLLM on K2

The gateway serves `local-deep` (Qwen4, 262144 tokens) and `local-fast` (Gemma 4, 32768 tokens). Both limits include output. vLLM on the GX10 owns scheduling and prefix caching.

Use `https://llm.wyvernzora.io/v1` with a per-client LiteLLM virtual key. Pomerium allows API clients from the standard, privileged and infrastructure VLANs. The UI at `/ui` also requires a Pomerium session. Cluster clients use `http://litellm.litellm.svc.cluster.local:4000/v1` with a virtual key and a caller-owned Cilium connection to `endpoints.http()`. No consumer namespace gets access by default.

## Operator handover

1. Confirm the operator owns `tag:litellm-egress` and that the grant to `tag:inference` allows only TCP 8000 and 8001. Check that the GX10 MagicDNS name still matches the Service annotation. Keep shields up during provisioning.
2. Before syncing the new Argo application, provision the `litellm` namespace and an out-of-band Secret named `litellm-keys`. Populate `master_key` with a random key starting with `sk-` and `salt_key` with a separate random value. Back up both securely. Keep the salt stable across restores and the eventual migration to External Secrets. The Nexus role claim supplies `litellm-credentials` separately.
3. Sync the root application to register the new child. Check the DatabaseClaim and RoleClaim, both gateway replicas, and both egress replicas. Verify that the operator replaced `pending.invalid` and published two ready endpoints. Cilium sees the [operator's allocated ports](https://github.com/tailscale/tailscale/blob/v1.106.6/cmd/k8s-operator/egress-services.go) on the dedicated proxy pods. Recheck the range when upgrading Tailscale.
4. With an operator present and inference idle, bind both vLLM workers to loopback. Confirm local health and failed LAN connections on both ports before enabling persistent Tailscale Serve TCP forwarding to the matching loopback ports. Check the Serve configuration and grants before lowering shields. Keep the old GX10 gateway available during validation.
5. Check model discovery and both plain and streaming completions using a scoped virtual key. Verify a missing key and a disallowed model fail. Check that the admin route requires SSO, a client outside the allowed networks cannot use the API, and unrelated pods cannot reach the proxy ports. Verify a direct WireGuard path, continued service with one proxy drained, and iPhone access to the LAN.
6. Confirm Prometheus sees request counters on port 9090 at `/metrics/`. Verify a unique test prompt and its response are absent from logs and spend records. Migrate callers only after these checks pass.

If validation fails, keep callers on their previous endpoint. Restore shields before undoing the new Serve listeners. Keep the Nexus database and both keys for recovery. The existing subnet router and its LAN route require no changes.
