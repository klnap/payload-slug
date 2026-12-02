# Performance

These measurements describe one local Payload application and workload. They are evidence about this fixture, not latency guarantees. Database state, host load, network path, Payload hooks, custom slugifiers, and application configuration all affect results.

## Production preview endpoint

The exact installed `@klnap/payload-slug@0.2.9` tarball was tested through authenticated HTTP requests to a production-built Next.js/Payload fixture. The fixture used Next.js 16.4.6 and Payload 3.94.1. Requests went over loopback TCP to `POST /api/payload-slug/slugify`. Five warm-up requests preceded 40 measured sequential requests for each case. Ten additional batches each sent eight concurrent requests. Response status and slug value were checked. A temporary fixture wrapper measured handler duration and SQL statements separately from end-to-end HTTP latency; it did not change the package.

| Scenario     |            HTTP median/p95 | Handler median/p95 |             SQL |
| ------------ | -------------------------: | -----------------: | --------------: |
| New EN       |              7.67/13.00 ms |       0.55/1.25 ms |               0 |
| New FR       |               7.35/8.79 ms |       0.57/0.76 ms |               0 |
| Existing EN  |              9.28/13.61 ms |       2.37/2.99 ms |               1 |
| Existing FR  |              8.08/10.46 ms |       2.01/2.38 ms |               1 |
| Concurrent 8 | 34.26/68.89 ms per request |       0.70/2.71 ms | 0–1 per request |

“New” and “existing” refer to whether the preview request included an existing document ID. The concurrent case contains 80 requests in ten batches; its HTTP figures are per-request latency across those batches. Handler and SQL figures are measured inside the fixture and should not be read as HTTP latency. The original HTTP run did not retain a host-load sample or the server's Node version, so those values are unknown. It ran on the same WSL2 x86_64 host class described below, but its latency should not be directly compared with the later native/plugin runs.

## Matched native and plugin workload

Three matched runs compared Payload's native slug field with this plugin on PostgreSQL 16. Both fields used the same deterministic locale-aware `slugify` callback, localized title and slug, draft/version setup, database adapter, and mutation inputs. The native collection also had a hidden localized `slugMode` select with the same default and options as the plugin, matching its persisted column and Auto/Manual values. Each run started with an empty disposable database, created 40 baseline documents in each collection, performed five warm-ups, then collected 40 samples per case. Native and plugin operations were interleaved in alternating order. Update setup occurred before timing. SQL counters were reset immediately before each measured operation. The preview case measured the plugin's server handler directly, not HTTP.

Environment: Bun 1.4.4, embedded Node.js 26.3.0, PostgreSQL 16 in a local disposable container, WSL2 Linux x86_64, Intel Core i3-10105 (4 cores/8 threads), 8 exposed CPUs and 6.8 GiB exposed RAM. Before runs 1/2/3, one-minute load averages were 0.25/0.25/0.32, five-minute averages 0.95/0.87/0.84, and fifteen-minute averages 2.83/2.74/2.66. Low-activity unrelated browser and Next server processes were present. These are local results under light but non-isolated host activity.

The table below gives the median of each run's median and p95, followed by the range across the three runs. Values are milliseconds; every run collected 40 samples per case.

| Operation             | Native median [run range] | Plugin median [run range] | Native p95 [run range] | Plugin p95 [run range] | SQL, native/plugin |
| --------------------- | ------------------------: | ------------------------: | ---------------------: | ---------------------: | -----------------: |
| Automatic create      |         9.68 [8.60–10.43] |         9.52 [8.52–10.43] |    17.53 [12.55–17.78] |    14.50 [13.63–16.22] |              9 / 9 |
| Manual create         |        10.24 [8.52–10.44] |          9.87 [8.61–9.96] |    13.19 [13.19–16.47] |    12.38 [12.06–15.61] |              9 / 9 |
| Metadata-only update  |       16.56 [14.29–17.15] |       17.08 [13.58–17.10] |    22.63 [19.19–24.06] |    22.50 [22.06–24.79] |            14 / 14 |
| Source update         |       16.71 [13.45–16.94] |       17.00 [13.67–17.15] |    26.95 [21.38–28.22] |    23.58 [20.55–25.92] |            14 / 14 |
| Explicit regeneration |       15.74 [13.51–16.88] |       16.52 [13.47–16.74] |    23.62 [22.04–24.17] |    21.70 [21.24–23.38] |            14 / 14 |
| Localized create (FR) |        10.17 [8.37–10.58] |         9.65 [8.24–10.35] |    13.39 [13.02–13.70] |    14.43 [13.45–14.80] |              9 / 9 |

