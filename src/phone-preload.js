const { ipcRenderer } = require('electron');

const OWNPHONE_STYLE_ID = 'ownphone-simple-jobcakes-ui';
const DETAIL_BACK_ID = 'op-detail-back';
const DETAIL_HIDDEN_CLASS = 'op-detail-hidden';
const PHONE_INBOX_SELECTOR = '.phone-inbox';

let renderTimer = 0;
let initialListAttempts = 0;
let shouldEnsureNumberList = true;
let ensureListTimer = 0;
let internalNativeClick = false;
let incomingCallActive = false;
let paneMode = 'list';

const uiCss = `
  :root {
    color-scheme: light !important;
  }

  html,
  body {
    height: 100% !important;
    width: 100% !important;
    min-width: 0 !important;
    overflow: hidden !important;
    background: #f6f7f9 !important;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  }

  body {
    margin: 0 !important;
  }

  body,
  #root,
  #app,
  main,
  [role="main"] {
    height: 100% !important;
    width: 100% !important;
    max-width: none !important;
    min-width: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow-x: hidden !important;
  }

  .${DETAIL_HIDDEN_CLASS} {
    display: none !important;
  }

  .phone-inbox .phone-number-avatar.is-large,
  .phone-inbox .phone-compliance-status,
  .phone-inbox .phone-composer {
    display: none !important;
  }

  .app-topbar {
    margin: 0 !important;
    overflow: visible !important;
    position: relative !important;
    z-index: 1000000 !important;
  }

  .app-topbar .app-topbar-left {
    visibility: hidden !important;
  }

  .app-topbar .topbar-menu {
    position: relative !important;
    z-index: 1000002 !important;
  }

  .app-topbar .topbar-menu:not(:has(.topbar-avatar-btn[aria-expanded="true"])) .topbar-popover {
    display: none !important;
  }

  .app-topbar .topbar-menu:has(.topbar-avatar-btn[aria-expanded="true"]) .topbar-popover {
    display: block !important;
    position: absolute !important;
    top: calc(100% + 6px) !important;
    right: 0 !important;
    z-index: 2147483000 !important;
    min-width: 220px !important;
    max-width: min(320px, calc(100vw - 16px)) !important;
  }

  .app-topbar .topbar-menu:has(.topbar-avatar-btn[aria-expanded="true"]) .topbar-popover,
  .app-topbar .topbar-menu:has(.topbar-avatar-btn[aria-expanded="true"]) .topbar-popover * {
    visibility: visible !important;
  }

  .phone-workspace {
    display: block !important;
    height: calc(100vh - var(--op-profile-switcher-height, 0px)) !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    position: relative !important;
    z-index: 1 !important;
  }

  body.op-list-open .phone-workspace > .phone-sidebar,
  body.op-detail-open .phone-workspace > .phone-inbox {
    display: flex !important;
    flex-direction: column !important;
    height: 100% !important;
    min-height: 0 !important;
    margin: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: hidden !important;
  }

  .phone-page,
  .phone-sidebar,
  .phone-inbox,
  .phone-new-recipient,
  .phone-number-list,
  .phone-inbox-header,
  .phone-history-panel {
    border-radius: 0 !important;
  }

  .phone-page,
  .phone-sidebar,
  .phone-inbox {
    margin: 0 !important;
    padding: 0 !important;
    box-shadow: none !important;
  }

  .phone-page.phone-workspace {
    height: calc(100vh - var(--op-profile-switcher-height, 0px)) !important;
    min-height: 0 !important;
    overflow: hidden !important;
  }

  body.op-list-open .phone-workspace > .phone-inbox,
  body.op-detail-open .phone-workspace > .phone-sidebar {
    display: none !important;
  }

  .phone-sidebar > :not(.phone-new-recipient):not(.phone-number-list):not(:has(.phone-number-list)) {
    display: none !important;
  }

  .phone-new-recipient button[title="Open contacts"],
  .phone-new-recipient button[aria-label="Open contacts"] {
    display: none !important;
  }

  .phone-new-recipient-row {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) 48px !important;
    gap: 8px !important;
  }

  .phone-new-recipient-row input {
    min-width: 0 !important;
  }

  .phone-new-recipient-row .btn-primary,
  .phone-inbox .phone-header-actions button:not(.${DETAIL_HIDDEN_CLASS}),
  #${DETAIL_BACK_ID} {
    position: relative !important;
    height: 48px !important;
    width: 48px !important;
    min-width: 48px !important;
    flex: 0 0 48px !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: #6d35e8 !important;
    color: #ffffff !important;
    box-shadow: none !important;
    font-size: 0 !important;
    line-height: 1 !important;
  }

  .phone-new-recipient-row .btn-primary:hover,
  .phone-inbox .phone-header-actions button:not(.${DETAIL_HIDDEN_CLASS}):hover,
  #${DETAIL_BACK_ID}:hover {
    background: #5928c7 !important;
  }

  .phone-new-recipient-row .btn-primary svg,
  .phone-inbox .phone-header-actions button:not(.${DETAIL_HIDDEN_CLASS}) svg {
    position: absolute !important;
    inset: 50% auto auto 50% !important;
    width: 18px !important;
    height: 18px !important;
    margin: 0 !important;
    transform: translate(-50%, -50%) !important;
  }

  .phone-new-recipient label {
    display: none !important;
  }

  .phone-new-recipient,
  .phone-inbox-header {
    flex: 0 0 auto !important;
    min-height: 64px !important;
    height: 64px !important;
    padding: 8px !important;
    display: flex !important;
    align-items: center !important;
  }

  .phone-new-recipient-row {
    width: 100% !important;
    align-items: center !important;
  }

  .phone-number-list,
  .phone-history-panel {
    flex: 1 1 auto !important;
    min-height: 0 !important;
    overflow: auto !important;
    overflow-x: hidden !important;
  }

  .phone-number-list .phone-number-avatar {
    display: none !important;
  }

  .phone-number-list .phone-number-item {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    grid-template-columns: minmax(0, 1fr) auto !important;
    box-shadow: none !important;
  }

  .phone-number-list .phone-number-item:hover,
  .phone-number-list .phone-number-item:focus,
  .phone-number-list .phone-number-item:focus-visible,
  .phone-number-list .phone-number-item:focus-within,
  .phone-number-list .phone-number-item.is-active {
    border: 0 !important;
    background: #f1ecff !important;
    box-shadow: none !important;
  }

  #${DETAIL_BACK_ID}::before {
    position: absolute !important;
    inset: 50% auto auto 50% !important;
    content: "\\2039";
    font-size: 26px !important;
    font-weight: 700 !important;
    line-height: 1 !important;
    transform: translate(-50%, -54%) !important;
  }

  .phone-inbox .phone-title-block {
    align-items: center !important;
    gap: 8px !important;
    min-height: 48px !important;
  }

  .phone-inbox .phone-header-actions {
    display: flex !important;
    grid-template-columns: none !important;
    justify-content: flex-end !important;
    gap: 0 !important;
  }

  .phone-inbox-header {
    justify-content: space-between !important;
  }

`;

