# NEB-70 verification

Run the isolated verification suite from the repository root:

```powershell
$env:BID_P95_MS = '300'
$env:BID_P99_MS = '300'
npm run auction:neb70
```

The SRS bid-latency limit is 300 ms. The approved test policy applies it to both
p95 and p99. The runner creates an isolated
PostgreSQL and RabbitMQ Compose project, applies the Auction migration, runs the
PostgreSQL/RabbitMQ integration tests sequentially, builds and restarts the real
Auction process, then runs k6 in Docker. It seeds 3,000 independent auctions for
the throughput scenario and one separate auction for contention. Docker
containers and their temporary storage are removed on completion.

k6 checks one-minute throughput of at least 3,000 accepted bids, error rate
below 1%, and the approved p95/p99 limits. The same-auction scenario sends 100
requests per second; the multiple-auction scenario sends 50 requests per second
to distinct auctions in the following minute. A timestamped JSON report with
the measured k6 metrics is written to this directory after the run, including a
failing threshold result. A failing threshold makes the command fail and must
be investigated before reporting NEB-70 complete.

The process restart integration test stops the Auction service before a
near-end auction deadline, restarts it after the deadline, and verifies one
settlement and its expected outbox events. It also restarts the service again
to check that settlement is not duplicated.
