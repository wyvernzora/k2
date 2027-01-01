import { Pods, Service } from "cdk8s-plus-32";
import type { Construct } from "constructs";
import { stringify } from "yaml";

import { ApexDomain, K2Chart } from "@k2/cdk-lib";
import { cidr } from "@k2/cilium";
import { AuthenticatedIngress, authenticatedSourceIpPolicy } from "@k2/pomerium";
import { DatabaseClaim, DatabaseClaimSpecDeletionPolicy, RoleClaim, RoleClaimSpecAccess } from "@k2/postgresql";

import { HTTP_PORT, LITELLM_LABELS, LITELLM_NAME } from "../../constants.js";

import { GatewayDeployment } from "./deployment.js";

const DeletionPolicy = DatabaseClaimSpecDeletionPolicy;
const RoleAccess = RoleClaimSpecAccess;

export class Gateway extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    const host = ApexDomain.of(this).subdomain("llm");
    new DatabaseClaim(this, "database", {
      metadata: { name: LITELLM_NAME },
      spec: { databaseName: LITELLM_NAME, deletionPolicy: DeletionPolicy.RETAIN, schemas: ["public"] },
    });
    new RoleClaim(this, "role", {
      metadata: { name: LITELLM_NAME },
      spec: {
        access: RoleAccess.OWNER,
        databaseClaimRef: { name: LITELLM_NAME },
        roleName: LITELLM_NAME,
      },
    });
    new GatewayDeployment(this, "deployment", host);
    new Service(this, "service", {
      metadata: { name: LITELLM_NAME },
      selector: Pods.select(this, "service-pods", { labels: LITELLM_LABELS }),
      ports: [{ name: "http", port: HTTP_PORT, targetPort: HTTP_PORT }],
    });

    const route = { host, serviceName: LITELLM_NAME, servicePort: "http", preserveHostHeader: true };
    new AuthenticatedIngress(this, "litellm-admin", { ...route, policy: authenticatedSourceIpPolicy() });

    // Native API clients present LiteLLM keys instead of browser sessions.
    const clients = cidr.vlans(this, ["standard", "privileged", "infrastructure"]);
    const api = new AuthenticatedIngress(this, "litellm-api", {
      ...route,
      path: "/v1",
      policy: stringify([{ allow: { and: [{ source_ip: clients }] } }]),
    });
    api.metadata.addAnnotation("ingress.pomerium.io/timeout", "31m");
    api.metadata.addAnnotation("ingress.pomerium.io/idle_timeout", "31m");
  }
}
