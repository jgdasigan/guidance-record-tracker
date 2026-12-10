terraform {
  required_version = ">= 1.7, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  description = "AWS Region of the existing Cognito pool and the backend."
  type        = string
}

variable "name_prefix" {
  description = "Name for backend resources. Use a distinct prefix for each deployment in the AWS account."
  type        = string
  default     = "guidance-records"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,39}$", var.name_prefix))
    error_message = "Use 3 to 40 lowercase letters, digits, or hyphens, starting with a letter."
  }
}

variable "document_bucket_name" {
  description = "Globally unique S3 bucket name dedicated to the app's documents."
  type        = string
}

variable "frontend_origin" {
  description = "Exact HTTPS origin of the existing Amplify branch, without a path or trailing slash."
  type        = string

  validation {
    condition     = can(regex("^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z0-9]+$", var.frontend_origin))
    error_message = "Use an HTTPS origin such as https://main.example.amplifyapp.com with no trailing slash."
  }
}

variable "cognito_user_pool_id" {
  description = "ID of the manually created Cognito user pool."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9-]+_[A-Za-z0-9]+$", var.cognito_user_pool_id))
    error_message = "Use the Cognito user pool ID, for example us-east-1_Example123."
  }
}

variable "cognito_app_client_id" {
  description = "Client ID of the public, secretless Cognito app client."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9]{1,128}$", var.cognito_app_client_id))
    error_message = "Use the Cognito app client ID, not a client secret or ARN."
  }
}

variable "cognito_issuer_type" {
  description = "Cognito issuer type. Original is the default unless the pool was configured to use Updated."
  type        = string
  default     = "ORIGINAL"

  validation {
    condition     = contains(["ORIGINAL", "UPDATED"], var.cognito_issuer_type)
    error_message = "Use ORIGINAL or UPDATED."
  }
}

variable "allow_local_development" {
  description = "Also allow http://localhost:5173 in API and S3 CORS."
  type        = bool
  default     = false
}

variable "enable_api_ingress" {
  description = "Enable the built-in HTTP API endpoint. Set false and apply to take the API offline without deleting data."
  type        = bool
  default     = true
}

variable "reserved_concurrency" {
  description = "Lambda concurrency cap. Use -1 to leave it unreserved if your account quota does not support a reservation."
  type        = number
  default     = 4

  validation {
    condition     = var.reserved_concurrency >= -1 && floor(var.reserved_concurrency) == var.reserved_concurrency
    error_message = "Use -1 or a nonnegative integer."
  }
}

variable "openrouter_secret_arn" {
  description = "Optional ARN of a Secrets Manager secret containing the OpenRouter API key as plain text."
  type        = string
  default     = ""
}

variable "openrouter_model" {
  description = "OpenRouter chat model with a zero-data-retention provider."
  type        = string
  default     = "openai/gpt-4.1-mini"
}

variable "openrouter_reasoning_effort" {
  description = "Optional reasoning effort supported by the configured model. An empty value uses the model default."
  type        = string
  default     = ""
}
