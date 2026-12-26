# Fictional protocol: seedling establishment pilot

> **Status:** This protocol and every record in this folder are fabricated for a software tutorial. They are not a real experiment, a registered protocol, or evidence about any product.

## Question

In this fictional pilot, do pots assigned to `biostimulant` have higher day-7 germination and day-14 shoot height than pots assigned to `control`?

## Design and units

- The unit of observation is one pot. Each pot contains `seeds_sown = 10` seeds.
- There are four fictional blocks (`B1` to `B4`), with three control pots and three biostimulant pots in each block.
- `germinated_day7` is the number of germinated seeds per pot on day 7.
- `mean_shoot_height_mm` is the mean shoot height per pot on day 14, in millimetres.
- `protocol_flag = contamination` marks a pot with a prespecified data-quality flag. All other pots have an empty flag.

## Data handling and analysis rules

1. Keep `data/seedling_trials.csv` unchanged. Write every derived file under `results/`.
2. Remove an exact duplicate row before analysis. Stop and report the problem if the same `pot_id` appears with conflicting values.
3. Do not impute a missing outcome. Report the available sample size for each outcome.
4. Primary analysis: include every unique randomized pot, regardless of `protocol_flag`.
5. Sensitivity analysis: exclude only pots with `protocol_flag = contamination`.
6. Germination is summarized as total germinated seeds divided by total seeds sown, then multiplied by 100. Height is summarized as the arithmetic mean of available pot values.
7. This is a descriptive teaching example. Do not present a p-value, causal effect, or broad recommendation from these fictional 24 pots.

## Expected outputs

`scripts/analyze.py` writes:

- `results/summary.json` for exact machine-readable values and claim checks;
- `results/summary.md` for a readable analysis note and claim audit;
- `results/germination_by_treatment.svg` for a simple bar chart.

The mock manuscript in `reference/mock_paper_excerpt.md` must be checked against those outputs, not assumed to be correct.
