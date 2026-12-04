# One-time bootstrap for the remote state backend (inf-010).
#
# Chicken-and-egg: the S3 bucket and DynamoDB table must exist before the main
# stack can use them as a backend, so this tiny stack keeps *local* state on
# purpose. It is applied once with real AWS credentials by an operator, then
# never touched again. Never copy its state into version control.
terraform {
  required_version = ">= 1.9"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
  }
}
