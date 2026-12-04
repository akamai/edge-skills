# Authentication & Token Validation

<!-- Docs: https://techdocs.akamai.com/edgeworkers/docs -->

## Applies When

User wants to validate JWTs, session cookies, signed URLs, or API keys at the edge before the request reaches the origin — rejecting unauthenticated or unauthorised requests with a 401/403 or redirecting them to a login page without consuming an origin connection. Also applies when EdgeWorkers must acquire credentials on behalf of a request, inject authentication headers into outbound requests to an origin, or enforce mTLS.

## Overview

| Pattern | Problem it solves | Choose when |
|---|---|---|
| OIDC Authorization Code Flow | Draft only; security and platform prerequisites remain unresolved | Do not implement from this reference until its TODOs are resolved from authoritative sources |
| JWT Bearer Token Validation | Reject requests with missing, expired, or cryptographically invalid tokens before origin | APIs issue signed JWTs; block invalid tokens at the edge to reduce origin load and shrink the attack surface |
| Signed URL Token Validation | Time-bound, optionally path-bound access to a resource | CDN content delivery tokens, share links, or download grants with expiry embedded in the URL |
| Outbound Token Generation & Injection | Origin requires credentials the client does not possess | EdgeWorker authenticates to a downstream service on behalf of the client; credential translation; OAuth2 `client_credentials` grant |
| Session Cookie Gate | Redirect unauthenticated users to a login page | Pages gated by an existing SSO session cookie; redirect when the cookie is absent or expired |
| mTLS Certificate Validation | Machine-to-machine authentication via client certificates | B2B APIs, partner integrations, or internal services requiring mutual TLS client identity |

Validation and session-gate patterns run in `onClientRequest`. Outbound Token Generation runs in `onOriginRequest` when injection is needed only on cache misses, or in `onClientRequest` when it must apply to every request.

The JWT Bearer Token Validation pattern is also the verification step for OIDC-issued access tokens on protected routes after the initial handshake. Signed URL differs from JWT in that the token is embedded in the URL path or query rather than in headers or cookies — use it when the credential must be shareable as a link. Outbound Token Generation is the inverse of the validation patterns: the credential problem is between EdgeWorkers and an origin, not between a client and EdgeWorkers.

## Applicable Event Handlers

- **`onClientRequest`** — primary handler for all patterns in this file. Runs before the cache lookup; rejections and redirects never populate a cache entry and never consume an origin connection. `httpRequest` subrequests and `request.respondWith()` are both available here.

- **`onOriginRequest`** — use for outbound token injection when injection is needed only on cache misses. This handler fires automatically on a cache miss, immediately before the request is forwarded to origin.

## Code Pattern

### OIDC Authorization Code Flow

**Do not deploy this sketch.** It does not yet establish authoritative handling for ID-token
signature, issuer, audience, and expiry validation; runtime-accessible secret storage; or the
response metadata required to pass `Set-Cookie` from `request.respondWith()`. These must remain
TODOs until verified against official Akamai and OIDC documentation.

The IdP token endpoint is reached via `httpRequest`, which requires the endpoint hostname to be Akamai-delivered. Use Property Manager to configure the IdP token endpoint as a proxy origin if it is not already Akamai-fronted.

The following non-deployable sketch illustrates flow orchestration only. A production implementation
must verify the ID token and constrain post-login redirects to approved same-origin paths.

