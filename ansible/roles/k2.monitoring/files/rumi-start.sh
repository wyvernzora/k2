#!/bin/sh
# Run from TrueNAS POSTINIT. All units and metric files live only until shutdown.
set -eu
base=/mnt/data/k2-monitoring
metrics=/run/k2-monitoring
mountpoint -q /mnt/data
cd "$base"
sha256sum -c SHA256SUMS
test -f /sys/fs/cgroup/cgroup.controllers
grep -qx CONFIG_CGROUP_BPF=y "/boot/config-$(uname -r)"
install -d -o root -g root -m 0755 "$metrics"

for source in aer ipmi; do
    systemd-run --unit="k2-monitoring-$source" --on-active=1s --on-unit-active=1min \
        --timer-property=AccuracySec=2s --service-type=oneshot \
        -p TimeoutStartSec=45s -p UMask=0022 -p NoNewPrivileges=yes \
        -p PrivateTmp=yes -p ProtectHome=yes -p ProtectSystem=strict \
        -p "ReadWritePaths=$metrics" -p RestrictAddressFamilies=AF_UNIX \
        --setenv=LC_ALL=C --setenv=PROMETHEUS_DISABLE_CREATED_SERIES=true \
        --setenv="PYTHONPATH=$base/prometheus_client.whl" \
        /usr/bin/python3 -B -s "$base/collect.py" "$source" "$metrics"
done

systemd-run --unit=k2-monitoring-exporter --service-type=exec --uid=nobody --gid=nogroup \
    -p NoNewPrivileges=yes -p ProtectHome=yes -p ProtectSystem=strict -p PrivateTmp=yes \
    -p Restart=on-failure -p RestartSec=15s -p IPAccounting=yes -p IPAddressDeny=any \
    -p 'IPAddressAllow=10.10.9.14/32 10.10.9.15/32 10.10.9.16/32 10.10.9.17/32' \
    "$base/node_exporter" --web.listen-address=10.10.8.1:9100 \
    --collector.disable-defaults --collector.cpu --collector.hwmon --collector.netclass \
    --collector.netdev --collector.textfile --collector.textfile.directory="$metrics"
