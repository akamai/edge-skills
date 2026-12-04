# Waiting Rooms

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to gatekeep traffic to a virtual waiting room during high-demand events by validating a signed queue token and redirecting unvalidated visitors to a queue.

## Overview

This pattern is specific to the Queue-it virtual waiting room. Queue-it integrates with Akamai in two ways:

| Style | Problem it solves | Choose when |
|-------|------------------|-------------|
| Akamai Visitor Prioritization Powered by Queue-it | Protect pages with a Queue-it waiting room without owning any EdgeWorker code | The standard Queue-it trigger/action model is sufficient; no custom edge logic is needed alongside the waiting room |
| Self-Managed Connector | Run Queue-it's KnownUser connector as an EdgeWorker that you own, deploy, and can customize | You need custom logic, control over the bundle and its release cadence, or need to combine the waiting room with other EdgeWorker behavior |

**Advise the user that "Akamai Visitor Prioritization Powered by Queue-it" is a Property Manager behavior, not EdgeWorker code.** It invokes an EdgeWorker managed by Queue-it, so there is nothing to write, bundle, or deploy. Configure it entirely in Property Manager (see Required Akamai Configuration). If this style meets the user's needs, stop here — do not scaffold an EdgeWorker project.

For the Self-Managed Connector, the visitor flow is:

1. A visitor requests a protected URL. The connector matches the URL against the Queue-it integration configuration (triggers and actions) to decide which waiting room, if any, applies.
2. If the request carries a valid signed `queueittoken` (query string, or the `x-queueittoken` header for AJAX calls) or a valid Queue-it session cookie, the request continues to the origin.
3. Otherwise the connector responds with a 302 to the Queue-it queue (or, for AJAX requests, a 200 with a Queue-it redirect header the client JavaScript acts on).
4. After the visitor is released, Queue-it sends them back with a signed token. The connector validates it, stores a session cookie, strips the token from the URL with a redirect, and lets later requests through.

Signature validation uses the customer's secret key and is performed by the Queue-it KnownUser SDK inside the connector; do not reimplement token parsing or hashing.

## Applicable Event Handlers

- **`onClientRequest`** — validates the visitor and redirects to the queue. Runs before the cache lookup, so every request is evaluated and no cached object can bypass the waiting room. A `respondWith` here aborts the request with no origin hit. The connector also sets `PMUSER_QUEUEIT_EXECUTED` here so Property Manager can detect that the EdgeWorker ran.
- **`onClientResponse`** — attaches the Queue-it session cookie to the response. `onClientRequest` cannot set response headers, so it hands the cookie to this handler through a PM user variable (`PMUSER_QUEUEIT_C`).

`onOriginRequest` and `onOriginResponse` must not be used for queue enforcement: they fire only on cache miss, so visitors served from cache would skip the waiting room.

## Code Pattern

The Self-Managed Connector is published by Queue-it as the `queueit/KnownUser.V3.Akamai` repository, with a deployable `kuedge.tar.gz` bundle on its releases page. The public repository is not the most recent version; the latest version is available from a Queue-it representative or Queue-it Support. Deploy the bundle rather than rewriting it. The skeleton below is an abridged view of the connector's entry point (`main.ts`) to show how the handlers fit together; `AkamaiContextProvider`, `QueueITHelper`, `IntegrationConfigProvider`, and `KnownUser` come from the connector bundle.

