import { readFileSync } from "node:fs";

import { Duration, Size } from "cdk8s";
// eslint-disable-next-line k2/no-raw-k8s-jobs -- ScriptedJob retries failures and mounts a ConfigMap.
import { Cpu, Job, Node, NodeLabelQuery, RestartPolicy, Volume, type ContainerProps } from "cdk8s-plus-32";
import type { Construct } from "constructs";

import { K2Chart, oci, workers } from "@k2/cdk-lib";

const CANDIDATE = oci`ghcr.io/wyvernzora/kura/library-manager@sha256:5743b41d4887823454c32d1f5b7398e591dd69dc85a421c8b09c6517cca1c045`;
const SCRIPT = readFileSync(new URL("./check.sh", import.meta.url), "utf8");

export class ProbeCheck extends K2Chart {
  public constructor(scope: Construct, id: string) {
    super(scope, id);
    for (const worker of ["k2-qm-5766", "k2-qm-58f3", "k2-qm-b0e1", "k2-qm-ee82"]) {
      const scratch = Volume.fromEmptyDir(this, worker + "-scratch", "scratch", { sizeLimit: Size.mebibytes(8) });
      const job = new Job(this, worker, {
        metadata: { name: `kura-probe-190-${worker}` },
        podMetadata: { labels: { "app.kubernetes.io/name": "kura-probe-190" } },
        backoffLimit: 0,
        activeDeadline: Duration.seconds(180),
        restartPolicy: RestartPolicy.NEVER,
        automountServiceAccountToken: false,
        enableServiceLinks: false,
        securityContext: { ensureNonRoot: true },
        containers: [probe(scratch)],
        volumes: [scratch],
      });
      job.scheduling.attract(Node.labeled(...workers().queries, NodeLabelQuery.is("kubernetes.io/hostname", worker)));
    }
  }
}

function probe(scratch: Volume): ContainerProps {
  return {
    name: "probe",
    image: CANDIDATE,
    command: ["/bin/sh", "-eu", "-c", SCRIPT],
    volumeMounts: [{ volume: scratch, path: "/tmp" }],
    resources: {
      cpu: { request: Cpu.millis(50), limit: Cpu.millis(500) },
      memory: { request: Size.mebibytes(64), limit: Size.mebibytes(256) },
    },
    securityContext: {
      user: 3000,
      group: 2001,
      ensureNonRoot: true,
      allowPrivilegeEscalation: false,
      readOnlyRootFilesystem: true,
    },
  };
}
