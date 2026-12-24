-- Palette actions only. Existing shortcuts and key modes are left untouched.
return function(node, root, preview)
  local function run(...)
    local res, err = rex.exec({node, root .. "/integrations/action.mjs", ...}, {timeout=30})
    if not res then error(err, 0) end
    if not res.ok then error(res.stderr ~= "" and res.stderr or "RWS timed out. Check the session before retrying.", 0) end
    return rex.json.decode(res.stdout)
  end
  local function answer(value, why, detail)
    if not value and why and why ~= "cancelled" then
      error(detail or ("Rex prompt unavailable (" .. why .. "). Run this from the Mac palette."), 0)
    end
    return value
  end
  local function choose(title, rows, placeholder)
    return answer(rex.ui.pick{title=title, items=rows, placeholder=placeholder or "Filter…"})
  end
  local function text(options)
    local value = answer(rex.ui.input(options))
    if value and value:match("%S") then return value end
  end
  -- Folder navigation stays in the Mac command palette. For files, the
  -- helper confines navigation and the final target to the chosen project.
  local function browse(id)
    local path
    while true do
      local dir
      if id then dir = run("files",id,path or "") else dir = run("folders",path or "") end
      local key = choose(dir.title,dir.rows,id and "Filter files…" or "Filter folders…")
      if not key then return end
      if key == "use" then return dir.path
      elseif key == "up" then path=dir.parent
      elseif key == "go" then
        local place = choose("Go to folder",dir.places,"Locations…")
        if place == "manual" then
          place = text{title="Go to folder",placeholder="~/Projects",confirm="Browse"}
        end
        -- Cancel a jump to return to the folder you were browsing.
        path = place or dir.path
      elseif key == "manual" then
        local file = text{title="File in project",placeholder="README.md",confirm="View file"}
        if file then return file end
      else
        local entry = dir.entries[tonumber(key)]
        path = (dir.path == "/" and "" or dir.path) .. "/" .. entry.name
        if not entry.folder then return path end
      end
    end
  end
  local function workspace(action)
    if action ~= "new" then
      local rows = {}
      for _,ws in ipairs(run("list")) do
        local badge = ws.waiting > 0 and (ws.waiting .. " waiting") or ""
        table.insert(rows,{id=ws.id,title=ws.name,subtitle=ws.folder,icon="folder",detail=badge})
      end
      table.insert(rows,{id="+",title="New workspace…",subtitle="Choose an existing project folder",icon="plus"})
      local key = choose(#rows == 1 and "Create your first workspace" or "Choose a workspace",rows)
      if key ~= "+" then return key end
    end
    local folder = browse()
    if not folder then return end
    local name = text{title="Workspace name",value=folder:match("([^/]+)$") or "",confirm="Create workspace"}
    if name then return run("create",name,folder) end
  end
  -- Use the invoking session's native tab rows. No terminal or split is created.
  local function sidebar()
    local view = assert(rex.session.view{})
    local mode = choose("Sidebar folders · " .. view.label,{
      {id="show",title="Show or refresh folders",subtitle="Update this session’s tab names on all clients",icon="folder"},
      {id="restore",title="Restore tab names",subtitle="Undo folder labels in this session"}
    })
    if not mode then return end
    local tabs = {}
    for _,w in ipairs(view.windows or {}) do
      local tab = {id=w.window_id,label=w.label,panes={}}
      if mode == "show" then
        for _,layer in ipairs(w.layers or {}) do
          for _,b in ipairs(layer.blocks or {}) do
            if b.creator_name == "com.superlogical.terminal" and b.label ~= "RWS folders" then
              local id = {session_id=view.session_id,block_id=b.block_id}
              local proc = rex.block.call(b.creator_name,"process",id)
              local fg = proc and proc.foreground
              if fg and fg.cwd and fg.cwd ~= "" and not proc.last_exit then
                local title = rex.block.call(b.creator_name,"title",id) or {}
                local pane = {cwd=fg.cwd,home=proc.home,program=fg.name}
                if not title.owner or title.owner.pid == fg.pid then pane.title=title.title end
                if b.block_id == w.focused_block_id then table.insert(tab.panes,1,pane)
                else table.insert(tab.panes,pane) end
              end
            end
          end
        end
      end
      if mode == "restore" or #tab.panes > 0 then table.insert(tabs,tab) end
    end
    if #tabs == 0 then return end
    local res,err = rex.exec({node,root .. "/rex/labels.mjs"},
      {stdin=rex.json.encode({mode=mode,tabs=tabs}),timeout=10})
    if not res then error(err,0) end
    if not res.ok then error(res.stderr,0) end
    local changes = rex.json.decode(res.stdout)
    local latest = assert(rex.session.view{session_id=view.session_id})
    for _,w in ipairs(latest.windows or {}) do
      for _,change in ipairs(changes) do
        if w.window_id == change.id and w.label == change.expected then
          assert(rex.session.set_window_label{session_id=view.session_id,window_id=w.window_id,label=change.label})
        end
      end
    end
  end
  local function perform(action)
    if action == "sidebar" then return sidebar() end
    if action == "tabs" then
      while true do
        local tabs = run("tabs")
        local key = choose("Tabs by folder",tabs.rows,"Filter by host, folder, program or title…")
        if not key then return end
        if key ~= "refresh" then
          local target = tabs.targets[tonumber(key)]
          local result = run("jump",rex.json.encode(target))
          rex.client.queue("session.select",{session_id=result.sessionId,window_id=result.windowId})
          return
        end
      end
    end
    if (action == "claude" or action == "codex") and not run("installed",action) then
      local other = action == "claude" and "codex" or "claude"
      local rows = {{id="cancel",title="Cancel",subtitle="Install " .. action .. " on the Rex server PATH first."}}
      if run("installed",other) then
        table.insert(rows,{id=other,title=other == "codex" and "Launch Codex instead…" or "Launch Claude Code instead…",icon="terminal"})
      end
      if choose(action .. " unavailable",rows) ~= other then return end
      action=other
    end
    local id = workspace(action)
    if not id then return end
    local result
    if action == "viewer" or (action == "browser" and not run("nativeBrowser")) then
      local path = browse(id)
      if not path then return end
      result = run("viewer",id,path)
    else
      result = run(action == "new" and "open" or action,id)
    end
    rex.client.queue("session.select",{session_id=result.sessionId,window_id=result.windowId})
  end
  local function install(action, title)
    rex.action{
      name="rws_" .. action, title="RWS · " .. title,
      run=function() perform(action) end
    }
  end
  install("tabs","Tabs by folder…")
  install("sidebar","Sidebar folders…")
  install("new","New workspace…")
  install("open","Open workspace…")
  install("panel","Open terminal panel…")
  install("dashboard","Open dashboard in browser…")
  install("claude","Launch Claude Code…")
  install("codex","Launch Codex…")
  if preview then
    install("browser","Browse project files…")
    install("viewer","View project file…")
  end
end