```text
import { httpRequest } from 'http-request';
import URLSearchParams from 'url-search-params';
import { Cookies, SetCookie } from 'cookies';
import { crypto } from 'crypto';
import { base64url } from 'encoding';
import { logger } from 'log';

// Returns the IdP configuration object:
// {
//   authEndpoint:  string  — IdP authorization endpoint URL
//   tokenEndpoint: string  — IdP token endpoint URL
//   clientId:      string  — OAuth2 client identifier
//   clientSecret:  string  — OAuth2 client secret (must be kept secret)
// }
// TODO: use an authoritative runtime-accessible secret source. Do not store clientSecret
// in the bundle or EdgeKV, and do not assume sensitive PM variables are readable at runtime.
// Throws if any required value is absent.
function getIdpConfig(request) {
  try {
    throw new Error('getIdpConfig: not implemented');
  } catch (e) {
    logger.error(`getIdpConfig: ${e.message}`);
    throw e;
  }
}

// POSTs an authorization code to the IdP token endpoint.
// Returns the parsed token response { id_token, access_token, expires_in, ... }.
// Throws on non-200 or network error.
async function exchangeCode(tokenEndpoint, code, redirectUri, clientId, clientSecret) {
  try {
    const body = new URLSearchParams({
      grant_type:    'authorization_code',
      code,
      redirect_uri:  redirectUri,
      client_id:     clientId,
      client_secret: clientSecret,
    });
    const resp = await httpRequest(tokenEndpoint, {
      method:  'POST',
      headers: { 'Content-Type': ['application/x-www-form-urlencoded'] },
      body:    body.toString(),
    });
    if (resp.status !== 200) {
      throw new Error(`Token endpoint returned HTTP ${resp.status}`);
    }
    return resp.json();
  } catch (e) {
    logger.error(`exchangeCode: ${e.message}`);
    throw e;
  }
}

// Draft helper only. Decoding is not validation and must never authorize a request.
function decodeJwtPayload(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('Not a three-part JWT');
    }
    return JSON.parse(base64url.decode(parts[1], 'String'));
  } catch (e) {
    logger.error(`decodeJwtPayload: ${e.message}`);
    throw e;
  }
}

// Builds a SetCookie with HttpOnly, Secure, SameSite=Lax defaults.
// Returns the SetCookie instance.
function buildCookie(name, value, maxAgeSeconds) {
  try {
    return new SetCookie({
      name:     name,
      value:    value,
      maxAge:   maxAgeSeconds,
      httpOnly: true,
      secure:   true,
      sameSite: 'Lax',
      path:     '/',
    });
  } catch (e) {
    logger.error(`buildCookie: ${e.message}`);
    throw e;
  }
}

// Returns a secure cookie with the given name, value, and max-age.
function makeSecureCookie(name, value, maxAgeSeconds) {
  return buildCookie(name, value, maxAgeSeconds);
}

// Returns an expired cookie to instruct the browser to delete the named cookie.
function expireCookie(name) {
  return buildCookie(name, '', 0);
}

// Returns a cryptographically random hex string of the given length.
function generateRandomString(length) {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

async function handleLogin(request, config) {
  try {
    const state    = generateRandomString(32);
    const nonce    = generateRandomString(32);
    const returnTo = '/'; // TODO: allow only validated same-origin paths.
    const callbackUri = `${request.scheme}://${request.host}/auth/callback`;

    const params = new URLSearchParams({
      response_type: 'code',
      client_id:     config.clientId,
      redirect_uri:  callbackUri,
      scope:         'openid profile email',
      state,
      nonce,
    });

    request.respondWith(302, {
      'Location':      [`${config.authEndpoint}?${params.toString()}`],
      'Set-Cookie':    [
        makeSecureCookie('oidc_state',  state,    300).toHeader(),
        makeSecureCookie('oidc_nonce',  nonce,    300).toHeader(),
        makeSecureCookie('oidc_return', returnTo, 300).toHeader(),
      ],
      'Cache-Control': ['no-store'],
    }, '');
  } catch (e) {
    logger.error(`handleLogin: ${e.message}`);
    request.respondWith(500, {}, 'Authentication configuration error');
  }
}

async function handleCallback(request, config) {
  try {
    const query         = new URLSearchParams(request.query);
    const code          = query.get('code');
    const returnedState = query.get('state');

    if (!code || !returnedState) {
      request.respondWith(400, {}, 'Missing authorization code or state');
      return;
    }

    const cookies    = new Cookies(request.getHeader('Cookie'));
    const savedState = cookies.get('oidc_state');
    const savedNonce = cookies.get('oidc_nonce');
    const returnTo   = cookies.get('oidc_return') || '/';

    if (!savedState || savedState !== returnedState) {
      request.respondWith(400, {}, 'State mismatch');
      return;
    }

    const callbackUri = `${request.scheme}://${request.host}/auth/callback`;
    const tokens = await exchangeCode(
      config.tokenEndpoint, code, callbackUri, config.clientId, config.clientSecret
    );

    const idClaims = decodeJwtPayload(tokens.id_token);
    if (idClaims.nonce !== savedNonce) {
      request.respondWith(400, {}, 'Nonce mismatch');
      return;
    }

    request.respondWith(302, {
      'Location':   [returnTo],
      'Set-Cookie': [
        makeSecureCookie('session', tokens.access_token, tokens.expires_in || 3600).toHeader(),
        expireCookie('oidc_state').toHeader(),
        expireCookie('oidc_nonce').toHeader(),
        expireCookie('oidc_return').toHeader(),
      ],
      'Cache-Control': ['no-store'],
    }, '');
  } catch (e) {
    logger.error(`handleCallback: ${e.message}`);
    request.respondWith(500, {}, 'Authentication error');
  }
}

function handleLogout(request) {
  try {
    request.respondWith(302, {
      'Location':      ['/'],
      'Set-Cookie':    [expireCookie('session').toHeader()],
      'Cache-Control': ['no-store'],
    }, '');
  } catch (e) {
    logger.error(`handleLogout: ${e.message}`);
    request.respondWith(500, {}, 'Logout error');
  }
}

