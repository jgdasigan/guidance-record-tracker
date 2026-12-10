locals {
  frontend_origins = concat(
    [var.frontend_origin],
    var.allow_local_development ? ["http://localhost:5173"] : []
  )
  cognito_issuer_host = var.cognito_issuer_type == "UPDATED" ? "issuer-cognito-idp" : "cognito-idp"
  stage_name          = "$default"
}

resource "aws_apigatewayv2_api" "records" {
  name                         = var.name_prefix
  protocol_type                = "HTTP"
  disable_execute_api_endpoint = !var.enable_api_ingress

  cors_configuration {
    allow_origins = local.frontend_origins
    allow_methods = ["POST"]
    allow_headers = ["Authorization", "Content-Type"]
    max_age       = 300
  }

  lifecycle {
    precondition {
      condition     = startswith(var.cognito_user_pool_id, "${var.aws_region}_")
      error_message = "The existing Cognito user pool must be in the same AWS Region as the backend."
    }
  }
}

resource "aws_apigatewayv2_authorizer" "staff" {
  api_id           = aws_apigatewayv2_api.records.id
  name             = "StaffJwt"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    audience = [var.cognito_app_client_id]
    issuer   = "https://${local.cognito_issuer_host}.${var.aws_region}.amazonaws.com/${var.cognito_user_pool_id}"
  }
}

resource "aws_apigatewayv2_integration" "records" {
  api_id                 = aws_apigatewayv2_api.records.id
  integration_type       = "AWS_PROXY"
  integration_method     = "POST"
  integration_uri        = aws_lambda_function.records.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "records" {
  api_id               = aws_apigatewayv2_api.records.id
  route_key            = "POST /records"
  target               = "integrations/${aws_apigatewayv2_integration.records.id}"
  authorization_type   = "JWT"
  authorizer_id        = aws_apigatewayv2_authorizer.staff.id
  authorization_scopes = ["aws.cognito.signin.user.admin"]
}

resource "aws_lambda_permission" "records_api" {
  statement_id  = "AllowRecordsHttpApi"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.records.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.records.execution_arn}/${local.stage_name}/POST/records"
}

resource "aws_apigatewayv2_stage" "records" {
  api_id      = aws_apigatewayv2_api.records.id
  name        = local.stage_name
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = 5
    throttling_burst_limit = 10
  }

  depends_on = [aws_apigatewayv2_route.records, aws_lambda_permission.records_api]
}

output "amplify_environment_variables" {
  description = "Public Vite variables for the existing Amplify branch."
  value = {
    VITE_API_URL                     = trimsuffix(aws_apigatewayv2_stage.records.invoke_url, "/")
    VITE_COGNITO_USER_POOL_ID        = var.cognito_user_pool_id
    VITE_COGNITO_USER_POOL_CLIENT_ID = var.cognito_app_client_id
  }
}
