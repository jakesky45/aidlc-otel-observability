---
target: observability-setup
plugin: otel-observability
adds:
  consumes:
    - artifact: otel-observability-contract
      required: false
fragments:
  - anchor: after-step:3
    order: 100
---

## fragment: after-step:3

### Step 3b (otel-observability): Check the rules against the observability contract

Do this step when a unit has `otel-observability-contract.md` in
`<record>/construction/{unit-name}/nfr-requirements/`. Before the completion
handoff, check each alarm, SLO and dashboard query that you wrote:

1. **Names.** Each metric, attribute and attribute value is one that the
   contract's **Signals** section gives. A backend can change the stored
   name (for example a unit suffix or `_total`): write the mapping once,
   and say where it comes from.
2. **Availability.** It is the requests without a 5xx status divided by all
   requests. Do not write it as 1 minus the 5xx share: the 5xx series does
   not exist until the first error, so that form gives no data while the
   service is healthy.
3. **Latency.** Each latency target and alarm threshold is a bucket
   boundary of the duration histogram (in seconds: 0.005, 0.01, 0.025,
   0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10). Between two
   boundaries, the p95 is only an estimate.
4. **Missing data.** Each alarm on an alerting counter says what a window
   with no data means. The counter is exported from startup at 0, so a
   window with no data means that the service or its export is down.
5. **The collector.** Do not write a collector configuration into the
   service's repository. The collector belongs to the platform. Give the
   platform what it needs (the OTLP endpoint the service uses and the
   signals it sends) as a hand-off.

If a check fails, change the rule. If the contract is wrong, do not change
it here: say so in the completion summary.

### Step 3c (otel-observability): Targets that Build and Test gave this stage

Read the Target Verification Matrix in
`<record>/construction/build-and-test/build-and-test-summary.md`. For each
target whose Owning Stage is `observability-setup`:

1. Name the rule that measures it (an alarm in `alarms.md`, an SLO in
   `slo-config.md`) and its file.
2. Give one verdict:
   - `Met` when the rule you wrote has the property that the target asks
     for, for example the alarm's threshold, window and missing-data
     meaning;
   - `Unverified` when only production traffic over the target's window can
     prove it, for example a 30-day availability. Say what proves it later
     and where to read it;
   - `Not Met` when no rule measures it, or the rule does not have the
     property. Change the rule if you can, then give the verdict again.
3. Write the list under the heading `## Targets from Build and Test` in
   `slo-config.md`, one line per target with its ID, its rule and its
   verdict. The list has every target, the alarm targets too: do not split
   it between files.
4. Run, from the workspace root:
   `bun {{HARNESS_DIR}}/tools/otel-observability-targets.ts --record <record> --stage observability-setup`,
   where `<record>` is the intent's record root (the directory that holds
   `construction/` and `operation/`).
   It names each target of the matrix that has no line, or no verdict, in
   the list. Add the line for each one, then run it again until it passes.
   A target that another target's rule also covers still gets its own line.

If this stage reports skipped, first write the list with every target
`Unverified`, run the check of item 4, and name the targets in the
summary.

In the completion summary, say how many targets are `Met`, `Unverified` and
`Not Met`, and name each one that is not `Met`. Do not mark a target `Met`
because the rule is written: the rule must have the property.
