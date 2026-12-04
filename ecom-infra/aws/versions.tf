# Terraform and provider pinning for the task-queue stack.
#
# The same configuration targets two places:
#   * AWS       — default endpoint, credentials from the environment/profile.
#   * LocalStack — `-var endpoint=http://host.docker.internal:4566`, so the queue
#                  and policy definitions are executed, not just validated.
terraform {
  required_version = ">= 1.9"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
  }

  # Remote state with DynamoDB locking (inf-010). This is a *partial* backend
  # config: bucket, region and dynamodb_table are supplied at init time with
  # `-backend-config=backend.hcl`, because a backend block cannot interpolate
  # variables. No credentials or account ids live in version control.
  #
  # The backend resources themselves are created once by ./bootstrap. Migrating
  # the existing local state is documented in STATE-MIGRATION.md — do not run a
  # plain `terraform init` after this change, it would ask for a fresh workspace.
  backend "s3" {
    key     = "ecom-infra/sqs.tfstate"
    encrypt = true
  }
}
