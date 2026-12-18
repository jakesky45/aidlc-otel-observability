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
