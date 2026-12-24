-- Run as a short-lived "rex do" client. Attachments end with this client.
-- Read only pane metadata. Never request terminal content or command arguments.
local server = assert(rex.call("server.status"))
local result = {hostId=server.host_id, instance=server.instance_id, panes={}, skipped=0}
local target = rex.args or {}
if target.instance and (target.instance ~= result.instance or target.hostId ~= result.hostId) then
  error("Host changed. Refresh the tab list.", 0)
end
if target.localList and rex.servers then result.servers = rex.servers() end

local function inspect(session, tab, block, tabIndex, paneIndex)
  local id = {session_id=session.session_id, block_id=block.block_id}
  local function read(method)
    return rex.block.call(block.creator_name, method, id) or {}
  end
  local row = {
    sessionId=session.session_id, session=session.label,
    windowId=tab.window_id, tab=tab.label, blockId=block.block_id,
    tabIndex=tabIndex, paneIndex=paneIndex, label=block.label, hostId=block.host_id or server.host_id,
  }
  if block.creator_name == "com.superlogical.terminal" then
    local proc = read("process")
    local fg = proc.foreground or {}
    row.program, row.home, row.cwd = fg.name, proc.home, fg.cwd
    if not row.cwd or row.cwd == "" then
      row.cwd = read("pwd").pwd
      if row.cwd then row.reported = true end
    end
    local title = read("title")
    if not title.owner or title.owner.pid == fg.pid then row.title = title.title end
    if proc.last_exit ~= nil then row.state = "exited"
    elseif not fg.pid then row.state = "unknown"
    else
      for _,record in ipairs(read("program_status").records or {}) do
        if record.owner and record.owner.pid == fg.pid then row.state = record.state break end
      end
    end
  else
    row.program = block.label or block.flavor
  end
  return row
end

local function visit(session)
  local attached = rex.call("session.attach",{session_id=session.session_id})
  if not attached then result.skipped = result.skipped + 1 return end
  for tabIndex,tab in ipairs(attached.view.windows or {}) do
    local paneIndex = 0
    for _,layer in ipairs(tab.layers or {}) do
      for _,block in ipairs(layer.blocks or {}) do
        paneIndex = paneIndex + 1
        if target.blockId then
          if tab.window_id == target.windowId and block.block_id == target.blockId then
            if tab.focused_block_id ~= block.block_id or attached.view.active_window_id ~= tab.window_id then
              assert(rex.call("session.focus_block",{session_id=session.session_id,block_id=block.block_id}))
            end
            return true
          end
        else
          table.insert(result.panes,inspect(session,tab,block,tabIndex,paneIndex))
        end
      end
    end
  end
end
for _,session in ipairs(assert(rex.call("session.list")).sessions or {}) do
  if not target.blockId or target.sessionId == session.session_id then
    if visit(session) then return {sessionId=session.session_id,windowId=target.windowId} end
  end
end
if target.blockId then error("Pane moved or closed. Refresh the tab list.",0) end
return result
