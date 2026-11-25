# Terraform remote state migration (inf-010)

Config only. **Nothing in this directory was applied, initialised or planned
here** — there are no AWS credentials and the three queues are the source of
truth, so an operator performs these steps in a real environment.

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

The main stack currently has local state describing the three SQS queues, three
DLQs and their IAM objects. Copy it into S3 instead of recreating it:

```powershell
cd E:\E-Commerce\ecom-infra\aws
terraform init -backend-config=backend.hcl -migrate-state
```

When Terraform asks whether to copy the existing state, answer **yes**. It then
writes the same resources to the S3 key and applies DynamoDB locking to later
operations. A plain `terraform init` at this point would target an empty remote
workspace and offer to create the queues a second time — do not do that.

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
