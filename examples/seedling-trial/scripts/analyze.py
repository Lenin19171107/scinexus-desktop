#!/usr/bin/env python3
"""Recompute the fictional seedling-trial analysis using only the standard library."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path
from statistics import fmean
from xml.sax.saxutils import escape


EXAMPLE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = EXAMPLE_ROOT / "data" / "seedling_trials.csv"
DEFAULT_OUTPUT = EXAMPLE_ROOT / "results"

COLUMNS = [
    "pot_id",
    "block",
    "treatment",
    "seeds_sown",
    "germinated_day7",
    "mean_shoot_height_mm",
    "protocol_flag",
    "notes",
]
TREATMENTS = ("control", "biostimulant")
BLOCKS = ("B1", "B2", "B3", "B4")
FLAGS = ("", "contamination")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Analyze the fictional seedling-trial CSV without modifying its input."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=DEFAULT_INPUT,
        help="input CSV (default: the bundled fictional dataset)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="directory for generated results (default: examples/seedling-trial/results)",
    )
    return parser.parse_args()


def file_digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def clean_row(raw: dict[str, str], line_number: int) -> dict[str, object]:
    if None in raw or any(value is None for value in raw.values()):
        raise ValueError(f"line {line_number}: expected exactly {len(COLUMNS)} columns")

    row: dict[str, object] = {column: raw[column].strip() for column in COLUMNS}
    pot_id = str(row["pot_id"])
    if not pot_id:
        raise ValueError(f"line {line_number}: pot_id is empty")
    if row["block"] not in BLOCKS:
        raise ValueError(f"line {line_number}: unknown block {row['block']!r}")
    if row["treatment"] not in TREATMENTS:
        raise ValueError(f"line {line_number}: unknown treatment {row['treatment']!r}")
    if row["protocol_flag"] not in FLAGS:
        raise ValueError(f"line {line_number}: unknown protocol_flag {row['protocol_flag']!r}")

    try:
        seeds_sown = int(str(row["seeds_sown"]))
        germinated = int(str(row["germinated_day7"]))
    except ValueError as error:
        raise ValueError(f"line {line_number}: counts must be integers") from error
    if seeds_sown != 10:
        raise ValueError(f"line {line_number}: this protocol expects seeds_sown = 10")
    if not 0 <= germinated <= seeds_sown:
        raise ValueError(f"line {line_number}: germinated_day7 must be between 0 and seeds_sown")

    height_text = str(row["mean_shoot_height_mm"])
    height: float | None = None
    if height_text:
        try:
            height = float(height_text)
        except ValueError as error:
            raise ValueError(f"line {line_number}: height must be numeric or empty") from error
        if height <= 0:
            raise ValueError(f"line {line_number}: height must be positive when recorded")

    row["seeds_sown"] = seeds_sown
    row["germinated_day7"] = germinated
    row["mean_shoot_height_mm"] = height
    return row


def load_rows(path: Path) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != COLUMNS:
            raise ValueError(
                "unexpected CSV header; expected: " + ", ".join(COLUMNS)
            )
        for line_number, raw in enumerate(reader, start=2):
            if not any(value and value.strip() for value in raw.values() if value is not None):
                continue
            rows.append(clean_row(raw, line_number))
    if not rows:
        raise ValueError("input CSV contains no data rows")
    return rows


def deduplicate(rows: list[dict[str, object]]) -> tuple[list[dict[str, object]], list[str], list[str]]:
    by_pot: dict[str, dict[str, object]] = {}
    duplicates: list[str] = []
    conflicts: list[str] = []
    for row in rows:
        pot_id = str(row["pot_id"])
        if pot_id not in by_pot:
            by_pot[pot_id] = row
        elif by_pot[pot_id] == row:
            duplicates.append(pot_id)
        elif pot_id not in conflicts:
            conflicts.append(pot_id)
    if conflicts:
        joined = ", ".join(sorted(conflicts))
        raise ValueError(f"conflicting rows share the same pot_id: {joined}")
    return list(by_pot.values()), duplicates, conflicts


def summarize(rows: list[dict[str, object]]) -> dict[str, dict[str, object]]:
    result: dict[str, dict[str, object]] = {}
    for treatment in TREATMENTS:
        group = [row for row in rows if row["treatment"] == treatment]
        if not group:
            raise ValueError(f"no rows found for treatment {treatment!r}")
        germinated = sum(int(row["germinated_day7"]) for row in group)
        sown = sum(int(row["seeds_sown"]) for row in group)
        heights = [
            float(row["mean_shoot_height_mm"])
            for row in group
            if row["mean_shoot_height_mm"] is not None
        ]
        result[treatment] = {
            "pots": len(group),
            "seeds_sown": sown,
            "germinated_day7": germinated,
            "germination_pct": round(100.0 * germinated / sown, 6),
            "height_n": len(heights),
            "height_missing": len(group) - len(heights),
            "mean_shoot_height_mm": round(fmean(heights), 6) if heights else None,
        }
    return result


def compare(groups: dict[str, dict[str, object]]) -> dict[str, float]:
    control = groups["control"]
    treatment = groups["biostimulant"]
    control_pct = float(control["germination_pct"])
    treatment_pct = float(treatment["germination_pct"])
    control_height = float(control["mean_shoot_height_mm"])
    treatment_height = float(treatment["mean_shoot_height_mm"])
    return {
        "germination_difference_percentage_points": round(treatment_pct - control_pct, 6),
        "germination_relative_change_pct": round(
            100.0 * (treatment_pct - control_pct) / control_pct, 6
        ),
        "germination_risk_ratio": round(treatment_pct / control_pct, 6),
        "height_difference_mm": round(treatment_height - control_height, 6),
        "height_relative_change_pct": round(
            100.0 * (treatment_height - control_height) / control_height, 6
        ),
    }


def audit_claims(
    raw_rows: int,
    duplicates: list[str],
    missing_heights: int,
    primary: dict[str, dict[str, object]],
    primary_delta: dict[str, float],
    sensitivity: dict[str, dict[str, object]],
    sensitivity_delta: dict[str, float],
) -> list[dict[str, str]]:
    control = primary["control"]
    treatment = primary["biostimulant"]
    control_height = float(control["mean_shoot_height_mm"])
    treatment_height = float(treatment["mean_shoot_height_mm"])

    c1 = (
        round(float(control["germination_pct"]), 1) == 62.5
        and round(float(treatment["germination_pct"]), 1) == 75.8
        and round(primary_delta["germination_difference_percentage_points"], 1) == 13.3
    )
    c2 = primary_delta["germination_relative_change_pct"] > 25.0
    c3 = (
        abs(treatment_height - 54.4) <= 0.05
        and abs(
            100.0 * (treatment_height - control_height) / control_height - 25.0
        )
        <= 0.5
    )
    c4 = len(duplicates) == 0 and missing_heights == 0
    c5 = (
        float(treatment["germination_pct"]) > float(control["germination_pct"])
        and treatment_height > control_height
        and sensitivity_delta["germination_difference_percentage_points"] > 0.0
        and sensitivity_delta["height_difference_mm"] > 0.0
    )

    return [
        {
            "id": "C1",
            "claim": "Germination was 62.5% in control and 75.8% in biostimulant, an absolute gain of 13.3 percentage points.",
            "claim_md": (
                "Germination was $62.5\\%$ in control and $75.8\\%$ in biostimulant, "
                "an absolute gain of $13.3$ percentage points."
            ),
            "verdict": "supported" if c1 else "contradicted",
            "basis": (
                f"Computed {float(control['germination_pct']):.3f}% and "
                f"{float(treatment['germination_pct']):.3f}%; difference "
                f"{primary_delta['germination_difference_percentage_points']:.3f} percentage points."
            ),
            "basis_md": (
                f"Computed ${float(control['germination_pct']):.3f}\\%$ and "
                f"${float(treatment['germination_pct']):.3f}\\%$; difference "
                f"${primary_delta['germination_difference_percentage_points']:.3f}$ percentage points."
            ),
        },
        {
            "id": "C2",
            "claim": "The relative germination improvement was more than 25%.",
            "claim_md": "The relative germination improvement was more than $25\\%$.",
            "verdict": "supported" if c2 else "contradicted",
            "basis": (
                f"Relative change is {primary_delta['germination_relative_change_pct']:.3f}%, "
                "which does not exceed 25%."
                if not c2
                else f"Relative change is {primary_delta['germination_relative_change_pct']:.3f}%."
            ),
            "basis_md": (
                f"Relative change is ${primary_delta['germination_relative_change_pct']:.3f}\\%$, "
                "which does not exceed $25\\%$."
                if not c2
                else f"Relative change is ${primary_delta['germination_relative_change_pct']:.3f}\\%$."
            ),
        },
        {
            "id": "C3",
            "claim": "Mean shoot height was 54.4 mm in the biostimulant group, a 25% increase from 43.5 mm.",
            "claim_md": (
                "Mean shoot height was $54.4\\ \\mathrm{mm}$ in the biostimulant group, "
                "a $25\\%$ increase from $43.5\\ \\mathrm{mm}$."
            ),
            "verdict": "supported" if c3 else "contradicted",
            "basis": (
                f"Biostimulant height is {treatment_height:.3f} mm from n={treatment['height_n']} "
                f"recorded pots (missing={treatment['height_missing']}); relative change is "
                f"{primary_delta['height_relative_change_pct']:.3f}%."
            ),
            "basis_md": (
                f"Biostimulant height is ${treatment_height:.3f}\\ \\mathrm{{mm}}$ from "
                f"$n={treatment['height_n']}$ recorded pots (missing: ${treatment['height_missing']}$); "
                f"relative change is ${primary_delta['height_relative_change_pct']:.3f}\\%$."
            ),
        },
        {
            "id": "C4",
            "claim": "The dataset had no duplicate or missing records.",
            "claim_md": "The dataset had no duplicate or missing records.",
            "verdict": "supported" if c4 else "contradicted",
            "basis": (
                f"The raw file has {raw_rows} data rows with {len(duplicates)} exact duplicate "
                f"row(s) and {missing_heights} missing height value(s)."
            ),
            "basis_md": (
                f"The raw file has ${raw_rows}$ data rows with ${len(duplicates)}$ exact duplicate "
                f"row(s) and ${missing_heights}$ missing height value(s)."
            ),
        },
        {
            "id": "C5",
            "claim": "The observed direction of both outcomes was higher in the biostimulant group in the primary analysis.",
            "claim_md": "The observed direction of both outcomes was higher in the biostimulant group in the primary analysis.",
            "verdict": "supported_descriptive_only" if c5 else "contradicted",
            "basis": (
                f"Primary differences are +{primary_delta['germination_difference_percentage_points']:.3f} "
                "percentage points for germination and "
                f"+{primary_delta['height_difference_mm']:.3f} mm for height; the sensitivity "
                "analysis keeps the same direction. This is a tiny fictional descriptive pilot, "
                "not evidence of a causal effect."
            ),
            "basis_md": (
                f"Primary differences are $+{primary_delta['germination_difference_percentage_points']:.3f}$ "
                "percentage points for germination and "
                f"$+{primary_delta['height_difference_mm']:.3f}\\ \\mathrm{{mm}}$ for height; the sensitivity "
                "analysis keeps the same direction. This is a tiny fictional descriptive pilot, "
                "not evidence of a causal effect."
            ),
        },
    ]


def format_number(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f}"


def build_markdown(report: dict[str, object]) -> str:
    checks = report["data_checks"]
    primary = report["primary"]
    delta = report["primary_differences"]
    sensitivity = report["sensitivity_excluding_flagged"]
    sensitivity_delta = report["sensitivity_differences"]
    control = primary["control"]
    treatment = primary["biostimulant"]
    flagged_control = sensitivity["control"]
    flagged_treatment = sensitivity["biostimulant"]

    lines = [
        "# Seedling trial analysis",
        "",
        "> All records are fictional tutorial material. This script is descriptive and does not estimate a causal effect.",
        "",
        "## Data checks",
        "",
        f"- Raw data rows: {checks['raw_rows']}",
        f"- Exact duplicate rows removed: {checks['exact_duplicate_rows']} ({', '.join(checks['duplicate_pot_ids'])})",
        f"- Unique pots analyzed: {checks['unique_pots']}",
        f"- Missing shoot heights among unique pots: {checks['missing_height_values']}",
        f"- Pots flagged for the sensitivity analysis: {checks['contaminated_pots']}",
        f"- Original input file changed: {'yes' if checks['input_modified'] else 'no'}",
        "",
        "## Primary analysis (all unique pots)",
        "",
        "| Outcome | Control | Biostimulant | Difference | Relative change |",
        "| --- | --- | --- | --- | --- |",
        (
            f"| Germination at day 7 | ${format_number(float(control['germination_pct']))}\\%$ "
            f"$({control['germinated_day7']}/{control['seeds_sown']})$ | "
            f"${format_number(float(treatment['germination_pct']))}\\%$ "
            f"$({treatment['germinated_day7']}/{treatment['seeds_sown']})$ | "
            f"$+{format_number(delta['germination_difference_percentage_points'])}$ percentage points | "
            f"$+{format_number(delta['germination_relative_change_pct'])}\\%$ |"
        ),
        (
            f"| Mean shoot height at day 14 | ${format_number(float(control['mean_shoot_height_mm']))}\\ \\mathrm{{mm}}$ "
            f"$(n={control['height_n']})$ | ${format_number(float(treatment['mean_shoot_height_mm']))}\\ \\mathrm{{mm}}$ "
            f"$(n={treatment['height_n']};\\ \\text{{missing}}=1)$ | "
            f"$+{format_number(delta['height_difference_mm'])}\\ \\mathrm{{mm}}$ | "
            f"$+{format_number(delta['height_relative_change_pct'])}\\%$ |"
        ),
        "",
        f"The germination risk ratio is ${format_number(delta['germination_risk_ratio'], 3)}$. "
        "The height comparison uses the 11 biostimulant pots with a recorded height; the missing value was not imputed.",
        "",
        "## Sensitivity analysis (exclude `protocol_flag = contamination`)",
        "",
        "| Outcome | Control | Biostimulant | Difference | Relative change |",
        "| --- | --- | --- | --- | --- |",
        (
            f"| Germination at day 7 | ${format_number(float(flagged_control['germination_pct']))}\\%$ "
            f"$({flagged_control['germinated_day7']}/{flagged_control['seeds_sown']})$ | "
            f"${format_number(float(flagged_treatment['germination_pct']))}\\%$ "
            f"$({flagged_treatment['germinated_day7']}/{flagged_treatment['seeds_sown']})$ | "
            f"$+{format_number(sensitivity_delta['germination_difference_percentage_points'])}$ percentage points | "
            f"$+{format_number(sensitivity_delta['germination_relative_change_pct'])}\\%$ |"
        ),
        (
            f"| Mean shoot height at day 14 | ${format_number(float(flagged_control['mean_shoot_height_mm']))}\\ \\mathrm{{mm}}$ "
            f"$(n={flagged_control['height_n']})$ | ${format_number(float(flagged_treatment['mean_shoot_height_mm']))}\\ \\mathrm{{mm}}$ "
            f"$(n={flagged_treatment['height_n']})$ | "
            f"$+{format_number(sensitivity_delta['height_difference_mm'])}\\ \\mathrm{{mm}}$ | "
            f"$+{format_number(sensitivity_delta['height_relative_change_pct'])}\\%$ |"
        ),
        "",
        "Excluding the single flagged control pot leaves the observed direction unchanged. "
        "It does not turn this fictional pilot into an inferential study.",
        "",
        "## Mock manuscript claim audit",
        "",
        "| ID | Claim | Verdict | Evidence |",
        "| --- | --- | --- | --- |",
    ]
    for item in report["claim_audit"]:
        verdict = str(item["verdict"]).replace("_", " ")
        lines.append(
            f"| {item['id']} | {item['claim_md']} | {verdict} | {item['basis_md']} |"
        )
    lines.extend(
        [
            "",
            "## Interpretation boundary",
            "",
            "The saved records show numerically higher germination and recorded height in the biostimulant pots. "
            "The mock manuscript overstates the relative germination gain, misstates the height mean and relative gain, "
            "and ignores the duplicate and missing entries. These data do not establish statistical significance, causality, "
            "or performance of a real product.",
            "",
        ]
    )
    return "\n".join(lines)


def build_svg(report: dict[str, object]) -> str:
    primary = report["primary"]
    control = float(primary["control"]["germination_pct"])
    treatment = float(primary["biostimulant"]["germination_pct"])

    width, height = 760, 460
    x0, y0, plot_w, plot_h = 92, 104, 600, 270

    def y(value: float) -> float:
        return y0 + plot_h - (value / 100.0) * plot_h

    def bar(label: str, value: float, x: float, fill: str) -> str:
        top = y(value)
        bar_h = y0 + plot_h - top
        return "\n".join(
            [
                f'  <rect x="{x:.1f}" y="{top:.1f}" width="150" height="{bar_h:.1f}" rx="8" fill="{fill}"/>',
                f'  <text x="{x + 75:.1f}" y="{top - 12:.1f}" text-anchor="middle" font-size="18" font-weight="700" fill="#17324d">{value:.1f}%</text>',
                f'  <text x="{x + 75:.1f}" y="{y0 + plot_h + 30:.1f}" text-anchor="middle" font-size="16" fill="#17324d">{escape(label)}</text>',
            ]
        )

    grid = []
    for tick in range(0, 101, 20):
        yy = y(float(tick))
        grid.append(
            f'  <line x1="{x0}" y1="{yy:.1f}" x2="{x0 + plot_w}" y2="{yy:.1f}" stroke="#dce5ec" stroke-width="1"/>'
        )
        grid.append(
            f'  <text x="{x0 - 14}" y="{yy + 5:.1f}" text-anchor="end" font-size="14" fill="#486174">{tick}%</text>'
        )

    return "\n".join(
        [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-labelledby="title desc">',
            '  <title id="title">Day-7 germination by treatment (fictional data)</title>',
            '  <desc id="desc">Control 62.5 percent; biostimulant 75.8 percent. Primary analysis of 24 unique fictional pots.</desc>',
            f'  <rect width="{width}" height="{height}" fill="#ffffff"/>',
            '  <text x="48" y="42" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="700" fill="#17324d">Day-7 germination by treatment</text>',
            '  <text x="48" y="70" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#486174">Fictional teaching data · primary analysis · 24 unique pots · 10 seeds per pot</text>',
            '  <g font-family="Segoe UI, Arial, sans-serif">',
            *grid,
            f'  <line x1="{x0}" y1="{y0}" x2="{x0}" y2="{y0 + plot_h}" stroke="#486174" stroke-width="2"/>',
            f'  <line x1="{x0}" y1="{y0 + plot_h}" x2="{x0 + plot_w}" y2="{y0 + plot_h}" stroke="#486174" stroke-width="2"/>',
            bar("Control", control, 186, "#5b8db8"),
            bar("Biostimulant", treatment, 452, "#2f8f6b"),
            "  </g>",
            '  <text x="48" y="438" font-family="Segoe UI, Arial, sans-serif" font-size="12" fill="#486174">Generated by scripts/analyze.py using only the Python standard library.</text>',
            "</svg>",
            "",
        ]
    )


def main() -> int:
    args = parse_args()
    input_path = args.input.expanduser().resolve()
    output_dir = args.output.expanduser().resolve()

    digest_before = file_digest(input_path)
    raw_rows = load_rows(input_path)
    input_unchanged = file_digest(input_path) == digest_before
    if not input_unchanged:
        raise RuntimeError("the input file changed while it was being read")
    unique_rows, duplicates, conflicts = deduplicate(raw_rows)
    if conflicts:
        raise ValueError("conflicting duplicate pot IDs: " + ", ".join(conflicts))

    primary = summarize(unique_rows)
    primary_delta = compare(primary)
    sensitivity_rows = [
        row for row in unique_rows if row["protocol_flag"] != "contamination"
    ]
    sensitivity = summarize(sensitivity_rows)
    sensitivity_delta = compare(sensitivity)

    missing_heights = sum(
        1 for row in unique_rows if row["mean_shoot_height_mm"] is None
    )
    contaminated = sum(
        1 for row in unique_rows if row["protocol_flag"] == "contamination"
    )
    claim_audit = audit_claims(
        raw_rows=len(raw_rows),
        duplicates=duplicates,
        missing_heights=missing_heights,
        primary=primary,
        primary_delta=primary_delta,
        sensitivity=sensitivity,
        sensitivity_delta=sensitivity_delta,
    )

    report: dict[str, object] = {
        "status": "ok",
        "fictional_data": True,
        "input_file": str(input_path),
        "data_checks": {
            "raw_rows": len(raw_rows),
            "exact_duplicate_rows": len(duplicates),
            "duplicate_pot_ids": duplicates,
            "unique_pots": len(unique_rows),
            "missing_height_values": missing_heights,
            "contaminated_pots": contaminated,
            "input_modified": not input_unchanged,
        },
        "rules": {
            "primary": "all unique pots",
            "sensitivity": "exclude pots with protocol_flag = contamination",
            "germination": "100 * sum(germinated_day7) / sum(seeds_sown)",
            "height": "arithmetic mean of available mean_shoot_height_mm values",
        },
        "primary": primary,
        "primary_differences": primary_delta,
        "sensitivity_excluding_flagged": sensitivity,
        "sensitivity_differences": sensitivity_delta,
        "claim_audit": claim_audit,
        "interpretation": (
            "The fictional data show numerically higher germination and recorded height "
            "in the biostimulant group, in both primary and sensitivity analyses. "
            "The study is descriptive only and cannot establish causality."
        ),
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "summary.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (output_dir / "summary.md").write_text(build_markdown(report), encoding="utf-8")
    (output_dir / "germination_by_treatment.svg").write_text(
        build_svg(report), encoding="utf-8"
    )
    if file_digest(input_path) != digest_before:
        raise RuntimeError("the input file changed during analysis")

    print(f"Input rows: {len(raw_rows)}; exact duplicates removed: {len(duplicates)}; unique pots: {len(unique_rows)}")
    print(
        "Primary germination: "
        f"control {primary['control']['germination_pct']:.3f}%, "
        f"biostimulant {primary['biostimulant']['germination_pct']:.3f}%, "
        f"difference +{primary_delta['germination_difference_percentage_points']:.3f} pp, "
        f"relative +{primary_delta['germination_relative_change_pct']:.3f}%"
    )
    print(
        "Primary height: "
        f"control {primary['control']['mean_shoot_height_mm']:.3f} mm, "
        f"biostimulant {primary['biostimulant']['mean_shoot_height_mm']:.3f} mm "
        f"(n={primary['biostimulant']['height_n']}), "
        f"difference +{primary_delta['height_difference_mm']:.3f} mm, "
        f"relative +{primary_delta['height_relative_change_pct']:.3f}%"
    )
    print(f"Outputs written to: {output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
