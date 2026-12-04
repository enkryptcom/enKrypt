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

/**
 * Opens the wallet (action.html) in a full browser tab, or focuses the wallet
 * tab if one is already open. Fallback for browsers without a side panel
 * (Opera, Chrome < 116).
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
 * the wallet in the browser's side panel instead of the popup.
 *
 * - Chrome / Edge: `sidePanel.setPanelBehavior` opens the panel on click.
 * - Firefox: `sidebarAction.toggle()` from `action.onClicked` (a user
 *   gesture, which the sidebar API requires).
 * - Neither available (Opera, older Chrome): opens the wallet tab.
 *
 * `default_popup` stays in the manifest on purpose: extension-bridge decides
 * that a page is the "popup" context by matching its path against
 * `manifest.action.default_popup`, and the background only accepts action
 * messages from that context. The side panel loads the same action.html, so
 * it's still treated as the popup. The popup itself is cleared at runtime so
 * the click reaches the panel / `action.onClicked` instead.
 *
 * Call it on every background start: a popup cleared with `setPopup` doesn't
 * reliably survive a browser restart or an extension reload.
 */
export const openActionOnClick = () => {
  const clearPopup = () => Browser.action.setPopup({ popup: '' });

  clearPopup();
  Browser.runtime.onStartup.addListener(clearPopup);

  const chromeSidePanel = globalThis.chrome?.sidePanel;
  if (chromeSidePanel?.setPanelBehavior) {
    chromeSidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch(console.error);
    return;
  }

  const sidebarAction = (Browser as any).sidebarAction;
  Browser.action.onClicked.addListener(() => {
    if (sidebarAction?.toggle) sidebarAction.toggle();
    else openAction();
  });
};

export default openAction;
