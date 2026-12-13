import json
import math
import os
import re
import sys
from pathlib import Path
import jiwer

ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen",
]
TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
SCALES = [
    (1_000_000_000_000, "trillion"),
    (1_000_000_000, "billion"),
    (1_000_000, "million"),
    (1_000, "thousand"),
]

ORDINALS = {
    "1st": "first", "2nd": "second", "3rd": "third", "4th": "fourth", "5th": "fifth",
    "6th": "sixth", "7th": "seventh", "8th": "eighth", "9th": "ninth", "10th": "tenth",
    "11th": "eleventh", "12th": "twelfth", "13th": "thirteenth",
}

MONTHS = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
]

ORDINAL_WORDS = {
    1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth",
    6: "sixth", 7: "seventh", 8: "eighth", 9: "ninth", 10: "tenth",
    11: "eleventh", 12: "twelfth", 13: "thirteenth", 14: "fourteenth", 15: "fifteenth",
    16: "sixteenth", 17: "seventeenth", 18: "eighteenth", 19: "nineteenth", 20: "twentieth",
    21: "twenty first", 22: "twenty second", 23: "twenty third", 24: "twenty fourth",
    25: "twenty fifth", 26: "twenty sixth", 27: "twenty seventh", 28: "twenty eighth",
    29: "twenty ninth", 30: "thirtieth", 31: "thirty first",
}


