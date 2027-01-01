import { readFileSync } from "node:fs";

import { ConfigMap } from "cdk8s-plus-32";
import { Construct } from "constructs";

import {
  PrometheusRule,
  type PrometheusRuleProps,
  PrometheusRuleSpecGroupsRulesExpr as RuleExpr,
} from "../../crds/monitoring.coreos.com.js";
import { hardwareCpuMetric, hardwareHosts, type HardwareHost } from "../prometheus/hardware.js";

import { HardwareAlerts } from "./hardware-alerts.js";
import { StorageAlerts } from "./storage-alerts.js";

export const DASHBOARD_FOLDER_ANNOTATION = "k8s-sidecar-target-directory";
export const DASHBOARD_ROOT = "/tmp/dashboards";

const DASHBOARD_LABELS = {
  grafana_dashboard: "1",
};

const DATASOURCE = {
  type: "prometheus",
  uid: "prometheus",
};

export class GrafanaDashboards extends Construct {
  public constructor(scope: Construct, id: string) {
    super(scope, id);

    for (const dashboard of dashboards()) {
      new ConfigMap(this, dashboard.uid, {
        metadata: {
          name: `k2-grafana-dashboard-${dashboard.uid}`,
          labels: DASHBOARD_LABELS,
          annotations: {
            [DASHBOARD_FOLDER_ANNOTATION]: `${DASHBOARD_ROOT}/${dashboard.folder}`,
          },
        },
        data: {
          [`${dashboard.uid}.json`]: JSON.stringify(dashboard.definition, null, 2),
        },
      });
    }

    new PrometheusRule(this, "storage-zvol-pvc-recording-rules", storageZvolPvcRecordingRules());
    new HardwareAlerts(this, "host-hardware-alerts");
    new StorageAlerts(this, "storage-appliance-alerts");
  }
}

interface DashboardSpec {
  readonly uid: string;
  readonly folder: string;
  readonly definition: Record<string, unknown>;
}

interface PanelTarget {
  readonly expr: string;
  readonly legendFormat?: string;
}

