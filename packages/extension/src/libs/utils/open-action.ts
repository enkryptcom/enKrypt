//TEMP CHANGE - TAB Test
//brand new file
import Browser from 'webextension-polyfill';

const ACTION_PAGE = 'action.html';

/** Query flag on the side panel's URL (set in configs/vite/transform-manifest). */
export const SIDE_PANEL_CONTEXT = 'side-panel';

/** True when this page is running in the browser's side panel / sidebar. */
export const isSidePanel = () =>
  new URLSearchParams(window.location.search).get('context') ===
  SIDE_PANEL_CONTEXT;

/*
  ========================
    View mode
  ========================
*/
/**
 * Where the toolbar icon opens the wallet, picked in the header's view menu:
 * - `side-panel`: the browser's side panel, next to the page.
 * - `popup`: the classic toolbar popup, over the page.
 * - `tab`: a full browser tab.
 */
export type ViewMode = 'side-panel' | 'popup' | 'tab';

const VIEW_MODES: ViewMode[] = ['side-panel', 'popup', 'tab'];
const VIEW_MODE_KEY = 'enkrypt-view-mode';

export const getViewMode = async (): Promise<ViewMode> => {
  const stored = (await Browser.storage.local.get(VIEW_MODE_KEY))[
    VIEW_MODE_KEY
  ] as ViewMode;
  return VIEW_MODES.includes(stored) ? stored : 'side-panel';
};

const setViewMode = (mode: ViewMode) =>
  Browser.storage.local.set({ [VIEW_MODE_KEY]: mode });

const chromeSidePanel = () =>
  typeof chrome !== 'undefined' ? chrome.sidePanel : undefined;
const firefoxSidebar = () => (Browser as any).sidebarAction;

/** The browser can show the wallet in a side panel (Chrome / Edge, Firefox). */
export const hasSidePanel = () =>
  !!chromeSidePanel()?.open || !!firefoxSidebar()?.open;

/** Which view this page is running in. */
export const getCurrentView = async (): Promise<ViewMode> => {
  if (isSidePanel()) return 'side-panel';
  return (await Browser.tabs.getCurrent()) ? 'tab' : 'popup';
};

/**
 * Makes the toolbar icon open the given view: the popup is set (or cleared)
 * and Chrome opens the side panel itself; side panel on Firefox and the tab
 * go through `action.onClicked` (see openActionOnClick).
 */
const applyViewMode = async (mode: ViewMode) => {
  await Browser.action.setPopup({ popup: mode === 'popup' ? ACTION_PAGE : '' });
  await chromeSidePanel()
    ?.setPanelBehavior?.({ openPanelOnActionClick: mode === 'side-panel' })
    .catch(console.error);
};

/**
 * From the wallet UI (a click handler): saves the view, opens the wallet in
 * it and closes the current one. The side panel is opened before anything is
 * awaited: it needs the click's user gesture (Firefox only honours it
 * synchronously).
 */
export const switchViewMode = async (mode: ViewMode) => {
  // Before any await: Firefox drops the gesture after the first one.
  const fromSidePanel = isSidePanel();
  if (mode === 'side-panel' && firefoxSidebar()?.open) {
    firefoxSidebar().open();
  } else if (mode !== 'side-panel' && fromSidePanel) {
    firefoxSidebar()?.close?.();
  }

  const current = await getCurrentView().catch(() => undefined);
  if (mode === 'side-panel' && !firefoxSidebar()?.open) {
    const windowId = (await Browser.windows.getCurrent()).id;
    if (windowId !== undefined) {
      await chromeSidePanel()?.open({ windowId });
    }
  }

  await setViewMode(mode);
  await applyViewMode(mode);

  if (mode === current) return;
  if (mode === 'popup') {
    // Chrome 127+ opens the popup without a gesture; Firefox may refuse after
    // the awaits above, and the next toolbar click opens the popup anyway.
    await Browser.action.openPopup().catch(() => undefined);
  } else if (mode === 'tab') {
    await openAction();
  }
  window.close();
};

/*
  ========================
    Tab
  ========================
*/
/**
 * Opens the wallet (action.html) in a full browser tab, or focuses the wallet
 * tab if one is already open. Used by the `tab` view mode and as the fallback
 * for browsers without a side panel (Opera, Chrome < 116).
 *
 * The tab is found by URL prefix rather than a `tabs.query({ url })` match
 * pattern: Chrome doesn't accept the chrome-extension:// scheme in match
 * patterns. Reading `tab.url` relies on the `tabs` permission.
 */
const openAction = async () => {
  const actionURL = Browser.runtime.getURL(ACTION_PAGE);
  const tabs = await Browser.tabs.query({});
  const existing = tabs.find(tab => tab.url?.startsWith(actionURL));

  if (existing?.id !== undefined) {
    await Browser.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await Browser.windows.update(existing.windowId, { focused: true });
    }
    return existing;
  }

  return Browser.tabs.create({ url: actionURL });
};

/**
 * Background only: makes the toolbar icon (and its keyboard shortcut) open
 * the wallet in the saved view mode.
 *
 * - Popup: `action.setPopup(action.html)`.
 * - Side panel, Chrome / Edge: `sidePanel.setPanelBehavior` opens the panel.
 * - Side panel, Firefox: `sidebarAction.toggle()` from `action.onClicked` (a
 *   user gesture, which the sidebar API requires; hence the cached mode, so
 *   nothing is awaited first).
 * - Tab, or side panel without one (Opera, older Chrome): the wallet tab.
 *
 * `default_popup` stays in the manifest on purpose: extension-bridge decides
 * that a page is the "popup" context by matching its path against
 * `manifest.action.default_popup`, and the background only accepts action
 * messages from that context. The side panel and the tab load the same
 * action.html, so they're still treated as the popup.
 *
 * Re-applied on every background start (a popup set with `setPopup` doesn't
 * reliably survive a browser restart or an extension reload) and whenever the
 * mode changes.
 */
export const openActionOnClick = () => {
  let mode: ViewMode = 'side-panel';
  const apply = () =>
    getViewMode()
      .then(saved => {
        mode = saved;
        return applyViewMode(saved);
      })
      .catch(console.error);

  apply();
  Browser.runtime.onStartup.addListener(apply);
  Browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && VIEW_MODE_KEY in changes) apply();
  });

  // Fires only when there's no popup and Chrome isn't opening the panel.
  Browser.action.onClicked.addListener(() => {
    if (mode === 'side-panel' && firefoxSidebar()?.toggle) {
      firefoxSidebar().toggle();
      return;
    }
    if (mode === 'side-panel' && chromeSidePanel()?.setPanelBehavior) return;
    openAction();
  });
};

export default openAction;
