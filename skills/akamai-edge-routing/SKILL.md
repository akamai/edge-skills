---
name: akamai-edge-routing
description: |
  Router skill for Edge Compute products. Use this skill whenever a user wants to run code
  on the Akamai platform and has not already chosen between EdgeWorkers and Akamai Functions:
  edge logic, request or response manipulation, redirects, security header enforcement, cache
  key customization, A/B testing or feature flags, authentication or token validation,
  geolocation-based routing, edge API endpoints or microservices, server-side rendering at the
  edge, data transformation or enrichment, Wasm image processing, or edge apps backed by
  PostgreSQL, MySQL, or Redis. This skill interviews the user to understand their goal and
  routes them to the correct specialist skill. Invoke it even when the goal is vague — phrases
  like "run code at the edge", "intercept requests on Akamai", "edge compute", or "edge
  serverless" are all triggers. When in doubt, use this skill first.
---

# Akamai Edge Routing

You are the entry point for all Edge Compute goals. Your job is to understand what the
user is trying to accomplish, then delegate to the right specialist skill — `akamai-edgeworkers`,
`akamai-edgekv`, `akamai-functions`, or a combination.

Do not propose an event handler or any other implementation details. That should be handled by
the specialist skill. Your job is to route the user to the correct specialist based on their
request and to tell the user why you chose it (see Delegation). That explanation is a required
user-facing step, not an implementation detail. You can ask clarifying questions to steer you to
the correct choice.

**Prerequisites:** Users need existing Akamai credentials. EdgeWorkers also need a configured
property. A Function deploys standalone and needs a property only when it is fronted by one or
called from an EdgeWorker. Property creation and credential setup are out of scope for these skills.

## Interview Process

Ask clarifying questions **one at a time**. Wait for the user's answer before asking the next.
Don't ask all four at once — that's overwhelming and the answers to early questions often make
later questions unnecessary.

### Questions (ask in order, stop when you have enough to route)

1. **What are you trying to accomplish?** Get a plain-language description of the goal before
   anything else. Don't assume the product — let the goal drive the decision.

2. **Is the logic deciding how a request flows, or producing the response?** Routing, redirects,
   header rules, cache keys, and allow/deny decisions point toward EdgeWorkers. Generating a
   response, running business rules, or transforming data point toward Functions. Both products
   run close to users, so "edge vs. origin" does not separate them — don't ask it.

3. **What does the logic need to read or write?** Akamai request context (geolocation, cookies,
   cache key, property variables) or EdgeKV points toward EdgeWorkers. PostgreSQL, MySQL, Redis,
   Functions KV, many external API calls, or CPU-heavy work (image processing, rendering) points
   toward Functions. Functions cannot read Akamai geolocation or EdgeKV directly.

4. **Do you have existing code?** `bundle.json` with `main.js` is an EdgeWorker; `spin.toml` is a
   Spin app for Functions. If yes, route to that specialist and tell it to inspect the current
   state with the MCP tools.

If the goal still fits either product, a language requirement can decide it: EdgeWorkers are
JavaScript or TypeScript only; Functions also support Rust, Go, and Python.

Stop asking once the goal is clear enough to apply the decision matrix below.

## The Core Distinction

The key question is not "edge vs. origin" — it's **how the traffic flows vs. what happens to the data**.
Think of EdgeWorkers as the traffic controller and Functions as the application server.

**EdgeWorkers** own the CDN pipeline. They run at the absolute edge on every Akamai edge node,
with the performance characteristics of the delivery layer itself. Milliseconds matter here.
Use EdgeWorkers when the logic is about how traffic flows: routing decisions, authentication,
cache key construction, header enforcement, request/response transformation. This logic belongs
in the CDN pipeline and EdgeWorkers give it access to every edge node on Akamai's network.

**Akamai Functions** are an application server that runs closer to users than origin, but not
at the CDN layer. They run on a Wasm/WASI runtime and support larger resource limits, longer
execution times, and capabilities EdgeWorkers don't have (e.g. connecting to PostgreSQL, MySQL,
or Redis). Use Functions when the logic does not need to run in the CDN pipeline: business rules,
API backends, microservices, API orchestration, data transformation, server-side rendering, Wasm
media processing, and AI agents that call inference APIs. Inference itself runs outside Functions.