function getVisibleRect(element) {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return rect;
}

function isNumberListVisible() {
  const list = document.querySelector('.phone-number-list');
  return Boolean(list && getVisibleRect(list));
}

function restoreDetailUi() {
  for (const element of document.querySelectorAll(`.${DETAIL_HIDDEN_CLASS}`)) {
    element.classList.remove(DETAIL_HIDDEN_CLASS);
  }
}

function findPhoneInbox() {
  const inbox = document.querySelector(PHONE_INBOX_SELECTOR);
  if (!inbox || !getVisibleRect(inbox)) return null;
  return inbox;
}

function placeInboxBackButton(phoneInbox) {
  const titleBlock = phoneInbox.querySelector('.phone-title-block');
  const phoneHeading = titleBlock?.querySelector('h2');
  if (!titleBlock || !phoneHeading) return;

  const back = document.getElementById(DETAIL_BACK_ID) || document.createElement('button');
  back.id = DETAIL_BACK_ID;
  back.type = 'button';
  back.title = 'Back to phone numbers';
  back.onclick = goBackToNumberList;

  if (back.parentElement !== titleBlock || back.nextElementSibling !== phoneHeading.parentElement) {
    titleBlock.insertBefore(back, phoneHeading.parentElement);
  }
}

function hideInboxContactButton(phoneInbox) {
  for (const button of phoneInbox.querySelectorAll('.phone-header-actions button')) {
    if ((button.textContent || '').trim().toLowerCase() === 'contact') {
      button.classList.add(DETAIL_HIDDEN_CLASS);
    }
  }
}