Paired plugin-minus-native deltas for each run show the direction of the difference. Negative values mean the plugin measurement was faster in that run. Changing signs and small median differences do not show systematic plugin overhead.

| Operation             | Median delta, runs 1/2/3 | p95 delta, runs 1/2/3 | SQL, native/plugin |
| --------------------- | -----------------------: | --------------------: | -----------------: |
| Automatic create      |     0.00 / -0.16 / -0.08 | -1.56 / -3.03 / +1.08 |              9 / 9 |
| Manual create         |    -0.48 / -0.37 / +0.09 | -0.81 / -0.86 / -1.13 |              9 / 9 |
| Metadata-only update  |    -0.05 / +0.52 / -0.71 | -0.57 / -1.56 / +5.60 |            14 / 14 |
| Source update         |    +0.06 / +0.44 / +0.22 | +2.20 / -2.30 / -6.40 |            14 / 14 |
| Explicit regeneration |    -0.14 / +0.78 / -0.04 | -0.34 / -2.38 / -0.79 |            14 / 14 |
| Localized create (FR) |    -0.23 / -0.52 / -0.13 | +1.41 / +1.10 / +0.06 |              9 / 9 |

Plugin preview handler measurements across the three runs were:

| Run |  Median |     p95 |
| --- | ------: | ------: |
| 1   | 2.33 ms | 3.10 ms |
| 2   | 3.28 ms | 4.90 ms |
| 3   | 2.68 ms | 3.37 ms |

RSS and heap were sampled every ten measurement rounds. Across runs, RSS was approximately 178–186 MiB and heap 32–35 MiB, without a monotonic increase across the measured batches. The sample is a short stabilization check, not a long-duration leak test.

All matched cases used the same median SQL statement count: 9 for creates and 14 for updates. This says the plugin added no measured statements in these operations; it does not imply zero CPU or latency overhead. Median deltas were within 0.78 ms across cases and runs. Some p95 deltas were larger but changed direction across equivalent runs and operations; no reproducible plugin-specific latency regression was observed.

## Reproducing the matched benchmark

Run only against a disposable PostgreSQL 16 database. The script builds Payload schemas and creates test documents. It compares the checked-out source package build in `dist` with the native Payload field; it does not benchmark HTTP.

```bash
bun run build
docker run --detach --name payload-slug-benchmark-pg \
  --publish 127.0.0.1:55452:5432 \
  --env POSTGRES_USER=slugtest \
  --env POSTGRES_PASSWORD=slugtest \
  --env POSTGRES_DB=slugtest \
  postgres:16-alpine

# Wait until `docker exec payload-slug-benchmark-pg pg_isready -U slugtest -d slugtest` succeeds.
for run in 1 2 3; do
  docker exec payload-slug-benchmark-pg \
    psql -U slugtest -d postgres \
    -c 'DROP DATABASE slugtest WITH (FORCE)'
  docker exec payload-slug-benchmark-pg \
    psql -U slugtest -d postgres \
    -c 'CREATE DATABASE slugtest'
  PAYLOAD_TEST_POSTGRES_URL='postgres://slugtest:slugtest@127.0.0.1:55452/slugtest' \
    bun scripts/benchmark-slug.ts > "/tmp/payload-slug-benchmark-${run}.log"
done

docker stop payload-slug-benchmark-pg
docker rm payload-slug-benchmark-pg
```

The script prints schema and Payload startup messages before its JSON result. Keep the output as a log or extract the JSON object beginning at `"runtime"` when analyzing results. The HTTP table above came from a temporary instrumented production fixture; the instrumentation and one-off request runner were not retained in the repository, so that exact HTTP measurement is not a standalone repo command.

## Interpretation

Slug generation is small relative to a Payload document mutation, which also runs collection hooks, validation, version handling, and database work. The native/plugin comparison helps isolate the field behavior in this fixture, while still including Payload's operation overhead. Applications should benchmark their own hooks, adapters, payload sizes, custom slugifiers, and deployment network path before using these figures for capacity planning.