export async function onClientRequest(request) {
  let config;
  try {
    config = getIdpConfig(request);
  } catch (_) {
    request.respondWith(500, {}, 'Authentication configuration error');
    return;
  }

  const path = request.path;

  if (path.endsWith('/auth/login')) {
    await handleLogin(request, config);
    return;
  }
  if (path.endsWith('/auth/callback')) {
    await handleCallback(request, config);
    return;
  }
  if (path.endsWith('/auth/logout')) {
    handleLogout(request);
    return;
  }

  // Non-auth paths: fall through without calling respondWith.
  // The request proceeds to the CDN cache and origin normally.
}
```

---

### JWT Bearer Token Validation

Reads a Bearer token from the `Authorization` header, verifies the signature with `crypto.subtle`, validates standard claims, and forwards the verified subject to the origin as a trusted header. Rejections return 401 before the request reaches the origin or cache.

`getVerificationKey` is the only function that changes when switching algorithms — it returns the `CryptoKey` and the algorithm object to pass to `crypto.subtle.verify`. `verifyJwtSignature`, the claim validators, and the handler are algorithm-agnostic and require no changes.

```javascript
import { crypto, pem2ab } from 'crypto'; // pem2ab needed for RSA and EC keys
import { TextEncoder, base64url } from 'encoding';
// import { base16 } from 'encoding'; // also needed when using HMAC (HS256) keys
import { logger } from 'log';

// Returns { cryptoKey, algorithm } ready for use with crypto.subtle.verify.
// The algorithm object must match the algorithm used when importing the key.
// Throws on key retrieval or import failure — caller responds 500.
//
// RS256 (RSASSA-PKCS1-v1_5 + SHA-256), public key from PM user variable:
//   const key = await crypto.subtle.importKey(
//     'spki', pem2ab(request.getVariable('PMUSER_JWT_PUBLIC_KEY_PEM')),
//     { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
//   );
//   return { cryptoKey: key, algorithm: { name: 'RSASSA-PKCS1-v1_5' } };
//
// HS256 (HMAC + SHA-256):
//   TODO: obtain keyBytes from an authoritative runtime-accessible secret source.
//   const key = await crypto.subtle.importKey(
//     'raw', keyBytes.buffer, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
//   );
//   return { cryptoKey: key, algorithm: { name: 'HMAC' } };
//
// ES256 (ECDSA + P-256), public key from PM user variable:
//   const key = await crypto.subtle.importKey(
//     'spki', pem2ab(request.getVariable('PMUSER_JWT_PUBLIC_KEY_PEM')),
//     { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']
//   );
//   return { cryptoKey: key, algorithm: { name: 'ECDSA', hash: 'SHA-256' } };
//
// Public keys may also be sourced from EdgeKV or a bundled constant.
// HMAC secrets must not be stored in the bundle or EdgeKV.
async function getVerificationKey(request) {
  try {
    throw new Error('getVerificationKey: not implemented');
  } catch (e) {
    logger.error(`getVerificationKey: ${e.message}`);
    throw e;
  }
}

// Verifies the JWT signature and returns { header, payload }.
// algorithm must be the object returned alongside cryptoKey by getVerificationKey.
// Throws if the token is malformed or the signature does not verify.
async function verifyJwtSignature(token, cryptoKey, algorithm) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed JWT: expected three dot-separated parts');
    }
    const [encodedHeader, encodedPayload, encodedSig] = parts;

    // base64url.decode returns a Uint8Array view. Copy to a new buffer
    // to satisfy the ownership requirement of crypto.subtle.verify.
    const rawSig = base64url.decode(encodedSig, 'Uint8Array');
    const sigBuf = new Uint8Array(rawSig.length);
    sigBuf.set(rawSig);

    const valid = await crypto.subtle.verify(
      algorithm,
      cryptoKey,
      sigBuf.buffer,
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    );

    if (!valid) {
      throw new Error('JWT signature verification failed');
    }
    return {
      header:  JSON.parse(base64url.decode(encodedHeader,  'String')),
      payload: JSON.parse(base64url.decode(encodedPayload, 'String')),
    };
  } catch (e) {
    logger.error(`verifyJwtSignature: ${e.message}`);
    throw e;
  }
}

// Validates exp and nbf. toleranceSec absorbs clock skew between issuer and edge.
// Throws if the token is outside its valid window.
function validateTimeClaims(payload, nowSec, toleranceSec) {
  try {
    if (payload.exp !== undefined && nowSec >= payload.exp + toleranceSec) {
      throw new Error('Token expired');
    }
    if (payload.nbf !== undefined && nowSec < payload.nbf - toleranceSec) {
      throw new Error('Token not yet valid');
    }
  } catch (e) {
    logger.error(`validateTimeClaims: ${e.message}`);
    throw e;
  }
}

// Validates iss and aud. aud may be a string or array in the token; both are handled.
// Pass null for either expected value to skip that check.
// Throws on mismatch.
function validateIssuedClaims(payload, expectedIssuer, expectedAudience) {
  try {
    if (expectedIssuer && payload.iss !== expectedIssuer) {
      throw new Error('Issuer mismatch');
    }
    if (expectedAudience) {
      const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!aud.includes(expectedAudience)) {
        throw new Error('Audience mismatch');
      }
    }
  } catch (e) {
    logger.error(`validateIssuedClaims: ${e.message}`);
    throw e;
  }
}

