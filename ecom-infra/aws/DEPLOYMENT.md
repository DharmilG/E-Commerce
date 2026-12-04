# Deployment runbook — one small AWS instance (inf-011)

> **Status: PLANNED ONLY.** This document is the runbook and the config that
> supports it. No instance was started, no Terraform apply was run, no image was
> built/pushed/tagged, no DNS or certificate was created, and no secret was
> written anywhere. Every command below is for the **joint learning exercise
> later**. Prices are indicative as of **2026-11-26** and **must be confirmed in
> the AWS console / pricing API at purchase time** (see §2.2 and §12).

## 1. What is being chosen, and why

The platform is ~18 containers: the existing local harness containers
(Postgres, Redis, Mongo + its replica-set init, Kafka, LocalStack, Mailpit),
eleven pinned application images from `VERSIONS.env`, and the `nginx/nginx.conf`
edge. The cheapest *credible* real host is therefore **one 4 GB Linux instance
running all of them under Docker Compose**, with the existing Nginx config as
the only public entry point.

Rejected alternatives, with the reason recorded at the decision:

| Rejected | Why it lost |
|---|---|
| Lightsail 512 MB / 1 GB bundles ($5 / $7 list with IPv4) | Mongo + Kafka + Postgres + eleven Node/Next processes do not fit in 1 GB; swapping would make the instance useless rather than cheap. |
| EC2 `t3.micro` (1 GB) | Same memory wall, plus EBS, public IPv4 and egress are billed separately — so it is neither free-floor nor sufficient. |
| One instance per tier / RDS + DocumentDB + MSK | Correct architecture, wrong price for a learning environment; see §2.3. |
| ECS Fargate | ~10× the monthly bill before data transfer; deferred explicitly (§2.3). |
| Kubernetes / EKS | A control-plane bill and an operational load that teach nothing about this polyrepo's seams. |
| Secrets in `.env` files on the instance | A secret on disk is a secret in a backup, a git commit and a shell history. SSM Parameter Store keeps values out of all three; the residual `docker inspect` exposure is handled in §4. |

Accepted trade-off: **no high availability**. One instance is a single point of
failure. That is intentional here — recovery is a versioned pin plus a restore
drill (§10), not a second AZ.

## 2. Host decision

### 2.1 Lightsail vs EC2 `t3.micro`

