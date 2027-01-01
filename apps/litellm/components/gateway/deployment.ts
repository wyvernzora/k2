import { createHash } from "node:crypto";

import { Duration, Size } from "cdk8s";
import { ConfigMap, Cpu, EnvValue, LabelSelector, Probe, Secret, Volume } from "cdk8s-plus-32";
import type { Construct } from "constructs";

import { K2Deployment, oci } from "@k2/cdk-lib";

import { HTTP_PORT, LITELLM_LABELS, LITELLM_NAME, METRICS_PORT } from "../../constants.js";

import { CONFIG } from "./config.js";

const IMAGE = oci`docker.litellm.ai/berriai/litellm-database:main-stable@sha256:d8cd8c5b8bde7e3959b22f5adbd5492d5a12be143173ebb1c7a4f30d07028005`;
const METRICS_DIR = "/tmp/litellm_metrics";
const CONFIG_PATH = "/etc/litellm/config.yaml";

export class GatewayDeployment extends K2Deployment {
  public constructor(scope: Construct, id: string, host: string) {
    super(scope, id, {
      metadata: { name: LITELLM_NAME },
      replicas: 2,
      select: false,
      podMetadata: {
        labels: LITELLM_LABELS,
        annotations: { "checksum/config": createHash("sha256").update(CONFIG).digest("hex") },
      },
      automountServiceAccountToken: false,
      enableServiceLinks: false,
      securityContext: { user: 1000, group: 1000, fsGroup: 1000, ensureNonRoot: true },
    });
    this.select(LabelSelector.of({ labels: LITELLM_LABELS }));

    const config = new ConfigMap(this, "config", {
      metadata: { name: LITELLM_NAME },
      data: { "config.yaml": CONFIG },
    });
    const keys = Secret.fromSecretName(this, "keys", "litellm-keys");
    const credentials = Secret.fromSecretName(this, "database", "litellm-credentials");
    this.addContainer({
      name: LITELLM_NAME,
      image: IMAGE,
      args: [
        "--config",
        CONFIG_PATH,
        "--host",
        "0.0.0.0",
        "--port",
        String(HTTP_PORT),
        "--prometheus_metrics_port",
        String(METRICS_PORT),
      ],
      ports: [
        { name: "http", number: HTTP_PORT },
        { name: "metrics", number: METRICS_PORT },
      ],
      envVariables: {
        LITELLM_MASTER_KEY: keys.envValue("master_key"),
        LITELLM_SALT_KEY: keys.envValue("salt_key"),
        DATABASE_URL: credentials.envValue("uri"),
        PROXY_BASE_URL: EnvValue.fromValue(`https://${host}`),
        LITELLM_LOCAL_MODEL_COST_MAP: EnvValue.fromValue("True"),
        PROMETHEUS_MULTIPROC_DIR: EnvValue.fromValue(METRICS_DIR),
        HOME: EnvValue.fromValue("/tmp"),
      },
      volumeMounts: [
        // The Python client initializes its multiprocess files before the proxy parses CLI flags.
        {
          volume: Volume.fromEmptyDir(this, "metrics", "metrics", { sizeLimit: Size.mebibytes(64) }),
          path: METRICS_DIR,
        },
        { volume: Volume.fromConfigMap(this, "config-volume", config), path: "/etc/litellm", readOnly: true },
      ],
      startup: Probe.fromHttpGet("/health/liveliness", {
        port: HTTP_PORT,
        failureThreshold: 60,
        periodSeconds: Duration.seconds(5),
      }),
      liveness: Probe.fromHttpGet("/health/liveliness", { port: HTTP_PORT, timeoutSeconds: Duration.seconds(5) }),
      readiness: Probe.fromHttpGet("/health/readiness", { port: HTTP_PORT, timeoutSeconds: Duration.seconds(5) }),
      resources: {
        cpu: { request: Cpu.millis(250), limit: Cpu.units(2) },
        memory: { request: Size.mebibytes(512), limit: Size.gibibytes(2) },
      },
      securityContext: { readOnlyRootFilesystem: false },
    });
  }
}