```typescript
import { AkamaiContextProvider } from './akamaiContextProvider.js';
import { KnownUser } from './sdk/queueit-knownuserv3-sdk.js';
import { QueueITHelper } from './queueitHelpers.js';
import { IntegrationConfigProvider } from './integrationConfigProvider.js';
import { logger } from 'log';

const COOKIE_VARIABLE_NAME = 'PMUSER_QUEUEIT_C';
const EXECUTED_VARIABLE_NAME = 'PMUSER_QUEUEIT_EXECUTED';
const BIG_SET_COOKIE_VALUE = 'TOO_BIG_COOKIE';

export async function onClientRequest(request) {
  try {
    // Lets Property Manager detect that the EdgeWorker ran (see Failover below).
    request.setVariable(EXECUTED_VARIABLE_NAME, 'true');

    // Customer ID, secret key, config type, and API key come from hidden PMUSER_QUEUEIT_* variables.
    const settings = QueueITHelper.getSettingsFromPMVariables(request);
    if (!settings) {
      return;
    }

    // The cookie cannot be set on the request; stash it in a PM variable for onClientResponse.
    const contextProvider = new AkamaiContextProvider(request, {
      storeCookie: (cookieString) => {
        request.setVariable(
          COOKIE_VARIABLE_NAME,
          cookieString.length < 800 ? cookieString : BIG_SET_COOKIE_VALUE
        );
      },
    });

    const requestUrl = contextProvider.getHttpRequest().getAbsoluteUri();
    const queueitToken = QueueITHelper.getParameterByName(KnownUser.QueueITTokenKey, requestUrl);

    // Triggers/actions: inline, cached from the Queue-it API, or read from EdgeKV.
    const integrationConfig = await IntegrationConfigProvider.getIntegrationConfig(
      settings.CustomerId,
      settings.IntegrationConfigType,
      settings.ApiKey
    );

    // The SDK validates the signed token and session cookie with the secret key.
    const validationResult = KnownUser.validateRequestByIntegrationConfig(
      requestUrl,
      queueitToken,
      integrationConfig,
      settings.CustomerId,
      settings.SecretKey,
      contextProvider
    );

    if (validationResult.doRedirect()) {
      // Never let a browser or the edge cache the redirect to the queue.
      const headers = QueueITHelper.getNoCacheHeaders();

      if (validationResult.isAjaxResult) {
        // AJAX callers cannot follow a 302; return the queue URL in a header for client JS.
        const headerName = validationResult.getAjaxQueueRedirectHeaderKey();
        headers[headerName] = [QueueITHelper.addKUPlatformVersion(validationResult.getAjaxRedirectUrl())];
        headers['Access-Control-Expose-Headers'] = [headerName];
        request.respondWith(200, headers, '');
      } else {
        headers['Location'] = [QueueITHelper.addKUPlatformVersion(validationResult.redirectUrl)];
        request.respondWith(302, headers, '');
      }
      return;
    }

    // Visitor is valid. If they just returned from the queue, redirect to the same URL
    // without queueittoken so the user-specific token is not shared or bookmarked.
    // (Connector source: queueitToken && actionType === 'Queue' && !isAjaxResult.)
  } catch (err) {
    // Fail open: a connector error must not block all traffic.
    logger.log('onClientRequest exception: %s', err);
  }
}

export async function onClientResponse(request, response) {
  try {
    const cookieString = request.getVariable(COOKIE_VARIABLE_NAME);
    if (cookieString && cookieString !== BIG_SET_COOKIE_VALUE) {
      response.addHeader('Set-Cookie', cookieString);
    }
    // The connector re-validates and sets the cookie directly on the response when
    // the value was too large for a PM variable (BIG_SET_COOKIE_VALUE).
  } catch (err) {
    logger.log('onClientResponse exception: %s', err);
  }
}
```

The connector's `index.ts` simply re-exports `onClientRequest` and `onClientResponse` from `main.js`.

### Integration configuration (triggers and actions)

The connector must know which URLs map to which waiting room. Set `PMUSER_QUEUEIT_CONFIG_TYPE` to one of:

| Value | Where the configuration lives | Notes |
|-------|-------------------------------|-------|
| `inline` | `inlineIntegrationConfig` in the connector's `integrationConfigProvider.js` | Download from the Queue-it GO Platform and paste in; each change requires a new bundle version and activation |
| `cache` | Downloaded from the Queue-it API and edge-cached through Property Manager rules | Requires `PMUSER_QUEUEIT_API_KEY` and a PM rule that fetches and caches the configuration |
| `edgekv` | Akamai EdgeKV, pushed from the Queue-it GO Platform | Requires EdgeKV entitlement and an EdgeKV token copied into `lib/edgekv_tokens.js` |

### Optional: enqueue token

To restrict who may join a queue, require a token on the waiting room in Queue-it and set `PMUSER_QUEUEIT_GENERATE_EQTOKEN` to `true`. The connector then generates the token and includes it in the queue redirect. It is valid for 240000 ms (4 minutes) by default; `PMUSER_QUEUEIT_EQTOKEN_VALIDITY` overrides this, and values below 30000 ms fall back to the default. When combining with invite-only waiting rooms, set `PMUSER_QUEUEIT_NO_KEY` to `true` and disable "Require user identification key" on the waiting room.

## Required Akamai Configuration

**Akamai Visitor Prioritization Powered by Queue-it (Property Manager behavior):**

- Prerequisites: admin on both the Akamai and Queue-it accounts, the Queue-it API key and customer ID, a waiting room already configured in Queue-it, and a non-production property for testing.
- Add the **Visitor Prioritization Powered by Queue-it** behavior and set **Enable**, **Queue-it API key** (a key defined in Cloud Access Manager), **Queue-it customer ID**, and optionally **Allowed request headers** for extra headers the integration may read.
- Use match conditions equivalent to the Visitor Prioritization Cloudlet to scope the behavior.
- The behavior and the standard EdgeWorkers behavior cannot be enabled in the same match condition. If another EdgeWorker rule matches the same request, the later rule wins. Only one instance of this behavior may apply to a request.

