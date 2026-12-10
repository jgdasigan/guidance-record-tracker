mock_provider "aws" {}

variables {
  aws_region            = "us-east-1"
  document_bucket_name  = "guidance-records-test-documents"
  frontend_origin       = "https://main.example.amplifyapp.com"
  cognito_user_pool_id  = "us-east-1_Example123"
  cognito_app_client_id = "exampleclient"
}

run "deploy_with_cost_controls_and_staff_authorization" {
  command = plan

  assert {
    condition = (
      aws_dynamodb_table.records.billing_mode == "PROVISIONED" &&
      aws_dynamodb_table.records.table_class == "STANDARD" &&
      aws_dynamodb_table.records.read_capacity == 12 &&
      aws_dynamodb_table.records.write_capacity == 12
    )
    error_message = "The table must use fixed Standard provisioned capacity."
  }

  assert {
    condition = (
      aws_apigatewayv2_api.records.protocol_type == "HTTP" &&
      aws_apigatewayv2_route.records.route_key == "POST /records" &&
      aws_apigatewayv2_route.records.authorization_type == "JWT" &&
      contains(aws_apigatewayv2_route.records.authorization_scopes, "aws.cognito.signin.user.admin") &&
      aws_apigatewayv2_integration.records.payload_format_version == "2.0"
    )
    error_message = "The only app route must use Cognito access tokens and Lambda payload format 2.0."
  }

  assert {
    condition = (
      one(aws_apigatewayv2_stage.records.default_route_settings).throttling_rate_limit == 5 &&
      one(aws_apigatewayv2_stage.records.default_route_settings).throttling_burst_limit == 10 &&
      aws_lambda_function.records.reserved_concurrent_executions == 4 &&
      aws_cloudwatch_log_group.records.retention_in_days == 14
    )
    error_message = "The deployment must use the documented throttle, concurrency, and log retention settings."
  }

  assert {
    condition     = one(one(aws_s3_bucket_lifecycle_configuration.documents.rule).filter).prefix == "staging/"
    error_message = "The expiration rule must not apply to saved documents."
  }

  assert {
    condition = (
      contains(keys(output.amplify_environment_variables), "VITE_API_URL") &&
      output.amplify_environment_variables.VITE_COGNITO_USER_POOL_ID == var.cognito_user_pool_id &&
      output.amplify_environment_variables.VITE_COGNITO_USER_POOL_CLIENT_ID == var.cognito_app_client_id
    )
    error_message = "Amplify must receive the API URL and existing Cognito IDs."
  }
}

run "pause_api_and_allow_local_development" {
  command = plan

  variables {
    enable_api_ingress      = false
    allow_local_development = true
  }

  assert {
    condition = (
      aws_apigatewayv2_api.records.disable_execute_api_endpoint &&
      contains(one(aws_apigatewayv2_api.records.cors_configuration).allow_origins, "http://localhost:5173") &&
      contains(one(aws_s3_bucket_cors_configuration.documents.cors_rule).allowed_origins, "http://localhost:5173")
    )
    error_message = "Pausing must disable ingress, and opting into local development must cover both CORS policies."
  }
}