function dashboards(): DashboardSpec[] {
  return [
    dashboard("k2-scrape-targets", "Applications", "K2 / Scrape Targets", [
      stat(1, "Scrape targets up", "sum(up)", 0, 0, "short"),
      stat(2, "Scrape targets down", "sum(up == 0)", 6, 0, "short"),
      stat(3, "Scraped samples / sec", "sum(rate(scrape_samples_scraped[$__rate_interval]))", 12, 0, "ops"),
      stat(4, "Avg scrape duration", "avg(scrape_duration_seconds)", 18, 0, "s"),
      timeSeries(
        5,
        "Target health by job",
        [{ expr: "sum by (namespace, job) (up)", legendFormat: "{{namespace}} / {{job}}" }],
        0,
        4,
      ),
      timeSeries(
        6,
        "Scraped samples by job",
        [
          {
            expr: "sum by (namespace, job) (rate(scrape_samples_scraped[$__rate_interval]))",
            legendFormat: "{{namespace}} / {{job}}",
          },
        ],
        0,
        12,
        "ops",
      ),
    ]),
    dashboard("k2-argocd", "Applications", "K2 / Argo CD", [
      stat(1, "Applications", "count(argocd_app_info)", 0, 0, "short"),
      stat(2, "Out of sync", 'sum(argocd_app_sync_status{sync_status!="Synced"})', 6, 0, "short"),
      stat(3, "Unhealthy", 'sum(argocd_app_health_status{health_status!="Healthy"})', 12, 0, "short"),
      stat(4, "Reconciles / sec", "sum(rate(argocd_app_reconcile_count[$__rate_interval]))", 18, 0, "ops"),
      timeSeries(
        5,
        "Reconcile rate",
        [
          {
            expr: "sum by (namespace, name) (rate(argocd_app_reconcile_count[$__rate_interval]))",
            legendFormat: "{{namespace}} / {{name}}",
          },
        ],
        0,
        4,
        "ops",
      ),
      timeSeries(
        6,
        "Sync operations",
        [{ expr: "sum by (phase) (rate(argocd_app_sync_total[$__rate_interval]))", legendFormat: "{{phase}}" }],
        0,
        12,
        "ops",
      ),
    ]),
    kuraSuiteDashboard(),
    storageApplianceDashboard(),
    fleetDashboard(),
    ...hardwareHosts.map(hardwareDashboard),
    dashboard("k2-dns", "Networking", "K2 / DNS", [
      stat(1, "DNS queries / sec", "sum(rate(blocky_query_total[$__rate_interval]))", 0, 0, "ops"),
      stat(2, "DNS errors / sec", "sum(rate(blocky_error_total[$__rate_interval]))", 6, 0, "ops"),
      stat(
        3,
        "Cache hit ratio",
        "sum(rate(blocky_cache_hits_total[$__rate_interval])) / clamp_min(sum(rate(blocky_cache_hits_total[$__rate_interval])) + sum(rate(blocky_cache_misses_total[$__rate_interval])), 1)",
        12,
        0,
        "percentunit",
      ),
      stat(
        4,
        "Blocked responses / sec",
        'sum(rate(blocky_response_total{response_type="BLOCKED"}[$__rate_interval]))',
        18,
        0,
        "ops",
      ),
      timeSeries(
        5,
        "DNS query volume",
        [{ expr: "sum by (type) (rate(blocky_query_total[$__rate_interval]))", legendFormat: "{{type}}" }],
        0,
        4,
        "ops",
      ),
      timeSeries(
        6,
        "DNS response volume",
        [
          {
            expr: "sum by (response_type) (rate(blocky_response_total[$__rate_interval]))",
            legendFormat: "{{response_type}}",
          },
        ],
        0,
        12,
        "ops",
      ),
    ]),
    dashboard("k2-security-controllers", "Security", "K2 / Certificates and Secrets", [
      stat(1, "Ready certificates", 'sum(certmanager_certificate_ready_status{condition="True"})', 0, 0, "short"),
      stat(
        2,
        "Certificate sync errors / sec",
        "sum(rate(certmanager_controller_sync_error_count[$__rate_interval]))",
        6,
        0,
        "ops",
      ),
      stat(
        3,
        "ExternalSecret syncs / sec",
        "sum(rate(externalsecret_sync_calls_total[$__rate_interval]))",
        12,
        0,
        "ops",
      ),
      stat(
        4,
        "ExternalSecret errors / sec",
        "sum(rate(externalsecret_sync_calls_error[$__rate_interval]))",
        18,
        0,
        "ops",
      ),
      timeSeries(
        5,
        "Certificate expiration",
        [
          {
            expr: "(certmanager_certificate_expiration_timestamp_seconds - time()) / 86400",
            legendFormat: "{{namespace}} / {{name}}",
          },
        ],
        0,
        4,
        "d",
      ),
      timeSeries(
        6,
        "ExternalSecret status",
        [
          {
            expr: "sum by (namespace, name, condition, status) (externalsecret_status_condition)",
            legendFormat: "{{namespace}} / {{name}} {{condition}}={{status}}",
          },
        ],
        0,
        12,
      ),
    ]),
    dashboard("k2-networking", "Networking", "K2 / Cilium and Pomerium", [
      stat(
        1,
        "Cilium operator warnings / sec",
        "sum(rate(cilium_operator_errors_warnings_total[$__rate_interval]))",
        0,
        0,
        "ops",
      ),
      stat(2, "LB IPs used", "sum(cilium_operator_lbipam_ips_used)", 6, 0, "short"),
      stat(3, "LB IPs available", "sum(cilium_operator_lbipam_ips_available)", 12, 0, "short"),
      stat(
        4,
        "Pomerium upstream req / sec",
        "sum(rate(envoy_cluster_upstream_rq_total[$__rate_interval]))",
        18,
        0,
        "ops",
      ),
      timeSeries(
        5,
        "Cilium workqueue depth",
        [{ expr: "sum by (name) (cilium_k8s_workqueue_depth)", legendFormat: "{{name}}" }],
        0,
        4,
      ),
      timeSeries(
        6,
        "Pomerium upstream responses",
        [
          {
            expr: "sum by (envoy_response_code_class) (rate(envoy_cluster_upstream_rq_xx[$__rate_interval]))",
            legendFormat: "{{envoy_response_code_class}}",
          },
        ],
        0,
        12,
        "ops",
      ),
    ]),
    // Longhorn panels removed with the driver; appliance storage has its own
    // dashboard, and panels querying longhorn_* would never return data again.
    dashboard("k2-storage-databases", "Storage", "K2 / Databases", [
      stat(3, "Postgres collectors up", "sum(cnpg_collector_up)", 0, 0, "short"),
      stat(4, "Postgres DB size", "sum(cnpg_pg_database_size_bytes)", 6, 0, "bytes"),
      timeSeries(
        6,
        "Postgres transactions",
        [
          {
            expr: "sum by (datname) (rate(cnpg_pg_stat_database_xact_commit[$__rate_interval]))",
            legendFormat: "{{datname}} commits",
          },
          {
            expr: "sum by (datname) (rate(cnpg_pg_stat_database_xact_rollback[$__rate_interval]))",
            legendFormat: "{{datname}} rollbacks",
          },
        ],
        0,
        4,
        "ops",
      ),
    ]),
  ];
}

