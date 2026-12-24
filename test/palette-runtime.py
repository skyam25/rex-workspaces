"""Drive actual Rex Lua actions with scripted answers on a disposable local server.
Usage: python3 test/palette-runtime.py /path/to/server-binary [path/to/client-binary]
Scripted Mac UI, browser opener and agents. RWS_SMOKE_CODEX=1 starts the installed
Homebrew Codex with a disposable config and checks its sign-in screen without sending input.
"""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(sys.argv[1]).resolve(strict=True)
NODE = Path(shutil.which("node")).resolve()
LUA = """
local answers = rex.json.decode([==[ANSWERS]==])
local function nextAnswer()
  assert(#answers > 0,"Unexpected prompt")
  return table.remove(answers,1)
end
local function pick(options)
  local title = nextAnswer()
  if title == false then return nil,"cancelled" end
  for _,row in ipairs(options.items) do
    if row.title == title or (options.title == "Tabs by folder" and
       row.subtitle and row.subtitle:find(title,1,true)) then return row.id end
  end
  error("Missing choice " .. title .. " in " .. options.title)
end
local function input(options)
  local value = nextAnswer()
  if value == false then return nil,"cancelled" end
  if value == true then return assert(options.value) end
  return value
end
local api = rex
local selected
local rex = setmetatable({
  ui={pick=pick,input=input},
  client={queue=function(name,args)
    assert(name=="session.select" and args.session_id and not selected)
    selected = args
  end},
  action=function(a)
    local invoke = a.run
    a.run=function(ctx)
      invoke(ctx)
      assert(#answers == 0,"Unused answers")
      return selected or {cancelled=true}
    end
    api.action(a)
  end
},{__index=api})
"""

