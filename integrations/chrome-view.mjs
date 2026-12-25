// Pass the URL to Chrome Pane in memory while keeping the TTY on stdin.
import { createReadStream } from 'node:fs';
import { pathToFileURL } from 'node:url';

let address = '';
for await (const chunk of createReadStream(null, { fd: 3, encoding: 'utf8' })) address += chunk;
const viewer = process.argv[2];
if (process.argv[3] === 'dashboard') {
  const { Viewer } = await import(new URL('viewer.mjs', pathToFileURL(viewer)));
  const { pngSize } = await import(new URL('util.mjs', pathToFileURL(viewer)));
  const { dashboardViewer } = await import('./dashboard-view.mjs');
  await dashboardViewer(Viewer, address, process.env.CHROME_PANE_USER_DATA_DIR, pngSize).run();
} else {
  process.argv = [process.execPath, viewer, 'view', address, '--transport', 'cdp',
    '--user-data-dir', process.env.CHROME_PANE_USER_DATA_DIR];
  await import(pathToFileURL(viewer));
}
