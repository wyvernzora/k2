import type { AppResourceFunc, ArgoApplicationConfigFunc } from "@k2/cdk-lib";

import { endpoint, tcp, type BackendTarget } from "../cilium/lib/netpol/index.js";

import { Egress } from "./components/egress.js";
import { Gateway } from "./components/gateway/index.js";
import { NetworkPolicy } from "./components/network-policy.js";
import { GX10_SERVICE, HTTP_PORT, LITELLM_LABELS, LITELLM_NAME } from "./constants.js";

export const endpoints = {
  http(): BackendTarget {
    return { backend: endpoint(LITELLM_NAME, LITELLM_LABELS, LITELLM_NAME), ports: [tcp(HTTP_PORT)] };
  },
};

// The operator assigns the backing Service name after allocating its forwarding ports.
export const configureArgoApplication: ArgoApplicationConfigFunc = app => ({
  ignoreDifferences: [
    {
      kind: "Service",
      name: GX10_SERVICE,
      namespace: app.destinationNamespace,
      jsonPointers: ["/spec/externalName"],
    },
  ],
});

export const createAppResources: AppResourceFunc = app => {
  new Egress(app, "egress");
  new Gateway(app, "gateway");
  new NetworkPolicy(app, "network-policy");
};