def dry_run(home):
    project = home / "Projects" / "Example repo"
    project.mkdir(parents=True)
    (project / "docs").mkdir()
    (project / "docs/Read me.md").write_text("Sample project text\n")
    app = home / "app"
    for folder in ["core", "rex", "bin", "web", "integrations"]:
        shutil.copytree(ROOT / folder, app / folder)
    shutil.copy2(ROOT / "package.json",app)
    real_codex = os.environ.get("RWS_SMOKE_CODEX") == "1"
    tools = home / ".local/bin"
    tools.mkdir(parents=True)
    codex_home = home / ".codex"
    codex_home.mkdir()
    (codex_home / "config.toml").write_text('cli_auth_credentials_store = "file"\n')
    for agent in ("claude", "codex"):
        if real_codex and agent=="codex": continue
        stub = tools / agent
        stub.write_text('#!/bin/sh\necho "TEST AGENT $* $RWS_WORKSPACE"\nexec /bin/sleep 120\n')
        stub.chmod(0o700)
    opener = tools / "mock-open"
    opener.write_text('#!/bin/sh\nprintf "%s" "$1" > "' + str(home / "url") + '"\n')
    opener.chmod(0o700)
    cli = app / "bin/rws"
    cli.write_text(cli.read_text().replace("'/usr/bin/open'", repr(str(opener))))
    assert str(opener) in cli.read_text()
    # Leave agent paths out of the GUI environment. Run production lookup and
    # launch code unchanged, and fail closed if a fixture would hit a real agent.
    address = "unix://" + str(home/"s.sock")
    config = home / "init.lua"
    env = dict(PATH="/usr/bin:/bin:/usr/sbin:/sbin", CODEX_HOME=str(codex_home),
               HOME=str(home), SHELL="/bin/zsh", TMPDIR=str(home), TERM="xterm-256color",
               RWS_REX=str(Path(sys.argv[2]).resolve(strict=True) if len(sys.argv)>2 else BINARY), REX_SERVER=address, RWS_HOME=str(home/"state"),
               REX_CONFIG=str(config), LANG="en_US.UTF-8")
    def output(*args, script=None):
        return subprocess.check_output(args,cwd=app,env=env,text=True,input=script,timeout=20)
    def resolved(agent):
        return json.loads(output(NODE,"--input-type=module","-e",
            "import {agentExecutable} from './rex/adapter.mjs'; console.log(JSON.stringify(agentExecutable(process.argv[1])))",agent))
    for agent in ("codex","claude"):
        expected = Path("/opt/homebrew/bin/codex") if agent=="codex" and real_codex else tools/agent
        if resolved(agent) != str(expected): raise RuntimeError("Unexpected agent path for " + agent)
    output(NODE,"integrations/palette.mjs","--preview","--apply")
    def rex(*args,script=None):
        return output(BINARY,"--autostart=false","--server",address,*args,script=script)
    proc = subprocess.Popen([BINARY,"server","run","--listen",address,"--state-dir",home/"server",
                             "--config",config,"--restore=false"],env=env,cwd=app,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if (home/"s.sock").is_socket(): break
            time.sleep(.05)
        assert proc.poll() is None and (home/"s.sock").is_socket()
        status = json.loads(rex("server","status","--json"))
        assert status["session_count"] == 0
        print("Testing",status["rex_version"],flush=True)
        actions = rex("actions")
        def invoke(name,*answers,anchor=None):
            assert "rws_"+name in actions
            script = LUA.replace("ANSWERS",json.dumps(answers)) + config.read_text()
            result = json.loads(rex("do","-",*(["-s",anchor,"-b",anchor] if anchor else []),"--origin","palette","--action","rws_"+name,"--json",script=script))
            if result.get("cancelled"): return None
            sid = result["session_id"]
            assert sid.startswith("session:")
            blocks = json.loads(rex("block","ls","-s",sid,"--json"))["blocks"]
            win = result.get("window_id")
            if win:
                blocks = [b for b in blocks if b["window_id"] == win]
                assert blocks
            print(name, [b["label"] for b in blocks],flush=True)
            return sid, blocks
        def visible(block, marker):
            for _ in range(30):
                screen = rex("capture","-s",sid,"-b",block["block_id"],"--trim")
                if marker in screen: return
                time.sleep(.1)
            raise AssertionError((marker,screen[:320]))
        assert invoke("open","New workspace…",False) is None
        assert invoke("new","Example repo","Use this folder",False) is None
        assert invoke("new","Example repo","↑  Up to Projects","Go to folder…","Home",
                      "Go to folder…","Projects","Example repo","Go to folder…",False,
                      "Use this folder",False) is None
        assert invoke("new","Go to folder…","Enter folder path…","~/Projects/Example repo",
                      "docs","↑  Up to Example repo","Use this folder",False) is None
        assert not json.loads(rex("ls","--json"))["sessions"]
        name = "Example repo"
        sid, blocks = invoke("new",name,"Use this folder",True)
        assert len(blocks)==2
        panel = next(b for b in blocks if b["label"]=="RWS panel")
        visible(panel,"Tasks")
        assert invoke("open",name)[0] == sid
        for _ in range(2):
            assert panel in invoke("panel",name)[1]
        assert len(json.loads(rex("block","ls","-s",sid,"--json"))["blocks"])==2
        shell = next(b for b in blocks if b != panel)
        def current_tab():
            return json.loads(rex("session","inspect",sid,"--json"))["windows"][0]
        original = current_tab()
        assert invoke("sidebar",False,anchor=shell["block_id"]) is None
        assert current_tab() == original
        for _ in range(2):
            assert invoke("sidebar","Show or refresh folders",anchor=shell["block_id"]) is None
            tab = current_tab()
            assert tab["label"] == "~/Projects/Example repo  ·  Terminal",tab["label"]
            assert tab["layers"] == original["layers"]
            assert tab["focused_block_id"] == original["focused_block_id"]
        assert invoke("sidebar","Restore tab names",anchor=shell["block_id"]) is None
        assert current_tab() == original
        assert invoke("tabs","Refresh folders",False) is None
        assert invoke("tabs","RWS panel")[0] == sid
        view = json.loads(rex("session","inspect",sid,"--json"))
        assert view["windows"][0]["focused_block_id"] == panel["block_id"]
        listing = json.loads(output(NODE,cli,"tabs","--json"))
        assert any(f["path"]==str(project) for f in listing[0]["folders"])
        assert all(p["title"]!="RWS folders" for f in listing[0]["folders"] for p in f["panes"])
        native = "com.superlogical.fs.browser" in rex("block","types","--json")
        assert invoke("viewer",name,"docs","↑  Up to Example repo","Enter file path…",False,False) is None
        file_answers = ["docs","Read me.md"]
        for action in ("browser","viewer"):
            browser = action=="browser"
            _, result = invoke(action,name,*([] if browser and native else file_answers))
            if native:
                flavor = "com.superlogical.fs.browser" if browser else "com.superlogical.viewer.file"
                assert any(b["flavor"]==flavor for b in result)
            else:
                visible(result[-1],"Sample project text")
        for agent in ("codex","claude"):
            _, result = invoke(agent,name)
            if agent=="codex" and real_codex:
                visible(result[-1],"Sign in with ChatGPT")
                print("Installed Codex reached sign-in with a minimal server PATH",flush=True)
            else:
                visible(result[-1],"TEST AGENT "+("--no-daemon " if agent=="codex" else " ")+"w")
        (tools/"claude").rename(tools/"disabled")
        if resolved("claude") is None:
            assert invoke("claude","Cancel") is None
        _, result = invoke("dashboard",name)
        visible(result[-1],"Private dashboard")
        for _ in range(30):
            if (home/"url").exists(): break
            time.sleep(.1)
        url=(home/"url").read_text()
        assert url.startswith("http://127.0.0.1:") and "id=w" in url
        with urllib.request.urlopen(url.split("#")[0],timeout=3) as page:
            assert page.status == 200
        assert len(json.loads(rex("ls","--json"))["sessions"])==1
        print("All ten palette flows passed. Native file blocks:",native,flush=True)
    finally:
        proc.terminate()
        proc.wait(timeout=12)

with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="rws-palette-") as folder:
    dry_run(Path(folder))