function kuraSuiteDashboard(): DashboardSpec {
  return {
    uid: "kura-suite-overview",
    folder: "Applications",
    definition: JSON.parse(readFileSync(new URL("./kura-suite-overview.json", import.meta.url), "utf8")) as Record<
      string,
      unknown
    >,
  };
}

// Node build and image-check state covers control planes, workers, and the
// appliance alike, so it does not belong under Storage — it lived there only
// because the appliance was the first node to report those metrics.
function fleetDashboard(): DashboardSpec {
  return {
    uid: "k2-fleet",
    folder: "Infrastructure",
    definition: JSON.parse(readFileSync(new URL("./fleet.json", import.meta.url), "utf8")) as Record<string, unknown>,
  };
}

function hardwareDashboard(host: HardwareHost): DashboardSpec {
  const target = `job="host-hardware",instance="${host.name}"`;
  const nic = `${target},device="${host.uplink}"`;
  const up = `up{${target}}`;
  const online = ` and on(instance) (${up} == 1)`;
  const bad = `k2_hardware_bad_dllp_total{${target},bdf="${host.uplinkPcie.bdf}"}`;
  const age = `time() - k2_hardware_last_success_seconds{${target},source=~"ipmi|aer"}`;
  const fresh = (source: string) =>
    ` and on(instance) (time() - k2_hardware_last_success_seconds{${target},source="${source}"} < 180)`;
  const ipmi = fresh("ipmi");
  const aer = fresh("aer");
  const board = dashboard(`k2-hardware-${host.name}`, "Infrastructure", `K2 / Hardware / ${host.name}`, [
    currentStat(1, "Exporter up", up, 0),
    currentStat(2, "Oldest collection", `max((${age})${ipmi}${aer}${online})`, 6, "s"),
    currentStat(3, `${host.uplink} link up`, `node_network_up{${nic}}${online}`, 12),
    currentStat(
      4,
      `BadDLLP · uplink ${host.uplinkPcie.label} · 24h`,
      `increase(${bad}[24h]) and ${bad}${aer}${online}`,
      18,
    ),
    timeSeries(
      5,
      "BMC temperatures",
      [{ expr: `k2_hardware_temperature_celsius{${target}}${ipmi}`, legendFormat: "{{sensor}}" }],
      0,
      4,
      "celsius",
    ),
    timeSeries(
      6,
      "Fans",
      [{ expr: `k2_hardware_fan_rpm{${target}}${ipmi}`, legendFormat: "{{sensor}}" }],
      0,
      12,
      "rpm",
    ),
    timeSeries(
      7,
      "Hardware sensors",
      [{ expr: `node_hwmon_temp_celsius{${target}}`, legendFormat: "{{chip}} · {{sensor}}" }],
      0,
      20,
      "celsius",
    ),
    timeSeries(
      8,
      "PCIe errors · 5 min increase",
      [
        {
          expr: `sum by (instance, error_class) (increase(k2_hardware_aer_errors_total{${target}}[5m]))${aer}`,
          legendFormat: "{{error_class}}",
        },
        {
          expr: `increase(${bad}[5m])${aer}`,
          legendFormat: "BadDLLP · {{bdf}}",
        },
      ],
      0,
      28,
    ),
    timeSeries(
      9,
      `${host.uplink} traffic`,
      [
        { expr: `rate(node_network_receive_bytes_total{${nic}}[$__rate_interval]) * 8`, legendFormat: "RX" },
        { expr: `rate(node_network_transmit_bytes_total{${nic}}[$__rate_interval]) * 8`, legendFormat: "TX" },
      ],
      0,
      36,
      "bps",
    ),
    timeSeries(
      10,
      "CPU busy",
      [
        {
          expr: `100 * (1 - avg(rate(${hardwareCpuMetric}{${target},mode="idle"}[$__rate_interval])))`,
          legendFormat: "CPU",
        },
      ],
      0,
      44,
      "percent",
    ),
    timeSeries(
      11,
      `${host.uplink} receive drops and errors · 5 min increase`,
      [
        { expr: `increase(node_network_receive_drop_total{${nic}}[5m])`, legendFormat: "Dropped" },
        { expr: `increase(node_network_receive_errs_total{${nic}}[5m])`, legendFormat: "Errors" },
      ],
      0,
      52,
    ),
  ]);
  board.definition.time = { from: "now-24h", to: "now" };
  board.definition.graphTooltip = 1;
  return board;
}