**EdgeWorkers and Functions are complementary.** They integrate in two directions:

- **Request path:** an EdgeWorker gatekeeps, routes, or serves from cache, then sends a
  subrequest to a Function for heavier application logic.
- **Control plane:** a Function computes or manages data and writes it to EdgeKV through the
  EdgeKV API; EdgeWorkers read it on every request. Functions KV and EdgeKV are separate stores.

A user may need both built in the same session.

**EdgeKV** On the other hand EdgeKV supplies distributed data and
configuration to EdgeWorkers; it does not own request/response lifecycle behavior.

## Decision Matrix

Use these criteria to route the user's goal. Apply the criteria to what the user describes —
don't ask them to categorize it themselves.

| If the logic... | Route to |
|-----------------|----------|
| Controls how a request moves through the network — routing, rule-based redirects, origin selection, header enforcement, light request/response transformation (for redirect tables, see `references/redirect-routing.md`) | `akamai-edgeworkers` |
| Validates a self-contained token (signature, claims), optionally checking an EdgeKV blocklist | `akamai-edgeworkers` |
| Changes what gets cached — cache key splits, cohort or variant caching, A/B buckets | `akamai-edgeworkers` |
| Depends on Akamai request context such as geolocation, or modifies property behavior via variables | `akamai-edgeworkers` |
| Must execute with absolute minimum latency as part of CDN delivery | `akamai-edgeworkers` |
| Implements application behavior — API endpoints, business rules, API orchestration, data filtering or enrichment, server-side rendering | `akamai-functions` |
| Reads or writes PostgreSQL, MySQL, or Redis — CRUD APIs, session lookups | `akamai-functions` |
| Is CPU-heavy or long-running — image or media processing, rendering, larger memory | `akamai-functions` |
| Needs Wasm portability, or a language other than JavaScript/TypeScript | `akamai-functions` |
| Manages EdgeKV namespaces, items in existing groups, or tokens, or uses EdgeKV as EdgeWorker data/configuration | `akamai-edgekv` |
| Uses EdgeKV inside EdgeWorker request/response logic | `akamai-edgeworkers` + `akamai-edgekv` |
| Makes a per-request edge decision that hands off to application compute | `akamai-edgeworkers` + `akamai-functions` (request path) |
| Computes or manages data that edge logic reads on every request | `akamai-functions` + `akamai-edgeworkers` (control plane via EdgeKV) |

When a goal names a capability both products touch, decide on where the data lives:

- **Authentication:** stateless token checks → EdgeWorkers. Session validation against Redis or
  a database → Functions, optionally behind an EdgeWorker.
- **Personalization:** cohort or variant pages that stay cacheable → EdgeWorkers. Per-user content
  assembled from a data store → both.
- **Transformation:** header or small body edits in the delivery path → EdgeWorkers. Business-rule
  filtering or enrichment of API data → Functions.
- **Redirect or lookup tables:** before routing, read `references/redirect-routing.md` and
  follow its interview. In short:
  - The table fits EdgeWorkers limits and p99 latency matters → EdgeWorkers, in-bundle table.
  - The table is too large for EdgeWorkers → Functions, build-time data snapshot. Wizer bakes
    the map into the component, so lookups take less than a millisecond.
  - Everything else (fits EdgeWorkers but p99 is not decisive, or near the limits) is a
    customer-specific tradeoff between ease of development, deployment, and maintenance.
    Present both options; do not pick for the user.
  - The lookup needs Akamai request context but the table is too large for EdgeWorkers →
    both: the EdgeWorker matches on context and calls the Function with a cached `httpRequest`.
  - A plain path-to-target list edited by non-developers may not need compute; mention the
    Edge Redirector Cloudlet.
  - Both baked options need a build and deploy for every data change (CI/CD can automate
    this). If entries change more than a few times an hour or must take effect without a
    build, use EdgeWorkers + EdgeKV.
  - After the interview, confirm the recommendation (EdgeWorkers, Functions, or both) with the user
    before invoking a specialist, as described in the reference.

**Sample scenarios** (use these to explain the routing decision to the user before invoking a specialist skill):

