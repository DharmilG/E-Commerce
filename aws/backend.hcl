# inf-010 backend values. No credentials and no real account id are committed:
# replace the placeholder bucket name with the globally unique bucket created
# by ./bootstrap before running `terraform init -backend-config=backend.hcl`.
#
# This file is safe to commit — it names resources, it does not authenticate.

bucket         = "e-commerce-tfstate-REPLACE_ACCOUNT_ID"
key            = "ecom-infra/sqs.tfstate"
region         = "us-east-1"
dynamodb_table = "e-commerce-tfstate-locks"
encrypt        = true
