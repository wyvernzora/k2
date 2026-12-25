import { Duration, Size } from "cdk8s";
import {
  Capability,
  Cpu,
  DeploymentStrategy,
  EnvValue,
  ImagePullPolicy,
  LabelSelector,
  Probe,
  Protocol,
  Secret,
  Volume,
  type ContainerProps,
  type ISecret,
  type VolumeMount,
} from "cdk8s-plus-32";
import type { Construct } from "constructs";

import { K2Deployment, oci, type K2Mounters, type K2Volumes } from "@k2/cdk-lib";
import * as kura from "@k2/kura";
import * as qbittorrent from "@k2/qbittorrent";

import { N8N_HTTP_PORT, N8N_LABELS } from "./labels.js";

const N8N_IMAGE = oci`n8nio/n8n:2.50.16`;
const N8N_ACP_NODE_IMAGE = oci`ghcr.io/wyvernzora/n8n-acp/node:dev`;
const N8N_ACP_OPENCODE_IMAGE = oci`ghcr.io/wyvernzora/n8n-acp/opencode:dev`;
const N8N_ACP_CODEX_IMAGE = oci`ghcr.io/wyvernzora/n8n-acp/codex:dev`;
const N8N_PROXY_AUTH_HOOK_IMAGE = oci`ghcr.io/wyvernzora/n8n-proxy-auth-hook:v0.1.0`;
const APPDATA_MOUNT_PATH = "/home/node/.n8n";
const OPENCODE_ACP_HOST = "127.0.0.1";
const OPENCODE_ACP_PORT = 8080;
const OPENCODE_NPM_CACHE_PATH = "/home/opencode/.npm";
const CODEX_ACP_HOST = "127.0.0.1";
const CODEX_ACP_PORT = 8081;
const PROXY_AUTH_HOOK_VOLUME_NAME = "proxy-auth-hook";
const PROXY_AUTH_HOOK_INSTALL_PATH = "/out";
const PROXY_AUTH_HOOK_MOUNT_PATH = "/opt/proxy-auth";
const PROXY_AUTH_HOOK_FILE = `${PROXY_AUTH_HOOK_MOUNT_PATH}/hook.cjs`;
const CUSTOM_NODES_VOLUME_NAME = "n8n-custom-nodes";
const CUSTOM_NODES_MOUNT_PATH = "/opt/n8n/custom";
const N8N_HEALTH_PATH = "/n8n-healthz";

export interface N8NDeploymentProps {
  readonly appUrl: string;
  readonly credentialsSecretName: string;
  readonly secretName: string;
  readonly userManagementSecretName: string;
  readonly volumes: K2Volumes;
}

export class N8NDeployment extends K2Deployment {
  public constructor(scope: Construct, id: string, props: N8NDeploymentProps) {
    super(scope, id, {
      metadata: { name: "n8n" },
      replicas: 1,
      select: false,
      strategy: DeploymentStrategy.recreate(),
      podMetadata: { labels: N8N_LABELS },
      automountServiceAccountToken: false,
      enableServiceLinks: false,
      securityContext: {
        ensureNonRoot: true,
        fsGroup: 1000,
      },
    });

    this.select(LabelSelector.of({ labels: N8N_LABELS }));
    const volumes = this.attachVolumes(props.volumes);
    const credentialsSecret = Secret.fromSecretName(this, "credentials-secret", props.credentialsSecretName);
    const n8nSecret = Secret.fromSecretName(this, "n8n-secret", props.secretName);
    const userManagementSecret = Secret.fromSecretName(this, "user-management-secret", props.userManagementSecretName);
    const proxyAuthHookVolume = Volume.fromEmptyDir(this, "proxy-auth-hook-volume", PROXY_AUTH_HOOK_VOLUME_NAME, {
      sizeLimit: Size.mebibytes(1),
    });
    const customNodesVolume = Volume.fromEmptyDir(this, "custom-nodes-volume", CUSTOM_NODES_VOLUME_NAME, {
      sizeLimit: Size.mebibytes(32),
    });
    const proxyAuthHookInstallMount: VolumeMount = {
      volume: proxyAuthHookVolume,
      path: PROXY_AUTH_HOOK_INSTALL_PATH,
    };
    const proxyAuthHookMount: VolumeMount = {
      volume: proxyAuthHookVolume,
      path: PROXY_AUTH_HOOK_MOUNT_PATH,
      readOnly: true,
    };
    const opencodeAcpHarnessMounts = opencodeAcpHarnessVolumeMounts(this, volumes);
    const codexAcpHarnessMounts = codexAcpHarnessVolumeMounts(this, volumes);
    const customNodesMount: VolumeMount = {
      volume: customNodesVolume,
      path: CUSTOM_NODES_MOUNT_PATH,
      readOnly: true,
    };

    this.addInitContainer(proxyAuthHookInitContainer(proxyAuthHookInstallMount));
    this.addInitContainer(acpNodeInitContainer({ volume: customNodesVolume, path: CUSTOM_NODES_MOUNT_PATH }));
    this.addInitContainer(
      kura.n8nCustomNodesInitContainer({
        volume: customNodesVolume,
        path: CUSTOM_NODES_MOUNT_PATH,
        resources: initResources(),
      }),
    );
    this.addInitContainer(
      qbittorrent.n8nCustomNodesInitContainer({
        volume: customNodesVolume,
        path: CUSTOM_NODES_MOUNT_PATH,
        resources: initResources(),
      }),
    );
    this.addContainer(
      n8nContainer(
        props,
        volumes,
        credentialsSecret,
        n8nSecret,
        userManagementSecret,
        proxyAuthHookMount,
        customNodesMount,
      ),
    );
    this.addContainer(opencodeAcpHarnessContainer(opencodeAcpHarnessMounts));
    this.addContainer(codexAcpHarnessContainer(codexAcpHarnessMounts));
  }
}

