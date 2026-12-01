import './style.css';
import { decideView, rememberView, type ViewChoice } from './room/engine/capability';
import { mountPages } from './pages/pages';
import type { RoomHandle } from './room/engine/engine';

/**
 * Boot: capability gate, then Room or Pages. The room (and three.js) is a
 * dynamic import, so the Pages view ships none of its code.
 */

interface Mounted {
  view: ViewChoice;
  handle: RoomHandle | null;
  dispose(): void;
}

declare global {
  interface Window {
    __roomApp?: {
      decision: ReturnType<typeof decideView>;
      show(view: ViewChoice): Promise<void>;
      view(): ViewChoice | null;
      handle(): RoomHandle | null;
      /** StrictMode-style churn: mount, dispose, mount. Resolves with the canvas count. */
      strictRemount(): Promise<number>;
    };
  }
}

const app = document.getElementById('app')!;
const decision = decideView();
/** Dev only: ?assets=/some/dir/ loads a candidate room from elsewhere than /room/. */
const devAssetBase = import.meta.env.DEV ? new URLSearchParams(location.search).get('assets') ?? undefined : undefined;
let current: Mounted | null = null;
let token = 0;

const switchButton = document.createElement('button');
switchButton.type = 'button';
switchButton.className = 'view-switch';
document.body.appendChild(switchButton);

function updateSwitch(view: ViewChoice): void {
  if (view === 'room') {
    switchButton.textContent = 'Pages';
    switchButton.setAttribute('aria-label', 'Switch to Pages, the text view');
    switchButton.disabled = false;
  } else {
    switchButton.textContent = 'Room';
    switchButton.setAttribute('aria-label', 'Switch to the Room');
    switchButton.disabled = !decision.capability.webgl2;
    switchButton.title = decision.capability.webgl2 ? '' : 'This browser has no WebGL2';
  }
}

async function loadRoomView() {
  return import('./room/room-view');
}

async function show(view: ViewChoice): Promise<void> {
  const mine = ++token;
  current?.dispose();
  current = null;
  updateSwitch(view);

  if (view === 'pages') {
    const note = decision.view === 'pages' && mine === 1 ? `Showing the text version (${decision.reason}).` : undefined;
    const pages = mountPages(app, { note });
    current = { view, handle: null, dispose: pages.dispose };
    return;
  }

  const { mountRoomView } = await loadRoomView();
  if (mine !== token) return;
  const room = mountRoomView(app, {
    debug: decision.debug,
    bench: decision.bench,
    capability: decision.capability,
    assetBase: devAssetBase,
  });
  current = { view, handle: room.handle, dispose: room.dispose };
}

switchButton.addEventListener('click', () => {
  const next: ViewChoice = current?.view === 'room' ? 'pages' : 'room';
  rememberView(next);
  void show(next);
});

window.__roomApp = {
  decision,
  show,
  view: () => current?.view ?? null,
  handle: () => current?.handle ?? null,
  async strictRemount() {
    const { mountRoomView } = await loadRoomView();
    token += 1;
    current?.dispose();
    current = null;
    const opts = { debug: decision.debug, bench: false, capability: decision.capability, assetBase: devAssetBase };
    const first = mountRoomView(app, opts);
    first.dispose();
    const second = mountRoomView(app, opts);
    current = { view: 'room', handle: second.handle, dispose: second.dispose };
    updateSwitch('room');
    await second.handle.ready;
    return document.querySelectorAll('canvas').length;
  },
};

void show(decision.view);
