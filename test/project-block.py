"""Run a read-only project block against a private Rex 1.1.0-preview.2 server."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def run(home):
    binary = str(Path(shutil.which("rex")).resolve(strict=True))
    node = shutil.which("node")
    address = "unix://" + str(home / "s")
    config = home / "init.lua"
    config.write_text('rex.plugin{name="rws.project", module="overview"}\n')
    shutil.copyfile(ROOT / "rex/project-preview.lua", home / "overview.lua")
    env = dict(HOME=str(home), REX_CONFIG=str(config), REX_SERVER=address, SHELL="/bin/zsh",
               PATH="/usr/bin:/bin:/usr/sbin:/sbin", RWS_HOME=str(home / "state"), RWS_REX=binary)

    def out(*args):
        return subprocess.check_output(args, text=True, env=env, cwd=ROOT, timeout=10).strip()

    def rex(*args):
        return out(binary, "--server", address, "--autostart=false", *args)

    def rws(*args):
        return json.loads(out(node, "bin/rws", *args, "--json"))

    def snapshot(wid):
        data = rws("project", wid)
        return dict(project=data["id"], name=data["name"],
                    decisions=[d["text"] for d in reversed(data["currentDecisions"])],
                    sources=[s["title"] for s in data["sources"] if not s.get("parked")
                             and not s.get("delivered") and s["status"] == "current"
                             and (s["affected"] or s["freshness"] in ("changed", "missing"))],
                    conversations=[c["tool"] + " " + c["threadId"] for c in data["conversations"]])

    with (home / "server.log").open("w") as log:
        server = subprocess.Popen([binary, "server", "run", "--listen", address,
                                   "--state-dir", home / "server", "--restore=false", "--config", config],
                                  cwd=home, env=env, stdout=log, stderr=log)
    try:
        for _ in range(100):
            if (home / "s").is_socket():
                break
            time.sleep(.05)
        for _ in range(40):
            status = json.loads(rex("server", "status", "--json"))
            plugin = next((p for p in status.get("plugins", []) if "rws.project" in p.get("creators", [])), None)
            if plugin:
                break
            time.sleep(.05)
        assert plugin and status["session_count"] == 0, status.get("plugins")
        print("Private Rex", status["rex_version"], "API", status["api_revision"])
        wid = rws("new", "Onboarding", "--folder", home)["id"]
        prior = rws("decision", wid, "Pilot for 50 teams")
        doc = home / "requirements.md"
        doc.write_text("Old eligibility")
        rws("source", wid, "track", doc, "--title", "Eligibility PRD")
        sid = rws("open", wid)["sessionId"]
        block = rex("block", "new", "-s", sid, "rws.project.overview", json.dumps(dict(project=wid)))
        meta = json.loads(rex("block", "inspect", block, "--json"))["block"]
        assert meta["placement"] == "placed" and meta["flavor"] == "rws.project.overview"
        assert meta["ui"] == ["terminal"]

        def call(method, payload):
            return json.loads(rex("block", "call", "-s", sid, "-b", block, method, json.dumps(payload)))

        def check(needle):
            for _ in range(50):
                screen = rex("capture", "-s", sid, "-b", block, "--trim")
                if needle in screen:
                    return screen
                time.sleep(.04)
            raise AssertionError(screen)

        call("resize", dict(columns=50, rows=18))
        assert call("refresh", snapshot(wid))["updated"]
        before = check("Pilot for 50 teams")
        assert "Eligibility PRD" not in before
        doc.write_text("Revised eligibility")
        rws("decision", wid, "Pilot for 25 teams", "--replaces", prior["id"])
        assert call("refresh", snapshot(wid))["updated"]
        after = check("Eligibility PRD")
        assert "25 teams" in after and "50 teams" not in after
        assert not call("refresh", dict(snapshot(wid), project="wrong", name="Other"))["updated"]
        call("resize", dict(columns=36, rows=16))
        print(check("Onboarding  /  Project"))
        print("Plugin RSS in KiB", out("ps", "-p", str(plugin["pid"]), "-o", "rss="))
        print("Creation, refresh, replacement, drift, project mismatch and resize passed.")
    finally:
        server.terminate()
        server.wait(timeout=10)


with tempfile.TemporaryDirectory(prefix="rws-lua-", dir="/private/tmp") as folder:
    run(Path(folder))