// A range query would keep displaying the last reading after a sensor disappears.
function currentStat(id: number, title: string, expr: string, x: number, unit = "short") {
  const base = stat(id, title, expr, x, 0, unit);
  return {
    ...base,
    fieldConfig: { defaults: { unit, noValue: "Unknown" }, overrides: [] },
    options: {
      ...base.options,
      graphMode: "none",
      reduceOptions: { calcs: ["last"], fields: "", values: false },
    },
    targets: base.targets.map(target => ({ ...target, instant: true, range: false })),
  };
}

function storageApplianceDashboard(): DashboardSpec {
  return {
    uid: "k2-storage-appliance",
    folder: "Storage",
    definition: JSON.parse(readFileSync(new URL("./storage-appliance.json", import.meta.url), "utf8")) as Record<
      string,
      unknown
    >,
  };
}

function storageZvolPvcRecordingRules(): PrometheusRuleProps {
  return {
    metadata: { name: "storage-zvol-pvc" },
    spec: { groups: [storageZvolPvcRecordingGroup()] },
  };
}

function storageZvolPvcRecordingGroup() {
  return {
    name: "k2.storage.zvol-pvc",
    rules: [
      storageIscsiPvcUsedRecordingRule(),
      storageIscsiPvcAllocationRecordingRule(),
      storageIscsiPvcUsedRatioRecordingRule(),
      storageZvolPvcRecordingRule("k2_zfs_volume_size_bytes", "k2_zfs_volume_pvc_size_bytes"),
      storageZvolPvcRecordingRule("k2_zfs_volume_used_bytes", "k2_zfs_volume_pvc_total_used_bytes"),
      storageZvolPvcRecordingRule("k2_zfs_volume_dataset_used_bytes", "k2_zfs_volume_pvc_dataset_used_bytes"),
      storageZvolPvcRecordingRule("k2_zfs_volume_snapshot_used_bytes", "k2_zfs_volume_pvc_snapshot_used_bytes"),
    ],
  };
}

