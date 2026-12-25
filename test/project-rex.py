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
                   input="""#include <unistd.h>
                   #include <stdio.h>
                   int main(int argc, char **argv) {
                     if (argc > 1) {
                       FILE *f = fopen("launch-args.txt", "w");
                       if (!f) return 2;
                       for (int i = 1; i < argc; i++) fprintf(f,"%s\\n",argv[i]);
                       fclose(f);
                     }
                     sleep(60); return 0;
                   }""")
    for engine in ("codex","pi","opencode"):
        shutil.copy2(stub, tools/engine)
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
    for engine in ("codex","pi","opencode"):
        if output(node, "--input-type=module", "-e", probe.replace("claude", engine)) != str(tools/engine):
            raise RuntimeError("Unexpected review executable")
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
        def startup():
            return subprocess.check_output(
                [node, "integrations/session-start.mjs", "claude"], cwd=ROOT,
                env=dict(env, REX_BLOCK=block, RWS_WORKSPACE=wid), timeout=15, text=True,
                input=json.dumps(dict(hook_event_name="SessionStart", session_id="second-002")))
        assert startup() == ""
        (other / "meeting.md").write_text("Private discussion.\nDecision: Invite five pilot teams.")
        cli("source", wid, "track", other / "meeting.md")
        candidate = cli("insights", wid)["suggestions"][0]
        cli("proposal", wid, "accept", candidate["id"], "--scope", "Pilot")
        cli("auto-context", wid, "on")
        context = cli("brief", wid)["text"]
        assert "Invite five pilot teams" in context and "Private discussion" not in context
        assert json.loads(startup()) == {"hookSpecificOutput": {
            "hookEventName": "SessionStart", "additionalContext": context}}
        cli("auto-context", wid, "off")
        assert startup() == ""
        print("Verified SessionStart opt-in, accepted decision, scope and preview parity")
        view = cli("project", wid)
        assert view["sessionId"] == sid and view["folder"] == str(project)
        assert [a["threadId"] for a in view["agents"]] == ["second-002"]
        assert {c["threadId"] for c in view["conversations"]} == {"first-0001", "second-002"}
        assert all(c["folder"] == str(other) for c in view["conversations"])
        print("Attached folder launch, session reuse and conversation replacement passed")
        cli("model",wid,"review","gpt-6-luna")
        opened=cli("catch-up",wid,"--open")
        assert opened["sessionId"]==sid and opened["role"]=="review"
        captured=project/"launch-args.txt"
        for _ in range(40):
            if captured.exists() and captured.stat().st_size: break
            time.sleep(.1)
        argv=captured.read_text().splitlines()
        assert len(argv)==4 and argv[:3]==["--no-daemon","--model","gpt-6-luna"],argv
        assert "rws catch-up . --json" in argv[3] and "Wait for my approval" in argv[3]
        assert "Private discussion" not in argv[3]
        print("Catch-up review passed with the selected model and one fixed prompt argument")
        for engine,flags in [("pi",["--model","lab/test:low"]),("claude",["--model","sonnet"]),("opencode",["--standalone","--prompt"])]:
            captured.write_text("")
            config=cli("catch-up",wid,"config","--tool",engine,"--mode","brief",*(flags if engine!="opencode" else []))
            assert config["tool"]==engine and config["mode"]=="brief"
            opened=cli("catch-up",wid,"--open")
            assert opened["sessionId"]==sid and opened["tool"]==engine and opened["mode"]=="brief"
            for _ in range(60):
                if captured.stat().st_size: break
                time.sleep(.1)
            argv=captured.read_text().splitlines()
            assert argv[:-1]==flags and "rws catch-up . --brief-only --json" in argv[-1],argv
            print(engine,"brief passed with isolated model options")
        assert cli("catch-up",wid,"--open","--tool","codex","--mode","review")["model"]=="gpt-6-luna"
        assert cli("catch-up",wid,"config")["tool"]=="opencode"
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
