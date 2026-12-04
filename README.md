# E-Commerce

An e-commerce platform built with **Next.js**, **NestJS**, backend hosted on **AWS**, storefront hosted on **Vercel**.

A shopper browses a storefront, a merchant runs the same shop from an admin app, and
nine small services behind them each own one job — products, carts, orders, accounts,
content, search. They talk to each other with events rather than direct calls, so one
service being down does not take the rest with it.

---

## How it works

```mermaid
flowchart LR
    shopper["Shopper's browser"]
    merchant["Merchant's browser"]

    subgraph vercel["Vercel"]
        storefront["Storefront<br/>Next.js 16 · React 19"]
        admin["Admin app<br/>Next.js"]
    end

    subgraph aws["AWS"]
        edge["Public entry point"]

        subgraph services["NestJS services"]
            auth["auth-svc"]
            catalog["catalog-svc"]
            cart["cart-svc"]
            order["order-svc"]
            cms["cms-svc"]
            search["search-svc"]
            others["analytics-svc<br/>import-svc<br/>notify-svc"]
        end

        subgraph data["Storage"]
            pg[("Postgres")]
            mongo[("Mongo")]
            redis[("Redis")]
        end

        bus{{"Kafka"}}
        queues{{"SQS"}}
    end

    shopper --> storefront
    merchant --> admin
    storefront --> edge
    admin --> edge
    edge --> services
    services --> data
    services --> bus
    bus --> search
    bus --> others
    others --> queues
```

Three things worth knowing about that picture:

**The browsers talk to their own front door, not to the services.** Both Next.js apps
call `/api/...` on themselves. Those handlers forward to the services, attach the
service key, and translate the answer into one shape (`ServiceResult`) that the rest
of the app understands. A service moving its URL is a one-line change in the registry,
not a change in a hundred components.

**Services talk to each other with events.** When an order is placed, `order-svc`
writes a row and publishes an event; `catalog-svc` releases the stock, `search-svc`
reindexes, `analytics-svc` counts it. Each one reads the same event independently, so
nobody waits for anybody. Long jobs — resize an image, send an email, import a
spreadsheet — go on SQS queues instead, so a slow job can never hold up a page.

**Content lives in Mongo, everything else in Postgres, and Redis holds the cache.**
The content service is separate because content changes often and is written by
merchants, while orders and stock change rarely and must never be lost.

---

## How a page gets its data

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Storefront
    participant C as catalog-svc
    participant D as Demo catalogue

    B->>S: GET /products
    S->>C: GET /api/v1/catalog/products

    alt The service answers
        C-->>S: the real products
        S-->>B: the page, with live products
    else The service is down
        S->>C: /health/ready
        C-->>S: no answer
        S->>D: read the committed demo rows
        D-->>S: the demo products
        S-->>B: the same page, same layout, buy box disabled
    end
```

Every service call goes through the same three-step rule. Ask the service. If it
answers, show what it said. If it doesn't, check once whether the service is still
alive; if it is, the error is real and is shown as an error; if it isn't, show the
committed demo version of that section instead.

The demo version is silent — no banner, no "offline" chip. A dead service is an
operations fact, not a shopper problem. What changes is only what the shopper can
*do*: with the catalogue offline, the buy box is disabled, because a demo product
can't be put in a real cart. A page that genuinely doesn't exist still says so — a
404 is an answer, not an outage.

---

## The pieces

| Folder | What it is |
|---|---|
| `frontend/storefront` | The shopper's store. Next.js 16, React 19, Tailwind. Prerendered, resilient, on Vercel. |
| `admin-app` | The merchant's back office. Next.js, same design tokens. |
| `auth-svc` | Accounts, sessions, roles. |
| `catalog-svc` | Products, categories, brands, stock. |
| `cart-svc` | Carts and wishlists, guest and signed-in. |
| `order-svc` | Checkout, orders, refunds. |
| `cms-svc` | Pages, sections, blogs, theme, navigation, footer. |
| `search-svc` | Search index, suggestions, trending. |
| `analytics-svc` | Reports and read endpoints for the admin. |
| `import-svc` | Bulk product import, row by row. |
| `notify-svc` | Email and notifications. |
| `ecom-contracts` | The shared shapes every service and both apps validate against. Versioned. |
| `ecom-messaging` | The outbox, the Kafka helpers and the SQS task queues, shared by the services. |
| `ecom-infra` | Docker Compose for local, Terraform for AWS, nginx, observability. |
| `Documentation` | The design decisions, service by service. |
| `state-for-agents` | The working memory of the agents that build this. |

---

## How the frontends reach the services

Each frontend keeps exactly one place where a service address lives:
`lib/services/urls.ts` in the storefront, and the same registry shape in the admin.
It reads the environment variable first and falls back to a local port, so the same
code runs on a laptop and on a deployment without a rebuild.

On top of that sits one transport (`lib/http/`) that owns three jobs for every call:
turning failures into the same result shape, attaching the guest or signed-in
identity, and running the health-probe-and-fallback rule described above. Pages call
`catalogClient().listProducts(...)` and never see a URL, a timeout or a retry — which
is why adding a route is one file plus one client method, and why the resilience
behaviour is identical everywhere without being written down twice.

---

## Running it locally

Everything runs on your machine against real Postgres, Mongo, Redis, Kafka and
LocalStack in Docker — no cloud account needed.

```powershell
scripts\dev-up.ps1 -All     # infra + topics + all services + storefront
scripts\dev-down.ps1        # stop everything
```

| Piece | Where it lands |
|---|---|
| Storefront | http://localhost:3000 |
| Admin app | http://localhost:3001 |
| auth-svc | :4010 · catalog-svc :4020 · cart-svc :4030 · order-svc :4040 |
| cms-svc :4050 · analytics-svc :4060 · search-svc :4090 | |
| Postgres :5433 · Mongo :27018 · Redis :6379 · Kafka :9092 | |

`Documentation/` holds the service-by-service notes and the decisions behind them.

---

## Keeping this tree current

Each service keeps its own repository for its own history. This tree holds all of them
side by side so the whole platform can be read, searched and reviewed in one place.

Everything lands on `staging` first; `main` is production and only changes when a pull
request is merged. After the individual repositories move, run:

```powershell
scripts\monorepo-sync.ps1            # pull every repo forward, push staging
scripts\monorepo-sync.ps1 -List      # show the remote/branch table
scripts\monorepo-sync.ps1 -Only cms-svc -NoPush
```