function storageIscsiPvcUsedRecordingRule() {
  return {
    record: "k2_iscsi_pvc_used_bytes",
    expr: RuleExpr.fromString(
      `max by (namespace, persistentvolumeclaim, volumename) (kubelet_volume_stats_used_bytes * on (namespace, persistentvolumeclaim) group_left(volumename) max by (namespace, persistentvolumeclaim, volumename) (kube_persistentvolumeclaim_info{storageclass="k2-iscsi",volumename!=""}))`,
    ),
  };
}

function storageIscsiPvcAllocationRecordingRule() {
  return {
    record: "k2_iscsi_pvc_allocation_bytes",
    expr: RuleExpr.fromString(
      `max by (namespace, persistentvolumeclaim, volumename) (label_replace(kube_persistentvolume_capacity_bytes, "volumename", "$1", "persistentvolume", "(.*)") * on (volumename) group_left(namespace, persistentvolumeclaim) max by (namespace, persistentvolumeclaim, volumename) (kube_persistentvolumeclaim_info{storageclass="k2-iscsi",volumename!=""}))`,
    ),
  };
}

function storageIscsiPvcUsedRatioRecordingRule() {
  return {
    record: "k2_iscsi_pvc_used_ratio",
    expr: RuleExpr.fromString("k2_iscsi_pvc_used_bytes / k2_iscsi_pvc_allocation_bytes"),
  };
}

function storageZvolPvcRecordingRule(source: string, record: string) {
  return {
    record,
    expr: RuleExpr.fromString(
      `label_replace(${source}{job="storage-appliance"}, "volumename", "$1", "volume", ".*/(pvc-[^/]+)$") * on (volumename) group_left(namespace, persistentvolumeclaim) max by (volumename, namespace, persistentvolumeclaim) (kube_persistentvolumeclaim_info{volumename!=""})`,
    ),
  };
}

function dashboard(uid: string, folder: string, title: string, panels: Record<string, unknown>[]): DashboardSpec {
  return {
    uid,
    folder,
    definition: {
      editable: true,
      refresh: "30s",
      schemaVersion: 39,
      tags: ["k2"],
      time: { from: "now-6h", to: "now" },
      timezone: "browser",
      title,
      uid,
      panels,
    },
  };
}

function stat(id: number, title: string, expr: string, x: number, y: number, unit = "short") {
  return panel(id, title, "stat", x, y, 6, 4, [{ expr }], unit, {
    colorMode: "value",
    graphMode: "area",
    justifyMode: "auto",
    reduceOptions: { calcs: ["lastNotNull"], fields: "", values: false },
  });
}

function timeSeries(id: number, title: string, targets: PanelTarget[], x: number, y: number, unit = "short") {
  return panel(id, title, "timeseries", x, y, 24, 8, targets, unit, {
    legend: { calcs: ["lastNotNull"], displayMode: "table", placement: "right", showLegend: true },
    tooltip: { mode: "single" },
  });
}

function panel(
  id: number,
  title: string,
  type: string,
  x: number,
  y: number,
  w: number,
  h: number,
  targets: PanelTarget[],
  unit: string,
  options: Record<string, unknown>,
) {
  return {
    datasource: DATASOURCE,
    fieldConfig: { defaults: { unit }, overrides: [] },
    gridPos: { h, w, x, y },
    id,
    options,
    targets: targets.map((target, index) => ({
      datasource: DATASOURCE,
      expr: target.expr,
      legendFormat: target.legendFormat,
      refId: String.fromCharCode(65 + index),
    })),
    title,
    type,
  };
}
