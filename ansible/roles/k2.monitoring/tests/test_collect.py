import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from prometheus_client import CollectorRegistry

import collect


class HardwareMetrics(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.registry = CollectorRegistry()

    def test_ipmi(self):
        collect.sensors(self.registry, [
            "Card Side Temp,49.000,degrees C,ok,na,na,na,68.000,na,na",
            "FAN5,1900.000,RPM,ok,na,na,100.000,na,na,na",
            "FAN3,na,RPM,na,na,na,100.000,na,na,na",
        ])
        sample = self.registry.get_sample_value
        card = {"sensor": "Card Side Temp"}
        self.assertEqual(sample("k2_hardware_temperature_celsius", card), 49)
        self.assertEqual(sample("k2_hardware_temperature_limit_celsius", card), 68)
        self.assertEqual(sample("k2_hardware_fan_rpm", {"sensor": "FAN5"}), 1900)
        self.assertIsNone(sample("k2_hardware_fan_rpm", {"sensor": "FAN3"}))

    def test_aer(self):
        port = self.root / "0000:40:01.3"
        port.mkdir()
        (port / "aer_dev_correctable").write_text("BadDLLP 862\nRxErr 1\nTOTAL_ERR_COR 863\n")
        (port / "aer_dev_nonfatal").write_text("TOTAL_ERR_NONFATAL 2\n")
        (port / "aer_dev_fatal").write_text("TOTAL_ERR_FATAL 0\n")
        (port / "aer_rootport_total_err_cor").write_text("0\n")
        collect.aer(self.registry, self.root)
        sample = self.registry.get_sample_value
        labels = {"bdf": port.name}
        self.assertEqual(sample("k2_hardware_bad_dllp_total", labels), 862)
        for severity, count in [("correctable", 863), ("nonfatal", 2), ("fatal", 0)]:
            self.assertEqual(sample("k2_hardware_aer_errors_total", dict(labels, error_class=severity)), count)

    def test_incomplete_input(self):
        with self.assertRaises(ValueError):
            collect.sensors(self.registry, ["FAN3,na,RPM,na,na,na,100.000,na,na,na"])
        with self.assertRaises(ValueError):
            collect.aer(self.registry, self.root)

    def test_failed_ipmi_does_not_refresh_old_values(self):
        out = self.root / "ipmi.prom"
        out.write_text("old 1\n")
        with patch("collect.subprocess.check_output", return_value=""), self.assertRaises(ValueError):
            collect.publish("ipmi", self.root)
        self.assertEqual(out.read_text(), "old 1\n")