function proxyAuthHookInitContainer(proxyAuthHookMount: VolumeMount): ContainerProps {
  return {
    name: "install-proxy-auth-hook",
    image: N8N_PROXY_AUTH_HOOK_IMAGE,
    imagePullPolicy: ImagePullPolicy.IF_NOT_PRESENT,
    volumeMounts: [proxyAuthHookMount],
    resources: initResources(),
    securityContext: {
      capabilities: {
        drop: [Capability.ALL],
      },
      ensureNonRoot: false,
      readOnlyRootFilesystem: true,
    },
  };
}

interface AcpNodeInitContainerProps {
  readonly volume: Volume;
  readonly path: string;
}

function acpNodeInitContainer(props: AcpNodeInitContainerProps): ContainerProps {
  return {
    name: "install-acp-agent-node",
    image: N8N_ACP_NODE_IMAGE,
    imagePullPolicy: ImagePullPolicy.ALWAYS,
    envVariables: {
      N8N_ACP_NODES_TARGET: EnvValue.fromValue(props.path),
    },
    volumeMounts: [{ volume: props.volume, path: props.path }],
    resources: initResources(),
    securityContext: {
      capabilities: {
        drop: [Capability.ALL],
      },
      ensureNonRoot: false,
      readOnlyRootFilesystem: true,
    },
  };
}

