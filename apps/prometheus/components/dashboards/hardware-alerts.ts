import { PrometheusRule, PrometheusRuleSpecGroupsRulesExpr as RuleExpr } from "../../crds/monitoring.coreos.com.js";
import { hardwareHosts, type HardwareHost } from "../prometheus/hardware.js";

export class HardwareAlerts extends PrometheusRule {
  constructor(scope: ConstructorParameters<typeof PrometheusRule>[0], id: string) {
    super(scope, id, {
      metadata: { name: "host-hardware-alerts" },
      spec: { groups: hardwareHosts.map(hardwareGroup) },
    });
  }
}

function hardwareGroup(host: HardwareHost) {
  const target = `job="host-hardware",instance="${host.name}"`;
  const up = `up{${target}}`;
  const uplink = `node_network_up{${target},device="${host.uplink}"}`;
  const bad = `k2_hardware_bad_dllp_total{${target},bdf="${host.uplinkPcie.bdf}"}`;
  const temp = `k2_hardware_temperature_celsius{${target}}`;
  const limit = `k2_hardware_temperature_limit_celsius{${target}}`;
  const ipmi = `k2_hardware_last_success_seconds{${target},source="ipmi"}`;
  const freshIpmi = `and on(instance) (time() - ${ipmi} < 180)`;
  const uncorrectable = `k2_hardware_aer_errors_total{${target},error_class=~"nonfatal|fatal"}`;
  const aer = `k2_hardware_last_success_seconds{${target},source="aer"}`;
  const stale = `time() - k2_hardware_last_success_seconds{${target}} > 180`;

  return {
    name: `k2.hardware.${host.name}`,
    rules: [
      alert("HardwareTargetDown", `${up} == 0 or absent(${up})`, "5m", "critical", "Cannot scrape host hardware"),
      alert(
        "HardwareCollectorStale",
        `(${stale} or absent(${ipmi}) or absent(${aer})) and on(instance) (${up} == 1)`,
        "2m",
        "warning",
        "Missing or stale {{ $labels.source }} metrics",
      ),
      alert(
        "HardwareMetricsMissing",
        `(${missingMetrics(host, target, bad)}) and on(instance) (${up} == 1)`,
        "5m",
        "warning",
        "Missing hardware reading {{ $labels.sensor }} {{ $labels.bdf }} {{ $labels.error_class }}",
      ),
      alert(
        "HardwareTemperatureHigh",
        `(${temp} >= ${limit}) ${freshIpmi}`,
        "1m",
        "warning",
        "{{ $labels.sensor }} reached its BMC upper threshold ({{ $value }} °C)",
      ),
      alert(
        "HardwareFanStopped",
        `(k2_hardware_fan_rpm{${target},sensor=~"${host.fans.join("|")}"} == 0) ${freshIpmi}`,
        "1m",
        "critical",
        "{{ $labels.sensor }} stopped",
      ),
      alert(
        "HardwareUplinkDown",
        `(${uplink} == 0 or absent(${uplink})) and on(instance) (${up} == 1)`,
        "2m",
        "critical",
        "Uplink {{ $labels.device }} is down or missing",
      ),
      alert(
        "HardwarePcieCorrectedBurst",
        `increase(k2_hardware_aer_errors_total{${target},error_class="correctable"}[1h]) >= 10`,
        "0m",
        "warning",
        "At least 10 corrected PCIe errors per hour on {{ $labels.bdf }}",
      ),
      alert(
        "HardwarePcieUncorrectable",
        `increase(${uncorrectable}[10m]) > 0`,
        "0m",
        "critical",
        "New {{ $labels.error_class }} PCIe errors on {{ $labels.bdf }}",
      ),
      alert(
        "HardwarePcieUncorrectableTotal",
        `${uncorrectable} > 0`,
        "0m",
        "warning",
        "Last observed {{ $labels.error_class }} PCIe total on {{ $labels.bdf }} is {{ $value }}",
      ),
    ].map(rule => ({ ...rule, labels: { ...rule.labels, instance: host.name } })),
  };
}

function missingMetrics(host: HardwareHost, target: string, bad: string) {
  const expected = [
    bad,
    ...["correctable", "fatal", "nonfatal"].map(
      severity => `k2_hardware_aer_errors_total{${target},bdf="${host.uplinkPcie.bdf}",error_class="${severity}"}`,
    ),
    `node_hwmon_temp_celsius{${target}}`,
    ...host.temperatures.flatMap(sensor => [
      `k2_hardware_temperature_celsius{${target},sensor="${sensor}"}`,
      `k2_hardware_temperature_limit_celsius{${target},sensor="${sensor}"}`,
    ]),
    ...host.fans.map(sensor => `k2_hardware_fan_rpm{${target},sensor="${sensor}"}`),
  ];
  return expected.map(series => `absent(${series})`).join(" or ");
}

function alert(name: string, expr: string, duration: string, severity: string, summary: string) {
  return {
    alert: name,
    expr: RuleExpr.fromString(expr),
    for: duration,
    labels: { severity, k2_component: "host-hardware" },
    annotations: { summary: `{{ $labels.instance }} · ${summary}` },
  };
}
