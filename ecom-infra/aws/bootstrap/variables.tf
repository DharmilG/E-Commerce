variable "state_bucket" {
  description = "Globally unique S3 bucket name for Terraform state."
  type        = string
  # No default: a guessed name either collides with another account or fails
  # to create. The operator supplies the same value in ../backend.hcl.
}

variable "lock_table" {
  description = "DynamoDB table used for state locking."
  type        = string
  default     = "e-commerce-tfstate-locks"
}

variable "region" {
  description = "Region for both backend resources."
  type        = string
  default     = "us-east-1"
}
