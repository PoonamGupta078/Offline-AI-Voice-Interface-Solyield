import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import score  # noqa: E402


class ScoreTests(unittest.TestCase):
    def test_shared_wer_normalizer_avoids_format_mismatches(self):
        ref = "I am at site P V one zero two four. Inverter three stopped at ten thirty this morning. The display shows alarm zero three nine."
        hyp = "I am at site PV-1024. Inverter 3 stopped at 10:30 this morning. The display shows alarm 039."
        self.assertEqual(score.normalize_for_wer(ref), score.normalize_for_wer(hyp))

    def test_shared_normalizer_handles_units_negatives_and_decimals(self):
        ref = "The grid meter reads minus two point five kilowatts."
        hyp = "The grid meter reads -2.5 kW."
        self.assertEqual(score.normalize_for_wer(ref), score.normalize_for_wer(hyp))

    def test_score_results_computes_metrics_and_keeps_unmeasured_null(self):
        root = Path(__file__).resolve().parent.parent
        scripts = json.loads((root / "data" / "asr" / "practice_scripts.json").read_text(encoding="utf-8"))
        template = json.loads((root / "data" / "evaluation" / "benchmark_template.json").read_text(encoding="utf-8"))
        scripts_by_id = {s["id"]: s for s in scripts}

        sample_results = {
            "hardware": {
                "device": "test-pc",
                "os": "Win32",
                "browser_runtime": "Chromium",
                "cpu_gpu": "WebGPU",
                "ram_mb": 16384,
            },
            "conditions": {
                "external_network_blocked": True,
                "uncached_inputs": True,
                "warmup_runs": 0,
                "measured_runs": 2,
                "memory_measurement_method": "",
            },
            "asr_cold_start_ms": 1200,
            "tts_cold_start_ms": None,
            "peak_incremental_memory_mb": None,
            "asr_runs": [
                {
                    "clip_id": "C01",
                    "script_id": "A01",
                    "accent_group": "Malayalam-influenced",
                    "audioDurationMs": 5000,
                    "reference_transcript": scripts_by_id["A01"]["reference_transcript"],
                    "baseline": {
                        "text": "I am at site P V 10 24. Inverter 3 stopped at 10 30 this morning. The display shows alarm 39.",
                        "latencyMs": 450,
                    },
                    "custom": {
                        "text": "I am at site PV-1024. Inverter 3 stopped at 10:30 this morning. The display shows alarm 039.",
                        "latencyMs": 500,
                    },
                },
                {
                    "clip_id": "C02",
                    "script_id": "A04",
                    "accent_group": "Tamil-influenced",
                    "audioDurationMs": 4000,
                    "reference_transcript": scripts_by_id["A04"]["reference_transcript"],
                    "baseline": {
                        "text": "The battery state of charge is 85 percent. The grid meter reads -2.5 kW. I have not confirmed the meter sign convention.",
                        "latencyMs": 400,
                    },
                    "custom": {
                        "text": "The battery state of charge is 85%. The grid meter reads -2.5 kW. I have not confirmed the meter sign convention.",
                        "latencyMs": 400,
                    },
                },
            ],
            "tts_runs": [],
        }

        report = score.score_results(sample_results, scripts_by_id, template, dist_dir=None)
        self.assertEqual(report["asr"]["custom_wer_percent"], 0.0)
        self.assertGreater(report["asr"]["baseline_wer_percent"], 0.0)
        self.assertEqual(report["asr"]["technical_accuracy_percent"], 100.0)
        self.assertEqual(report["asr"]["numeric_id_unit_accuracy_percent"], 100.0)
        self.assertIn("Malayalam-influenced", report["asr"]["per_accent_wer_percent"])
        self.assertIn("Tamil-influenced", report["asr"]["per_accent_wer_percent"])
        self.assertIsNone(report["tts"]["cold_start_ms"])
        self.assertIsNone(report["resources"]["total_model_download_bytes"])
        self.assertIsNone(report["resources"]["peak_incremental_memory_mb"])


if __name__ == "__main__":
    unittest.main()
