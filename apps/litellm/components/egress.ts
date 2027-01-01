import { k8s } from "cdk8s-plus-32";
import type { Construct } from "constructs";

import { K2Chart } from "@k2/cdk-lib";
import { crd } from "@k2/tailscale";

import { GEMMA_PORT, GX10_SERVICE, PROXY_GROUP, QWEN_PORT } from "../constants.js";

const ProxyType = crd.ProxyGroupSpecType;

export class Egress extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    new crd.ProxyGroup(this, "proxy-group", {
      metadata: { name: PROXY_GROUP },
      spec: { type: ProxyType.EGRESS, replicas: 2, tags: ["tag:litellm-egress"] },
    });
    // eslint-disable-next-line k2/prefer-cdk8s-plus-l2 -- Service L2 drops the ports required for Tailscale ExternalName services.
    new k8s.KubeService(this, "gx10", {
      metadata: {
        name: GX10_SERVICE,
        annotations: {
          "tailscale.com/proxy-group": PROXY_GROUP,
          "tailscale.com/tailnet-fqdn": "gx10-3859.tail2100b.ts.net",
        },
      },
      spec: {
        type: "ExternalName",
        // Kubernetes requires a name before the operator assigns the backing Service.
        externalName: "pending.invalid",
        ports: [
          { name: "gemma", port: GEMMA_PORT, protocol: "TCP" },
          { name: "qwen", port: QWEN_PORT, protocol: "TCP" },
        ],
      },
    });
  }
}
