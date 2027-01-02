import { ApiObject, Duration, JsonPatch, Size } from "cdk8s";
import {
  Capability,
  ConfigMap,
  Cpu,
  DeploymentStrategy,
  EnvValue,
  LabelSelector,
  Probe,
  Secret,
  Volume,
} from "cdk8s-plus-32";
import type { Construct } from "constructs";

import { K2Deployment, K2Volume, oci } from "@k2/cdk-lib";

import { API_PORT, HEALTH_PORT, LABELS, NAME } from "../../constants.js";

const IMAGE = oci`ghcr.io/wyvernzora/quasit:2a4cb75e7db30061eaf6c950cc9c1e399b1e4a49@sha256:1bf71308f8f4f732ae65e9f3b9003b2a72317876525a863ae0eef69ede02cfa3`;

export class ServerDeployment extends K2Deployment {
  public constructor(scope: Construct, id: string, host?: string) {
    super(scope, id, {
      metadata: { name: NAME },
      replicas: 1,
      strategy: DeploymentStrategy.recreate(),
      select: false,
      podMetadata: { labels: LABELS },
      automountServiceAccountToken: false,
      enableServiceLinks: false,
      terminationGracePeriod: Duration.seconds(90),
      securityContext: { user: 1000, group: 1000, fsGroup: 1000, ensureNonRoot: true },
    });
    this.select(LabelSelector.of({ labels: LABELS }));
    // A second required affinity term would be ORed with K2's worker constraint.
    ApiObject.of(this).addJsonPatch(
      JsonPatch.add("/spec/template/spec/nodeSelector", { "kubernetes.io/os": "linux", "kubernetes.io/arch": "amd64" }),
    );

    const volumes = this.attachVolumes({
      credentials: K2Volume.iscsi({ size: Size.gibibytes(1) }),
      tmp: K2Volume.ephemeral(),
    });
    const securityContext = { capabilities: { drop: [Capability.ALL] }, readOnlyRootFilesystem: true };
    // fsGroup can widen modes on every mount. Restore them as the owning user.
    this.addInitContainer({
      name: "prepare-credentials",
      image: IMAGE,
      command: ["sh", "-ec"],
      args: [
        "mkdir -p /data/credentials; chmod 00700 /data/credentials\n" +
          "if [ -f /data/credentials/auth.json ]; then chmod 600 /data/credentials/auth.json; fi",
      ],
      volumeMounts: [volumes.credentials("/data")],
      resources: {
        cpu: { request: Cpu.millis(10), limit: Cpu.millis(100) },
        memory: { request: Size.mebibytes(16), limit: Size.mebibytes(64) },
      },
      securityContext,
    });

    const database = Secret.fromSecretName(this, "database", "quasit-credentials");
    const ca = ConfigMap.fromConfigMapName(this, "ca", "nexus-ca");
    const keys = Secret.fromSecretName(this, "keys", "quasit-keys");
    const health = { port: HEALTH_PORT, timeoutSeconds: Duration.seconds(5) };
    this.addContainer({
      name: NAME,
      image: IMAGE,
      args: ["serve", "--health-port", String(HEALTH_PORT), "--api-port", String(API_PORT)],
      ports: [
        { name: "health", number: HEALTH_PORT },
        { name: "http", number: API_PORT },
      ],
      envVariables: {
        // The claim URI already includes ?sslmode=require. Scope the private CA to Postgres.
        DATABASE_URI: database.envValue("uri"),
        DATABASE_URL: EnvValue.fromValue("$(DATABASE_URI)&sslrootcert=/etc/nexus/ca.crt"),
        QUASIT_ENCRYPTION_KEY: keys.envValue("encryption_key"),
        NODE_OPTIONS: EnvValue.fromValue("--max-http-header-size=65536"),
        ...jwtEnvironment(host),
      },
      volumeMounts: [
        volumes.credentials("/credentials", { subPath: "credentials" }),
        volumes.tmp("/tmp"),
        { volume: Volume.fromConfigMap(this, "ca-volume", ca), path: "/etc/nexus", readOnly: true },
      ],
      startup: Probe.fromHttpGet("/healthz", { ...health, periodSeconds: Duration.seconds(5), failureThreshold: 36 }),
      readiness: Probe.fromHttpGet("/healthz", health),
      liveness: Probe.fromHttpGet("/healthz", health),
      resources: {
        cpu: { request: Cpu.millis(250), limit: Cpu.units(2) },
        memory: { request: Size.mebibytes(512), limit: Size.gibibytes(2) },
      },
      securityContext,
    });
  }
}

function jwtEnvironment(host?: string): Record<string, EnvValue> {
  if (host === undefined) return {};
  return {
    QUASIT_JWT_JWKS_URL: EnvValue.fromValue(`https://${host}/.well-known/pomerium/jwks.json`),
    QUASIT_JWT_ISSUER: EnvValue.fromValue(host),
    QUASIT_JWT_AUDIENCE: EnvValue.fromValue(host),
  };
}
