# Fictional seedling-trial starter case

> **Important:** The question, treatment name, every observation, and the mock manuscript excerpt in this folder are fabricated for teaching. They are not a real experiment, a real paper, or evidence about any product. Do not cite these values as research findings.

Use this case with the [English user guide](../../docs/en/guide.md). It gives you a small exercise for:

1. checking duplicates, missingness, and a protocol flag without changing the original data;
2. recomputing germination and shoot height for two groups, with a primary and a sensitivity analysis;
3. checking each numerical statement in a mock manuscript against the saved data;
4. reporting evidence, methods, and interpretation limits separately.

## Files

- `data/seedling_trials.csv`: fictional original data. It has 25 rows; after removing one exact duplicate, 24 unique pots remain, with 12 pots per group.
- `protocol.md`: data definitions, planned rules, and the primary/sensitivity analysis definitions.
- `reference/mock_paper_excerpt.md`: a fictional manuscript excerpt containing statements to verify.
- `scripts/analyze.py`: a local recomputation script that uses only the Python standard library. It makes no network request, needs no API key, and never changes the input file.

## Run locally (no model or paid service needed)

From the case folder:

```powershell
python scripts/analyze.py --output results
```

If Python 3 is registered as `py` on your system, use:

```powershell
py -3 scripts/analyze.py --output results
```

The script writes:

- `results/summary.json`: exact machine-readable values and claim checks;
- `results/summary.md`: a readable data-check, primary, sensitivity, and claim-audit note;
- `results/germination_by_treatment.svg`: a simple bar chart of day-7 germination.

## Expected main results

The primary analysis includes all 24 unique pots:

- Day-7 germination: control $75/120=62.5\%$; biostimulant $91/120\approx 75.8\%$. The absolute difference is $+13.3$ percentage points, the relative increase is about $21.3\%$, and the risk ratio is about $1.213$.
- Day-14 shoot height: all 12 control pots have a value, mean $43.5\ \mathrm{mm}$; 11 biostimulant pots have a value and one is missing, mean $50.8\ \mathrm{mm}$. The difference in means is about $+7.3\ \mathrm{mm}$, a relative increase of about $16.8\%$. The missing value is not imputed.

After excluding the one control pot with `protocol_flag = contamination`, control germination is $70/110\approx 63.6\%$; the difference from biostimulant is about $+12.2$ percentage points and the relative increase is about $19.2\%$. The observed direction does not change.

The mock paper's claims of a relative germination improvement above $25\%$, a biostimulant height of 54.4 mm with a $25\%$ increase, and no duplicates or missing records are contradicted by the data. The data support only a descriptive statement about observed direction, not a causal or generalizable conclusion.

See the [English guide](../../docs/en/guide.md) for the full OpenScience conversation walkthrough, prompts, and review checklist.