| Option | Shape | Indicative list price | Caveats (verify at purchase) |
|---|---|---|---|
| **Lightsail 4 GB (recommended)** | 2 vCPU, 4 GB RAM, 80 GB SSD, ~4 TB transfer | **~$24/mo** with public IPv4 (~$20/mo IPv6-only) | In **ap-southeast-2 (Sydney) transfer allowance is halved** (~2 TB). Bundle price includes the instance, SSD and transfer; snapshots are extra. |
| Lightsail 2 GB | 2 vCPU, 2 GB RAM, 60 GB SSD, ~3 TB transfer | ~$12/mo with IPv4 | Only credible if Kafka/LocalStack/Mailpit are removed from the real deploy. This runbook keeps all services, so 2 GB is the floor, not the target. |
| EC2 `t3.micro` On-Demand | 2 vCPU, 1 GB RAM, EBS extra | ~$0.0104/hr in `us-east-1` (~$7.59/mo), ~$0.013/hr in `ap-southeast-2` (~$9.5/mo) | **1 GB is not enough.** Add EBS (~$2–4/mo for 30–40 GB gp3), public IPv4 (~$0.005/hr ≈ $3.65/mo, verify the account's exemption), and egress. No bundle, no snapshot. |
| EC2 `t3.medium` On-Demand (nearest RAM equivalent to the recommendation) | 2 vCPU, 4 GB RAM, EBS extra | ~$0.0416/hr (~$30/mo) + storage + IPv4 + egress ≈ **$36–45/mo** | More flexible IAM/VPC integration than Lightsail, but strictly more expensive for a single box. |

**Free-tier caveat — do not assume it.** The classic 750 hours/month of
`t2.micro`/`t3.micro` for 12 months applied to accounts created **before
2025-07-15**. Newer accounts receive credits instead of free micro hours, and
there is no permanent EC2 free tier. Confirm the account's actual eligibility
in the Billing → Free Tier page before counting any of it. A free `t3.micro`
still cannot host this stack, so the free tier only offsets an instance that is
not usable for the real deployment.

Lightsail also advertises a short introductory free trial for new customers;
treat it as a one-off discount, never as the steady-state cost.

### 2.2 Cost table (indicative, 730 h/month, ap-southeast-2 unless noted)

| Line item | Indicative monthly | Verification caveat |
|---|---|---|
| Lightsail 4 GB Linux bundle (2 vCPU / 4 GB / 80 GB) | **$24** | Confirm the bundle row for **Sydney** at purchase; IPv6-only variants are cheaper but need a tunnel/proxy for a public web origin. |
| Static (dedicated) IP | usually included with the bundle; ~$3.65 if attached as a separate IPv4 | Check whether the chosen bundle already includes one; unattached public IPs are billed. |
| Let's Encrypt certificate | **$0** | Rate limits and 90-day renewal are real operational costs, not money. |
| SSM Parameter Store `SecureString` (standard tier, ≤10 parameters) | **$0** | Standard tier is free; Advanced/Intense tiers charge per parameter per month. Stay on standard. |
| S3 versioned backup bucket (~20–40 GB, including snapshots) | **~$1–3** | Storage class, requests and egress all bill; set a lifecycle rule. |
| Route 53 hosted zone + queries | **~$0.50 + small** | Only if DNS is hosted in Route 53. |
| Real SQS queues + IAM from `aws/` | **$0** at this volume | Standard queues bill per request; three low-volume task queues are effectively free. Verify the free-request allowance. |
| CloudWatch billing alarms + basic logs | **$0–2** | Custom log groups, retention beyond the free allowance and detailed metrics bill. |
| **Realistic total** | **~$26–30/mo** | Round up, not down; the bill is the acceptance signal. |

> Every number in this table is a **quote to re-check**, not a quote to rely
> on. Prices, transfer allowances by region, IPv4 charges and trial offers
> change independently. The gate at provisioning time is the AWS pricing page
> and the account's own Billing console, not this document.

### 2.3 Why ECS Fargate is deferred for cost

Fargate is the "proper" AWS shape, but it prices each task by vCPU-hour *and*
GB-hour, and it still needs an ALB and managed data services:

| Fargate-path line | Indicative monthly | Note |
|---|---|---|
| 13 tasks at 0.25 vCPU / 512 MB (~730 h) | ~$115–120 | ~$96 vCPU + ~$21 memory at public On-Demand rates; verify per-region. |
| Application Load Balancer + LCUs | ~$16–25 | The existing `nginx/nginx.conf` edge would be redundant. |
| RDS PostgreSQL (smallest) | ~$15–20 | Storage and backups extra. |
| DocumentDB / managed Mongo | commonly **$30+**, often much more | The cheapest class is still a per-hour instance charge; HA doubles it. |
| Managed Kafka (MSK) | typically $70+ | No single-broker shape. |
| **Realistic total** | **≳ $250/mo** | Before egress, before SSM/DNS/backups. |

That is roughly **10× the single-instance quote** for the same learning value.
Fargate becomes the right choice when the requirement is isolation, scaling or
AZ redundancy — none of which is being purchased today. The runbook's
reversibility is the point: the pins in `VERSIONS.env` and the Nginx prefixes
are container-level contracts, so the same images can later move to Fargate
without changing application code.

## 3. Deployment shape

1. **Compose is the deploy unit.** The same `docker-compose.yml` shape is used
   on the instance. The app services and the edge are added there with the
   image references interpolated from `VERSIONS.env` (see `scripts/smoke-deploy.mjs`
   for the one-image-one-prefix map). Only infra container ports stay bound to
   the host for diagnostics; public traffic reaches the edge on 80/443 only.
2. **The edge is the existing file.** `nginx/nginx.conf` owns every prefix:
   `/` → storefront, `/admin/` and `/admin` → admin on port 4100, and
   `/api/<service>/` → each Nest service's `/api/v1/` (with exact `/health`
   and `/health/ready` locations). Nothing is added at a second proxy layer.
