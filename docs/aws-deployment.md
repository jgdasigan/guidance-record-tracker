# AWS deployment

Amplify hosts the React frontend. Cognito signs staff in, API Gateway sends authorized requests to Lambda, DynamoDB stores student records, and a private S3 bucket stores attachments. The browser has no AWS keys or direct database permissions. Lambda issues five-minute signatures for browser uploads and downloads.

## Deploy with Terraform

This option creates S3, DynamoDB, CloudWatch Logs, the Lambda execution role and function, and an API Gateway **HTTP API**. Terraform outputs the three Vite variables for your existing Amplify app. No CloudFormation or deployment bucket is needed. Use **either** this path or the console for steps 4–8.

1. **Prepare Amplify and Cognito.** Complete [step 2](#2-create-the-amplify-site-and-copy-its-url) and [step 3](#3-create-the-cognito-staff-user-pool). Collect your Amplify site's exact HTTPS origin and its Region. For **Amplify Gen 3**, use the app name and `production` environment. For **legacy Amplify Hosting**, use the app ID shown in the overview or ARN and its Git branch name. In Cognito, copy the **User pool ID** and **Client ID**, not a client secret.
2. **Install tools and pick your AWS account.** Install [Terraform](https://developer.hashicorp.com/terraform/install) (1.7+) and the latest [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html). The legacy Amplify helper also needs Python 3.10+. Reopen PowerShell after installation. Use an existing [AWS CLI profile](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html) with access to the resources above, including `iam:PassRole`. To configure Amplify via CLI, the profile also needs permission to manage the target app's variables. If your profile uses IAM Identity Center, run `aws sso login` after setting `AWS_PROFILE`.

   From the repository root:

   ```powershell
   $env:AWS_PROFILE = "your-aws-profile"
   aws sts get-caller-identity
   ```

   Verify that the returned **Account** is the intended account before proceeding.

3. **Fill in the Terraform settings.** Copy the example and open the copy:

   ```powershell
   Copy-Item backend/terraform/terraform.tfvars.example backend/terraform/terraform.tfvars
   notepad backend/terraform/terraform.tfvars
   ```

   - `aws_region`: the Region where you created Cognito, such as `us-east-1`.
   - `document_bucket_name`: a globally unique name, such as `guidance-records-docs-` followed by your account ID.
   - `frontend_origin`: the Amplify HTTPS URL, without a path or trailing slash.
   - `cognito_user_pool_id` and `cognito_app_client_id`: the values you copied from Cognito.
   - If your pool uses the updated issuer, add `cognito_issuer_type = "UPDATED"`. For local development only, add `allow_local_development = true`.
   - The default Lambda reservation is 4. If AWS rejects it because of your account quota, you can set `reserved_concurrency = -1` to deploy without that cap. API Gateway throttling still applies.

4. **Initialize and preview.** In Windows PowerShell, quote `-out=deploy.tfplan` so the filename is passed as one argument:

   ```powershell
   terraform -chdir=backend/terraform init
   terraform -chdir=backend/terraform plan '-out=deploy.tfplan'
   ```

   If you already created the dedicated documents bucket or DynamoDB table, run `init`, then import the resource **before** running `plan`. Set `document_bucket_name` to the actual bucket name and `name_prefix` to the actual table name if it differs from `guidance-records`. Run only the import command for the resource that already exists:

   ```powershell
   terraform -chdir=backend/terraform import aws_s3_bucket.documents YOUR_BUCKET_NAME
   terraform -chdir=backend/terraform import aws_dynamodb_table.records YOUR_TABLE_NAME
   ```

   Use only a dedicated bucket in the backend Region, with versioning off. Bucket policy, CORS, and lifecycle rules are whole-bucket settings: adopting the bucket can replace those settings, so check for rules you need to keep before applying. The table must have the `pk` and `sk` string keys from [step 5](#5-create-the-dynamodb-records-table). If you already created Lambda, its log group, or the execution role manually, use a distinct `name_prefix` for a fresh backend or import those resources before applying.

5. **Apply the reviewed plan.** For a fresh deployment the plan should only add resources. Verify the table is **Standard provisioned 12/12**, the API is **HTTP**, and the S3 expiration rule is limited to `staging/`. Don't apply a plan that unexpectedly replaces existing resources.

   ```powershell
   terraform -chdir=backend/terraform apply deploy.tfplan
   ```

6. **Configure and deploy Amplify.** To see the three values, run `terraform -chdir=backend/terraform output -json amplify_environment_variables`. You can always enter the values manually as described in [step 8](#8-set-the-frontend-environment-variables-and-redeploy). For the CLI, choose the instructions that match your app:

   - **Amplify Gen 3** (`*.amplify.app`): use `aws amplifygen3`, not `aws amplify`. Substitute the app name and Region you collected above. This sets only the three Vite variables on `production`:

     ```powershell
     $app = "your-app-name"
     $region = "your-amplify-region"
     $outputs = terraform -chdir=backend/terraform output -json amplify_environment_variables
     if ($LASTEXITCODE -ne 0) { throw "Terraform outputs could not be read." }
     $vars = $outputs | ConvertFrom-Json
     foreach ($var in $vars.PSObject.Properties) {
         aws amplifygen3 var set $var.Name $var.Value --app $app --env production --region $region --scope ALL
         if ($LASTEXITCODE -ne 0) { throw "Could not set $($var.Name)." }
     }
     ```

     From the Amplify console, open **Deployments → New deployment**, target **production**, and choose the connected Git repository as the source. Wait for the build to succeed.
   - **Legacy Amplify Hosting** (`*.amplifyapp.com`): the helper requires `amplify:GetBranch` and `amplify:UpdateBranch`; `--deploy` also requires `amplify:StartJob` and a Git-connected branch. Replace all three example arguments with your actual Region, app ID, and branch:

     ```powershell
     python backend/terraform/configure_amplify.py --region YOUR_REGION --app-id YOUR_APP_ID --branch YOUR_BRANCH --deploy
     ```

     The helper keeps unrelated branch variables and starts a build. Wait for the reported job to succeed. Omit `--deploy` if you only want to set the variables.

   After either build succeeds, follow [step 9](#9-invite-staff-in-cognito-and-test).

Keep the Terraform state private and backed up. To update the backend, rerun `plan` and `apply`; Terraform packages the Lambda sources automatically. To pause the API without deleting data, set `enable_api_ingress = false` and apply. Pausing does not stop storage charges.

To retire this deployment, export the records and attachments first. When ready to delete them, empty the S3 bucket and remove `prevent_destroy` from the bucket and table in `backend/terraform/storage.tf`. Run `terraform -chdir=backend/terraform plan -destroy '-out=retire.tfplan'`, then apply `retire.tfplan` after checking the deletion list. Amplify and Cognito were created separately and aren't removed by Terraform. See [Cost controls and limits](#cost-controls-and-limits).

## Deploy manually from the AWS Console

You don't need CloudFormation, the SAM CLI, or a separate S3 bucket for deployment files. If you've already created the Cognito pool or documents bucket, check them against the settings below and reuse them if they match. Cognito and S3 alone are not enough to deploy the app.

### 1. Check your account and pick a Region

1. Sign in to the [AWS Management Console](https://console.aws.amazon.com/) with a deployment identity that can create these resources and pass the Lambda execution role to Lambda (`iam:PassRole`).
2. In [Billing and Cost Management](https://console.aws.amazon.com/billing/), check **Free Tier**, **Credits**, and the existing **Budgets** alerts. If your account uses [AWS Settings](https://settings.aws.com), check **Billing** there too. See [Cost controls and limits](#cost-controls-and-limits) before launching resources.
3. Pick one AWS Region and use it for **Cognito**, **S3**, **DynamoDB**, **CloudWatch Logs**, **Lambda**, and **API Gateway**. IAM is global. The policy and URL examples below use the standard commercial AWS partition.

### 2. Create the Amplify site and copy its URL

1. Push the deployment-ready branch to your Git provider so Amplify can read `amplify.yml` and `frontend/`. In Amplify, if you see **Amplify plan → Manage plan**, confirm it says **Basic**. If you only see legacy Amplify Hosting, check its separate pricing before deploying.
2. Choose **Create new app** or **Deploy from GitHub**, depending on the console. Authorize the repository, select it, and select the branch you want to serve. The app name can be `guidance-records`.
3. Configure the build for a static frontend from the **repository root**:
   - In **Amplify Hosting**, leave **My app is a monorepo** unchecked. The root `amplify.yml` already runs the install and build in `frontend/` and publishes `frontend/dist`.
   - In the newer **Amplify** console, if it asks for individual build settings, use **Root directory** `./`, **Install command** `npm --prefix frontend ci`, **Build command** `npm --prefix frontend run build`, and **Output directory** `frontend/dist`. Use Node.js 22 if the console asks for a runtime.
4. Choose **Save and deploy** or **Create and deploy**. Don't add an Amplify backend or enable server-side rendering. From the branch or **production** environment overview, open the assigned HTTPS URL and copy its origin (scheme and hostname only, no trailing slash). The first deploy may show **Connect this build to AWS**. That's expected until step 8.
5. To avoid builds on unrelated pushes, disable preview deployments you don't need. In legacy Hosting, use **App settings → Branch settings** to leave branch autodetection off or use **Actions → Disable auto build** for the connected branch. In the newer console, check the production and preview environment deployment settings.

### 3. Create the Cognito staff user pool

1. In **Cognito → User pools → Create user pool**, choose **Single-page application** and name the app client `guidance-records-web`. Choose **Email** as the only sign-in identifier, use case-insensitive sign-in, and require only `email`. Leave the return URL blank if optional. If the wizard requires one, use the Amplify URL; the app signs in directly with Cognito and does not use a redirect, hosted login domain, or identity pool.
2. After creation, open the pool. Under **Settings → Feature plans**, confirm [**Lite**](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-sign-in-feature-plans.html); the wizard can default to Essentials. Under **Sign-up**, turn off **Enable self-registration**. Keep email verification and Cognito's default email delivery. Use email-only recovery. Do not require MFA for this deployment; the app currently handles the first-login password change, not MFA challenges.
3. In **Applications → App clients → guidance-records-web**, confirm the browser client has **no client secret**. Edit **Authentication flows**: enable **Sign in with secure remote password (SRP)** (`ALLOW_USER_SRP_AUTH`) and **Get new user tokens from existing authenticated sessions** (`ALLOW_REFRESH_TOKEN_AUTH`). Disable unused flows. Set access and ID token expiration to **15 minutes** each and refresh token expiration to **1 day**. Enable token revocation and prevention of user existence errors. In **Attribute permissions**, keep `email`, `name`, `given_name` (first name), and `family_name` (last name) readable. The status history uses first and last names when both are available. If the pool requires those attributes, either fill them in when inviting each user or give the app client write permission so staff can enter them on first sign-in.
4. Under **Groups**, create `admin` and `counselor`, with no IAM role. Copy **User pool ID** from the pool **Overview** and **Client ID** from the app client's detail page. You'll use both in API Gateway and Amplify.

### 4. Create the S3 documents bucket

1. In **S3 → General purpose buckets → Create bucket**, pick a globally unique name such as `guidance-records-docs-YOUR-ACCOUNT-ID`. Keep **Bucket owner enforced**, **Block all public access**, and **Amazon S3 managed keys (SSE-S3)**. Leave versioning off for a new bucket. Save the bucket name for Lambda.
2. Open **Permissions → Bucket policy → Edit**. For a new bucket, paste the policy below. For an existing bucket, add the `RequireHttps` statement to its existing policy. Replace `YOUR_BUCKET` in both ARNs.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "RequireHttps",
         "Effect": "Deny",
         "Principal": "*",
         "Action": "s3:*",
         "Resource": ["arn:aws:s3:::YOUR_BUCKET", "arn:aws:s3:::YOUR_BUCKET/*"],
         "Condition": { "Bool": { "aws:SecureTransport": "false" } }
       }
     ]
   }
   ```

3. In **Permissions → Cross-origin resource sharing (CORS) → Edit**, paste the following and replace the example `AllowedOrigins` entry with your exact Amplify origin from step 2.

   ```json
   [
     {
       "AllowedOrigins": ["https://main.example.amplifyapp.com"],
       "AllowedMethods": ["POST", "GET", "HEAD"],
       "AllowedHeaders": ["Content-Type", "Range"],
       "ExposeHeaders": ["Accept-Ranges", "Content-Range", "ETag"],
       "MaxAgeSeconds": 300
     }
   ]
   ```

4. In **Management → Lifecycle rules → Create lifecycle rule**, name it `ExpireStagedUploads`. Limit the scope to the prefix `staging/`, choose **Expire current versions of objects**, and enter **1 day**. Verify that the rule does not apply to `documents/`, where saved attachments live.

### 5. Create the DynamoDB records table

1. In **DynamoDB → Tables → Create table**, use `guidance-records` as the table name. Set the partition key to `pk` (**String**) and the sort key to `sk` (**String**).
2. Under **Customize settings**, choose **DynamoDB Standard** and **Provisioned** capacity. Turn auto scaling off for both reads and writes, then enter **12 read capacity units** and **12 write capacity units**. Do not add indexes or replicas. Leave point-in-time recovery off to match this setup's cost profile.
3. Create the table and wait for **Active**. Save the table name and copy the **Amazon Resource Name (ARN)** from **Overview**.

### 6. Set up logging, the IAM role, and Lambda

1. In **CloudWatch → Logs → Log groups**, create `/aws/lambda/guidance-records` and set the log group's retention to **14 days**. If you choose a different function name, use that name consistently in the log group and the IAM policy below.
2. In **IAM → Roles → Create role**, select **AWS service → Lambda** to set the trust relationship. Skip managed permissions and name the role `guidance-records-lambda`. Open it and choose **Add permissions → Create inline policy → JSON**. Paste the policy below, replacing `YOUR_REGION`, `YOUR_ACCOUNT_ID` (in the console's account menu), `YOUR_TABLE_ARN` (from step 5), and both `YOUR_BUCKET` placeholders. Save it as `RecordsOperations`.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": "arn:aws:logs:YOUR_REGION:YOUR_ACCOUNT_ID:log-group:/aws/lambda/guidance-records:*"
       },
       {
         "Effect": "Allow",
         "Action": [
           "dynamodb:Query",
           "dynamodb:GetItem",
           "dynamodb:PutItem",
           "dynamodb:DeleteItem",
           "dynamodb:ConditionCheckItem"
         ],
         "Resource": "YOUR_TABLE_ARN"
       },
       {
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": [
           "arn:aws:s3:::YOUR_BUCKET/documents/*",
           "arn:aws:s3:::YOUR_BUCKET/staging/*"
         ]
       }
     ]
   }
   ```

3. In **Lambda → Create function → Author from scratch**, name it `guidance-records`, select **Python 3.13** and **arm64**, and under **Change default execution role**, select **Use an existing role → guidance-records-lambda**. Leave the function URL and VPC integration off.
4. ZIP the `.py` files **inside** `backend/app/` so `handler.py` and the other modules are at the ZIP root, not inside an `app/` folder. No dependencies need packaging; the Lambda runtime includes the AWS SDK. In Lambda, choose **Code → Upload from → .zip file** and upload it directly. In **Code → Runtime settings → Edit**, set the handler to `handler.lambda_handler`. For later releases, upload a new ZIP to the same function.
5. In **Configuration → General configuration → Edit**, set memory to **256 MB** and timeout to **15 seconds**. In **Configuration → Environment variables**, add:
   - `TABLE_NAME` = the DynamoDB table **name** from step 5, not its ARN.
   - `BUCKET_NAME` = the S3 documents bucket **name** from step 4, not its ARN or URL.
   - `MAX_DOCUMENT_BYTES` = `10485760` (10 MiB per file).
6. Under **Configuration → Concurrency**, set **reserved concurrency** to **4** if your account quota permits it; do not enable paid provisioned concurrency. Under **Configuration → Monitoring and operations tools → Logging configuration**, use the default log group `/aws/lambda/guidance-records`, set format to **JSON**, and set application level to **ERROR** and system level to **WARN**. The role already has logging access; leave **Add required permissions** unchecked if offered.

### 7. Create the API Gateway HTTP API

1. In **API Gateway → Create API**, choose **HTTP API → Build**. Name it `guidance-records`. Add a **Lambda** integration to the function from step 6 with **payload format 2.0**. Configure just one route, **`POST /records`**, using that integration. Create the **`$default` stage** with auto-deploy on. Do not add a catch-all `$default` route; the stage and route are different settings.
2. In **Authorization → Manage authorizers → Create**, choose **JWT**, name it `StaffJwt`, and fill in:
   - **Identity source:** `$request.header.Authorization`
   - **Issuer URL:** `https://cognito-idp.YOUR_REGION.amazonaws.com/YOUR_USER_POOL_ID` for a pool with the [default Cognito issuer](https://docs.aws.amazon.com/cognito/latest/developerguide/federation-endpoints.html). If your pool uses the updated issuer, use `https://issuer-cognito-idp.YOUR_REGION.amazonaws.com/YOUR_USER_POOL_ID`. Do not use the hosted login domain or append `/.well-known/openid-configuration`.
   - **Audience:** the **Client ID** from step 3.
3. In **Authorization → Attach authorizers to routes**, select `POST /records`, attach `StaffJwt`, and add the scope `aws.cognito.signin.user.admin`. This requires a Cognito access token. The app separately checks `admin` or `counselor` membership; the scope does not grant staff admin permissions.
4. In **CORS → Configure**, allow the exact **Amplify origin**, method **POST**, and headers **Authorization** and **Content-Type**. Set **Max age** to **300** seconds and leave credentials off. If you're setting up a development backend, add `http://localhost:5173` to **both** the HTTP API and the S3 CORS allowed origins.
5. In **Stages → `$default`**, set the default route throttling to **5 requests/second** and **burst 10**. Leave API access logging off. Copy **Invoke URL**, such as `https://abc123.execute-api.us-east-1.amazonaws.com`. Check that **Routes** lists `POST /records` with the authorizer and the Lambda integration. The API Gateway console normally adds the Lambda invoke permission; if calls return an integration permission error, check **Lambda → Configuration → Permissions → Resource-based policy statements** for permission for this API to invoke the function.

### 8. Set the frontend environment variables and redeploy

1. Return to the Amplify app. In legacy Hosting, go to **Hosting → Environment variables → Manage variables**. In the newer Amplify console, go to **Settings → Environment variables** and add the values to **production**.
2. Copy these values from the resources you created:
   - `VITE_API_URL` = **API Gateway → your HTTP API → Stages → `$default` → Invoke URL**. Do not add `/records`; the app adds it.
   - `VITE_COGNITO_USER_POOL_ID` = **Cognito → User pools → your pool → Overview → User pool ID**. Example: `us-east-1_Example123`.
   - `VITE_COGNITO_USER_POOL_CLIENT_ID` = **Cognito → your pool → Applications → App clients → guidance-records-web → Client ID**.
3. Save and redeploy the production build. In legacy Hosting, open **Overview → your branch → latest deployment → Redeploy this version**. In the newer console, choose **Add and deploy** or follow the redeploy prompt in **Settings**. These variables are embedded at build time: never put AWS keys, passwords, or client secrets in `VITE_` variables.
4. Visit the site's HTTPS URL. It should show **Staff sign-in**. If you switch to a custom domain later, update the allowed origin in both the HTTP API and S3 CORS settings.

### 9. Invite staff in Cognito and test

1. In **Cognito → User pools**, open the pool you configured in step 3. Choose **Users → Create a user**. Enter the staff email as the sign-in value, choose an **email invitation**, and generate or set a temporary password. Mark the email verified only after the school has confirmed ownership. If the **name** field isn't on the creation screen, open the user afterward and edit their attributes to add it.
2. Open **Groups**, select `admin` or `counselor`, choose **Add users** (or **Add user to group**), and select the account. Assign exactly one group. An `admin` can delete student records; a `counselor` cannot. Users without either group cannot open records. Don't enable self-sign-up.
3. Give the staff member the Amplify site URL. On first sign-in, they use their invited email and temporary password, then set a new password and fill in any required details that Cognito requests. For account recovery, an AWS operator can use Cognito's `AdminSetUserPassword` with `Permanent=false` and deliver the new temporary password securely. When staff leave, disable their Cognito account and remove group membership; already-issued access tokens can remain valid for up to 15 minutes.
4. Test with synthetic data: sign in, create a student, add a case with a parent-conference sanction, acknowledge the alert, and upload and open a small PDF. Confirm a counselor cannot delete a student and an incognito browser without a staff session cannot open records. If you have existing Supabase records, follow the [migration guide](aws-migration.md) before opening the production app to staff.

### Generated-document errors

If saving a Good Moral Certificate returns `Invalid document type.` or generating an Incident Report returns `Unknown action.`, check which Lambda function the frontend's `VITE_API_URL` reaches through `POST /records`. These errors come from the records service before a request is made to S3. Update that Lambda with the current `backend/app/` sources, including `incident_report.py`, using the Terraform or ZIP deployment instructions above. Keep the existing private document bucket.

With a synthetic student record, generate both PDFs, save them to the record, and reopen them from **Documents → Files**. Generation runs in the browser; saving and reopening exercise the signed S3 upload and download.

### Enable Gia analysis and AI drafting

1. Store the workspace’s OpenRouter API key as a plaintext secret value in AWS Secrets Manager, in the backend Region. Use the default Secrets Manager encryption key. Do not put the key in Amplify, `VITE_` variables, source files, or Terraform variables.
2. With Terraform, set `openrouter_secret_arn` to the secret’s ARN, then plan and apply. The plan grants the records Lambda read access to that secret. For a manually managed Lambda, allow `secretsmanager:GetSecretValue` for that ARN on its execution role, set `OPENROUTER_SECRET_ARN` to the ARN, and upload the updated Lambda ZIP.
3. Use a model with a zero-data-retention provider. The default is `openai/gpt-4.1-mini`; use `openrouter_model` in Terraform or `OPENROUTER_MODEL` in Lambda to choose a different model. If `openrouter/free` is unreliable, try a specific `:free` model from the [OpenRouter zero-data-retention catalog](https://openrouter.ai/api/v1/models?zdr=true) with synthetic data. For a model that spends its output budget on reasoning, set `openrouter_reasoning_effort` in Terraform or `OPENROUTER_REASONING_EFFORT` in Lambda to a supported lower effort. Requests keep the same privacy filters regardless of model.
4. With synthetic data, try **Analyze the student records** in Gia and **Draft with AI** in a case narrative. Gia sends counts and status, not questions or records. Narrative drafting sends the facts staff review and submit; review the resulting text before saving it in a record.

If Gia analysis or **Draft with AI** returns `Unknown action.`, the API is reaching an older records Lambda. Deploy the current `backend/app/` sources, including `guidance_ai.py`. If the service says OpenRouter is not configured, check the secret ARN and Lambda configuration above. Ordinary Gia lookups and manual narrative editing work without an OpenRouter key.

## Cost controls and limits

**Creating the resources manually does not make them free.** On the [AWS Free Plan](https://aws.amazon.com/free/free-tier-faqs/), AWS does not bill you while you remain on that plan; it ends after six months or when credits are exhausted, whichever comes first. If you upgrade to the Paid Plan, there is no account-wide $0 hard cap. Budget alerts report usage after it is metered and do not stop resources. Service allowances can be shared with other workloads, and credits and some allowances expire. If $0 is a strict requirement, do not rely on leaving this deployment running after an upgrade.

- **Amplify:** The [Basic plan](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html) is $0 and pauses at its allowances, including 100 GB transfer and 1 million CDN requests per billing cycle. Check which pricing model applies to your app: [legacy Amplify Hosting](https://aws.amazon.com/amplify/amplifyhosting/) is metered separately. Use one branch and disable automatic production builds if you want to control build consumption.
- **DynamoDB:** [Standard provisioned pricing](https://aws.amazon.com/dynamodb/pricing/provisioned/) includes eligible usage of 25 RCUs, 25 WCUs, and 25 GB. The guide sets fixed throughput at 12 read and 12 write units, with no autoscaling, replicas, indexes, or paid backup feature. Storage above the allowance can still be billed.
- **Lambda and API Gateway:** The function uses 256 MB, a 15-second timeout and reserved concurrency of four. The HTTP API is throttled at five requests/second with a burst of ten. These limit throughput, not monthly spend. Check the [Lambda allowance](https://aws.amazon.com/lambda/pricing/) and your [API Gateway eligibility](https://aws.amazon.com/api-gateway/pricing/) separately.
- **Cognito and CloudWatch:** The pool uses [Cognito Lite](https://aws.amazon.com/cognito/pricing/), operator-created accounts, and Cognito's default email delivery. Lambda log retention is 14 days; [CloudWatch ingestion and retained logs](https://aws.amazon.com/cloudwatch/pricing/) are separate meters. API request access logging is off.
- **S3:** [Storage, requests, and transfer](https://aws.amazon.com/s3/pricing/) are separately metered. Documents use SSE-S3, a 10 MiB upload cap, a one-day lifecycle for staged uploads, and no replication or versioning. The size cap is per upload, not a bucket quota. Retained files can cost money even when nobody uses the app.

### Pause or retire

- To pause backend traffic without deleting records, open **API Gateway → your HTTP API → API details → Edit**, set **Default endpoint** to **Disable**, and save. Redeploy if auto-deploy is off. This assumes you have no custom API domain; if you added one, also remove its API mapping. Existing signed URLs expire within five minutes.
- To stop serving the frontend, pause or unpublish it if offered by your Amplify plan, or remove the app. Disabling automatic builds alone does not stop delivery.
- Pausing does not stop charges for retained storage or provisioned capacity above your allowance. To retire permanently, export required school data first. When authorized, remove the Amplify app, HTTP API, Lambda function, its log group and IAM role, the Cognito pool, and the DynamoDB table. Empty and delete the S3 bucket. Check for any separately retained backups or older deployment artifacts.
