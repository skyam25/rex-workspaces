// Chrome Pane exposes Viewer and uses hosted mode to give a page every row
// when its container owns the controls. Keep that mode local to the dashboard.
export function dashboardViewer(Viewer, address, userDataDir, pngSize) {
  const { origin, hostname, protocol } = new URL(address);
  if (hostname !== '127.0.0.1' || protocol !== 'http:' || !userDataDir)
    throw Error('Expected a private dashboard and a temporary browser profile.');

  class Dashboard extends Viewer {
    inDashboard() {
      const url = this.tab?.url;
      return this.screens.length === 1 && (URL.parse(url)?.origin === origin ||
        (!this.started && (!url || url === 'about:blank')));
    }

    onEvent(method, frame, sid) {
      const screen = this.here;
      if (!this.started && method === 'Page.screencastFrame' && this.hosted &&
          screen?.box && sid === screen.sid) {
        // Chrome can send its old window dimensions before the first layout.
        // Skip that flash. Ask once for a fresh frame if the page goes idle.
        const size = pngSize(frame.data);
        const box = size && screen.placeOf(size);
        if (!this.retried && (box?.c !== screen.box.cols || box?.r !== screen.box.rows)) {
          this.retry ??= setTimeout(() => {
            this.retried = true;
            if (!this.quitting && screen.sid === sid) screen.frames(screen.res).catch(() => {});
          }, 200).unref();
          return screen.ack(frame);
        }
        clearTimeout(this.retry);
        this.started = true;
      }
      return super.onEvent(method, frame, sid);
    }

    arrange(...args) {
      this.hosted = this.inDashboard();
      return super.arrange(...args);
    }

    changed(screen) {
      // A followed source link must regain the real address bar and navigation.
      if (this.mode === 'page' && this.inDashboard() !== this.hosted) return this.arrange();
      return super.changed(screen);
    }

    onMouse(ev) {
      if (!(ev.b & 64) || this.mode !== 'page' || !this.hosted || !this.inDashboard())
        return super.onMouse(ev);
      // Rex reports trackpad axes as separate wheel ticks (64/65 and 66/67).
      // Drop lateral drift. Shift explicitly pans wide boards sideways.
      const sideways = Boolean(ev.b & 4);
      if (ev.release || this.edit || !this.tab || (!sideways && (ev.b & 2))) return;
      const x = this.pixelMouse ? ev.x : (ev.x - 0.5) * this.term.cellW;
      const y = this.pixelMouse ? ev.y : (ev.y - 0.5) * this.term.cellH;
      const at = this.here.at(x, y);
      if (!at?.inside) return;
      const step = ev.b & 1 ? 32 : -32;
      this.here.tell('Input.dispatchMouseEvent', {
        type: 'mouseWheel', x: at.x, y: at.y,
        modifiers: (ev.b & 8 ? 1 : 0) | (ev.b & 16 ? 2 : 0),
        deltaX: sideways ? step : 0, deltaY: sideways ? 0 : step,
      });
    }

    drawBar() {
      if (this.mode === 'message') return;
      if (this.mode !== 'page' || !this.hosted) return super.drawBar();
      this.parts = [];
      const title = '\x1b]2;Rex Workspaces\x1b\\';
      if (this.titleSaid !== title) this.w((this.titleSaid = title));
    }

    // Never publish a dashboard URL to the viewer's browser-control files.
    publish() {}

    w(text) {
      // The upstream viewer sets a generic browser title on alternate-screen entry.
      if (text.startsWith('\x1b[?1049h')) text = text.replace(']2;Chrome', ']2;Rex Workspaces');
      return super.w(text);
    }
  }

  const fps = Number(process.env.RWS_DASHBOARD_FPS ?? 60);
  if (!Number.isInteger(fps) || fps < 10 || fps > 60)
    throw Error('RWS_DASHBOARD_FPS must be an integer from 10 to 60.');
  // Chrome Pane uses this fallback budget only when display feedback is absent or late.
  const rate = Number(process.env.RWS_DASHBOARD_MBPS ?? 14);
  if (!Number.isFinite(rate) || rate < 1 || rate > 20)
    throw Error('RWS_DASHBOARD_MBPS must be between 1 and 20 megabytes per second.');
  const pane = new Dashboard({ urls: [address], transport: 'cdp', userDataDir, front: true, parts: true, fps, rate });
  pane.message = 'Opening Rex Workspaces…';
  return pane;
}
