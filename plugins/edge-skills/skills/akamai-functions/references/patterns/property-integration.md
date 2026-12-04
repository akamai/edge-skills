# Property and EdgeWorkers Integration

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/integrate-with-property-manager
https://techdocs.akamai.com/akamai-functions/docs/use-cases
-->

## Applies When

User wants to serve a Function on a property hostname, or call a Function from an EdgeWorker.

## Overview

A Function is reachable at its app URL (`https://<app-id>.fwf.app`) without any property. A
property is needed only to serve it on the customer's own hostname, to add CDN caching or security
products in front of it, or to let an EdgeWorker call it. EdgeWorkers can send subrequests only to
Akamized hostnames, so an EdgeWorker reaches a Function through a property path routed to the
Function as origin.

This skill explains the property setup but does not change properties. Property creation and
modification are out of scope.

## Components and Routes

- Decide the public path prefix on the property, for example `/api/*`, and the matching route in
  `spin.toml`. The property can strip the prefix so the app keeps routes such as `/`.
- The app URL stays public. If the Function must accept traffic only through the property, agree
  on a protection mechanism with the user and have the app enforce it. Do not assume one exists.
- For combined designs, route EdgeWorker work to the `akamai-edgeworkers` skill. Pass it the
  property path and the request and response contract of the Function.

## Code Pattern

No Function code is specific to this pattern. Build the Function with the matching pattern,
then configure the property.

Property rule for a Function, from the techdocs tutorial:

| Setting | Value |
|---------|-------|
| Match criteria | Path matches one of `/hello/*` |
| Origin Server behavior: Origin Server Hostname | The app origin: the app URL without `https://` and without the trailing `/`, from `spin aka app status` or the deploy output |
| Origin Server behavior: Forward Host Header | Origin Hostname |
| Modify Outgoing Request Path | Replace part of the incoming path; find `/hello/`, replace with `/`, first occurrence only, keep query parameters |

Activate the property on staging and test there before production.

## Required Configuration

- A property on the customer's contract and access to Property Manager.
- The app origin hostname from `spin aka app status --format json`.
- For EdgeWorker callers, the EdgeWorker subrequest uses the property hostname and path, never
  the `fwf.app` URL directly.
- Data the Function needs from the edge, such as user geolocation, must be forwarded in request
  headers by the EdgeWorker or property. Functions do not receive EdgeWorkers request metadata.
  Pick header names that the platform does not strip. `akamai-*`, `x-akamai-*`, `x-envoy-*`,
  `fermyon-*`, `x-forwarded-for`, and the others listed in `references/platform.md` never reach
  the component.

## Constraints & Resource Limits

- EdgeWorker subrequest limits apply to the EdgeWorker side; the `akamai-edgeworkers` skill owns
  those.
- Function limits still apply behind the property; fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits.

## Common Pitfalls

- Forward Host Header not set to Origin Hostname, which the techdocs require.
- Forgetting to strip the property path prefix, producing 404s from the app.
- Trusting forwarded headers such as geolocation when clients can call the app URL directly.
- Forwarding edge data in a stripped header such as `x-akamai-geo`. It works under `spin up`, but
  the deployed Function never receives it.
- Caching personalized Function responses at the CDN without a cache key that varies correctly.

## See Also

- https://techdocs.akamai.com/akamai-functions/docs/integrate-with-property-manager
- https://techdocs.akamai.com/akamai-functions/docs/akamai-functions-and-edgeworkers-comparison
- https://techdocs.akamai.com/akamai-functions/docs/use-cases
- https://techdocs.akamai.com/property-mgr/docs/origin-server
- https://techdocs.akamai.com/property-mgr/docs/modify-outgoing-req-path