3. **LocalStack and Mailpit are dev-only.** On the instance the three task
   queues come from the real `aws/` Terraform stack and email goes to a real
   SMTP provider; the two containers are left out of the production override
   so no credentials ever point at `localhost:4566`.
4. **Images are immutable.** `VERSIONS.env` has no `latest`; the deploy step
   must verify every tag exists in GHCR before switching traffic, and rollback
   is a one-line revert (§10).

## 4. Secrets: SSM Parameter Store, no files

Values live in AWS Systems Manager Parameter Store as `SecureString` under
`/ecom/prod/`. Compose gets **parameter names only**; a host-side bootstrap
reads values into the process environment at start time, so no secret is ever
written to a `.env`, a compose file, a shell history file, or a container
image layer.

| SSM parameter | Consumed as | Notes |
|---|---|---|
| `/ecom/prod/POSTGRES_PASSWORD` | `POSTGRES_PASSWORD` | Never the dev default. |
| `/ecom/prod/MONGO_ROOT_PASSWORD` | Mongo root credential | Replica set kept, auth enabled. |
| `/ecom/prod/REDIS_PASSWORD` | Redis `requirepass` | Optional but preferred. |
| `/ecom/prod/JWT_SECRET` | auth / all verifying services | One value, one rotation. |
| `/ecom/prod/SMTP_PASSWORD` | notify-svc | SMTP host/user are non-secret config. |
| `/ecom/prod/AWS_ACCESS_KEY_ID`, `/ecom/prod/AWS_SECRET_ACCESS_KEY` | SQS producers/consumers | Prefer an instance role via SSM-assigned credentials; if keys are needed, rotate them. |
| `/ecom/prod/SEARCH_API_KEY`, `/ecom/prod/CMS_API_KEY` | respective services | Only where the service requires one. |

Example read (run by the host bootstrap, never committed with a value):

```powershell
aws ssm get-parameter --name /ecom/prod/POSTGRES_PASSWORD `
  --with-decryption --query Parameter.Value --output text