function n8nContainer(
  props: N8NDeploymentProps,
  volumes: K2Mounters<K2Volumes>,
  credentialsSecret: ISecret,
  n8nSecret: ISecret,
  userManagementSecret: ISecret,
  proxyAuthHookMount: VolumeMount,
  customNodesMount: VolumeMount,
): ContainerProps {
  const url = new URL(props.appUrl);
  const jwksUrl = new URL("/.well-known/pomerium/jwks.json", props.appUrl);
  return {
    name: "n8n",
    image: N8N_IMAGE,
    imagePullPolicy: ImagePullPolicy.IF_NOT_PRESENT,
    ports: [{ name: "http", number: N8N_HTTP_PORT, protocol: Protocol.TCP }],
    envVariables: {
      N8N_PORT: EnvValue.fromValue(String(N8N_HTTP_PORT)),
      N8N_HOST: EnvValue.fromValue(url.host),
      N8N_PROTOCOL: EnvValue.fromValue(url.protocol.replace(":", "")),
      N8N_EDITOR_BASE_URL: EnvValue.fromValue(props.appUrl),
      N8N_DIAGNOSTICS_ENABLED: EnvValue.fromValue("false"),
      N8N_ENCRYPTION_KEY: n8nSecret.envValue("encryptionKey"),
      N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS: EnvValue.fromValue("true"),
      N8N_RUNNERS_ENABLED: EnvValue.fromValue("true"),
      N8N_CUSTOM_EXTENSIONS: EnvValue.fromValue(CUSTOM_NODES_MOUNT_PATH),
      N8N_ENDPOINT_HEALTH: EnvValue.fromValue(N8N_HEALTH_PATH),
      OPENCODE_ACP_HOST: EnvValue.fromValue(OPENCODE_ACP_HOST),
      OPENCODE_ACP_PORT: EnvValue.fromValue(String(OPENCODE_ACP_PORT)),
      OPENCODE_ACP_ADDRESS: EnvValue.fromValue(`${OPENCODE_ACP_HOST}:${OPENCODE_ACP_PORT}`),
      OPENCODE_ACP_URL: EnvValue.fromValue(`tcp://${OPENCODE_ACP_HOST}:${OPENCODE_ACP_PORT}`),
      CODEX_ACP_HOST: EnvValue.fromValue(CODEX_ACP_HOST),
      CODEX_ACP_PORT: EnvValue.fromValue(String(CODEX_ACP_PORT)),
      CODEX_ACP_ADDRESS: EnvValue.fromValue(`${CODEX_ACP_HOST}:${CODEX_ACP_PORT}`),
      CODEX_ACP_URL: EnvValue.fromValue(`tcp://${CODEX_ACP_HOST}:${CODEX_ACP_PORT}`),
      N8N_USER_MANAGEMENT_JWT_SECRET: userManagementSecret.envValue("jwtSecret"),
      N8N_PROXY_HOPS: EnvValue.fromValue("1"),
      EXTERNAL_HOOK_FILES: EnvValue.fromValue(PROXY_AUTH_HOOK_FILE),
      N8N_PROXY_AUTH_JWKS_URL: EnvValue.fromValue(jwksUrl.toString()),
      N8N_PROXY_AUTH_ISSUER: EnvValue.fromValue(url.host),
      N8N_PROXY_AUTH_AUDIENCE: EnvValue.fromValue(url.host),
      N8N_PROXY_AUTH_ALGORITHMS: EnvValue.fromValue("ES256"),
      DB_TYPE: EnvValue.fromValue("postgresdb"),
      DB_POSTGRESDB_HOST: credentialsSecret.envValue("host"),
      DB_POSTGRESDB_PORT: credentialsSecret.envValue("port"),
      DB_POSTGRESDB_DATABASE: credentialsSecret.envValue("dbname"),
      DB_POSTGRESDB_USER: credentialsSecret.envValue("user"),
      DB_POSTGRESDB_PASSWORD: credentialsSecret.envValue("password"),
      DB_POSTGRESDB_SCHEMA: EnvValue.fromValue("public"),
      DB_POSTGRESDB_SSL_ENABLED: EnvValue.fromValue("false"),
      GENERIC_TIMEZONE: EnvValue.fromValue("America/Los_Angeles"),
      TZ: EnvValue.fromValue("America/Los_Angeles"),
    },
    volumeMounts: [volumes.appdata(APPDATA_MOUNT_PATH), proxyAuthHookMount, customNodesMount],
    liveness: Probe.fromHttpGet(N8N_HEALTH_PATH, { port: N8N_HTTP_PORT }),
    readiness: Probe.fromHttpGet(`${N8N_HEALTH_PATH}/readiness`, { port: N8N_HTTP_PORT }),
    startup: n8nStartupProbe(),
    resources: {
      cpu: {
        request: Cpu.millis(100),
        limit: Cpu.millis(2000),
      },
      memory: {
        request: Size.mebibytes(512),
        limit: Size.gibibytes(4),
      },
      ephemeralStorage: {
        limit: Size.gibibytes(10),
      },
    },
    securityContext: {
      capabilities: {
        drop: [Capability.ALL],
      },
      user: 1000,
      group: 1000,
      ensureNonRoot: true,
      readOnlyRootFilesystem: false,
    },
  };
}