**Self-Managed Connector:**

- **EdgeWorker ID**: create it with resource tier **Dynamic Compute**, upload the `kuedge.tar.gz` bundle, and activate the version.
- **Hidden PM user variables**: `PMUSER_QUEUEIT_CUSTOMERID`, `PMUSER_QUEUEIT_SECRET_KEY`, `PMUSER_QUEUEIT_CONFIG_TYPE`, and `PMUSER_DEFAULT_HOST` (for failover); `PMUSER_QUEUEIT_API_KEY` is also required when the config type is `cache`. Mark the secret key and API key as hidden; never embed them in the bundle.
- **Visitor IP**: define `PMUSER_TRUE_CLIENT_IP` and set it from `{{builtin.AK_CLIENT_REAL_IP}}`. It is used to validate the visitor IP when IP validation is enabled on the waiting room.
- **EdgeWorkers behavior**: apply it only to the hostnames and paths that need protection, and exclude static resources.
- **Site Failover behavior**: the EdgeWorker can fail on its first execution on an edge server. Add a Site Failover behavior (driven by a PM variable set to `%(AK_HOST)`) to retry.
- **Execution check** (optional): `PMUSER_QUEUEIT_EXECUTED` is set to `true` by the EdgeWorker, so Property Manager can apply alternative logic when it is absent.
- **Ignore OPTIONS requests** (optional): set `PMUSER_QUEUEIT_IGNORE_REQUESTS` to `true` so no triggers are evaluated for HTTP OPTIONS requests.
- **Integration configuration**: for `cache`, add the Property Manager rules that download and cache it; for `edgekv`, provision EdgeKV and the token as described in the Queue-it documentation.

## Constraints & Resource Limits

- Fetch the current limits from https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations before assessing fit. Queue-it states the connector's EdgeWorker ID must use the **Dynamic Compute** resource tier.
- **`onClientRequest` only.** Queue enforcement must run before the cache lookup so a cached object cannot bypass the waiting room.
- **Cookies cross handlers through PM variables.** The session cookie is stored in `PMUSER_QUEUEIT_C` and written in `onClientResponse`. Values of 800 characters or more are not stored; the connector re-validates in `onClientResponse` instead.
- **`inline` configuration changes require a new bundle version and activation.** Use `cache` or `edgekv` for configuration that changes between events.

## Common Pitfalls

- **Running the EdgeWorker on static assets**: it consumes execution budget and can queue image/CSS/JS requests. Scope the EdgeWorkers behavior to the protected pages and exclude static resources.
- **Caching the queue redirect**: the redirect must carry no-cache headers (as `QueueITHelper.getNoCacheHeaders()` provides). A cached 302 sends later visitors to a stale queue position.
- **Redirect handling for AJAX requests**: a 302 breaks XHR/fetch callers. Return the queue URL in the Queue-it header for AJAX requests and have client JavaScript perform the redirect.
- **Missing `PMUSER_TRUE_CLIENT_IP`**: with IP validation enabled on the waiting room, visitors can fail validation and be sent back to the queue.
- **Failing closed**: a connector error must not block all traffic. Keep the try/catch fail-open behavior and the Site Failover behavior.
- **First-execution failures**: an EdgeWorker may fail the first time it runs on an edge server. Without Site Failover, those visitors receive an error instead of a retry.
- **Exposing the secret key**: the secret key signs and validates tokens. Keep it in a hidden PM variable, not in source or the bundle.
- **Running two EdgeWorkers on the same request**: the Queue-it behavior and another EdgeWorker cannot share a match condition, and the later rule wins.
- **Outdated public connector**: the public repository is not the latest version. Obtain the current bundle from Queue-it before building on it.

## See Also

- Only if the user asks for a Queue-it integration: https://github.com/queueit/KnownUser.V3.Akamai (Self-Managed Connector source, releases, and integration-configuration documentation).
- Only if the user asks for a Queue-it integration: https://github.com/queueit (Queue-it's official GitHub organization).
- Only if the user asks for a Queue-it integration: https://techdocs.akamai.com/property-mgr/docs/visitor-prioritization-queueit (Property Manager Visitor Prioritization Powered by Queue-it behavior).
- https://techdocs.akamai.com/edgeworkers/docs/resource-tier-limitations
- https://techdocs.akamai.com/edgeworkers/docs/request-object