// Returns the JWT validation configuration object:
// {
//   expectedIssuer:   string|null — expected value of the iss claim, or null to skip
//   expectedAudience: string|null — expected value of the aud claim, or null to skip
// }
// Source from PM user variables, EdgeKV, a bundled config, or a subrequest.
// Pass null for either value to skip that check.
// Throws if configuration is unavailable.
function getJwtValidationConfig(request) {
  try {
    // PM user variables (pass null to skip a check):
    // return {
    //   expectedIssuer:   request.getVariable('PMUSER_JWT_ISSUER')   || null,
    //   expectedAudience: request.getVariable('PMUSER_JWT_AUDIENCE') || null,
    // };
    //
    // Bundled config:
    // return { expectedIssuer: 'https://idp.example.com', expectedAudience: 'my-api' };
    //
    // EdgeKV — make this function async:
    // const ekv = new EdgeKV({ namespace: 'auth', group: 'jwt-config' });
    // return await ekv.getJson({ item: 'validation' });
    throw new Error('getJwtValidationConfig: not implemented');
  } catch (e) {
    logger.error(`getJwtValidationConfig: ${e.message}`);
    throw e;
  }
}

export async function onClientRequest(request) {
  const authHeaders = request.getHeader('Authorization');
  if (!authHeaders || !authHeaders[0] || !authHeaders[0].startsWith('Bearer ')) {
    request.respondWith(401, { 'WWW-Authenticate': ['Bearer'] }, 'Unauthorized');
    return;
  }
  const token = authHeaders[0].slice('Bearer '.length);

  let verificationKey, jwtConfig;
  try {
    verificationKey = await getVerificationKey(request);
    jwtConfig = getJwtValidationConfig(request);
  } catch (e) {
    // Key or config failure is a configuration error, not a client error.
    logger.error(`onClientRequest: setup failed: ${e.message}`);
    request.respondWith(500, {}, 'Internal server error');
    return;
  }

  let payload;
  try {
    const result = await verifyJwtSignature(token, verificationKey.cryptoKey, verificationKey.algorithm);
    const nowSec = Math.floor(Date.now() / 1000);
    validateTimeClaims(result.payload, nowSec, 30); // 30-second clock skew tolerance
    validateIssuedClaims(result.payload, jwtConfig.expectedIssuer, jwtConfig.expectedAudience);
    payload = result.payload;
  } catch (e) {
    // Do not include e.message in the response body — avoid leaking implementation details.
    request.respondWith(401, {}, 'Unauthorized');
    return;
  }

  // Forward verified claims to origin as trusted headers.
  // Property Manager must strip these headers from inbound client requests
  // before this EdgeWorker runs, to prevent client forgery.
  if (payload.sub) {
    request.setHeader('X-Verified-Subject', [payload.sub]);
  }
}
```

**JWKS (dynamic key) variant.** Fetch the JSON Web Key Set from a JWKS endpoint via `httpRequest`, extract the `kid` from the JWT header, find the matching key object, and import it inside `getVerificationKey` using `crypto.subtle.importKey('jwk', jwkObject, ...)`. Cache the fetched key set in a module-level variable with a timestamp to avoid a subrequest on every request. The JWKS endpoint must be Akamai-delivered for `httpRequest` to reach it.

---

### Signed URL Token Validation

A signed URL embeds a JWT-like token directly in the URL — either as a path segment or as a query parameter — along with an expiry claim. The EdgeWorker verifies an HMAC-SHA256 signature over the token, validates the expiry, and strips the token before routing to origin. This is the dominant approach across the source corpus; RSA and ECDSA variants exist but follow the same structural pattern.

**Path-segment variant** (token at a fixed position in the path, e.g. `/token/rest/of/path`):

```javascript
import { crypto } from 'crypto';
import { base64url, TextEncoder } from 'encoding';
import { logger } from 'log';

// Returns the raw HMAC signing key material as an ArrayBuffer.
// The key is the shared secret used to sign URL tokens — commonly a 32-byte (256-bit)
// random value, often stored hex-encoded and decoded before use.
// Store in a PM user variable marked as secret. Do not store in EdgeKV.
// Throws if the key material is unavailable.
async function getSigningKeyMaterial(request) {
  try {
    // PM user variable (hex-encoded, must be marked as secret):
    // const hex = request.getVariable('PMUSER_URL_TOKEN_SECRET');
    // return base16.decode(hex, 'Uint8Array').buffer;
    throw new Error('getSigningKeyMaterial: not implemented');
  } catch (e) {
    logger.error(`getSigningKeyMaterial: ${e.message}`);
    throw e;
  }
}