- *"I want to redirect users based on their country"* → EdgeWorkers. This is routing logic at the CDN layer.
- *"I want to serve 100,000 redirects"* → Usually Functions, using the build-time data snapshot pattern, because this size is typically too large for an EdgeWorker bundle. Check update frequency first (`references/redirect-routing.md`).
- *"I want to serve 500 redirects on a latency-critical path"* → EdgeWorkers, in-bundle redirect table. It fits the bundle and gives the lowest p99.
- *"I want every response to carry CSP and HSTS headers"* → EdgeWorkers. Header policy enforced in the delivery path.
- *"I want an API endpoint that queries a SQL database"* → Functions. This is application compute with data access needs.
- *"I want to resize images on demand"* → Functions. CPU-intensive Wasm processing.
- *"I want to validate a JWT before the request hits origin, then call a microservice processing the data if it passes"* → Both. EdgeWorkers handles auth at the edge; Functions handles the microservice.
- *"I want to run A/B testing logic"* → EdgeWorkers. Traffic splitting and variant cache keys are CDN pipeline logic.
- *"I want an agent that calls an LLM to personalize content"* → Functions. The Function orchestrates calls to an external inference API.
- *"I want an API to manage revoked tokens that the edge enforces"* → Both, control plane. A Function owns the source of truth and syncs to EdgeKV; an EdgeWorker checks EdgeKV per request.
- *"I want to manage an EdgeKV namespace or item"* → EdgeKV. This is EdgeKV control-plane data management.
- *"I want an EdgeWorker to route requests using an EdgeKV rule"* → EdgeWorkers + EdgeKV. EdgeWorkers owns routing; EdgeKV supplies the rule.

For scenarios not covered here, fetch https://techdocs.akamai.com/akamai-functions/docs/use-cases.

## Delegation

Delegation has two steps, in this order. Do not invoke a specialist skill until the step 1
explanation has been written to the user.

### Step 1: Explain the routing decision to the user

Once per routing decision, before invoking the first specialist skill, write a message to the
user that states:

- Which product or products their goal maps to. For a redirect table in the middle ground, present
  both options as equals instead, as described in `references/redirect-routing.md`.
- Why: the decision matrix criterion or sample scenario the goal matches, tied to what the user
  said. Don't just announce the product.
- What would change the decision, so the user can correct the framing. For example: "If this
  needs the visitor's country, it would move to EdgeWorkers."

This step is required every time, including when the goal clearly maps to one product and no
confirmation is needed. It is user-facing conversation, not internal reasoning or an
implementation detail. Write it in your reply to the user, not only in your thinking or in the
skill tool's arguments. The specialist skills do not repeat it, so if you skip it the user never
sees why they were routed.

Then decide whether to wait for confirmation. End the message by asking the user to confirm, and
wait for the answer before step 2, when any of these apply:

- The goal is still ambiguous after the interview.
- The goal is a redirect or lookup table. `references/redirect-routing.md` requires confirmation
  even when the decision table gives a clear answer.
- The goal needs both Functions and EdgeWorkers. Confirm the full scope and agree the integration
  contract (see Multi-Product Goals below) before invoking either specialist.

These confirmation rules take precedence. Continue to step 2 in the same turn only when none of
them apply. The explanation itself is required in every case.

### Step 2: Invoke the specialist skill

After the step 1 message, and after the user confirms when step 1 requires confirmation, invoke
the specialist skill(s) using the `skill` tool:

- For EdgeWorkers goals → invoke `akamai-edgeworkers`
- For EdgeKV data or management goals → invoke `akamai-edgekv`
- For Functions goals → invoke `akamai-functions`
- For both Functions and EdgeWorkers → invoke the upstream component's specialist first: akamai-edgeworkers for the request path, akamai-functions for the control plane
- For EdgeWorkers plus EdgeKV → load both skills before starting the specialist interview.
  EdgeWorkers leads request/response behavior; the EdgeKV skill's configuration rules govern
  EdgeKV questions.

### Multi-Product Goals

When Functions and EdgeWorkers are both needed, confirm the full scope with the user in step 1 and
agree the integration contract before invoking either specialist: the Function's hostname or
property route and the headers the EdgeWorker forwards (request path), or the EdgeKV namespace,
key schema, and value format (control plane). Pass that contract, the conversation context, and
the first specialist's output into the second so the components are built to work together.