function opencodeAcpHarnessContainer(volumeMounts: VolumeMount[]): ContainerProps {
  return {
    name: "harness-opencode",
    image: N8N_ACP_OPENCODE_IMAGE,
    imagePullPolicy: ImagePullPolicy.ALWAYS,
    ports: [{ name: "opencode-acp", number: OPENCODE_ACP_PORT, protocol: Protocol.TCP }],
    envVariables: {
      ACP_HOST: EnvValue.fromValue(OPENCODE_ACP_HOST),
      ACP_PORT: EnvValue.fromValue(String(OPENCODE_ACP_PORT)),
      NPM_CONFIG_CACHE: EnvValue.fromValue(OPENCODE_NPM_CACHE_PATH),
    },
    volumeMounts,
    resources: {
      cpu: {
        request: Cpu.millis(50),
        limit: Cpu.millis(2000),
      },
      memory: {
        request: Size.mebibytes(128),
        limit: Size.gibibytes(2),
      },
      ephemeralStorage: {
        limit: Size.gibibytes(4),
      },
    },
    securityContext: {
      capabilities: {
        drop: [Capability.ALL],
      },
      user: 10001,
      group: 10001,
      allowPrivilegeEscalation: false,
      ensureNonRoot: true,
      readOnlyRootFilesystem: true,
    },
  };
}

function codexAcpHarnessContainer(volumeMounts: VolumeMount[]): ContainerProps {
  return {
    name: "harness-codex",
    image: N8N_ACP_CODEX_IMAGE,
    imagePullPolicy: ImagePullPolicy.ALWAYS,
    ports: [{ name: "codex-acp", number: CODEX_ACP_PORT, protocol: Protocol.TCP }],
    envVariables: {
      ACP_HOST: EnvValue.fromValue(CODEX_ACP_HOST),
      ACP_PORT: EnvValue.fromValue(String(CODEX_ACP_PORT)),
    },
    volumeMounts,
    liveness: Probe.fromCommand(["codex-acp-health"], {
      initialDelaySeconds: Duration.seconds(30),
      periodSeconds: Duration.seconds(30),
      timeoutSeconds: Duration.seconds(5),
      failureThreshold: 3,
    }),
    resources: {
      cpu: {
        request: Cpu.millis(50),
        limit: Cpu.millis(2000),
      },
      memory: {
        request: Size.mebibytes(128),
        limit: Size.gibibytes(2),
      },
      ephemeralStorage: {
        limit: Size.gibibytes(4),
      },
    },
    securityContext: {
      capabilities: {
        drop: [Capability.ALL],
      },
      user: 10001,
      group: 10001,
      allowPrivilegeEscalation: false,
      ensureNonRoot: true,
      readOnlyRootFilesystem: true,
    },
  };
}

function initResources(): ContainerProps["resources"] {
  return {
    cpu: {
      request: Cpu.millis(10),
      limit: Cpu.millis(100),
    },
    memory: {
      request: Size.mebibytes(16),
      limit: Size.mebibytes(64),
    },
  };
}

function n8nStartupProbe(): Probe {
  return Probe.fromHttpGet(N8N_HEALTH_PATH, {
    port: N8N_HTTP_PORT,
    failureThreshold: 30,
    periodSeconds: Duration.seconds(10),
    timeoutSeconds: Duration.seconds(5),
  });
}

function opencodeAcpHarnessVolumeMounts(scope: Construct, volumes: K2Mounters<K2Volumes>): VolumeMount[] {
  return [
    {
      volume: Volume.fromEmptyDir(scope, "opencode-workspace-volume", "opencode-workspace", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: "/workspace",
    },
    volumes.opencodeHome("/home/opencode"),
    {
      volume: Volume.fromEmptyDir(scope, "opencode-npm-cache-volume", "opencode-npm-cache", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: OPENCODE_NPM_CACHE_PATH,
    },
    {
      volume: Volume.fromEmptyDir(scope, "opencode-tmp-volume", "opencode-tmp", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: "/tmp/opencode",
    },
  ];
}

function codexAcpHarnessVolumeMounts(scope: Construct, volumes: K2Mounters<K2Volumes>): VolumeMount[] {
  return [
    {
      volume: Volume.fromEmptyDir(scope, "codex-workspace-volume", "codex-workspace", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: "/workspace",
    },
    volumes.codexHome("/home/codex"),
    {
      volume: Volume.fromEmptyDir(scope, "codex-tmp-volume", "codex-tmp", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: "/tmp/codex",
    },
    {
      volume: Volume.fromEmptyDir(scope, "codex-session-workspaces-volume", "codex-session-workspaces", {
        sizeLimit: Size.gibibytes(1),
      }),
      path: "/tmp/n8n-acp-sessions",
    },
  ];
}