// Returns the HMAC-SHA256 CryptoKey for URL token verification.
// Throws on import failure.
async function importSigningKey(request) {
  try {
    const keyMaterial = await getSigningKeyMaterial(request);
    return await crypto.subtle.importKey(
      'raw',
      keyMaterial,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
  } catch (e) {
    logger.error(`importSigningKey: ${e.message}`);
    throw e;
  }
}

// Splits path at TOKEN_SEGMENT_INDEX, extracts the token, and returns
// { token, strippedPath } where strippedPath is the path with the token segment removed.
// Throws if the token segment is absent.
function extractPathToken(path, tokenSegmentIndex) {
  try {
    const parts = path.split('/').filter(Boolean);
    if (parts.length <= tokenSegmentIndex) {
      throw new Error('Token segment absent from path');
    }
    const token = parts[tokenSegmentIndex];
    parts.splice(tokenSegmentIndex, 1);
    return { token, strippedPath: '/' + parts.join('/') };
  } catch (e) {
    logger.error(`extractPathToken: ${e.message}`);
    throw e;
  }
}

// Verifies the HMAC-SHA256 signature over `header.payload` and returns
// the decoded payload as a plain object.
// Throws if the token format is invalid or the signature does not verify.
async function verifyHmacToken(token, cryptoKey) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('Token must have three dot-separated parts');
    }
    const [encodedHeader, encodedPayload, encodedSig] = parts;

    const rawSig = base64url.decode(encodedSig, 'Uint8Array');
    const sigBuf = new Uint8Array(rawSig.length);
    sigBuf.set(rawSig);

    const valid = await crypto.subtle.verify(
      { name: 'HMAC' },
      cryptoKey,
      sigBuf.buffer,
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    );
    if (!valid) {
      throw new Error('Token signature verification failed');
    }
    return JSON.parse(base64url.decode(encodedPayload, 'String'));
  } catch (e) {
    logger.error(`verifyHmacToken: ${e.message}`);
    throw e;
  }
}

// Validates exp (required) and any path-binding claim in the payload.
// nowSec is Math.floor(Date.now() / 1000). toleranceSec absorbs clock skew.
// Throws if the token is expired or the path does not match.
function validateTokenClaims(payload, nowSec, toleranceSec) {
  try {
    if (!payload.exp) {
      throw new Error('Token missing exp claim');
    }
    if (nowSec >= payload.exp + toleranceSec) {
      throw new Error('Token expired');
    }
    // Additional claims (path prefix, IP binding, etc.) are validated here.
    // <!-- TODO: add domain-specific claim checks as required -->
  } catch (e) {
    logger.error(`validateTokenClaims: ${e.message}`);
    throw e;
  }
}

export async function onClientRequest(request) {
  // Token is at segment index 0: /token/rest/of/path
  const TOKEN_SEGMENT_INDEX = 0;

  let token, strippedPath;
  try {
    ({ token, strippedPath } = extractPathToken(request.path, TOKEN_SEGMENT_INDEX));
  } catch (e) {
    request.respondWith(400, {}, 'Bad request');
    return;
  }

  let cryptoKey;
  try {
    cryptoKey = await importSigningKey(request);
  } catch (e) {
    logger.error(`onClientRequest: key setup failed: ${e.message}`);
    request.respondWith(500, {}, 'Internal server error');
    return;
  }

  try {
    const payload = await verifyHmacToken(token, cryptoKey);
    const nowSec  = Math.floor(Date.now() / 1000);
    validateTokenClaims(payload, nowSec, 30);
  } catch (e) {
    request.respondWith(403, {}, 'Forbidden');
    return;
  }

  // Strip the token segment before routing to origin.
  request.route({ path: strippedPath });
}
```

**Query-parameter variant.** Replace `extractPathToken` with `URLSearchParams` extraction and use `request.route({ path: request.path, query: updatedParams.toString() })` after calling `urlParams.delete('token')` to strip the token from the forwarded query string.

---

### Outbound Token Generation & Injection

The EdgeWorker fetches an OAuth2 access token using the `client_credentials` grant and injects it into the outbound `Authorization` header before the request reaches the origin. The access token is cached in a module-level variable so that token fetches are amortised across requests on the same V8 context. Module-level state persists for the lifetime of the context, not for a single request.

```javascript
import { httpRequest } from 'http-request';
import URLSearchParams from 'url-search-params';
import { btoa } from 'encoding';
import { logger } from 'log';

// Module-level token cache. Persists across requests on the same V8 context.
let _cachedToken = null;
let _tokenExpiresAt = 0;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000; // refresh 1 minute before actual expiry

