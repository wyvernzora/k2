import { Pods, Service } from "cdk8s-plus-32";
import type { Construct } from "constructs";
import { stringify } from "yaml";

import { ApexDomain, K2Chart } from "@k2/cdk-lib";
import { AuthenticatedIngress } from "@k2/pomerium";
import { DatabaseClaim, DatabaseClaimSpecDeletionPolicy, RoleClaim, RoleClaimSpecAccess } from "@k2/postgresql";

import { API_PORT, ENABLE_ROUTE, LABELS, NAME } from "../../constants.js";

import { ServerDeployment } from "./deployment.js";

const DeletionPolicy = DatabaseClaimSpecDeletionPolicy;
const RoleAccess = RoleClaimSpecAccess;
const OWNER_ID = "87aa04d8-e1ee-4345-ac34-7e7a29fd05fe";

export class Server extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    new DatabaseClaim(this, "database", {
      metadata: { name: NAME },
      spec: { databaseName: NAME, deletionPolicy: DeletionPolicy.RETAIN, schemas: ["public"] },
    });
    new RoleClaim(this, "role", {
      metadata: { name: NAME },
      spec: { access: RoleAccess.OWNER, databaseClaimRef: { name: NAME }, roleName: NAME },
    });
    const host = ENABLE_ROUTE ? ApexDomain.of(this).subdomain(NAME) : undefined;
    new ServerDeployment(this, "deployment", host);

    if (host === undefined) return;
    new Service(this, "service", {
      metadata: { name: NAME },
      selector: Pods.select(this, "service-pods", { labels: LABELS }),
      ports: [{ name: "http", port: API_PORT, targetPort: API_PORT }],
    });
    new AuthenticatedIngress(this, "ingress", {
      host,
      serviceName: NAME,
      servicePort: "http",
      preserveHostHeader: true,
      passIdentityHeaders: true,
      policy: stringify([{ allow: { and: [{ user: { is: OWNER_ID } }] } }]),
    });
  }
}
