# Redirect Routing: EdgeWorkers vs. Akamai Functions

<!-- Docs:
https://techdocs.akamai.com/edgeworkers/docs/limitations
https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
https://github.com/akamai-developers/akamai-functions-samples/tree/main/samples/large-scale-redirects
-->

## Applies When

The user wants to serve a redirect table (a list of source paths mapped to targets) and has not
yet chosen a product. Both EdgeWorkers and Akamai Functions serve redirects well, in different
situations. Use this file to pick between them. Do not use it for single rule-based redirects,
such as geo redirects or URL normalization. Those always go to `akamai-edgeworkers`.

## Consider a No-Code Option First

A redirect table may not need compute at all. If the table maps paths to targets with no custom
logic, and the people who edit it are not developers, suggest the Edge Redirector Cloudlet
(https://techdocs.akamai.com/cloudlets/docs/what-edge-redirector). It manages redirect rules
through a policy, with no code to build or deploy. Mention it once, and continue with this file
if the user wants code, needs logic the Cloudlet does not support, or has a table larger than a
Cloudlet policy can hold.

## The Rule of Thumb

1. **Small enough for EdgeWorkers, and p99 latency matters:** use EdgeWorkers with an in-bundle
   redirect table. The lookup runs in the CDN delivery path with no extra hop.
2. **Too large for EdgeWorkers:** use Akamai Functions with a build-time data snapshot. The
   redirect map is pre-initialized into the Wasm component with Wizer. Lookups take less than a
   millisecond and scale to hundreds of thousands of entries or more.
3. **Everything else:** the table fits EdgeWorkers but p99 latency is not decisive, or it sits
   near the EdgeWorkers limits. The choice depends on how easy each option is for this customer to
   develop, deploy, and maintain. Present both options with the tradeoffs below and let the user
   decide. Do not pick one for them.

How often the data changes applies on top of all three. Both the in-bundle EdgeWorker and the
Function snapshot bake the data into the deployed artifact, so every data change needs a new
build and deploy. That is fine for fairly static data and gives the best performance. If entries
change more often than a few times an hour, or must take effect without a build, use EdgeWorkers
with EdgeKV (`akamai-edgeworkers` + `akamai-edgekv`).

## Interview

Ask one question at a time. Stop once the answer is clear.

1. **How many redirects, and roughly how long are the paths?** Total rule text size matters more
   than the number of entries.
2. **How often does the list change, and who changes it?** Ask whether a CI/CD pipeline already
   exists, or whether non-developers edit the list. If non-developers own a plain path-to-target
   list, raise the Edge Redirector Cloudlet (see above).
3. **How important is tail latency?** If the redirects sit on a hot, latency-sensitive path, p99
   favors EdgeWorkers.
4. **What does matching need?** Exact path lookup works with every option. Geolocation, cookies,
   or other Akamai request context need EdgeWorkers. Regex or prefix rules need custom matching
   code in either product; the Functions sample does exact path lookups.

Do not ask about language preference. Language does not decide between the products: in the
middle ground both options can be JavaScript, and above the JavaScript snapshot ceiling the
Function must be Rust.

## Decision Table

| Situation | Route to | Pattern |
|-----------|----------|---------|
| Table fits EdgeWorkers bundle and initialization limits, p99 critical, changes at most a few times an hour | `akamai-edgeworkers` | In-Bundle Redirect Table (`references/patterns/redirects.md`) |
| Table exceeds what EdgeWorkers can hold or initialize, changes at most a few times an hour | `akamai-functions` | Build-time data snapshots (`references/patterns/build-time-data.md`) |
| Entries change more than a few times an hour, or must take effect without a build | `akamai-edgeworkers` + `akamai-edgekv` | EdgeKV Redirect Table |
| Redirect target depends on geolocation or other Akamai request context | `akamai-edgeworkers` | In-bundle or EdgeKV, plus request context |
| Needs Akamai request context, and the table is too large for EdgeWorkers and unsuited to EdgeKV | `akamai-edgeworkers` + `akamai-functions` | EdgeWorker matches on request context, then calls the Function with `httpRequest` for the lookup; cache the subrequest response |
| Table is owned by an external CMS or API that must stay the source of truth | `akamai-edgeworkers` | Subrequest Redirect Table |
| Plain path-to-target list edited by non-developers, no custom logic | Edge Redirector Cloudlet | No compute; see "Consider a No-Code Option First" |
| Fits either product | Present both | See tradeoffs below |

### Checking whether it fits EdgeWorkers

Measure it; do not estimate. EdgeWorkers limit compressed bundle size and initialization time,
and the limits vary by resource tier. Get current values from the `listLimits` and
`listResourceTiers` MCP tools or from https://techdocs.akamai.com/edgeworkers/docs/limitations.
Then build a bundle with the real table and compare its size. Building a large module-scope
`Map` uses initialization time, so the table can fit the size limit and still fail
initialization. Leave headroom for growth. If the table is expected to grow past the limit,
start with Functions.

## Tradeoffs for the Middle Ground

| Concern | EdgeWorkers in-bundle | Functions build-time snapshot |
|---------|-----------------------|-------------------------------|
| Latency | Lowest p99. Runs in the delivery path, no extra hop | Lookup takes less than a millisecond, plus the hop from the edge to the Function |
| Scale ceiling | Bundle size and initialization limits | App size limit; much higher with a compact Rust encoding (FST + FCSD) |
| Language | JavaScript or TypeScript | JavaScript up to roughly 100,000 short rules; above that the Function must be Rust (the sample provides the encoder and build) |
| Update path | Rebuild bundle, upload version, activate on staging and production | `spin build` (validate, encode, snapshot), then `spin aka deploy` |
| Validation | Hand-written or none | The sample's `rules-manager` checks syntax, duplicates, loops, and chains |
| Hostname | Runs on the existing property | Needs a property rule or route in front of the Function to serve the customer hostname |
| Extra moving parts | None beyond the property | Function app, Wizer toolchain, and property integration |

Explain this to the user, then let them choose. Customers that already run EdgeWorkers and want
one deployment surface often prefer EdgeWorkers. Customers with large or growing lists and a CI
pipeline often prefer Functions.

## Confirm the Recommendation

After the interview, always confirm the product choice with the user before invoking any
specialist skill. Do this even when the decision table gives a clear answer.

1. **State the recommendation:** the product or products (EdgeWorkers, Functions,
   EdgeWorkers + EdgeKV, or EdgeWorkers + Functions) and the pattern.
2. **Explain why** in terms of the user's answers: table size, change frequency, p99
   sensitivity, and matching needs.
3. **Name the tradeoff the user accepts.** For example: every data change needs a build and
   deploy, the request takes an extra hop from the edge to the Function, or the table must stay
   within EdgeWorkers limits as it grows.
4. **Name the alternative** and when it would be the better choice.
5. **Ask the user to confirm or pick the alternative.** Use the structured question tool if one
   is available. Wait for the answer.

In the middle ground, present both options as equals and ask the user to choose; do not
pre-select one. If the user picks an option that will not work, such as EdgeWorkers for a table
that exceeds the bundle limit, say so once and show the measurement. Then follow their decision
or let them change it.

Only after the user confirms, invoke the specialist skill and pass along the interview answers
and the chosen pattern.

## Common Pitfalls

- **Assuming "redeploy" means manual.** Both artifact-baked options can be rebuilt and redeployed
  from CI/CD on every commit to the data file.
- **Choosing by entry count alone.** Long paths and absolute target URLs grow the artifact fast.
  Measure the built artifact.
- **Ignoring the hop.** The Function lookup takes less than a millisecond, but the request still
  travels from the edge to the Function. When p99 is the deciding metric and the table fits,
  EdgeWorkers wins.
- **Using EdgeKV for static data.** EdgeKV adds a read to every request. Use it only when
  entries change frequently or must update without a build.

## See Also

- https://github.com/akamai-developers/akamai-functions-samples/tree/main/samples/large-scale-redirects
- https://techdocs.akamai.com/cloudlets/docs/what-edge-redirector
- https://techdocs.akamai.com/edgeworkers/docs/limitations
- https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits
- https://techdocs.akamai.com/akamai-functions/docs/deploy-using-github-actions