def _below_thousand(n: int) -> str:
    parts = []
    if n >= 100:
        parts.append(f"{ONES[n // 100]} hundred")
        n %= 100
    if n >= 20:
        ten = TENS[n // 10]
        rem = n % 10
        parts.append(f"{ten} {ONES[rem]}" if rem > 0 else ten)
    elif n > 0 or not parts:
        parts.append(ONES[n])
    return " ".join(parts)


def int_to_words(n: int) -> str:
    if n < 0:
        return f"minus {int_to_words(-n)}"
    if n == 0:
        return "zero"
    rem = n
    parts = []
    for scale_val, scale_name in SCALES:
        if rem >= scale_val:
            parts.append(f"{_below_thousand(rem // scale_val)} {scale_name}")
            rem %= scale_val
    if rem > 0:
        parts.append(_below_thousand(rem))
    return " ".join(parts)


def digits_to_words(digits: str) -> str:
    return " ".join(ONES[int(ch)] for ch in digits if ch.isdigit())


def num_str_to_words(raw: str) -> str:
    cleaned = raw.replace(",", "").strip()
    if not cleaned:
        return raw
    neg = cleaned.startswith("-")
    unsigned = cleaned[1:] if neg else cleaned
    if "." in unsigned:
        int_s, frac_s = unsigned.split(".", 1)
        int_val = int(int_s or "0")
        spoken = f"{int_to_words(int_val)} point {digits_to_words(frac_s)}" if frac_s else int_to_words(int_val)
    else:
        spoken = int_to_words(int(unsigned))
    return f"minus {spoken}" if neg else spoken


def normalize_for_wer(text: str) -> str:
    s = text.lower().strip()
    if not s:
        return ""

    # Equipment IDs like pv-1024, pv 1024, bess-07, sy-006
    def _id_repl(m: re.Match) -> str:
        letters = " ".join(m.group(1))
        digits = digits_to_words(m.group(2))
        suffix = f" {' '.join(m.group(3))}" if m.group(3) else ""
        return f"{letters} {digits}{suffix}"

    s = re.sub(r"\b(pv|bess|sy|inv|sg)[-\s]+(\d+)([a-z]*)\b", _id_repl, s)
    s = re.sub(r"\bsg(\d+)([a-z]+)\b", lambda m: f"s g {digits_to_words(m.group(1))} {' '.join(m.group(2))}", s)

    # ISO dates YYYY-MM-DD -> "<ordinal> of <month> <year>"
    def _iso_date_repl(m: re.Match) -> str:
        yy = int(m.group(1))
        mm = int(m.group(2))
        dd = int(m.group(3))
        if not (1 <= mm <= 12 and 1 <= dd <= 31):
            return m.group(0)
        day_word = ORDINAL_WORDS.get(dd, int_to_words(dd))
        month_word = MONTHS[mm - 1]
        if 2010 <= yy <= 2099:
            year_word = f"{int_to_words(yy // 100)} {int_to_words(yy % 100)}"
        else:
            year_word = int_to_words(yy)
        return f"{day_word} of {month_word} {year_word}"

    s = re.sub(r"\b(\d{4})-(\d{2})-(\d{2})\b", _iso_date_repl, s)

    # Code context digits preserving leading zeros
    s = re.sub(
        r"\b(alarm|code|error|fault|ticket)\s+(?:number\s+|no\.?\s+|id\s+|#\s*)?(\d+)\b",
        lambda m: f"{m.group(1)} {digits_to_words(m.group(2))}",
        s,
    )

    # Clock times like 10:30, 9:15 am
    def _time_repl(m: re.Match) -> str:
        hh = int(m.group(1))
        mm = int(m.group(2))
        mer = f" {' '.join(m.group(3))}" if m.group(3) else ""
        if mm == 0:
            return f"{int_to_words(hh)} o clock{mer}"
        if mm < 10:
            return f"{int_to_words(hh)} oh {int_to_words(mm)}{mer}"
        return f"{int_to_words(hh)} {int_to_words(mm)}{mer}"

    s = re.sub(r"\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b", _time_repl, s)

    # Units and abbreviations
    unit_replacements = [
        (r"\bmwp\b", "megawatts peak"),
        (r"\bkwp\b", "kilowatts peak"),
        (r"\bmwh\b", "megawatt hours"),
        (r"\bkwh\b", "kilowatt hours"),
        (r"\bmw\b", "megawatts"),
        (r"\bkw\b", "kilowatts"),
        (r"\bv\s+dc\b", "volts d c"),
        (r"\bv\s+ac\b", "volts a c"),
        (r"\b(\d+(?:\.\d+)?)\s*v\b", r"\1 volts"),
        (r"\b(\d+(?:\.\d+)?)\s*a\b", r"\1 amperes"),
        (r"%", " percent"),
        (r"\bmppt\b", "m p p t"),
        (r"\bbess\b", "b e s s"),
        (r"\bpv\b", "p v"),
        (r"\bdc\b", "d c"),
        (r"\bac\b", "a c"),
        (r"\bsoc\b", "state of charge"),
        (r"\binr\b", "rupees"),
        (r"\baud\b", "australian dollars"),
        (r"\bist\b", "i s t"),
        (r"\bam\b", "a m"),
        (r"\bpm\b", "p m"),
    ]
    for pat, rep in unit_replacements:
        s = re.sub(pat, rep, s)

    for ord_k, ord_v in ORDINALS.items():
        s = re.sub(rf"\b{ord_k}\b", ord_v, s)

    # Convert numbers (negative, decimals, integers) using one shared function
    s = re.sub(r"(?:^|(?<=[\s=]))(-\d[\d,]*(?:\.\d+)?)\b", lambda m: num_str_to_words(m.group(1)), s)
    s = re.sub(r"\b(\d[\d,]*(?:\.\d+)?)\b", lambda m: num_str_to_words(m.group(1)), s)

    # Strip punctuation, normalize hyphenated words & optional 'and' inside numbers
    s = s.replace("-", " ")
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\bhundred and\b", "hundred", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def canonical_critical(text: str) -> str:
    s = text.lower().strip()
    s = re.sub(r"\bsoc\b", "state of charge", s)
    s = re.sub(r"\bstate of charge\s+is\s+", "state of charge ", s)
    s = re.sub(r"\binr\s+(\d[\d,]*)", lambda m: f"{m.group(1).replace(',', '')} rupees", s)
    s = re.sub(r"\b(\d[\d,]*)\s+rupees\b", lambda m: f"{m.group(1).replace(',', '')} rupees", s)
    s = re.sub(r"\b(\d[\d,]*)\s+inr\b", lambda m: f"{m.group(1).replace(',', '')} rupees", s)
    s = s.replace(",", "")
    s = re.sub(r"\b(\d{1,2}:\d{2})\s*(am|pm)\b", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def critical_match(item: str, hypothesis: str) -> bool:
    item_c = canonical_critical(item)
    hyp_c = canonical_critical(hypothesis)
    if item_c in hyp_c:
        return True
    hyp_norm = normalize_for_wer(hypothesis)
    if normalize_for_wer(item) in hyp_norm:
        return True
    stripped = item.strip()
    if re.fullmatch(r"0\d+", stripped):
        return digits_to_words(stripped) in hyp_norm
    return False


def percentile(values: list[float], p: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(float(ordered[0]), 2)
    idx = (p / 100.0) * (len(ordered) - 1)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return round(float(ordered[lo]), 2)
    frac = idx - lo
    return round(float(ordered[lo] * (1 - frac) + ordered[hi] * frac), 2)


def dir_size_bytes(path: Path) -> int | None:
    if not path.exists():
        return None
    total = 0
    for root, _, files in os.walk(path):
        for fname in files:
            total += (Path(root) / fname).stat().st_size
    return total


def score_results(
    results: dict,
    scripts_by_id: dict[str, dict],
    template: dict,
    dist_dir: Path | None = None,
) -> dict:
    report = json.loads(json.dumps(template))

    if isinstance(results.get("hardware"), dict):
        for k in report["hardware"]:
            if k in results["hardware"]:
                report["hardware"][k] = results["hardware"][k]

    if isinstance(results.get("conditions"), dict):
        for k in report["conditions"]:
            if k in results["conditions"]:
                report["conditions"][k] = results["conditions"][k]

    asr_runs = results.get("asr_runs") or []
    tts_runs = results.get("tts_runs") or []

    if asr_runs:
        refs = [normalize_for_wer(r.get("reference_transcript", "")) for r in asr_runs]
        base_hyps = [normalize_for_wer(r.get("baseline", {}).get("text", "")) for r in asr_runs]
        cust_hyps = [normalize_for_wer(r.get("custom", {}).get("text", "")) for r in asr_runs]

        valid_pairs = [(r, b, c) for r, b, c in zip(refs, base_hyps, cust_hyps) if r]
        if valid_pairs:
            v_refs, v_base, v_cust = zip(*valid_pairs)
            report["asr"]["baseline_wer_percent"] = round(jiwer.wer(list(v_refs), list(v_base)) * 100, 2)
            report["asr"]["custom_wer_percent"] = round(jiwer.wer(list(v_refs), list(v_cust)) * 100, 2)

        by_accent: dict[str, list[tuple[str, str, str]]] = {}
        for r in asr_runs:
            ref = normalize_for_wer(r.get("reference_transcript", ""))
            if not ref:
                continue
            acc = r.get("accent_group") or "unspecified"
            b = normalize_for_wer(r.get("baseline", {}).get("text", ""))
            c = normalize_for_wer(r.get("custom", {}).get("text", ""))
            by_accent.setdefault(acc, []).append((ref, b, c))

        per_accent = {}
        for acc, group_items in by_accent.items():
            g_refs, g_base, g_cust = zip(*group_items)
            per_accent[acc] = {
                "baseline_wer_percent": round(jiwer.wer(list(g_refs), list(g_base)) * 100, 2),
                "custom_wer_percent": round(jiwer.wer(list(g_refs), list(g_cust)) * 100, 2),
                "clips": len(group_items),
            }
        report["asr"]["per_accent_wer_percent"] = per_accent

        scripts_scored = 0
        scripts_passed = 0
        items_total = 0
        items_matched = 0

        for r in asr_runs:
            script = scripts_by_id.get(r.get("script_id", ""))
            if not script:
                continue
            crit = script.get("critical_information") or []
            if not crit:
                continue
            hyp = r.get("custom", {}).get("text", "")
            scripts_scored += 1
            all_ok = True
            for item in crit:
                items_total += 1
                if critical_match(item, hyp):
                    items_matched += 1
                else:
                    all_ok = False
            if all_ok:
                scripts_passed += 1

        if scripts_scored > 0:
            report["asr"]["technical_accuracy_percent"] = round((scripts_passed / scripts_scored) * 100, 2)
        if items_total > 0:
            report["asr"]["numeric_id_unit_accuracy_percent"] = round((items_matched / items_total) * 100, 2)

        latencies = [float(r["custom"]["latencyMs"]) for r in asr_runs if r.get("custom", {}).get("latencyMs") is not None]
        durations = [float(r["audioDurationMs"]) for r in asr_runs if r.get("audioDurationMs") is not None]

        report["asr"]["cold_start_ms"] = results.get("asr_cold_start_ms")
        report["asr"]["median_latency_ms"] = percentile(latencies, 50)
        report["asr"]["p95_latency_ms"] = percentile(latencies, 95)
        report["asr"]["audio_duration_ms"] = percentile(durations, 50)
        if latencies and durations and sum(durations) > 0:
            report["asr"]["real_time_factor"] = round(sum(latencies) / sum(durations), 3)

    if tts_runs:
        first_ms = [float(t["firstAudioMs"]) for t in tts_runs if t.get("firstAudioMs") is not None]
        total_ms = [float(t["totalMs"]) for t in tts_runs if t.get("totalMs") is not None]
        report["tts"]["cold_start_ms"] = results.get("tts_cold_start_ms")
        report["tts"]["median_first_audio_ms"] = percentile(first_ms, 50)
        report["tts"]["p95_first_audio_ms"] = percentile(first_ms, 95)
        report["tts"]["median_total_synthesis_ms"] = percentile(total_ms, 50)
        report["tts"]["p95_total_synthesis_ms"] = percentile(total_ms, 95)

        checks_total = 0
        checks_passed = 0
        for t in tts_runs:
            crit = t.get("critical_information") or []
            spoken = t.get("spokenText", "")
            for item in crit:
                checks_total += 1
                if critical_match(item, spoken):
                    checks_passed += 1
        if checks_total > 0:
            report["tts"]["technical_checks_passed"] = checks_passed
            report["tts"]["technical_checks_total"] = checks_total

    if results.get("peak_incremental_memory_mb") is not None:
        report["resources"]["peak_incremental_memory_mb"] = results["peak_incremental_memory_mb"]
    if dist_dir is not None:
        report["resources"]["total_installed_asset_bytes"] = dir_size_bytes(dist_dir)

    report["notes"] = [
        "WER computed with jiwer using one shared normalizer (lowercase, strip punctuation, digits/IDs/units to words) applied identically to reference and hypothesis.",
        "Unmeasured model download bytes and external fields remain null.",
    ]

    return report


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    results_path = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "bench" / "results.json"
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "bench" / "report.json"

    if not results_path.exists():
        print(f"Results file not found: {results_path}", file=sys.stderr)
        return 1

    results = json.loads(results_path.read_text(encoding="utf-8"))
    scripts = json.loads((root / "data" / "asr" / "practice_scripts.json").read_text(encoding="utf-8"))
    template = json.loads((root / "data" / "evaluation" / "benchmark_template.json").read_text(encoding="utf-8"))

    scripts_by_id = {s["id"]: s for s in scripts}
    dist_dir = root / "dist"
    report = score_results(results, scripts_by_id, template, dist_dir if dist_dir.exists() else None)

    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