```

Rules: standard parameter tier only; KMS key with a least-privilege instance
profile that can `ssm:GetParameter` on `/ecom/prod/*` and nothing else; no
`--output json` dumps into logs; rotate by writing a new `SecureString` value
and restarting just the affected service. Compose interpolation still puts the
value in the container's environment, which `docker inspect` can display — keep
the Docker socket root-only and never log `docker inspect` output. SSM remains
the source of truth; no secret is written to disk or into git.

## 5. TLS via Let's Encrypt

`nginx/nginx.conf` is kept as the single source of routing truth. The instance
adds a **deploy-time copy** with a TLS server block; the repo file is not
duplicated into a second routing config.

1. Point the DNS `A` record at the instance's static IP and confirm it resolves.
2. Extend the deploy-time config with:
   - `listen 443 ssl;` using `/etc/letsencrypt/live/<domain>/fullchain.pem`
     and `privkey.pem`;
   - a `location /.well-known/acme-challenge/` served from the webroot on
     port 80, so renewal needs no downtime;
   - a port-80 server that redirects everything except the challenge to HTTPS.
3. Issue the certificate with `certbot certonly --webroot -w <webroot>
   -d <domain>` (or `--standalone` only during a brief planned stop).
4. Add a host-level renewal timer (`certbot renew --deploy-hook` that reloads
   Nginx). Certificates are **not** committed.
5. Acceptance: `curl -I https://<domain>/health` returns 200, and
   `curl -I http://<domain>/health` returns a 301 to HTTPS.

## 6. Provisioning sequence (for the later joint exercise)

None of these steps has been performed by this commit. They are ordered so
that a failure early cannot leave a half-configured public host.

1. **Confirm the price and the account.** Re-check §2.2 in the console. Create
   billing alarms at $5, $10 and $25 *before* creating the instance. Confirm
   the account's free-tier status rather than assuming it.
2. **Create the host.** One Lightsail 4 GB Ubuntu instance in `ap-southeast-2`
   (the region already used by `aws/backend.hcl`). Open only 80 and 443 to the
   world; restrict SSH (22) to a named IP. Attach/rename a static IP.
3. **Prepare the host.** Install Docker Engine + Compose plugin, `git`, Node
   ≥22 and `pnpm`. The AWS CLI is installed **locally/on the host as a normal
   user tool**; it is not a global machine dependency of this repo. Install
   `certbot`.
4. **Create the SSM parameters** (§4) from a trusted local shell, then attach
   an instance profile scoped to read only `/ecom/prod/*`. Verify by reading a
   single parameter from the instance; if the value lands in a file, stop.
5. **Clone this repo and fetch the pins.** Check out the commit, read
   `VERSIONS.env`, and verify every tag with
   `docker manifest inspect <image>:<tag>` from a machine with GHCR access.
   A missing tag stops the deploy — it does not silently fall back.
6. **Bring up the data plane first.** Start Postgres, Redis and Mongo (with the
   replica set init) from Compose; confirm healthchecks pass before any app
   starts. Apply each service's `db/` schema files once.
7. **Start Kafka and the real queues.** Start Kafka in Compose. Provision the
   three task queues + DLQs with `aws/` using the S3 backend from
   `backend.hcl` — this is the only Terraform apply in the plan, and it must
   be reviewed and run by the joint exercise, not by this task. Leave
   LocalStack/Mailpit out of the production override.
8. **Start the app services and the edge.** Interpolate `VERSIONS.env` into the
   Compose override, start the eleven pinned images, then Nginx. The edge is
   the last container up, so a broken build never publishes a half-routed site.
9. **Configure TLS** (§5) and only then publish the DNS record if it is not
   already live.
10. **Run health and smoke checks** (§7). A failure rolls back at the pin
    level (§10); do not "fix forward" by editing an image tag in place.
11. **Take the first backup** (§8) and confirm the object exists in S3 before
    declaring the host ready.
12. **Record the state** — instance ID, static IP, certificate expiry, SSM
    path prefix, S3 bucket, and the deployed commit — in the exercise notes,
    not in a secret file.

## 7. Health and smoke checks

Layered, cheapest first:

| Layer | Check | Pass condition |
|---|---|---|
| Host | `curl -fsS http://127.0.0.1/health` | `nginx ok` — edge liveness, independent of upstreams. |
| Compose | `docker compose ps` / healthchecks | Every container healthy; `mongo-rs-init` exited 0; no restart loop. |
| Service | `/api/<service>/health` and `/health/ready` | 200 from each of the nine Nest services through the edge. |
| App roots | `/` and `/admin/` | 200 from storefront and admin. |
| Deploy smoke | `SMOKE_BASE_URL=https://<domain> pnpm smoke` | All targets from `VERSIONS.env` pass; a missing pin is a failure, not a skip. |
| Event flow | `pnpm e2e:flow` against the real stack | Order/cart/catalog/notify/analytics/search side effects by id. |
| Static gates | `pnpm check:deploy-config`, `pnpm check:observability`, `pnpm check:terraform-config`, `pnpm check:test-suites`, `pnpm test:local` | Green before any traffic switch. |

`scripts/smoke-deploy.mjs` derives targets from `VERSIONS.env`, so adding a
repo without a pin cannot silently escape the smoke. The static gates prove
config consistency; they explicitly do **not** prove the services are healthy.

## 8. Backup and restore

**Backup (scheduled on the host, off-instance copy required):**

```powershell
# Postgres — custom-format dump, one file per database
docker exec ecom-pg pg_dump -Fc -U ecom -d ecom > /var/backups/pg/ecom_$(Get-Date -Format yyyyMMdd).dump

# Mongo — oplog-aware dump; rs0 is a replica set, so --oplog is valid
docker exec ecom-mongo mongodump --oplog --out /var/backups/mongo/$(Get-Date -Format yyyyMMdd)
```

Copy both to a **versioned, encrypted S3 bucket** with a lifecycle rule; keep
at least 7 daily and 4 weekly copies. Verify a restore object is readable from
a different machine — an untested backup is not a backup. Redis is derived
state (cache + idempotency keys); its AOF is covered by the instance snapshot,
not by the nightly dump.

**Restore (destructive — requires a maintenance window and two reviewers):**

1. Stop the writers (`docker compose stop <app services>`), keep the edge up
   with a maintenance page.
2. Postgres: create/empty the target database, then
   `docker exec -i ecom-pg pg_restore --clean --if-exists -U ecom -d ecom < backup.dump`.
3. Mongo: `docker exec ecom-mongo mongorestore --drop --oplogReplay <dir>`.
4. Re-run `pnpm smoke` and the event-flow harness; confirm row/document counts
   and the newest `order.created` before reopening writes.
5. Record which backup was used and why. Never restore into a live database
   "to see what happens".

Restore is a drill to perform during the joint exercise, not a step taken by
this commit.

## 9. Logging

- Compose `logging` uses `json-file` with rotation (`max-size=10m`,
  `max-file=5`) so the instance disk cannot be filled by a noisy service.
- The edge already writes `ecom` access logs with `request_id=$ecom_request_id`;
  service pino logs carry the same `x-request-id`, so one id traces a request
  across Nginx → service → outbox/queue.
- Ship logs off the instance (CloudWatch Logs agent or the `awslogs` driver)
  with a **14-day retention** and an alarm on error-rate spikes. Do not retain
  secrets: SSM values are injected as environment, never logged; scrub
  `Authorization`, token and password fields at the shipper.
- Keep the observability collector/relay series and the alarm runbook in this
  repo authoritative — `pnpm check:observability` fails if an alarm references
  a metric nobody emits.

## 10. Rollback

Ordered from cheapest to most invasive:

1. **Application-only.** Revert the offending line(s) in `VERSIONS.env` to the
   previous immutable pin, redeploy just those services, and re-run `pnpm
   smoke`. Because there is no floating `latest`, the old image is still the
   same bytes. Verify the tag exists in GHCR before the switch, as always.
2. **Edge config.** Keep the last known-good Nginx config beside the deploy-time
   copy; `nginx -t` first, then swap and `nginx -s reload`. A config that fails
   `nginx -t` is never installed.
3. **Data.** If a migration is the cause, stop writers and restore the last
   known-good dump (§8). Schema changes must be forward-compatible; there is no
   automatic down-migration in this repo.
4. **Whole host.** If the instance itself is bad, rebuild from the same commit
   on a fresh instance, restore from S3, and repoint DNS. The static IP makes
   the DNS step a no-op.

Decision rule: roll back on failed smoke, sustained 5xx, or a broken event-flow
assertion. Do not debug a failed deploy in place while it is serving traffic.

## 11. What this commit did **not** do

- No instance, static IP, DNS record, certificate, S3 bucket or SQS queue was
  created.
- No `terraform init/plan/apply` against real AWS was run.
- No image was built, tagged, pushed, or released; CI callers remain unchanged.
- No AWS CLI was installed globally; no credential was read or written.
- No secret value was placed in a file, an env file, or git.
- Only local, stack-free checks were run (§7 static gates).

## 12. Price sources and freshness

Checked 2026-11-26 against the AWS Lightsail bundles/pricing pages and EC2
instance/free-tier references (including third-party price trackers for the
per-hour and regional figures). Known conflicts between sources — IPv4
inclusion, the half-transfer allowance in Sydney, and the post-2025-07-15 free
tier change — are exactly why §2.2 says **confirm at purchase time**. If any
quoted number has moved, update the table in the same commit as the purchase
decision; do not let the runbook drift from the bill.
