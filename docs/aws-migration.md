# Move an existing Supabase installation

1. Apply any outstanding Supabase schema migrations required by the old React app, including the combined-case schema. Back up the source database and private `guidance-documents` bucket. Freeze writes in Supabase before exporting, and do not open the target app for staff writes until verification.
2. Save the database export and bucket contents outside this repository on a restricted machine. With a trusted PostgreSQL connection configured for `psql` (for example via `PGSERVICE`), run from the repository root:

   ```sh
   psql --no-psqlrc --set ON_ERROR_STOP=on --tuples-only --no-align --file supabase/export-for-aws.sql --output /private/export.json
   ```

   Download the bucket with its original directory structure, for example with `aws s3 sync s3://guidance-documents /private/guidance-documents --endpoint-url YOUR_SUPABASE_S3_ENDPOINT --profile supabase-export` if your Supabase project has S3 compatibility set up. The profile for the export must use Supabase storage credentials, not your AWS credentials.
3. Use a fresh DynamoDB table and documents bucket configured with the [AWS deployment guide](aws-deployment.md). With Python 3.13 and `boto3` installed, preflight the local export. This does not connect to AWS or write anything:

   ```sh
   python backend/migrate_supabase.py --export /private/export.json --files /private/guidance-documents
   ```

4. If the counts and file checks pass, use your AWS operator profile and add the explicit write flags. Copy the table name from **DynamoDB → Tables**, the bucket name from **S3 → General purpose buckets**, and their shared AWS Region code (for example `us-east-1`):

   ```sh
   python backend/migrate_supabase.py --export /private/export.json --files /private/guidance-documents --apply --table TARGET_TABLE --bucket TARGET_BUCKET --region TARGET_REGION
   ```

   Apply reads each target item before writing, then uses conditional writes. It can be rerun against the same export after an interruption; it will not overwrite a changed target record or a different attachment. AWS resources must be writable and the profile must have DynamoDB `GetItem`/`PutItem` and S3 `GetObject`/`PutObject` permissions on the target. Requests and duplicate storage during cutover can count toward AWS charges.
5. Reinvite staff in Cognito. Supabase passwords and sessions are not copied. Record IDs, dates, status history, form links, and historical counselor names are preserved; S3 object paths are rewritten to the AWS layout. Compare roster and report totals in both systems, open several documents and forms, and verify alert state before switching staff over. Keep the Supabase backup until the school accepts the cutover.
