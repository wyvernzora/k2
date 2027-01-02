# Quasit shadow on K2

Keep n8n running. K2 deploys the server without importing or enabling workflows. Configure the shadow in the UI. The Kura and qbit services also accept writes. Cilium restricts destinations and ports. The Quasit connection tool lists enforce read-only use by the workflows. Anyone with Quasit administration access can change those lists.

## First deployment

1. Verify the pinned commit tag and GHCR digest in `components/server/deployment.ts` together for linux/amd64. Only upgrade with explicit approval after checking database compatibility. Quasit does not yet migrate existing tables. Keep `ENABLE_ROUTE` false in `constants.ts` for first boot. Quasit binds the unauthenticated UI and API to pod loopback. K2 creates no Service or Ingress for them.
2. Provision the `quasit` namespace and a Secret named `quasit-keys` out of band. Its `encryption_key` must contain the base64 text of 32 random bytes with no newline. Back it up separately from Nexus. Create it once. Losing or replacing it makes stored credentials and run data unreadable.
3. Create a `nexus-ca` ConfigMap in `quasit` with only the public server CA certificate under `ca.crt`. Read it from `/controller/certificates/server-ca.crt` on a current Nexus instance. Verify that it signs the server certificate for `nexus-rw.postgresql.svc`. Refresh the ConfigMap and restart Quasit when the CA changes. Never copy the CA Secret or private key. The RoleClaim supplies the direct connection URI in `quasit-credentials`.
4. Verify that Nexus allows claims from `quasit` before syncing the root Argo application to register the child. Check the retained database and owner claims, the credential PVC and the single ready pod. Confirm the startup log reports PostgreSQL and that runs are not held. Health alone does not prove scheduling is active.
5. From a trusted workstation with the K2 kubeconfig, run `kubectl -n quasit port-forward --address 127.0.0.1 deployment/quasit 8081:8081`. Open `http://127.0.0.1:8081/ui/` to configure Quasit. Anyone able to use the forward has full access. Close it when finished. Health checks and Prometheus scraping use port 8080 separately.

## Codex sign-in

The access mode for the UI and API does not affect provider sign-in. Model calls use a separate Pi credential store. Quasit can start with an empty store.

1. On a trusted host with a built Quasit checkout, run its `packages/driver-inference/node_modules/.bin/pi-ai login openai-codex` using the absolute executable path from a fresh private directory. Complete the browser login. Pi writes `auth.json` in that directory.
2. Before the first model call, stream that file through stdin to the Quasit container. Write a temporary file in `/credentials` as UID 1000 with mode 0600, then rename it to `auth.json`. Keep the directory at 0700. Do not print the credentials or put them in Git.
3. Use this login only in Quasit. Pi rotates tokens in place on the persistent volume. Never share the file with n8n or another client. Stop the server before replacing an active login so pending refreshes finish first.

## Read-only MCP connections

| Connection | Address | Allowed tools |
| --- | --- | --- |
| kura | `http://kura.kura.svc.cluster.local/mcp/v1` | `list_series`, `get_series`, `get_release`, `list_releases`, `list_inbox` |
| qbit | `http://qbit-bridge.qbittorrent.svc.cluster.local/mcp` | `search_downloads` |

## Enable Pomerium after setup

Verify that the Pomerium policy names the intended Pocket ID owner. Set `ENABLE_ROUTE` to `true` in `constants.ts` in a second GitOps change. This rolls out JWT verification together with the Service, authenticated Ingress and Pomerium network policies.

Check that the owner can open and save at `https://quasit.wyvernzora.io/ui/`. Verify key discovery through the HTTPS route, rejection of unsigned API requests and denial of access from unrelated pods on port 8081.
