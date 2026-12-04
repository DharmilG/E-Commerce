provider "aws" {
  region = var.region
}

# Versioning is what makes a bad apply recoverable: an overwritten state file
# can be restored to its previous version. Encryption and the public-access
# block are the minimum before any state (which contains resource metadata)
# is written to S3.
resource "aws_s3_bucket" "state" {
  bucket = var.state_bucket

  tags = {
    Project = "e-commerce"
    Purpose = "terraform-state"
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket = aws_s3_bucket.state.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# LockID is the key the S3 backend writes while an operation holds the lock.
# PAY_PER_REQUEST avoids provisioning capacity for a table that is idle almost
# all the time, and the attributes are the minimum the backend needs.
resource "aws_dynamodb_table" "locks" {
  name         = var.lock_table
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"

  attribute {
    name = "LockID"
    type = "S"
  }

  tags = {
    Project = "e-commerce"
    Purpose = "terraform-state-lock"
  }
}