// Returns the token endpoint credentials object:
// {
//   tokenEndpoint: string — URL of the OAuth2 token endpoint
//   clientId:      string — OAuth2 client identifier
//   clientSecret:  string — OAuth2 client secret (must be kept secret)
// }
// Source from PM user variables, EdgeKV, a subrequest, or a bundled config.
// clientSecret must never be stored in the bundle or EdgeKV in production.
// Throws if any required value is absent.
function getTokenCredentials(request) {
  try {
    // PM user variables (clientSecret must be marked as secret in Property Manager):
    // return {
    //   tokenEndpoint: request.getVariable('PMUSER_TOKEN_ENDPOINT'),
    //   clientId:      request.getVariable('PMUSER_CLIENT_ID'),
    //   clientSecret:  request.getVariable('PMUSER_CLIENT_SECRET'),
    // };
    //
    // EdgeKV (public values) + PM variable (secret) — make this function async:
    // const ekv = new EdgeKV({ namespace: 'auth', group: 'oauth-config' });
    // const config = await ekv.getJson({ item: 'client' });
    // return { ...config, clientSecret: request.getVariable('PMUSER_CLIENT_SECRET') };
    throw new Error('getTokenCredentials: not implemented');
  } catch (e) {
    logger.error(`getTokenCredentials: ${e.message}`);
    throw e;
  }
}

// Fetches a new access token from the token endpoint using client_credentials.
// Returns { accessToken, tokenType, expiresIn }.
// Throws on non-200 response or network error.
async function fetchClientCredentialsToken(credentials) {
  try {
    const basicAuth = btoa(`${credentials.clientId}:${credentials.clientSecret}`);
    const resp = await httpRequest(credentials.tokenEndpoint, {
      method:  'POST',
      headers: {
        'Authorization':  [`Basic ${basicAuth}`],
        'Content-Type':   ['application/x-www-form-urlencoded'],
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }).toString(),
    });
    if (resp.status !== 200) {
      throw new Error(`Token endpoint returned HTTP ${resp.status}`);
    }
    const data = await resp.json();
    return {
      accessToken: data.access_token,
      tokenType:   data.token_type || 'Bearer',
      expiresIn:   data.expires_in,
    };
  } catch (e) {
    logger.error(`fetchClientCredentialsToken: ${e.message}`);
    throw e;
  }
}

// Returns a valid access token string, using the module-level cache when possible.
// Throws if the token endpoint is unreachable or returns an error.
async function getAccessToken(request) {
  try {
    const now = Date.now();
    if (_cachedToken && now < _tokenExpiresAt) {
      logger.debug('getAccessToken: returning cached token');
      return _cachedToken;
    }
    const credentials = getTokenCredentials(request);
    const { accessToken, tokenType, expiresIn } = await fetchClientCredentialsToken(credentials);
    _cachedToken    = `${tokenType} ${accessToken}`;
    _tokenExpiresAt = now + (expiresIn * 1000) - TOKEN_REFRESH_BUFFER_MS;
    logger.info('getAccessToken: fetched new token');
    return _cachedToken;
  } catch (e) {
    logger.error(`getAccessToken: ${e.message}`);
    throw e;
  }
}

export async function onOriginRequest(request) {
  try {
    const token = await getAccessToken(request);
    request.setHeader('Authorization', [token]);
  } catch (e) {
    // Log and continue — let origin handle the unauthenticated request rather
    // than silently blocking it. Adjust to respondWith(503, ...) if the origin
    // cannot serve unauthenticated requests.
    logger.warn(`onOriginRequest: token injection failed: ${e.message}`);
  }
}
```

For JWT-assertion grants (e.g. Google service accounts), replace `fetchClientCredentialsToken` with a function that builds a signed JWT using `crypto.subtle.sign` with `RSASSA-PKCS1-v1_5` + SHA-256, then POSTs it as the `assertion` parameter with `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`.

---

### Session Cookie Gate

Checks for a named session cookie and redirects unauthenticated users to a login page. The original URL is encoded as a return parameter so the login flow can redirect back after authentication. If the session cookie contains a JWT, apply the signature and claims validation from the JWT Bearer Validation pattern before passing the request through.

```javascript
import { Cookies } from 'cookies';
import { logger } from 'log';

// Returns the session cookie value, or null if absent.
// Throws on unexpected errors accessing request headers.
function readSessionCookie(request, cookieName) {
  try {
    const cookieHeader = request.getHeader('Cookie');
    if (!cookieHeader || !cookieHeader[0]) {
      return null;
    }
    return new Cookies(cookieHeader).get(cookieName) || null;
  } catch (e) {
    logger.error(`readSessionCookie: ${e.message}`);
    throw e;
  }
}

// Returns the base URL of the login page as a string (without query parameters),
// e.g. "https://example.com/login" or "https://auth.example.com/signin".
// The return_to parameter will be appended by buildLoginRedirectUrl.
// Source from PM user variables, EdgeKV, a subrequest, or a bundled constant.
// Throws if the value is unavailable.
function getLoginBaseUrl(request) {
  try {
    // PM user variable:
    // return request.getVariable('PMUSER_LOGIN_URL');
    //
    // Bundled constant:
    // return 'https://login.example.com/signin';
    //
    // EdgeKV — make this function async:
    // const ekv = new EdgeKV({ namespace: 'auth', group: 'config' });
    // return await ekv.getText({ item: 'login-url' });
    throw new Error('getLoginBaseUrl: not implemented');
  } catch (e) {
    logger.error(`getLoginBaseUrl: ${e.message}`);
    throw e;
  }
}

