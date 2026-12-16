# Customer-Managed Databases: MySQL, PostgreSQL, Redis

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/query-relational-databases-postgresql
https://techdocs.akamai.com/akamai-functions/docs/query-relational-databases-mysql
https://spinframework.dev/v4/rdbms-storage
-->

## Applies When

User wants to read and write customer-managed MySQL, PostgreSQL, or Redis.

## Overview

Spin provides MySQL, PostgreSQL, and outbound Redis clients. The customer hosts the database;
Akamai Functions only connects to it. The operations are `open`, `query`, and `execute` (MySQL
does not return a modified row count). In the Rust SDK (`spin-sdk` 7) both the PostgreSQL and the
MySQL interfaces are async.

| Store | Hosting options | Typical use |
|-------|-----------------|-------------|
| MySQL | Linode DBaaS MySQL or any reachable MySQL | Relational data with a managed Akamai option |
| PostgreSQL | Self-managed or third-party (not yet Linode DBaaS) | Relational data |
| Redis | Self-managed or third-party | Counters, sessions, rate limits, caching, pub/sub publishing |

## Components and Routes

- Only the component that talks to the database gets its connection string variable and its
  `allowed_outbound_hosts` entry.
- Open one connection per request inside the handler; instances do not persist between requests.
- Keep SQL in constants and pass values as parameters.

## Code Pattern

Rust (`spin-sdk` 7), PostgreSQL:

```rust
use spin_sdk::pg::{Connection, ParameterValue};
use spin_sdk::variables;

async fn product_name(id: &str) -> anyhow::Result<Option<String>> {
    let address = variables::get("pg_connection_string").await?;
    let connection = Connection::open(&address).await?;
    let mut rows = connection
        .query("SELECT name FROM products WHERE id = $1", &[ParameterValue::Str(id.to_owned())])
        .await?;
    let name = match rows.next().await {
        Some(row) => Some(
            row.get::<String>("name")
                .ok_or_else(|| anyhow::anyhow!("missing or non-text name column"))?,
        ),
        None => None,
    };
    rows.result().await?; // check whether the row stream ended with an error
    Ok(name)
}
```

`Row::get` returns `None` both for a missing column and for a failed conversion.

Rust MySQL has the same async shape: `spin_sdk::mysql::Connection::open(&address).await?`, then
`connection.query("SELECT id, name FROM pets WHERE id = ?", [id.into()]).await?`, reading rows
with `next().await` and `row.get::<T>("column")`, and finishing with `result().await?`.

JavaScript, from the techdocs PostgreSQL tutorial (`@spinframework/spin-postgres`,
`@spinframework/spin-variables`). Check the installed package's types and `await` calls that
return promises.

```javascript
import * as Variables from '@spinframework/spin-variables';
import * as Postgres from '@spinframework/spin-postgres';

const SQL_READ_BY_ID = 'SELECT Id, Name, Price FROM Products WHERE Id = $1';

function readProductById(id) {
  const connection = Postgres.open(Variables.get('pg_connection_string'));
  const result = connection.query(SQL_READ_BY_ID, [id]);
  if (result.rows.length === 0) return new Response(null, { status: 404 });
  const row = result.rows[0];
  return new Response(JSON.stringify({ id: row['id'], name: row['name'], price: row['price'] }), {
    headers: { 'content-type': 'application/json' },
  });
}
```

MySQL in JavaScript uses `@spinframework/spin-mysql`; Redis uses `@spinframework/spin-redis`
(`Redis.open(address)`, then `get`, `set`, `incr`, `publish`).

## Required Configuration

```toml
[variables]
pg_connection_string = { required = true }

[component.products]
allowed_outbound_hosts = ["postgres://db.example.com:5432"]

[component.products.variables]
pg_connection_string = "{{ pg_connection_string }}"
```

- Schemes and ports: `postgres://host:5432`, `mysql://host:3306`, `redis://host:6379`. Include the
  port explicitly.
- Locally: the user writes a test database connection string to
  `.spin-local-secrets/pg_connection_string`; pass
  `--variable pg_connection_string=@.spin-local-secrets/pg_connection_string` (see
  `../project-layout.md`).
- Deploy: supply the connection string through a variables file.
- The user provisions the database, schema, network access, and credentials.

## Constraints & Resource Limits

- The app runs in many regions; a single-region database adds round-trip latency for distant
  users. Cache read-mostly data in Functions KV where staleness is acceptable.
- Every request opens a new connection. Size database connection limits accordingly.
- Handler duration is limited; fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits.

## Common Pitfalls

- String-built SQL. Always use parameters.
- Omitting the port or scheme from `allowed_outbound_hosts`.
- Connection strings in `spin.toml` defaults, source, or logs.
- PostgreSQL range-contains (`<@`) with a parameter on the left needs a type annotation, for
  example `$1::int4 <@ reign`.
- HTTP tests against a production database. Use a test instance, or unit tests with fakes when
  the project has unit tests; otherwise report the database calls as untested risks.

## See Also

- https://spinframework.dev/v4/rdbms-storage
- https://techdocs.akamai.com/akamai-functions/docs/query-relational-databases-postgresql
- https://techdocs.akamai.com/akamai-functions/docs/query-relational-databases-mysql
- https://techdocs.akamai.com/akamai-functions/docs/build-a-supabase-cache-proxy
- https://github.com/spinframework/spin-rust-sdk/tree/main/examples/postgres
