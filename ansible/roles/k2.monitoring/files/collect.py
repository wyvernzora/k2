#!/usr/bin/python3
import csv
from pathlib import Path
import subprocess
import sys

from prometheus_client import CollectorRegistry, Counter, Gauge, disable_created_metrics, write_to_textfile


def sensors(registry, lines):
    temperature = Gauge("k2_hardware_temperature_celsius", "BMC temperature", ["sensor"], registry=registry)
    limit = Gauge("k2_hardware_temperature_limit_celsius", "First upper BMC threshold", ["sensor"], registry=registry)
    fan = Gauge("k2_hardware_fan_rpm", "Fan speed", ["sensor"], registry=registry)
    found = False
    for row in csv.reader(lines):
        if not row or row[1] == "na":
            continue
        name, value, unit = row[:3]
        if unit == "degrees C":
            temperature.labels(name).set(float(value))
            found = True
            # ipmitool sensor lists upper non-critical, critical, non-recoverable.
            for threshold in row[7:10]:
                if threshold != "na":
                    limit.labels(name).set(float(threshold))
                    break
        elif unit == "RPM":
            fan.labels(name).set(float(value))
    if not found:
        raise ValueError("no IPMI temperature readings")


def aer(registry, devices):
    errors = Counter("k2_hardware_aer_errors", "PCIe device errors", ["bdf", "error_class"], registry=registry)
    bad = Counter("k2_hardware_bad_dllp", "Bad data link layer packets", ["bdf"], registry=registry)
    ports = list(devices.glob("*/aer_dev_correctable"))
    if not ports:
        raise ValueError("no PCIe AER counters")
    # Firmware-first reporting can leave the root port aggregate at zero.
    totals = {"correctable": "TOTAL_ERR_COR", "nonfatal": "TOTAL_ERR_NONFATAL", "fatal": "TOTAL_ERR_FATAL"}
    for port in ports:
        device = port.parent
        for severity, key in totals.items():
            values = dict(line.split() for line in (device / f"aer_dev_{severity}").read_text().splitlines())
            errors.labels(device.name, severity).inc(int(values[key]))
            if severity == "correctable":
                bad.labels(device.name).inc(int(values["BadDLLP"]))


def publish(source, directory):
    registry = CollectorRegistry()
    if source == "ipmi":
        output = subprocess.check_output(["/usr/bin/ipmitool", "-c", "sensor", "list"], text=True, timeout=35)
        sensors(registry, output.splitlines())
    elif source == "aer":
        aer(registry, Path("/sys/bus/pci/devices"))
    else:
        raise ValueError(source)
    success = Gauge("k2_hardware_last_success_seconds", "Last successful collection time", ["source"], registry=registry)
    success.labels(source).set_to_current_time()
    write_to_textfile(str(directory / f"{source}.prom"), registry)


if __name__ == "__main__":
    disable_created_metrics()
    publish(sys.argv[1], Path(sys.argv[2]))
