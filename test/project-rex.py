"""Check a real, isolated Rex server. Use an empty scratch directory for the fixture."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]


def run(home):
    home.mkdir(mode=0o700)  # Never reuse another fixture, socket or HOME.
    address = "unix://" + str(home / "s")
    binary = Path(shutil.which("rex")).resolve(strict=True)
    node = Path(shutil.which("node")).resolve(strict=True)
    project = home / "Planning"
    other = home / "Data work"
    tools = home / "tools"
    for path in [project, other, tools]:
        path.mkdir()
    # Only the synthetic executable can be selected. No provider or login is needed.
    stub = tools / "claude"
    subprocess.run(["cc", "-x", "c", "-", "-o", stub], check=True, text=True,
                   input="#include <unistd.h>\nint main(void) { sleep(60); return 0; }")
    config = home / "init.lua"
    config.touch()
    env = dict(PATH=f"{tools}:/usr/bin:/bin:/usr/sbin:/sbin", HOME=str(home), SHELL="/bin/zsh",
               REX_CONFIG=str(config), REX_SERVER=address, RWS_REX=str(binary),
               RWS_HOME=str(home / "store"), TERM="xterm-256color", LANG="en_US.UTF-8")

    def output(*args):
        return subprocess.check_output(args, cwd=ROOT, env=env, text=True, timeout=20).strip()

    def cli(*args):
        return json.loads(output(node, "bin/rws", *args, "--json"))

    def rex(*args):
        return json.loads(output(binary, "--autostart=false", "--server", address, *args))

    probe = "import {agentExecutable} from './rex/adapter.mjs'; console.log(agentExecutable('claude'))"
    if output(node, "--input-type=module", "-e", probe) != str(stub):
        raise RuntimeError("Unexpected agent executable")
    server = subprocess.Popen([binary, "server", "run", "--listen", address, "--restore=false",
                               "--state-dir", home / "server", "--config", config],
                              cwd=home, env=env, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if (home / "s").is_socket():
                break
            time.sleep(.05)
        status = rex("server", "status", "--json")
        assert status["session_count"] == 0 and server.poll() is None
        print("Private Rex", status["rex_version"], "API", status["api_revision"], flush=True)
        wid = cli("new", "Discovery", "--folder", project)["id"]
        cli("folder", wid, "attach", other)
        sid = cli("open", wid)["sessionId"]
        try:
            launched = cli("launch", wid, "claude", "--folder", other)
        except subprocess.CalledProcessError:
            for b in rex("block", "ls", "-s", sid, "--json")["blocks"]:
                print(output(binary, "--autostart=false", "-S", address, "capture",
                             "-s", sid, "-b", b["block_id"], "--trim")[-450:])
            raise
        block = launched["blockId"]
        assert launched["sessionId"] == sid
        for _ in range(40):
            fg = rex("block", "call", "-s", sid, "-b", block, "process").get("foreground") or {}
            if fg.get("name") == "claude":
                break
            time.sleep(.1)
        assert fg.get("cwd") == str(other) and fg["name"] == "claude", fg
        for thread in ("first-0001", "second-002", "second-002"):
            cli("register", "--workspace", wid, "--block", block, "--tool", "claude", "--thread", thread)
        view = cli("project", wid)
        assert view["sessionId"] == sid and view["folder"] == str(project)
        assert [a["threadId"] for a in view["agents"]] == ["second-002"]
        assert {c["threadId"] for c in view["conversations"]} == {"first-0001", "second-002"}
        assert all(c["folder"] == str(other) for c in view["conversations"])
        print("Attached folder launch, session reuse and conversation replacement passed")
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