// Returns the full login redirect URL with the original URL encoded as a return parameter.
// Throws if the login base URL is not configured.
function buildLoginRedirectUrl(request) {
  try {
    const loginBase   = getLoginBaseUrl(request);
    const originalUrl = encodeURIComponent(`${request.scheme}://${request.host}${request.url}`);
    return `${loginBase}?return_to=${originalUrl}`;
  } catch (e) {
    logger.error(`buildLoginRedirectUrl: ${e.message}`);
    throw e;
  }
}

export function onClientRequest(request) {
  // <!-- TODO: set the cookie name used by your session system -->
  const SESSION_COOKIE_NAME = 'session';

  let sessionValue;
  try {
    sessionValue = readSessionCookie(request, SESSION_COOKIE_NAME);
  } catch (e) {
    request.respondWith(500, {}, 'Internal server error');
    return;
  }

  if (!sessionValue) {
    let loginUrl;
    try {
      loginUrl = buildLoginRedirectUrl(request);
    } catch (e) {
      request.respondWith(500, {}, 'Internal server error');
      return;
    }
    request.respondWith(302, { 'Location': [loginUrl], 'Cache-Control': ['no-store'] }, '');
    return;
  }

  // Session cookie is present. If it is a JWT, verify it here using `getVerificationKey`
  // and `verifyJwtSignature` from the JWT Bearer Validation pattern before allowing the
  // request through.
  logger.debug('onClientRequest: session cookie present, passing through');
}
```

---

### mTLS Certificate Validation

Validates client certificate fields to enforce mutual TLS. All certificate data flows into the EdgeWorker through Property Manager user variables populated by the PM "Forward Client Certificate" behavior — there is no native `request.clientCert` object. If the PM behavior is not configured, all variables below are empty and `validateCertAttributes` will deny every request.

```javascript
import { logger } from 'log';

// Returns { cn, issuer, status, serial } from PM user variables.
// All values may be null or empty if Property Manager has not been configured
// to populate them via the "Forward Client Certificate" behavior.
// Throws on unexpected errors.
function readCertAttributes(request) {
  try {
    return {
      cn:     request.getVariable('PMUSER_CERT_CN'),
      issuer: request.getVariable('PMUSER_CERT_ISSUER'),
      status: request.getVariable('PMUSER_CERT_STATUS'),
      serial: request.getVariable('PMUSER_CERT_SERIAL'),
    };
  } catch (e) {
    logger.error(`readCertAttributes: ${e.message}`);
    throw e;
  }
}

// Validates cert status and presence of required fields.
// Throws with a descriptive message on any failure.
function validateCertAttributes(attrs) {
  try {
    if (!attrs.cn) {
      throw new Error('Client certificate CN absent');
    }
    if (attrs.status !== 'ok') {
      throw new Error(`Certificate status not ok: ${attrs.status}`);
    }
    // Add issuer and serial allowlist checks here as required.
    // <!-- TODO: compare attrs.issuer against expected issuer (case-insensitive) -->
    // <!-- TODO: compare attrs.serial against allowlist if needed -->
  } catch (e) {
    logger.error(`validateCertAttributes: ${e.message}`);
    throw e;
  }
}

// Forwards certificate identity to the origin as trusted request headers.
// Property Manager must strip these headers from inbound client requests
// before the EdgeWorker runs, to prevent forgery.
function forwardCertIdentity(request, attrs) {
  try {
    request.setHeader('X-Client-CN',     [attrs.cn]);
    request.setHeader('X-Client-Issuer', [attrs.issuer || '']);
    request.setHeader('X-Client-Serial', [attrs.serial || '']);
  } catch (e) {
    logger.error(`forwardCertIdentity: ${e.message}`);
    throw e;
  }
}

