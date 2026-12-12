# PipelinedBench

Measure whether the same coding agent writes better pipelined code when it can reach documentation,
skills, or the MCP. The plan includes six tasks and five assistance configurations.

```sh
pnpm --filter @pplnd/mcp bench plan
pnpm --filter @pplnd/mcp bench check answer.ts /path/to/evaluation-workspace
pnpm --filter @pplnd/mcp bench report results.json
```

Run each configuration in a fresh session with the same model, prompts, time budget, installed
library versions, and task inputs. Provide the task text to the agent and reserve the check list for
the evaluator. Use the same trial number for the five runs being compared.

Use `check` to compile a candidate with the evaluation workspace's compiler. Grade behavior with the
case checks using the same inputs for every run. Record invented symbols and library misuse
separately. Include measured token and time values when the client supplies them.

```json
{
  "model": "model identifier and version",
  "runs": [
    {
      "case": "config-validation",
      "configuration": "mcp-only",
      "trial": 1,
      "compiled": true,
      "checks": {
        "reports-both-fields": true,
        "accepts-zero": true,
        "models-errors": true
      },
      "inventedApis": [],
      "libraryMisuses": [],
      "tokens": 1900,
      "elapsedMs": 3210
    }
  ]
}
```

The report flags a complete matrix when all six cases have runs and every included trial covers all
five configurations. The JSON above illustrates the schema. It contains example measurements.
