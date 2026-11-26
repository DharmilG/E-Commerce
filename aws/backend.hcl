# inf-010 backend values. No credentials are committed; the bucket name includes
# the account id by design and is not a secret:
# names the real bucket and region created for this account; the values are
# read at init time with `-backend-config=backend.hcl`.
#
# This file is safe to commit — it names resources, it does not authenticate.

bucket         = "e-commerce-tfstate-498770769404-ap-southeast-2-an"
key            = "ecom-infra/sqs.tfstate"
region         = "ap-southeast-2"
dynamodb_table = "e-commerce-tfstate-locks"
encrypt        = true
