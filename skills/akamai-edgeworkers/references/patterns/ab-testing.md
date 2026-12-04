# A/B Testing & Feature Flags

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to split traffic between variants, toggle features, or run experiments at the edge — with or without a third-party platform (Optimizely, LaunchDarkly).

## Overview

EdgeWorker assigns each user to a variant bucket on every request. Bucket assignment strategies:

- **Random percentage** — assign on first visit, persist via cookie
- **Deterministic hash** — hash user ID, session ID, or IP to a bucket; stateless, no cookie required
- **Existing sticky value** — read a cookie or header already set by origin or a prior request

Handlers cannot share state directly. Use **`PMUSER_` Property Manager variables** to pass data between handlers (e.g. pass the assigned bucket from `onClientRequest` to `onClientResponse` so a cookie can be set).

If the variant changes what content is rendered (different HTML, different page), use `responseProvider` — the EdgeWorker generates the response directly without an origin request. Otherwise, rewrite the request path or inject a variant header in `onClientRequest` and let the origin serve the appropriate variant.

Third-party platforms (Optimizely, LaunchDarkly, etc.) are valid alternatives. They handle bucketing logic inside their SDK or via an API call. The EdgeWorker calls their SDK/API and acts on the returned variant assignment.

## Applicable Event Handlers

- **`onClientRequest`** — primary handler for A/B logic. Read stickiness cookie; assign bucket if absent; rewrite request path or inject variant header for routing; store assignment in a `PMUSER_` variable for use by downstream handlers.

- **`onClientResponse`** — read the `PMUSER_` variable set in `onClientRequest`; write or refresh the stickiness cookie on the response so the user is assigned the same bucket on future visits.

- **`responseProvider`** — use when the variant IS the content (edge-rendered HTML, JSON, redirect, etc.). Replaces the origin request entirely. Combines `onClientRequest` for cache key manipulation with the responseProvider.

## Code Pattern

### Example onClientRequest

The following is an example code structure for using cookies to set an A/B test variant with a header carrying the variant forward to origin.  It uses onClientRequest to choose a variant if a cookie does not exist.  onClientResponse is used to set the cookie to the user.  `getConfig` can be implemented in a variety of ways: inlining config, imported file, subrequests, EdgeKV lookups etc.  `getVariant` is also implementation dependent.  The logic for choosing the variant will be based on the customer usecase and what the configuration looks like.  

```JavaScript
import { Cookies, SetCookie } from 'cookies';
import { logger } from 'log';

const VARIANT_COOKIE = 'x-test-variant';
const VARIANT_FORWARD_HEADER = 'x-session-variant';
const VARIANT_PMUSER_VAR = 'PMUSER_AB_VARIANT';

export async function onClientRequest(request) {
    // Check for an existing cookie explaining which variant to run
    let cookies = new Cookies(request.getHeader('Cookie'));
    let variant = cookies.get(VARIANT_COOKIE);

    // no cookie has been assigned to the user, fetch the configuration and determine which variant to use.
    if (!variant) {
        logger.debug("No variant assigned to the user.  Fetching the config and assigning a variant.");
        let configuration = await getConfig();
        variant = getVariant(configuration);
    }

    logger.debug(`Using variant ${variant}`);

    // set a forward request header for the origin to return different content for this user/variant.
    request.addHeader(VARIANT_FORWARD_HEADER, variant);

    // assign the variant to a PMUSER variable to make it available in the client response.
    request.setVariable(VARIANT_PMUSER_VAR, variant);

    // include the variant in the cache key
    request.cacheKey.includeVariable(VARIANT_PMUSER_VAR);
}

export async function onClientResponse(request, response) {
    // fetch the variant from the PMUSER variable
    let variant = request.getVariable(VARIANT_PMUSER_VAR);

    if (variant) {
        let expDate = new Date();
        expDate.setDate(expDate.getDate() + 7);
        let setBucketCookie = new SetCookie({name: VARIANT_COOKIE, value: variant, expires: expDate});
        response.addHeader('Set-Cookie', setBucketCookie.toHeader());
    }
}

async function getConfig() {
  let config;

  try {
    /**
      Insert code for fetching the variant.  This can be a variety of mechanisms:  subrequests, loading an inlined JSON object, a file included in the code bundle, EdgeKV based lookup, etc.
    */
  } catch (error) {
    // log the error and set a default variant
    logger.error(`Failed to fetch the configuration object: ${error}`);
    config = 'defaultVariant';
  }

  return config;
}

function getVariant(config){
    let chosenVariant;

    /**
      Insert code for choosing different variants
     */

    return chosenVariant;

}
```

### Example responseProvider

The following code example uses the responseProvider to dynamically fetch content for different locations based on the variant chosen.  The variant is chosen in the onClientRequest event handler and added to the cache key.  The responseProvider reads the variant and changes URL to a different variant.

