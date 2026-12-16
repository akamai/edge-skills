# Scheduled Tasks with Cron Jobs (Tech Preview)

<!-- Docs:
https://techdocs.akamai.com/akamai-functions/docs/schedule-tasks-with-cron-jobs-in-spin
https://techdocs.akamai.com/akamai-functions/docs/aka-command-reference
-->

## Applies When

User wants to invoke an app endpoint on a schedule with cron jobs (Tech Preview).

## Overview

`spin aka cron` makes the platform send an HTTP request to a path of a deployed app on a crontab
schedule. There is no cron trigger in `spin.toml`; the job is an ordinary HTTP route. Cron support
is Tech Preview and the CLI labels it `UNSTABLE`. Tell the user before building on it.

Typical jobs: polling an API, syncing data into Functions KV, cleaning up stale records, sending
scheduled notifications.

## Components and Routes

- Add a dedicated route such as `/jobs/<job-name>`. The techdocs example handles `GET`.
- The job endpoint must be idempotent and safe to call at any time: the app URL is public, and a
  job may run late or more than once.
- Log a start and finish line with a timestamp so runs are visible in `spin aka logs`.
- Keep each run within the handler duration limit. Split large work into batches across runs,
  storing a cursor in KV.

## Code Pattern

JavaScript, based on the techdocs cron tutorial:

```javascript
import { AutoRouter } from 'itty-router';

const router = AutoRouter();

router.get('/jobs/sync', async () => {
  const startedAt = new Date().toISOString();
  console.log(`sync started at ${startedAt}`);
  // TODO: perform the idempotent job, for example refresh cached data in Functions KV.
  console.log(`sync finished at ${new Date().toISOString()}`);
  return new Response('ok', { status: 200 });
});

addEventListener('fetch', (event) => {
  event.respondWith(router.fetch(event.request));
});
```

## Required Configuration

After the app is deployed and the user approves (see `../management.md`):

```shell
spin aka cron create --account-name <account> --app-name <app> \
  --schedule "*/15 * * * *" --path-and-query "/jobs/sync" --name sync-every-15m
spin aka cron list --account-name <account> --app-name <app>
```

To remove a job, give the user
`spin aka cron delete --account-name <account> --app-name <app> sync-every-15m` to run in their
own terminal.

- Schedules use standard crontab syntax in UTC, including steps (`*/12`), lists, and ranges.
- Each schedule and path pair must be unique within an app.
- Cron jobs belong to the app; deleting a job does not delete the app.
- Test locally by calling the route with `curl` against `spin up`; there is no local scheduler.

## Constraints & Resource Limits

- Tech Preview: behavior and CLI flags may change.
- Each run is an HTTP request and is subject to the handler duration limit; fetch
  https://techdocs.akamai.com/akamai-functions/docs/quotas-and-limits.

## Common Pitfalls

- Local time instead of UTC in the schedule.
- Non-idempotent jobs that double-apply when invoked twice or by an outside caller.
- Secrets in `--path-and-query`: the value is visible to every account member in `cron list`. If
  the endpoint must be protected, discuss the trade-off with the user before choosing this.
- Frequent jobs that write to KV on every run can exhaust the KV write rate.

## See Also

- https://techdocs.akamai.com/akamai-functions/docs/schedule-tasks-with-cron-jobs-in-spin
- https://techdocs.akamai.com/akamai-functions/docs/aka-command-reference