export function onClientRequest(request) {
  let attrs;
  try {
    attrs = readCertAttributes(request);
    validateCertAttributes(attrs);
  } catch (e) {
    request.respondWith(403, {}, 'Forbidden');
    return;
  }

  forwardCertIdentity(request, attrs);
}
```

For EdgeKV-backed certificate allowlists (e.g. per-client issuer and routing rules keyed by CN), add an async lookup using `new EdgeKV({ namespace, group })` and `edgeKv.getJson({ item: attrs.cn, default_value: null })` inside `validateCertAttributes`, and make both the stub and `onClientRequest` async.

## Required Akamai Configuration

- **`crypto` module**: available in EdgeWorkers without additional configuration. Import `crypto` and `pem2ab` from `'crypto'`; import `base64url`, `base16`, `TextEncoder`, `btoa`, and `atob` from `'encoding'`.

- **OIDC draft**: do not deploy the OIDC sketch until authoritative documentation establishes ID-token validation, runtime secret access, and the metadata required for cookies set by `request.respondWith()`.

- **IdP and JWKS endpoint delivery** (OIDC and JWKS variant): `httpRequest` subrequests must target Akamai-delivered hostnames. If the IdP token endpoint or JWKS endpoint is not already Akamai-fronted, configure it as a proxy origin in Property Manager.

- **Secret storage**: EdgeKV and code bundles are not secret stores. <!-- TODO: document an authoritative runtime-accessible secret mechanism. -->

- **Strip inbound trust headers**: for any header the EdgeWorker adds to a verified request (e.g. `X-Verified-Subject`, `X-Client-CN`), add a PM "Modify Incoming Request Header" behavior to strip the same header name from inbound client requests, so clients cannot forge it.

- **PM "Forward Client Certificate" behavior** (mTLS pattern): must be enabled and configured to populate the PMUSER variables read by `readCertAttributes`. Without this behavior, all cert variables are empty and every request is denied.

- **Property Manager rule scoping**: activate the EdgeWorker only on the paths that require authentication. Avoid running auth logic on public assets to preserve performance.

## Constraints & Resource Limits

- **`crypto.subtle` operations are async**: all `importKey`, `verify`, and `sign` calls return Promises. Every handler that uses them must be `async` and `await` each call.

- **`httpRequest` targets must be Akamai-delivered**: subrequests (OIDC token exchange, JWKS fetch, client_credentials token fetch) can only reach hostnames that are delivered through Akamai. Requests to non-Akamai-fronted external endpoints will fail.

- **Subrequest chaining consumes the wall-clock budget**: every handler runs under a wall-clock limit that varies by resource tier. Chaining multiple `httpRequest` calls (e.g. an OIDC code exchange followed by a JWKS fetch) consumes that budget quickly. Avoid unnecessary sequential subrequests and parallelise with `Promise.all` where the calls are independent.

- **Module-level state is per V8 context**: variables declared at module scope (such as the token cache in Outbound Token Generation) persist across requests on the same V8 context instance. This is intentional for caching, but a poisoned or revoked token persists in cache until the context is recycled or the TTL expires.

- **EdgeKV reads are subrequests**: EdgeKV `getJson` and `getText` calls consume wall-clock time like `httpRequest`. Treat them as latency-sensitive operations and use in-memory caching (module-level `Map` with a TTL) when the same key is read on many requests.

- **EC keys (P-256) are more performant than RSA**: `ECDSA` key import and `verify` have lower CPU overhead than `RSASSA-PKCS1-v1_5`. Prefer ES256 over RS256 when the issuer supports it.

## Common Pitfalls

- **`Uint8Array` view vs. `ArrayBuffer` in `crypto.subtle.verify`**: `base64url.decode(sig, 'Uint8Array')` returns a typed array view of a shared buffer. `crypto.subtle.verify` requires an `ArrayBuffer` with exclusive ownership. Copy the view to a new buffer before passing it: `const buf = new Uint8Array(view.length); buf.set(view); use(buf.buffer)`. Passing the view's `.buffer` directly may verify correctly or silently fail depending on the underlying allocation.

- **`aud` claim: string vs. array**: RFC 7519 allows `aud` to be either a string or an array of strings. Comparing with `===` against a string silently fails for all tokens where the issuer serialized `aud` as an array. Always normalize: `const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud]`.

- **`exp` and `nbf` are Unix seconds; `Date.now()` is milliseconds**: comparing `payload.exp < Date.now()` instead of `payload.exp < Date.now() / 1000` silently accepts all tokens as valid (exp is always less than a millisecond timestamp in the year 33658). Normalize with `Math.floor(Date.now() / 1000)`.

- **Clock skew in expiry checks**: edge server clocks are synchronised but may differ from the token issuer's clock by a few seconds. Add a small tolerance (e.g. 30 seconds) when evaluating `exp` and `nbf` to avoid spurious rejections on freshly-issued or about-to-expire tokens.

- **OIDC draft is incomplete**: decoding an `id_token` is not validation. Do not use the sketch to authorize requests.

- **mTLS PMUSER variables are empty if PM behavior is absent**: if the Property Manager "Forward Client Certificate" behavior is not configured, `readCertAttributes` returns all-null values and `validateCertAttributes` throws on `attrs.cn` being absent, resulting in 403 for every request. Confirm PM configuration before deploying the mTLS pattern.

- **Running auth in `onOriginRequest`**: this handler fires only on cache miss. If content is cacheable, a cached response bypasses auth on subsequent requests. Always gate authentication in `onClientRequest` unless you specifically intend to gate only on cache misses.

## See Also

https://techdocs.akamai.com/edgeworkers/docs/crypto
https://techdocs.akamai.com/edgeworkers/docs/encoding
https://techdocs.akamai.com/edgeworkers/docs/cookies
https://techdocs.akamai.com/edgeworkers/docs/http-request
https://techdocs.akamai.com/edgeworkers/docs/create-response
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/authentication/jwt
https://github.com/akamai/edgeworkers-examples/tree/master/edgecompute/examples/traffic-routing/redirect-unauthenticated
