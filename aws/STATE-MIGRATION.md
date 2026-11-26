# Terraform remote state migration (inf-010)

State config, migrated on 2026-11-26 against the real account. `init
-migrate-state` configured the S3 backend and `plan` was run; **no `apply` was
performed**, so the three queues and their IAM objects do not yet exist in
this account. The prior local state held zero resources, so the migrated state
object is empty — the plan reports 15 resources to add. A second apply cannot
be shown to be a no-op until an apply is approved and performed.

## 1. Create the backend once

The bootstrap stack owns the S3 bucket and DynamoDB lock table. It intentionally
keeps **local** state: the backend cannot host the state of the resources that
create the backend.

```powershell
cd E:\E-Commerce\ecom-infra\aws\bootstrap
terraform init
terraform apply -var="state_bucket=e-commerce-tfstate-<ACCOUNT_ID>"
```

Record the two outputs in `../backend.hcl` (`bucket` and `dynamodb_table`). Use
the same globally unique bucket name in both places.

## 2. Migrate the existing queue state

The backend was created directly in the console for account `498770769404`:
bucket `e-commerce-tfstate-498770769404-ap-southeast-2-an` (versioning on,
SSE-S3, all public access blocked) and table `e-commerce-tfstate-locks`
(`PAY_PER_REQUEST`, hash key `LockID`). The bootstrap stack remains the
repeatable definition of that setup.

The main stack's local state held zero resources, so there was no queue state
to copy. Initialise against the S3 backend with:

```powershell
cd E:\E-Commerce\ecom-infra\aws
terraform init -backend-config=backend.hcl -migrate-state
```

For a non-empty local state, Terraform asks whether to copy it — answer **yes**,
as in the original procedure below. On Terraform 1.9 the flags must be ordered
`init -migrate-state -backend-config=backend.hcl`; the reverse order errors with
"Too many command line arguments". An empty state object was pushed to the S3
key afterwards so `terraform state list` genuinely reads the remote backend
(exit 0, no resources). `terraform plan` then reported 15 resources to add. No
apply has been run.

## 3. Acceptance checks

```powershell
terraform state list         # same addresses as before the migration
terraform plan               # must report no changes to the queues or roles
terraform plan               # a second plan must also be empty
```

The two plan lines are the acceptance criteria: `terraform plan` reads state
from the remote backend, and a second apply would not recreate the queues.
A plan that proposes to add the queues means the wrong state was copied — stop
and restore the previous S3 object version before applying anything.

## LocalStack caveat

`backend.hcl` always points at real AWS. The LocalStack validation apply in the
repo README must run from a **separate copy** of `aws/` initialised with
`terraform init -backend=false`, so it cannot overwrite or lock the shared
remote state. Do not add S3/DynamoDB to LocalStack's `SERVICES` just to reuse
the production backend: that would make a test apply contend with real deploys.

## Rejected alternative

Committing `terraform.tfstate` to git. It would make concurrent applies train-
wreck each other and expose resource metadata. A remote backend with a lock
table is the smallest config that makes shared state safe before a real
environment exists.
