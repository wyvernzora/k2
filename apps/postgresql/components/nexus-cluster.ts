import { Size } from "cdk8s";
import type { Construct } from "constructs";

import { K2Chart, oci, only, Scheduling, TopologySpread, workers } from "@k2/cdk-lib";

import {
  Cluster,
  ClusterSpecResourcesLimits,
  ClusterSpecResourcesRequests,
  type ClusterSpec,
  type ClusterProps,
} from "../crds/postgresql.cnpg.io.js";
import { NEXUS_CLUSTER_NAME } from "../lib/nexus.js";

// New PVCs only: CNPG never moves an existing volume when this changes. The
// cluster converges as each instance is re-created via `cnpg destroy`.
const STORAGE_CLASS = "k2-iscsi";
const ResourceLimits = ClusterSpecResourcesLimits;
const ResourceRequests = ClusterSpecResourcesRequests;

export class NexusCluster extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    new NexusPostgresCluster(this, "cluster");
  }
}

class NexusPostgresCluster extends Cluster {
  public constructor(scope: Construct, id: string) {
    super(scope, id, nexusClusterProps());
  }
}

function nexusClusterProps(): ClusterProps {
  return {
    metadata: nexusClusterMetadata(),
    spec: nexusClusterSpec(),
  };
}

function nexusClusterMetadata(): ClusterProps["metadata"] {
  return {
    name: NEXUS_CLUSTER_NAME,
    annotations: {
      "cnpg.wyvernzora.io/allowed-claim-namespaces": "paperless,pocket-id,pomerium,n8n,forgejo,kura,litellm,quasit",
    },
  };
}

function nexusClusterSpec(): ClusterSpec {
  const name = NEXUS_CLUSTER_NAME;
  return {
    instances: 3,
    imageName: oci`ghcr.io/cloudnative-pg/postgresql:18.7-standard-bookworm`,
    enableSuperuserAccess: true,
    storage: volumeStorage(8),
    walStorage: volumeStorage(16),
    postgresql: {
      parameters: {
        max_slot_wal_keep_size: "8GB",
      },
    },
    affinity: Scheduling.profile(only(workers())).affinity as NonNullable<ClusterSpec["affinity"]>,
    bootstrap: bootstrap(),
    topologySpreadConstraints: clusterTopologySpread(name),
    resources: clusterResources(),
  };
}

function volumeStorage(sizeGibibytes: number): NonNullable<ClusterSpec["storage"]> {
  return {
    size: Size.gibibytes(sizeGibibytes).asString(),
    storageClass: STORAGE_CLASS,
  };
}

function bootstrap(): NonNullable<ClusterSpec["bootstrap"]> {
  return {
    initdb: initdbBootstrap(),
  };
}

function initdbBootstrap(): NonNullable<NonNullable<ClusterSpec["bootstrap"]>["initdb"]> {
  return {
    owner: "dba",
    postInitApplicationSql: ["ALTER ROLE dba WITH LOGIN CREATEDB CREATEROLE INHERIT;"],
    dataChecksums: true,
  };
}

function clusterTopologySpread(name: string): NonNullable<ClusterSpec["topologySpreadConstraints"]> {
  const matchLabels = clusterMatchLabels(name);
  return [TopologySpread.acrossZones({ matchLabels }), TopologySpread.acrossHosts({ matchLabels })];
}

function clusterMatchLabels(name: string): Record<string, string> {
  return {
    "cnpg.io/cluster": name,
  };
}

function clusterResources(): NonNullable<ClusterSpec["resources"]> {
  return {
    requests: {
      cpu: ResourceRequests.fromString("500m"),
      memory: ResourceRequests.fromString("1Gi"),
    },
    limits: {
      cpu: ResourceLimits.fromString("2"),
      memory: ResourceLimits.fromString("4Gi"),
    },
  };
}
