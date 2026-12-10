data "archive_file" "records" {
  type             = "zip"
  output_path      = "${path.module}/lambda.zip"
  output_file_mode = "0644"

  dynamic "source" {
    for_each = fileset("${path.module}/../app", "*.py")

    content {
      filename = source.value
      content  = file("${path.module}/../app/${source.value}")
    }
  }
}

resource "aws_cloudwatch_log_group" "records" {
  name              = "/aws/lambda/${var.name_prefix}"
  retention_in_days = 14
}

resource "aws_iam_role" "records" {
  name = "${var.name_prefix}-lambda"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "records" {
  name = "RecordsOperations"
  role = aws_iam_role.records.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.records.arn}:log-stream:*"
      },
      {
        Effect = "Allow"
        Action = [
          "dynamodb:Query",
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:DeleteItem",
          "dynamodb:ConditionCheckItem"
        ]
        Resource = aws_dynamodb_table.records.arn
      },
      {
        Effect = "Allow"
        Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = [
          "${aws_s3_bucket.documents.arn}/documents/*",
          "${aws_s3_bucket.documents.arn}/staging/*"
        ]
      }
    ], var.openrouter_secret_arn == "" ? [] : [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = var.openrouter_secret_arn
    }])
  })
}

resource "aws_lambda_function" "records" {
  function_name                  = var.name_prefix
  role                           = aws_iam_role.records.arn
  filename                       = data.archive_file.records.output_path
  source_code_hash               = data.archive_file.records.output_base64sha256
  handler                        = "handler.lambda_handler"
  runtime                        = "python3.13"
  architectures                  = ["arm64"]
  memory_size                    = 256
  timeout                        = 15
  reserved_concurrent_executions = var.reserved_concurrency

  logging_config {
    log_group             = aws_cloudwatch_log_group.records.name
    log_format            = "JSON"
    application_log_level = "ERROR"
    system_log_level      = "WARN"
  }

  environment {
    variables = {
      TABLE_NAME                  = aws_dynamodb_table.records.name
      BUCKET_NAME                 = aws_s3_bucket.documents.bucket
      MAX_DOCUMENT_BYTES          = "10485760"
      OPENROUTER_SECRET_ARN       = var.openrouter_secret_arn
      OPENROUTER_MODEL            = var.openrouter_model
      OPENROUTER_REASONING_EFFORT = var.openrouter_reasoning_effort
    }
  }

  depends_on = [aws_iam_role_policy.records]
}
