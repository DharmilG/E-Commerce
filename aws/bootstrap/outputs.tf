output "state_bucket" {
  description = "Bucket to put in backend.hcl."
  value       = aws_s3_bucket.state.bucket
}

output "lock_table" {
  description = "DynamoDB table to put in backend.hcl."
  value       = aws_dynamodb_table.locks.name
}
