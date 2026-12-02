//TEMP CHANGE - TAB Test
//brand new file
import Browser from 'webextension-polyfill';

const ACTION_PAGE = 'action.html';

/**
 * Opens the wallet (action.html) in a full browser tab, as onboarding does,
 * or focuses the wallet tab if one is already open.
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
 * the wallet tab instead of the popup.
 *
 * `default_popup` stays in the manifest on purpose: extension-bridge decides
 * that a page is the "popup" context by matching its path against
 * `manifest.action.default_popup`, and the background only accepts action
 * messages from that context. So the popup is cleared at runtime instead,
 * which makes the browser fire `action.onClicked`.
 *
 * Call it on every background start: a popup cleared with `setPopup` doesn't
 * reliably survive a browser restart or an extension reload.
 */
export const openActionOnClick = () => {
  const clearPopup = () => Browser.action.setPopup({ popup: '' });

  clearPopup();
  Browser.runtime.onStartup.addListener(clearPopup);
  Browser.action.onClicked.addListener(() => {
    openAction();
  });
};

export default openAction;
