import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from configure_amplify import configure_branch


VITE_ENV = {
    "VITE_API_URL": "https://example.execute-api.us-east-1.amazonaws.com",
    "VITE_COGNITO_USER_POOL_ID": "us-east-1_Example123",
    "VITE_COGNITO_USER_POOL_CLIENT_ID": "exampleclient",
}


class ConfigureAmplifyTests(unittest.TestCase):
    @patch("builtins.print")
    @patch("configure_amplify.command_json")
    def test_preserves_other_variables_and_starts_release(self, command, _):
        requests = []
        prior = {"VITE_API_URL": "https://old.example.com", "OTHER": "a value with commas, quotes \" and café"}

        def fake_command(*args):
            if args[0] == "terraform":
                return VITE_ENV
            if "get-branch" in args:
                return {"branch": {"environmentVariables": prior}}
            if "update-branch" in args:
                request = Path(args[-1].removeprefix("file://"))
                requests.append(json.loads(request.read_text(encoding="utf-8")))
                return {}
            self.assertEqual(args[-2:], ("--job-type", "RELEASE"))
            return {"jobSummary": {"jobId": "123", "status": "PENDING"}}

        command.side_effect = fake_command
        configure_branch("us-east-1", "d123", "main", deploy=True)

        self.assertEqual(requests, [{
            "appId": "d123",
            "branchName": "main",
            "environmentVariables": prior | VITE_ENV,
        }])
        self.assertEqual(command.call_count, 4)

    @patch("builtins.print")
    @patch("configure_amplify.command_json")
    def test_current_variables_do_not_trigger_writes_or_a_build(self, command, _):
        command.side_effect = [VITE_ENV, {"branch": {"environmentVariables": VITE_ENV}}]

        configure_branch("us-east-1", "d123", "main", deploy=False)

        self.assertEqual(command.call_count, 2)

    @patch("configure_amplify.command_json")
    def test_update_failure_does_not_start_a_release(self, command):
        command.side_effect = [
            VITE_ENV,
            {"branch": {}},
            subprocess.CalledProcessError(1, ["aws", "amplify", "update-branch"]),
        ]

        with self.assertRaises(subprocess.CalledProcessError):
            configure_branch("us-east-1", "d123", "main", deploy=True)

        self.assertEqual(command.call_count, 3)
