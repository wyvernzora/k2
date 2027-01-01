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
   separately from host bootstrap. The final task checks the local endpoint.
2. Enroll each host in `apps/prometheus/components/prometheus/hardware.ts`.
   Its name must have a static DNS record in the cluster config. Check the
   active interface, upstream PCI address and populated sensors on that host.
   Select temperature sensors that report an upper threshold. Enrollment
   creates a scrape target, narrow egress rule, Infrastructure dashboard and
   alert group. Install the exporter before deploying the scrape target.
3. Verify `up{job="host-hardware"}`, both sources of
   `k2_hardware_last_success_seconds`, the monitored PCI port, temperatures
   and fans in Prometheus. Compare current values with the host. The
   dashboard uses a 24-hour window. Existing Alertmanager routing applies.

The exporter runs as the package user. Independent one-minute systemd timers
read IPMI locally and export Linux per-device AER counters. A failed run
leaves the last complete file in place. Check the journal for
`k2-hardware-metrics@ipmi` and `k2-hardware-metrics@aer`. Metrics older
than three minutes trigger a warning after another two minutes. Temperature
alerts use the first available upper BMC threshold. Corrected errors warn
at an estimated ten per device per hour. Any observed fatal or nonfatal
counter increase in ten minutes is critical. AER counters reset on reboot.

For appliance OSes such as TrueNAS, do not apply the package role. An
appliance-managed integration can run `collect.py ipmi <textfile-directory>`
and `collect.py aer <textfile-directory>` separately with Python 3,
prometheus-client and access to the respective local interfaces. Run
node exporter with hwmon, CPU, netdev, netclass and the textfile directory.
The collector needs no Proxmox API, BMC network credentials or fan controls.
A missing or inaccessible adapter cannot supply a direct temperature.

Run `earthly ./ansible+syntax-check` and `earthly ./ansible+monitoring-test`
from the repository root to check the playbook and collector.
