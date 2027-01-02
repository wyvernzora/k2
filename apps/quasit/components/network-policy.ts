import type { Construct } from "constructs";

import { K2Chart, Namespace } from "@k2/cdk-lib";
import {
  DefaultDenyNetworkPolicy,
  EndpointNetworkPolicy,
  PrivateConnection,
  egress,
  endpoint,
  ingress,
  tcp,
} from "@k2/cilium";
import * as kura from "@k2/kura";
import * as pomerium from "@k2/pomerium";
import * as postgresql from "@k2/postgresql";
import { PrometheusPodScrape } from "@k2/prometheus";
import * as qbittorrent from "@k2/qbittorrent";

import { API_PORT, ENABLE_ROUTE, HEALTH_PORT, LABELS, NAME } from "../constants.js";

export class NetworkPolicy extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    new DefaultDenyNetworkPolicy(this);

    const namespace = Namespace.of(this).namespace;
    const server = endpoint(namespace, LABELS, NAME);
    const gateway = kura.endpoints.http();
    new PrivateConnection(this, "nexus", { from: server, ...postgresql.endpoints.nexus() });
    new PrivateConnection(this, "kura", { from: server, to: gateway.backend, ports: gateway.ports });
    new PrivateConnection(this, "qbit", { from: server, ...qbittorrent.endpoints.mcp() });
    new PrometheusPodScrape(this, "quasit-metrics", {
      target: server,
      ports: [tcp(HEALTH_PORT)],
      path: "/metrics",
    });
    new EndpointNetworkPolicy(this, "server", {
      endpoint: server,
      ingress: ingress.fromHost(tcp(HEALTH_PORT)),
      // PrometheusPodScrape also allows the entire local namespace by default.
      ingressDeny: [{ from: { endpoint: endpoint(namespace, {}) } }],
      egress: [...egress.toDns(), ...egress.toFqdns(["chatgpt.com", "auth.openai.com"], tcp(443))],
    });

    if (!ENABLE_ROUTE) return;
    new pomerium.AllowPomeriumToBackend(this, "api", { backend: server, ports: [tcp(API_PORT)] });
    new EndpointNetworkPolicy(this, "jwks", {
      endpoint: server,
      egress: [
        ...egress.toCidrs([`${pomerium.POMERIUM_PROXY_LOAD_BALANCER_IP}/32`], tcp(443)),
        { to: { endpoint: pomerium.workloads.proxy() }, ports: [tcp(pomerium.POMERIUM_PROXY_HTTPS_PORT)] },
      ],
    });
  }
}
