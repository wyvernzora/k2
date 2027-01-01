import type { IConstruct } from "constructs";

import { ClusterContext } from "@k2/cdk-lib";

import type { ScrapeConfigProps } from "../../crds/monitoring.coreos.com.js";

// Enrollment is explicit. Sensor names, active uplink and PCIe counter source are host-specific.
export const hardwareHosts = [
  {
    name: "shuna",
    uplink: "mb0",
    uplinkPcie: { bdf: "0000:40:01.3", label: "root" },
    temperatures: ["Card Side Temp", "BCM57416_Temp", "CPU Temp"],
    fans: ["FAN1", "FAN2", "FAN5", "FAN6", "FAN7"],
  },
  {
    name: "rumi",
    uplink: "enp193s0f0np0",
    // TrueNAS exposes AER on the E810 itself, but not its upstream bridge 0000:c0:03.1.
    uplinkPcie: { bdf: "0000:c1:00.0", label: "NIC" },
    temperatures: ["Card Side Temp", "BCM57416_Temp", "CPU Temp", "MB Temp"],
    fans: ["FAN1"],
  },
];

export type HardwareHost = (typeof hardwareHosts)[number];
export const hardwarePort = 9100;
export const hardwareCpuMetric = "k2_hardware_cpu_seconds_total";

export function hardwareTargets(scope: IConstruct) {
  const records = ClusterContext.of(scope).config.dns.staticRecords;
  return hardwareHosts.map(({ name }) => {
    const record = records.find(item => item.name === name);
    if (!record) throw new Error(`Hardware monitoring requires a static address for ${name}`);
    return record;
  });
}

export function hardwareScrapeConfig(scope: IConstruct): ScrapeConfigProps {
  return {
    metadata: { name: "host-hardware" },
    spec: {
      jobName: "host-hardware",
      scrapeInterval: "30s",
      // Cluster CPU recording rules select node_cpu_seconds_total across all jobs.
      metricRelabelings: [
        {
          sourceLabels: ["__name__"],
          regex: "node_cpu_seconds_total",
          targetLabel: "__name__",
          replacement: hardwareCpuMetric,
        },
      ],
      staticConfigs: hardwareTargets(scope).map(({ name, address }) => ({
        labels: { instance: name },
        targets: [`${address}:${hardwarePort}`],
      })),
    },
  };
}
