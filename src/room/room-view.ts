import { runBench } from './engine/bench';
import type { CapabilityReport } from './engine/capability';
import { mountRoom, type RoomHandle } from './engine/engine';
import { manifest, validateManifest } from './manifest';
import { mountChrome } from './ui/chrome';
import './ui/ui.css';
import { mountLoaderHost } from './ui/loader';
import { mountOutside } from './ui/outside';
import { mountPanelHost } from './ui/panel';

export interface RoomViewOptions {
  debug: string | null;
  bench: boolean;
  capability: CapabilityReport;
  /** Where public/room/ lives; defaults to '/room/'. */
  assetBase?: string;
}

export interface RoomView {
  handle: RoomHandle;
  dispose(): void;
}

/** Room = engine + the minimal overlay hosts (loader, panel, quality, credit) + optional bench. */
export function mountRoomView(container: HTMLElement, opts: RoomViewOptions): RoomView {
  if (import.meta.env.DEV) {
    for (const problem of validateManifest()) console.warn(`[room] manifest: ${problem}`);
  }

  const host = document.createElement('div');
  host.className = 'room-host';
  container.appendChild(host);

  // the bench reports the bytes and stage times of a first load: keep the lamp-off preload out of it
  const handle = mountRoom(host, { debug: opts.debug, manifest, assetBase: opts.assetBase, idlePreload: !opts.bench });
  const offChrome = mountChrome(host, handle, manifest) as (() => void) & { armHint(): void };
  const offLoader = mountLoaderHost(host, handle.events, {
    still: `${opts.assetBase ?? '/room/'}still.jpg`,
    onEnter: () => {
      handle.audio.enter();
      offChrome.armHint();
    },
    onPages: () => document.querySelector<HTMLButtonElement>('.view-switch')?.click(),
  });
  // the sheet's Back steps out to where the visitor was (a zone or home), like Escape
  const offPanel = mountPanelHost(host, handle.events, manifest, () => void handle.back());

  // the window leads to the portfolio (ui/outside.ts)
  const offOutside = mountOutside(host, handle, opts.assetBase ?? '/room/');

  const stopBench = opts.bench
    ? runBench(handle, host, { renderer: opts.capability.renderer, softwareRenderer: opts.capability.softwareRenderer })
    : null;

  let disposed = false;
  return {
    handle,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopBench?.();
      offOutside();
      offPanel();
      offLoader();
      offChrome();
      handle.dispose();
      host.remove();
    },
  };
}
