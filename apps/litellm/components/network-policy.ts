import type { Construct } from "constructs";

import { K2Chart } from "@k2/cdk-lib";
import { EndpointNetworkPolicy, NamespaceBoundaryPolicy, PrivateConnection, ingress, tcp } from "@k2/cilium";
import { AllowPomeriumToBackend } from "@k2/pomerium";
import * as postgresql from "@k2/postgresql";
import { PrometheusPodScrape } from "@k2/prometheus";
import * as tailscale from "@k2/tailscale";

import { METRICS_PORT, PROXY_GROUP } from "../constants.js";
import { endpoints } from "../index.js";

export class NetworkPolicy extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    const gateway = endpoints.http();
    const proxies = tailscale.workloads.proxyGroup(PROXY_GROUP);
    new NamespaceBoundaryPolicy(this, "namespace-boundary");
    new AllowPomeriumToBackend(this, "pomerium-to-litellm", gateway);
    new PrivateConnection(this, "litellm-to-nexus", {
      from: gateway.backend,
      ...postgresql.endpoints.nexus(),
    });
    new PrivateConnection(this, "litellm-to-gx10", {
      from: gateway.backend,
      to: proxies,
      // Cilium sees the operator's random target ports after Service translation.
      // Tailscale v1.106.6 egress-services.go defines [minMatchPort, minMatchPort + maxPorts).
      ports: [{ protocol: "TCP", port: 10000, endPort: 29999 }],
    });
    new EndpointNetworkPolicy(this, "proxy-drain", {
      endpoint: proxies,
      ingress: [...ingress.fromHost(tcp(9002)), { from: { endpoint: proxies }, ports: [tcp(9002)] }],
    });
    new PrometheusPodScrape(this, "litellm-metrics", {
      target: gateway.backend,
      ports: [tcp(METRICS_PORT)],
      path: "/metrics/",
    });
  }
}
