import argparse
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory


TERRAFORM_DIR = Path(__file__).resolve().parent


def command_json(*command):
    result = subprocess.run(command, check=True, stdout=subprocess.PIPE)
    return json.loads(result.stdout)


def configure_branch(region, app_id, branch, deploy):
    vite_environment = command_json(
        "terraform", f"-chdir={TERRAFORM_DIR}", "output", "-json", "amplify_environment_variables"
    )
    aws = ("aws", "--region", region, "--output", "json", "--no-cli-pager", "--no-cli-auto-prompt", "amplify")
    target = ("--app-id", app_id, "--branch-name", branch)
    current = command_json(*aws, "get-branch", *target)["branch"].get("environmentVariables", {})
    updated = current | vite_environment

    if updated != current:
        # Send JSON from a file so PowerShell quoting and unrelated variable values are preserved.
        with TemporaryDirectory() as workdir:
            request = Path(workdir) / "amplify-branch.json"
            request.write_text(json.dumps({
                "appId": app_id,
                "branchName": branch,
                "environmentVariables": updated,
            }), encoding="utf-8")
            command_json(*aws, "update-branch", "--cli-input-json", f"file://{request.as_posix()}")
        print(f"Updated Amplify environment for {app_id}/{branch}.")
    else:
        print(f"Amplify environment is already current for {app_id}/{branch}.")

    if deploy:
        job = command_json(*aws, "start-job", *target, "--job-type", "RELEASE")["jobSummary"]
        print(f"Started Amplify job {job['jobId']} ({job['status']}). Check the build in Amplify.")


def main():
    parser = argparse.ArgumentParser(description="Publish Terraform's Vite variables to an existing Amplify branch.")
    parser.add_argument("--region", required=True, help="Region of the Amplify app, which may differ from the backend.")
    parser.add_argument("--app-id", required=True, help="Amplify Hosting app ID.")
    parser.add_argument("--branch", required=True, help="Existing Git-connected branch name in Amplify.")
    parser.add_argument("--deploy", action="store_true", help="Build and deploy the latest commit after configuration.")
    args = parser.parse_args()

    try:
        configure_branch(args.region, args.app_id, args.branch, args.deploy)
    except FileNotFoundError as error:
        parser.exit(1, f"Could not run {error.filename or 'a required command'}. Install Terraform and AWS CLI v2.\n")
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"{error.cmd[0]} failed with exit code {error.returncode}. See the error above.\n")


if __name__ == "__main__":
    main()
