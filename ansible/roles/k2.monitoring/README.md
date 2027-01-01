# k2.monitoring

Use this role on apt-managed Debian or Ubuntu hosts with systemd, in-band
IPMI, fan tachometers, Linux hwmon and PCIe AER. The role owns the Debian
node exporter ARGS setting. Check for an existing exporter before enrollment.
It binds HTTP to the management address on TCP 9100. Limit access to trusted
scrapers on the management network. The Cilium rule controls Prometheus
egress only.

1. Set `k2_monitoring_address` in inventory. The playbook also accepts the
   existing `k2_pve_management_address`. Select hosts explicitly with
   `hardware-monitoring --limit shuna` in the K2 Ansible image. Run this
   separately from host bootstrap. Each run checks the active exporter
   arguments, runs both collectors and requires new success timestamps on
   the local endpoint. The exporter retries every 15 seconds if the
   management address is unavailable during boot.
2. Enroll each host in `apps/prometheus/components/prometheus/hardware.ts`.
   Its name must have a static DNS record in the cluster config. Check the
   active interface, PCIe counter source and populated sensors on that host.
   Select temperature sensors that report an upper threshold. Enrollment
   creates a scrape target, narrow egress rule, Infrastructure dashboard and
   alert group. Install the exporter before deploying the scrape target.
3. Verify `up{job="host-hardware"}`, both sources of
   `k2_hardware_last_success_seconds`, the monitored PCI port, temperatures
   and fans in Prometheus. Compare current values with the host. The
   dashboard shows current status and 24 hours of history. Missing readings
   and incomplete collection times leave status unknown. Check both source
   timestamps before interpreting gaps. The generated Alertmanager routes
   still use the `null` receiver, which sends no notifications. Verify live
   routing separately.

The exporter runs as the package user. Independent one-minute systemd timers
read IPMI locally and export Linux per-device AER counters. A failed run
leaves the last complete file in place. Check the journal for
`k2-hardware-metrics@ipmi` and `k2-hardware-metrics@aer`. Metrics older
than three minutes trigger a warning after another two minutes. Temperature
and stopped-fan alerts require fresh IPMI readings. Temperature alerts use
the first available upper BMC threshold. A missing fan reading is unknown.
Only a measured zero RPM indicates a stop.

Corrected errors warn at an estimated ten per device per hour. A fatal or
nonfatal increase over ten minutes is critical. A separate warning tracks
each nonzero fatal or nonfatal total per device and error class, even on
the first scrape and while the critical alert fires. It persists until the
counter resets, provided the reading remains available. A reboot can erase
evidence of errors that occurred during an outage. A monitoring stack on
the failed host cannot report that host's outage independently.

For appliance OSes such as TrueNAS, do not apply the package role. An
appliance-managed integration can run `collect.py ipmi <textfile-directory>`
and `collect.py aer <textfile-directory>` separately with Python 3,
prometheus-client and access to the respective local interfaces. Run
node exporter with hwmon, CPU, netdev, netclass and the textfile directory.
The collector needs no Proxmox API, BMC network credentials or fan controls.
A missing or inaccessible adapter cannot supply a direct temperature.

### Rumi on TrueNAS

Rumi uses a separately approved TrueNAS POSTINIT command,
`/bin/sh /mnt/data/k2-monitoring/rumi-start.sh`. The Ansible playbook
does not install or invoke this script. Keep the directory owned by root
and writable only by root. Its files are:

- `files/rumi-start.sh` and `files/collect.py` from this role.
- `node_exporter` from the upstream v1.13.1 Linux amd64 archive
  (archive SHA-256 `5c00c5234f1ee45900b25539a5a0ab82146a098c15c16a4ec3bc855b597a6477`).
- The PyPI prometheus-client 0.27.0 wheel named `prometheus_client.whl`
  (SHA-256 `1698cdc725dec6256cc9e7080217907ac8dd6cc7fa580eefd11af72c9db10b78`).
- `SHA256SUMS` for those four installed files, generated before transfer.

The hook starts transient systemd timers and an unprivileged exporter.
Only K2 worker LAN addresses 10.10.9.14 through 10.10.9.17 may scrape
10.10.8.1 on TCP 9100. After TrueNAS upgrades, verify the per-service
IP filter from both a worker and an excluded source, both timestamps
under `/run/k2-monitoring`, and the hardware sensors. The E810 exposes
AER on the NIC itself. Its upstream bridge has no AER files on TrueNAS
25.10.5. Shuna uses its upstream root port.

### Validation

Run `earthly ./ansible+syntax-check` and `earthly ./ansible+monitoring-test`
from the repository root to check playbook syntax, enrollment decisions and
collectors. Run `earthly ./apps/prometheus+hardware-test` to check the
synthesized scrape configuration, dashboard and alerts.
