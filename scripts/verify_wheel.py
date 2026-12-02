"""Verify the installed wheel over real HTTP, including a persisted restart."""

import json
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import venv
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    qa = root / ".qa"
    qa.mkdir(exist_ok=True)
    wheels = list((root / "backend" / "dist").glob("*.whl"))
    assert len(wheels) == 1, "Expected one wheel"
    with tempfile.TemporaryDirectory(prefix="wheel-", dir=qa) as folder:
        temporary = Path(folder)
        environment = temporary / "environment"
        venv.EnvBuilder(with_pip=True).create(environment)
        python = environment / "bin" / "python"
        subprocess.run(
            [
                str(python),
                "-m",
                "pip",
                "--disable-pip-version-check",
                "install",
                "--constraint",
                str(root / "backend/requirements-dev.txt"),
                str(wheels[0]),
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run(
            [
                str(python),
                "-I",
                "-c",
                "import notes,pathlib,sys; "
                "p=pathlib.Path(notes.__file__).resolve(); "
                "assert 'site-packages' in p.parts; "
                "assert p.is_relative_to(pathlib.Path(sys.prefix)); "
                "print('PASS: installed import outside source tree')",
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run([str(python), "-m", "pip", "check"], check=True, cwd=temporary)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        base = f"http://127.0.0.1:{port}"

        def request(path, payload=None, method=None, extra_headers=None):
            headers = {
                "Origin": base,
                "X-Requested-With": "Project100",
                **(extra_headers or {}),
            }
            if payload is not None:
                headers["Content-Type"] = "application/json"
            req = urllib.request.Request(
                base + path,
                data=json.dumps(payload).encode() if payload is not None else None,
                headers=headers,
                method=method,
            )
            with urllib.request.urlopen(req, timeout=5) as response:
                return None if response.status == 204 else json.load(response)

        def start():
            process = subprocess.Popen(
                [
                    str(python),
                    "-I",
                    "-m",
                    "notes",
                    "--db",
                    str(temporary / "probe.sqlite"),
                    "--port",
                    str(port),
                    "--seed",
                ],
                cwd=temporary,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Installed server failed to start")
                try:
                    request("/api/health")
                    return process
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.05)
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError("Installed server not ready")

        def rejected(path, payload, status, method):
            try:
                request(path, payload, method=method)
            except urllib.error.HTTPError as error:
                with error:
                    assert error.code == status
                    return json.load(error)
            raise AssertionError("Expected guarded request to fail")

        process = start()
        try:
            assert len(request("/api/workspaces")) == 2
            workspace = request(
                "/api/workspaces",
                {"name": "Installed fictional room", "description": "Package fixture"},
            )
            base_workspace = "/api/workspaces/" + workspace["id"]
            assert request(base_workspace + "/sync") == {
                "workspace": workspace,
                "changed": False,
                "notes": None,
            }
            body = {
                "title": "Synthetic note",
                "content": "<script>literal</script>",
                "editor_label": "Demo Indigo",
            }
            created = request(base_workspace + "/notes", body)
            note = created["note"]
            assert created["workspace_revision"] == note["revision"] == 1
            note_path = base_workspace + "/notes/" + note["id"]
            assert request(note_path)["content"] == body["content"]
            current_body = {
                **body,
                "title": "Another client changed this",
                "editor_label": "Demo Cedar",
                "expected_revision": 1,
            }
            changed = request(note_path, current_body, method="PUT")
            assert changed["workspace_revision"] == changed["note"]["revision"] == 2
            stale = rejected(note_path, {**body, "expected_revision": 1}, 409, "PUT")
            assert stale["latest"] == changed["note"]
            assert stale["workspace_revision"] == 2
            stale_delete = rejected(note_path, {"expected_revision": 1}, 409, "DELETE")
            assert stale_delete["latest"] == changed["note"]
            assert request(base_workspace + "/sync?since_revision=1")["notes"] == [
                changed["note"]
            ]
            noop = request(
                note_path, {**current_body, "expected_revision": 2}, method="PUT"
            )
            assert noop == changed
            persistent = request(
                base_workspace + "/notes", {**body, "title": "Persist across restart"}
            )["note"]
            deleted = request(note_path, {"expected_revision": 2}, method="DELETE")
            assert deleted == {"workspace_revision": 4, "deleted_id": note["id"]}
            snapshot = request(base_workspace + "/sync?since_revision=3")
            assert snapshot["workspace"]["revision"] == 4
            assert snapshot["notes"] == [persistent]
            missing = rejected(note_path, {**body, "expected_revision": 2}, 404, "PUT")
            assert missing["latest"] is None and missing["workspace_revision"] == 4
        finally:
            process.terminate()
            process.wait(timeout=10)
        process = start()
        try:
            assert request(base_workspace + "/sync?since_revision=3") == snapshot
            assert request(base_workspace + "/sync?since_revision=4")["notes"] is None
            persisted_path = base_workspace + "/notes/" + persistent["id"]
            assert request(persisted_path) == persistent
            result = request(
                persisted_path,
                {**body, "title": "Edited after restart", "expected_revision": 1},
                method="PUT",
            )
            assert result["workspace_revision"] == 5 and result["note"]["revision"] == 2
            assert request(base_workspace + "/sync?since_revision=4")["notes"] == [
                result["note"]
            ]
            assert request(base_workspace + "/notes?q=RESTART") == [result["note"]]
        finally:
            process.terminate()
            process.wait(timeout=10)
    print(
        "PASS: installed wheel, real HTTP workspaces and plaintext note CRUD, "
        "guarded stale edits/deletes, bounded sync and persisted restart"
    )


if __name__ == "__main__":
    main()