function customizePhoneInbox() {
  const phoneInbox = findPhoneInbox();
  if (!phoneInbox) return;

  placeInboxBackButton(phoneInbox);
  hideInboxContactButton(phoneInbox);
}

function syncTopbarHeight() {
  const topbarHeight = document.querySelector('.app-topbar') ? '60px' : '0px';
  document.documentElement.style.setProperty('--op-profile-switcher-height', topbarHeight);
}

function isIncomingCallVisible() {
  const modal = document.querySelector('.global-phone-modal');
  const ringingState = modal?.querySelector('.global-phone-call-state.is-ringing');
  if (!modal || !ringingState) return false;
  return Boolean(getVisibleRect(modal));
}

function syncIncomingCallState() {
  const isIncomingCall = isIncomingCallVisible();

  if (isIncomingCall === incomingCallActive) return;
  incomingCallActive = isIncomingCall;
  ipcRenderer.send('incoming-call-state', isIncomingCall);
}

function applyPaneMode() {
  restoreDetailUi();

  document.body.classList.toggle('op-list-open', paneMode === 'list');
  document.body.classList.toggle('op-detail-open', paneMode === 'detail');

  if (paneMode === 'detail') {
    customizePhoneInbox();
  }
}

function findNativeBackControl() {
  const controls = [...document.querySelectorAll('button, a, [role="button"]')].filter((element) => {
    if (!getVisibleRect(element)) return false;
    return true;
  });

  const labeledBack = controls.find((element) => {
    const text = [
      element.textContent,
      element.getAttribute('aria-label'),
      element.title
    ].filter(Boolean).join(' ').toLowerCase();

    return text.includes('back') || text.includes('phone numbers');
  });

  if (labeledBack) return labeledBack;

  return controls.find((element) => {
    const rect = getVisibleRect(element);
    if (!rect) return false;
    return rect.top <= 180 && rect.left <= 90 && rect.width <= 72 && rect.height <= 56;
  });
}

function goBackToNumberList() {
  const backControl = findNativeBackControl();
  paneMode = 'list';

  if (backControl) {
    internalNativeClick = true;
    backControl.click();
    internalNativeClick = false;
    scheduleRender();
    return;
  }

  history.back();
}

function applyUi() {
  if (!document.head || !document.body) return;

  if (!document.getElementById(OWNPHONE_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = OWNPHONE_STYLE_ID;
    style.textContent = uiCss;
    document.head.appendChild(style);
  }

  applyPaneMode();
  syncTopbarHeight();
  syncIncomingCallState();
  scheduleNumberListFirst();
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(applyUi, 200);
}

function scheduleNumberListFirst() {
  if (!shouldEnsureNumberList) return;
  clearTimeout(ensureListTimer);
  ensureListTimer = setTimeout(ensureNumberListFirst, 150);
}

function ensureNumberListFirst() {
  if (!shouldEnsureNumberList) return;
  if (isNumberListVisible()) {
    shouldEnsureNumberList = false;
    paneMode = 'list';
    applyPaneMode();
    return;
  }

  if (initialListAttempts >= 24) {
    shouldEnsureNumberList = false;
    return;
  }

  initialListAttempts += 1;

  const backControl = findNativeBackControl();
  if (!backControl) {
    if (initialListAttempts === 8) history.back();
    scheduleNumberListFirst();
    return;
  }

  internalNativeClick = true;
  backControl.click();
  internalNativeClick = false;
  scheduleNumberListFirst();
}

window.addEventListener('DOMContentLoaded', () => {
  applyUi();

  const observer = new MutationObserver(scheduleRender);
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
});

document.addEventListener('click', (event) => {
  if (internalNativeClick) return;
  if (event.target.closest('.phone-number-list')) {
    paneMode = 'detail';
    shouldEnsureNumberList = false;
    setTimeout(scheduleRender, 150);
    return;
  }

  shouldEnsureNumberList = false;
}, true);

applyUi();
