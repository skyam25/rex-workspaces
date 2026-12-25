"""Exercise raw keyboard handling in a private pseudo-terminal on macOS or Linux."""
import json
import os
import pty
import select
import subprocess
import tempfile
import termios
import time
from pathlib import Path


def until(master, marker):
    received = bytearray()
    end = time.monotonic() + 5
    while marker not in received:
        if time.monotonic() > end:
            raise AssertionError((marker, bytes(received[-500:])))
        if select.select([master], [], [], 0.1)[0]:
            received.extend(os.read(master, 8192))


def check(folder):
    cli = Path(__file__).resolve().parents[1] / "bin/rws"
    env = {"PATH": os.environ["PATH"], "HOME": folder, "RWS_HOME": folder + "/state"}

    def call(*args):
        return json.loads(subprocess.check_output(["node", cli, *args, "--json"], cwd=folder, env=env))

    workspace = call("new", "Panel smoke")["id"]
    call("task", workspace, "add", "Take a look")
    source = Path(folder, "notes.md")
    source.write_text("First version")
    call("source", workspace, "track", str(source), "--title", "Meeting notes")
    master, slave = pty.openpty()
    before = termios.tcgetattr(slave)
    proc = subprocess.Popen(["node", cli, "panel", workspace], env=env, cwd=folder,
                            stdin=slave, stdout=slave, stderr=slave)
    try:
        until(master, b"o Dashboard")
        os.write(master, b"c")
        until(master, b"b Brief only")
        os.write(master, b"q")
        until(master, b"Take a look")
        os.write(master, b"w")
        until(master, b"Moved to Waiting")
        assert call("task", workspace, "list")[0]["status"] == "waiting"
        os.write(master, b"\033[200~xq\033[201~\t")
        until(master, b"Registered agents")
        assert call("task", workspace, "list")[0]["status"] == "waiting"
        os.write(master, b"1n")
        until(master, b"Enter Save")
        os.write(master, b"quick task\r")
        until(master, b"Task added")
        assert call("task", workspace, "list")[-1]["title"] == "quick task"
        os.write(master, b"0")
        until(master, b"Check sources 0 of 1")
        source.write_text("Updated during panel session")
        os.write(master, b"r")
        until(master, b"Meeting notes")
        call("decision", workspace, "Reschedule interview")
        until(master, b"Reschedule interview")
        os.write(master, b"q")
        until(master, b"\033[?1049l")
        assert proc.wait(timeout=4) == 0
        assert before == termios.tcgetattr(slave)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        os.close(slave)
        os.close(master)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="rws-panel-") as temp:
        check(temp)
    print("Project refresh, catch-up cancellation, task moves, paste, view switching and tty restoration passed.")