```JavaScript
import { Cookies, SetCookie } from 'cookies';
import { logger } from 'log';
import { createResponse } from 'create-response';
import { httpRequest } from 'http-request';

const VARIANT_COOKIE = 'x-test-variant';
// VARIANT_FORWARD_HEADER not used in responseProvider pattern — origin request is replaced entirely
const VARIANT_PMUSER_VAR = 'PMUSER_AB_VARIANT';

const UNSAFE_HEADERS=[
  'content-length', 
  'transfer-encoding', 
  'connection', 
  'vary',
  'accept-encoding', 
  'content-encoding', 
  'keep-alive',
  'proxy-authenticate', 
  'proxy-authorization', 
  'te', 
  'trailers',
  'upgrade',
  'host'];

/**
 * A function to strip headers that should not be returned to the client.  If an httpRequest is used to fetch further data, if the UNSAFE_HEADERS are returned, this can cause problems.  So before returning the httpRequest, clean up its response headers.
 */
function getSafeHeaders(headers){
    for (let unsafeResponseHeader of UNSAFE_HEADERS){
        if(unsafeResponseHeader in headers){
            delete headers[unsafeResponseHeader]
        }
    }
    return headers;
}

export async function onClientRequest(request) {
    // Check for an existing cookie explaining which variant to run
    let cookies = new Cookies(request.getHeader('Cookie'));
    let variant = cookies.get(VARIANT_COOKIE);

    // no cookie has been assigned to the user, fetch the configuration and determine which variant to use.
    if (!variant) {
        logger.debug("No variant assigned to the user.  Fetching the config and assigning a variant.");
        let configuration = await getConfig();
        variant = getVariant(configuration);
    }

    logger.debug(`Using variant ${variant}`);

    // assign the variant to a PMUSER variable to make it available in the client response.
    request.setVariable(VARIANT_PMUSER_VAR, variant);

    // include the variant in the cache key
    request.cacheKey.includeVariable(VARIANT_PMUSER_VAR);
}


export async function responseProvider(request) {

  let variant = request.getVariable(VARIANT_PMUSER_VAR);

  if(!variant) {
    // no variant was set somehow.  Assume a default
    variant = 'default';
  }

  // rewrite the URL to use the variant in the path.
  const url = `https://${request.host}/${variant}/${request.url}`;
  const opt = {
    "method": "GET",
    "headers":getSafeHeaders(request.getHeaders())
  }

  try {
    let response = await httpRequest(url, opt);

    let expDate = new Date();
    expDate.setDate(expDate.getDate() + 7);
    let setBucketCookie = new SetCookie({name: VARIANT_COOKIE, value: variant, expires: expDate});

    const responseHeaders = getSafeHeaders(response.getHeaders());
    responseHeaders['Set-Cookie'] = setBucketCookie.toHeader();

    return createResponse(response.status, responseHeaders, response.body);
  } catch(error) {
    // catching the error to log the problem for delivering to logging endpoints.  The error is rethrown and the failaction configured on the property handles the exception.  If no failaction is configured, a 500 error will be served to the end user.
    logger.error(`Changing the origin to the A/B test path failed due to: ${error}`);
    throw error;
  }
}

// NOTE: mark async if using EdgeKV or subrequests; await the call in onClientRequest
async function getConfig() {
  let config;

  try {
    /**
      Insert code for fetching the variant.  This can be a variety of mechanisms:  subrequests, loading an inlined JSON object, a file included in the code bundle, EdgeKV based lookup, etc.
    */
  } catch (error) {
    // log the error and set a default variant
    logger.error(`Failed to fetch the configuration object: ${error}`);
    config = 'defaultVariant';
  }

  return config;
}

function getVariant(config){
    let chosenVariant;

    /**
      Insert code for choosing different variants
     */

    return chosenVariant;

}
```

## Required Akamai Configuration

- **Cache key** must be configured to vary on the variant signal (cookie or header). Use a Cache Key Behavior rule in Property Manager or `request.cacheKey.includeVariable()` in code (as shown above). Failing to do this causes cross-variant cache pollution.
- **EdgeKV** (optional): namespace and group must be provisioned before use; EdgeKV reads add latency — plan for async handling.

## Constraints & Resource Limits

- responseProvider has limits on the wall time and memory size.  Streaming can be a better approach for different body sizes.  Refer to the resource tiers documentation.
- If responseProvider limitations on wall-time, cpu and memory are too restrictive, consider combining the `onClientRequest` approach with Akamai Functions as the origin.

## Common Pitfalls

- **Do not run bucket assignment in `onOriginRequest`.** That handler fires only on cache miss. Bucket assignment there causes variant content to be cached and served to users in other buckets — incorrect cross-variant contamination.

- **Cache key must include the variant signal.** If routing by cookie or header, the cache key must vary on that value. Failing to do so causes one variant's cached response to be served to all users.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/request-object
https://techdocs.akamai.com/edgeworkers/docs/create-response
https://techdocs.akamai.com/edgeworkers/docs/http-request
https://techdocs.akamai.com/edgekv/docs/library-helper-methods
