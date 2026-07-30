const NEW_TAB_URL = 'about:blank';
const SEARCH_URL = 'https://www.google.com/search?q=';

const tabsElement = document.getElementById('tabs');
const viewsElement = document.getElementById('views');
const favoritesBar = document.getElementById('favoritesBar');
const addressForm = document.getElementById('addressForm');
const addressInput = document.getElementById('addressInput');
const zoomBadge = document.getElementById('zoomBadge');
const favoriteButton = document.getElementById('favoriteButton');
const reloadButton = document.getElementById('reloadButton');
const editorToolbar = document.getElementById('editorToolbar');
const editorToolbarButtons = [...document.querySelectorAll('.editor-url-button')];
const newFileButton = document.getElementById('newFileButton');
const openFileButton = document.getElementById('openFileButton');
const newTabButton = document.getElementById('newTabButton');
const minimizeButton = document.getElementById('minimizeButton');
const closeButton = document.getElementById('closeButton');

const tabs = new Map();
let activeTabId = null;
let nextTabId = 1;

const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 5;
const ZOOM_STEP = 0.1;
const MIN_TAB_WIDTH = 52;
const MAX_TAB_WIDTH = 240;
const MINI_TAB_WIDTH = 38;
const NEW_TAB_BUTTON_WIDTH = 32;
const FAVORITES_STORAGE_KEY = 'stealth-browser:favorites';
const TABS_STORAGE_KEY = 'stealth-browser:tabs';

let favorites = loadFavorites();
let isRestoringTabs = false;

function createTab(initialUrl = NEW_TAB_URL) {
  const tab = createBaseTab({
    fallbackIcon: 'G',
    title: 'New tab'
  });
  const webview = document.createElement('webview');
  const newTabPage = document.createElement('section');

  webview.className = 'browser-view';
  webview.partition = 'persist:browser';
  webview.allowpopups = 'true';
  webview.preload = new URL('webview-preload.js', window.location.href).href;
  webview.src = normalizeAddress(initialUrl);
  newTabPage.className = 'new-tab-page';

  Object.assign(tab, {
    url: initialUrl,
    favicon: '',
    type: 'browser',
    isLoading: false,
    zoomFactor: 1,
    newTabPage,
    webview
  });

  tabs.set(tab.id, tab);
  tabsElement.append(tab.tabButton);
  viewsElement.append(webview, newTabPage);
  renderIcons();
  renderNewTabPage(tab);
  bindTabEvents(tab);
  activateTab(tab.id);
  updateTabWidths();
  updateTabEdgeClasses();
  if (initialUrl === NEW_TAB_URL) {
    focusAddressBar();
  }
  persistTabs();

  return tab;
}

function createEditorTab(file = {}) {
  const editorMode = getEditorMode(file.name || '');
  const tab = createBaseTab({
    fallbackIcon: 'T',
    title: file.name || 'Untitled.md'
  });
  const editorShell = document.createElement('section');
  const editorHost = document.createElement('div');
  const textEditor = document.createElement('textarea');

  editorShell.className = 'editor-shell';
  editorHost.className = 'editor-host';
  textEditor.className = 'text-editor';
  textEditor.value = file.content || '';
  textEditor.spellcheck = true;
  editorShell.append(editorHost, textEditor);
  textEditor.hidden = editorMode !== 'text';
  editorHost.hidden = editorMode === 'text';

  Object.assign(tab, {
    content: file.content || '',
    dirty: false,
    editorShell,
    editorHost,
    editorInstance: null,
    editorMode,
    filePath: file.filePath || '',
    name: file.name || 'Untitled.md',
    textEditor,
    type: 'editor'
  });

  tabs.set(tab.id, tab);
  tabsElement.append(tab.tabButton);
  viewsElement.append(editorShell);
  renderIcons();
  bindTabButtonEvents(tab);
  bindEditorEvents(tab);
  activateTab(tab.id);
  updateTabWidths();
  updateTabEdgeClasses();
  requestAnimationFrame(() => initializeEditor(tab));
  persistTabs();

  return tab;
}

function createBaseTab({ fallbackIcon = 'N', title = 'New tab' } = {}) {
  const id = String(nextTabId++);
  const tabButton = document.createElement('button');
  const leftCorner = createTabCorner('left');
  const rightCorner = createTabCorner('right');
  const tabContent = document.createElement('span');
  const splitter = document.createElement('span');
  const faviconElement = document.createElement('span');
  const titleElement = document.createElement('span');
  const closeButton = document.createElement('span');

  tabButton.className = 'tab';
  tabButton.type = 'button';
  tabButton.dataset.tabId = id;
  tabButton.title = title;
  tabContent.className = 'tab-content';
  splitter.className = 'tab-splitter';
  faviconElement.className = 'tab-favicon';
  faviconElement.textContent = fallbackIcon;
  titleElement.className = 'tab-title';
  titleElement.textContent = title;
  closeButton.className = 'tab-close';
  closeButton.innerHTML = '<i data-lucide="x"></i>';
  closeButton.title = 'Close tab';
  closeButton.setAttribute('aria-label', 'Close tab');
  tabContent.append(faviconElement, titleElement, closeButton);
  tabButton.append(leftCorner, tabContent, rightCorner, splitter);

  return {
    faviconElement,
    id,
    tabButton,
    title,
    titleElement
  };
}

function bindTabEvents(tab) {
  bindTabButtonEvents(tab);

  if (tab.type !== 'browser') return;

  bindBrowserEvents(tab);
}

function bindTabButtonEvents(tab) {
  tab.tabButton.addEventListener('click', (event) => {
    if (event.target.closest('.tab-close')) {
      closeTab(tab.id);
      return;
    }

    activateTab(tab.id);
  });
}

function bindBrowserEvents(tab) {
  tab.webview.addEventListener('did-start-loading', () => {
    tab.isLoading = true;
    updateControls();
  });

  tab.webview.addEventListener('did-stop-loading', () => {
    tab.isLoading = false;
    updateTabState(tab);
  });

  tab.webview.addEventListener('did-navigate', (event) => {
    tab.url = event.url;
    updateTabState(tab);
  });

  tab.webview.addEventListener('did-navigate-in-page', (event) => {
    tab.url = event.url;
    updateTabState(tab);
  });

  tab.webview.addEventListener('page-title-updated', (event) => {
    tab.title = event.title || getDisplayUrl(tab.url);
    updateTabLabel(tab);
  });

  tab.webview.addEventListener('page-favicon-updated', (event) => {
    const favicon = event.favicons?.[0];
    tab.favicon = favicon || '';
    tab.faviconElement.style.backgroundImage = favicon ? `url("${favicon}")` : '';
    tab.faviconElement.textContent = favicon ? '' : getFallbackIcon(tab.url);
    updateControls();
  });

  tab.webview.addEventListener('new-window', (event) => {
    createTab(event.url);
  });

  tab.webview.addEventListener('dom-ready', () => {
    updateTabState(tab);
  });

  tab.webview.addEventListener('ipc-message', (event) => {
    if (event.channel !== 'zoom-changed') return;

    tab.zoomFactor = event.args[0] || 1;
    updateControls();
  });
}

function bindEditorEvents(tab) {
  tab.textEditor.addEventListener('input', () => markEditorDirty(tab));
}

function initializeEditor(tab) {
  if (!tab || tab.type !== 'editor') return;

  if (tab.editorMode === 'text' || tab.editorMode === 'markdownFallback') {
    tab.textEditor.focus();
    return;
  }

  if (tab.editorInstance) return;
  if (!window.Quill || !window.markdownit || !window.TurndownService) {
    switchEditorToPlainText(tab);
    return;
  }

  try {
    const markdown = window.markdownit({
      breaks: true,
      html: false,
      linkify: true
    });
    const initialHtml = markdown.render(tab.content || '');
    tab.turndownService = new window.TurndownService({
      codeBlockStyle: 'fenced',
      headingStyle: 'atx'
    });
    tab.editorInstance = new window.Quill(tab.editorHost, {
      modules: {
        toolbar: false
      },
      placeholder: '',
      theme: 'snow'
    });

    tab.editorInstance.clipboard.dangerouslyPasteHTML(initialHtml);
    tab.editorInstance.on('text-change', () => {
      markEditorDirty(tab);
    });
    tab.editorInstance.focus();
  } catch (error) {
    console.warn('Failed to initialize WYSIWYG Markdown editor:', error);
    switchEditorToPlainText(tab);
  }
}

function markEditorDirty(tab) {
  if (tab.type !== 'editor') return;

  tab.content = getEditorContent(tab);
  if (!tab.dirty) {
    tab.dirty = true;
    updateTabLabel(tab);
  }
  persistTabs();
}

function getEditorContent(tab) {
  if (tab.editorMode === 'text' || tab.editorMode === 'markdownFallback') return tab.textEditor.value;
  if (!tab.editorInstance || !tab.turndownService) return tab.content ?? '';
  return tab.turndownService.turndown(tab.editorInstance.root.innerHTML).trim();
}

function switchEditorToPlainText(tab) {
  tab.editorMode = 'markdownFallback';
  tab.textEditor.value = tab.content || '';
  tab.editorHost.hidden = true;
  tab.textEditor.hidden = false;
  tab.textEditor.focus();
  updateControls();
}

function runEditorCommand(command) {
  const tab = getActiveTab();
  if (tab?.type !== 'editor') return;

  if (tab.editorMode === 'markdown' && tab.editorInstance) {
    runQuillCommand(tab, command);
    return;
  }

  runPlainTextCommand(tab, command);
}

function runQuillCommand(tab, command) {
  const quill = tab.editorInstance;
  const range = quill.getSelection(true);
  const format = quill.getFormat(range);

  if (command === 'heading') {
    quill.formatLine(range.index, range.length, 'header', format.header ? false : 2);
  } else if (command === 'bold') {
    quill.format('bold', !format.bold);
  } else if (command === 'italic') {
    quill.format('italic', !format.italic);
  } else if (command === 'strike') {
    quill.format('strike', !format.strike);
  } else if (command === 'bulletList') {
    quill.formatLine(range.index, range.length, 'list', format.list === 'bullet' ? false : 'bullet');
  } else if (command === 'orderedList') {
    quill.formatLine(range.index, range.length, 'list', format.list === 'ordered' ? false : 'ordered');
  } else if (command === 'quote') {
    quill.formatLine(range.index, range.length, 'blockquote', !format.blockquote);
  } else if (command === 'codeBlock') {
    quill.formatLine(range.index, range.length, 'code-block', !format['code-block']);
  } else if (command === 'link') {
    const href = window.prompt('Link URL', 'https://');
    if (href) quill.format('link', href);
  }

  quill.focus();
  markEditorDirty(tab);
}

function runPlainTextCommand(tab, command) {
  const editor = tab.textEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const selectedText = editor.value.slice(start, end) || 'text';
  let nextText = selectedText;

  if (command === 'heading') nextText = `## ${selectedText}`;
  if (command === 'bold') nextText = `**${selectedText}**`;
  if (command === 'italic') nextText = `*${selectedText}*`;
  if (command === 'strike') nextText = `~~${selectedText}~~`;
  if (command === 'bulletList') nextText = `- ${selectedText}`;
  if (command === 'orderedList') nextText = `1. ${selectedText}`;
  if (command === 'quote') nextText = `> ${selectedText}`;
  if (command === 'codeBlock') nextText = `\n\`\`\`\n${selectedText}\n\`\`\`\n`;
  if (command === 'link') nextText = `[${selectedText}](https://)`;

  editor.setRangeText(nextText, start, end, 'select');
  markEditorDirty(tab);
  editor.focus();
}

function activateTab(id) {
  if (!tabs.has(id)) return;

  activeTabId = id;
  for (const tab of tabs.values()) {
    const isActive = tab.id === id;
    const isBlankActive = isActive && tab.type === 'browser' && tab.url === NEW_TAB_URL;
    tab.tabButton.classList.toggle('active', isActive);
    tab.webview?.classList.toggle('active', isActive && tab.type === 'browser' && !isBlankActive);
    tab.newTabPage?.classList.toggle('active', isBlankActive);
    tab.editorShell?.classList.toggle('active', isActive);
  }

  updateTabEdgeClasses();
  updateControls();
  if (getActiveTab()?.type === 'browser' && getActiveTab()?.url === NEW_TAB_URL) {
    focusAddressBar();
  } else if (getActiveTab()?.type === 'editor') {
    requestAnimationFrame(() => {
      const tab = getActiveTab();
      initializeEditor(tab);
      if (tab?.editorMode === 'markdown') tab.editorInstance?.focus();
    });
  }
  persistTabs();
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;

  const tabIds = [...tabs.keys()];
  const closedIndex = tabIds.indexOf(id);
  tab.tabButton.remove();
  tab.webview?.remove();
  tab.newTabPage?.remove();
  tab.editorShell?.remove();
  tabs.delete(id);
  updateTabEdgeClasses();
  updateTabWidths();

  if (tabs.size === 0) {
    createTab();
    return;
  }

  if (activeTabId === id) {
    const nextId = tabIds[closedIndex + 1] || tabIds[closedIndex - 1] || [...tabs.keys()][0];
    activateTab(nextId);
  }
  persistTabs();
}

function updateTabState(tab) {
  tab.url = tab.webview.getURL() || tab.url;
  updateTabLabel(tab);
  updateTabContentVisibility(tab);
  updateControls();
  persistTabs();
}

function updateTabLabel(tab) {
  const label = getTabLabel(tab);
  tab.titleElement.textContent = label;
  tab.tabButton.title = label;
  if (tab.type === 'browser' && !tab.faviconElement.style.backgroundImage) {
    tab.faviconElement.textContent = getFallbackIcon(tab.url);
  }
}

function updateTabContentVisibility(tab) {
  const isActive = tab.id === activeTabId;
  const isBlankActive = isActive && tab.type === 'browser' && tab.url === NEW_TAB_URL;
  tab.webview?.classList.toggle('active', isActive && tab.type === 'browser' && !isBlankActive);
  tab.newTabPage?.classList.toggle('active', isBlankActive);
  tab.editorShell?.classList.toggle('active', isActive);
}

function updateControls() {
  const tab = getActiveTab();
  if (!tab) return;

  const isBrowser = tab.type === 'browser';
  const isEditor = tab.type === 'editor';
  document.body.classList.toggle('is-editor-tab', isEditor);
  document.body.classList.toggle('is-text-editor-tab', isEditor && tab.editorMode === 'text');
  reloadButton.disabled = false;
  favoriteButton.disabled = !isBrowser || !canFavorite(tab.url);
  editorToolbar.hidden = !isEditor;
  for (const button of editorToolbarButtons) {
    button.disabled = !isEditor;
  }
  reloadButton.title = isBrowser ? (tab.isLoading ? 'Stop' : 'Reload') : 'Save file';
  reloadButton.setAttribute('aria-label', reloadButton.title);
  setButtonIcon(reloadButton, isBrowser ? (tab.isLoading ? 'x' : 'rotate-cw') : 'save');
  zoomBadge.textContent = isBrowser ? `${Math.round(tab.zoomFactor * 100)}%` : tab.editorMode === 'text' ? 'TXT' : 'MD';
  favoriteButton.classList.toggle('is-active', isBrowser && isFavorite(tab.url));
  favoriteButton.title = isBrowser && isFavorite(tab.url) ? 'Favorite saved' : 'Add favorite';
  favoriteButton.setAttribute('aria-label', favoriteButton.title);

  if (document.activeElement !== addressInput) {
    addressInput.value = getAddressValue(tab);
  }
}

function getActiveTab() {
  return tabs.get(activeTabId);
}

function getTabLabel(tab) {
  if (tab.type === 'editor') return `${tab.dirty ? '*' : ''}${tab.name || 'Untitled.md'}`;
  return tab.title || getDisplayUrl(tab.url) || 'New tab';
}

function getAddressValue(tab) {
  if (tab.type === 'editor') return tab.filePath || tab.name || 'Untitled.md';
  return tab.url === NEW_TAB_URL ? '' : tab.url || '';
}

function getEditorMode(fileName) {
  return fileName.toLowerCase().endsWith('.txt') ? 'text' : 'markdown';
}

function normalizeAddress(value) {
  const text = value.trim();
  if (!text) return NEW_TAB_URL;
  if (text === NEW_TAB_URL) return NEW_TAB_URL;

  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return text;
  if (looksLikeDomain(text)) return `https://${text}`;

  return `${SEARCH_URL}${encodeURIComponent(text)}`;
}

function looksLikeDomain(value) {
  return !value.includes(' ') && /^[^\s.]+\.[^\s]+/.test(value);
}

function getDisplayUrl(url) {
  if (url === NEW_TAB_URL) return 'New tab';

  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function getFallbackIcon(url) {
  const host = getDisplayUrl(url);
  return host ? host[0].toUpperCase() : 'G';
}

function createTabCorner(side) {
  const corner = document.createElement('span');
  corner.className = `tab-corner tab-corner-${side}`;
  corner.innerHTML = side === 'left'
    ? '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M10 0v10H0c5.5 0 10-4.5 10-10Z"/></svg>'
    : '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0v10h10C4.5 10 0 5.5 0 0Z"/></svg>';
  return corner;
}

addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const tab = getActiveTab();
  if (!tab) return;

  if (tab.type !== 'browser') {
    createTab(normalizeAddress(addressInput.value));
    return;
  }

  tab.webview.loadURL(normalizeAddress(addressInput.value));
});

addressInput.addEventListener('focus', () => {
  requestAnimationFrame(() => addressInput.select());
});

addressInput.addEventListener('pointerup', (event) => {
  if (addressInput.selectionStart !== addressInput.selectionEnd) {
    event.preventDefault();
  }
});

reloadButton.addEventListener('click', () => {
  const tab = getActiveTab();
  if (!tab) return;

  if (tab.type === 'editor') {
    saveActiveEditorTab();
    return;
  }

  if (tab.isLoading) {
    tab.webview.stop();
  } else {
    tab.webview.reload();
  }
});

newTabButton.addEventListener('click', () => {
  createTab();
});

newFileButton.addEventListener('click', () => {
  createEditorTab();
});

openFileButton.addEventListener('click', async () => {
  try {
    const file = await window.electronAPI?.openTextFile();
    if (file) createEditorTab(file);
  } catch (error) {
    console.error('Failed to open text file:', error);
  }
});

for (const button of editorToolbarButtons) {
  button.addEventListener('click', () => {
    runEditorCommand(button.dataset.editorCommand);
  });
}

favoriteButton.addEventListener('click', () => {
  const tab = getActiveTab();
  if (!tab || !canFavorite(tab.url)) return;

  const existingFavorite = favorites.find((favorite) => favorite.url === tab.url);
  if (existingFavorite) {
    favorites = favorites.filter((favorite) => favorite.url !== tab.url);
  } else {
    favorites = [
      ...favorites,
      {
        favicon: tab.favicon,
        title: tab.title || getDisplayUrl(tab.url),
        url: tab.url
      }
    ];
  }

  saveFavorites();
  renderFavorites();
  renderAllNewTabPages();
  updateControls();
});

window.electronAPI?.onOpenUrlInTab((url) => {
  createTab(url);
});

window.electronAPI?.onMaximizedState((isMaximized) => {
  document.body.classList.toggle('is-maximized', Boolean(isMaximized));
  requestAnimationFrame(updateTabWidths);
});

minimizeButton.addEventListener('click', () => {
  window.electronAPI?.minimizeWindow();
});

closeButton.addEventListener('click', () => {
  window.electronAPI?.closeWindow();
});

window.addEventListener('resize', updateTabWidths);
window.addEventListener('beforeunload', persistTabs);
window.addEventListener('pointerdown', () => window.electronAPI?.refreshCaptureProtection(), true);
window.addEventListener('keyup', () => window.electronAPI?.refreshCaptureProtection(), true);

new ResizeObserver(updateTabWidths).observe(tabsElement.parentElement);

window.addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return;

    event.preventDefault();
    const tab = getActiveTab();
    if (!tab || tab.type !== 'browser') return;

    const direction = event.deltaY < 0 ? 1 : -1;
    const nextZoomFactor = clampZoom(tab.zoomFactor + direction * ZOOM_STEP);
    if (nextZoomFactor === tab.zoomFactor) return;

    tab.zoomFactor = nextZoomFactor;
    tab.webview.setZoomFactor(nextZoomFactor);
  },
  { passive: false }
);

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.key === 'Tab') {
    event.preventDefault();
    activateAdjacentTab(event.shiftKey ? -1 : 1);
    return;
  }

  if (!event.ctrlKey) return;

  if (event.key.toLowerCase() === 'l') {
    event.preventDefault();
    focusAddressBar();
  }

  if (event.key.toLowerCase() === 't') {
    event.preventDefault();
    createTab();
  }

  if (event.key.toLowerCase() === 'w') {
    event.preventDefault();
    closeTab(activeTabId);
  }

  if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveActiveEditorTab();
  }
});

function clampZoom(value) {
  return Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, Number(value.toFixed(2))));
}

function updateTabEdgeClasses() {
  const tabList = [...tabs.values()];
  for (const [index, tab] of tabList.entries()) {
    const previousTab = tabList[index - 1];
    const nextTab = tabList[index + 1];
    tab.tabButton.classList.toggle('before-active', nextTab?.id === activeTabId);
    tab.tabButton.classList.toggle('after-active', previousTab?.id === activeTabId);
  }
}

function updateTabWidths() {
  const tabCount = tabs.size;
  if (tabCount === 0) return;

  const tabGroupWidth = tabsElement.parentElement.clientWidth;
  const availableWidth = Math.max(0, tabGroupWidth - NEW_TAB_BUTTON_WIDTH);
  if (window.matchMedia('(max-width: 420px)').matches) {
    for (const tab of tabs.values()) {
      tab.tabButton.style.width = `${MINI_TAB_WIDTH}px`;
    }
    return;
  }

  const tabWidth = Math.max(MIN_TAB_WIDTH, Math.min(MAX_TAB_WIDTH, Math.floor(availableWidth / tabCount)));

  for (const tab of tabs.values()) {
    tab.tabButton.style.width = `${tabWidth}px`;
  }
}

function activateAdjacentTab(direction) {
  const tabIds = [...tabs.keys()];
  if (tabIds.length <= 1) return;

  const currentIndex = Math.max(0, tabIds.indexOf(activeTabId));
  const nextIndex = (currentIndex + direction + tabIds.length) % tabIds.length;
  activateTab(tabIds[nextIndex]);
}

function setButtonIcon(button, iconName) {
  const currentIcon = button.querySelector('i')?.dataset.lucide;
  if (currentIcon === iconName) return;

  button.innerHTML = `<i data-lucide="${iconName}"></i>`;
  renderIcons();
}

function renderIcons() {
  window.lucide?.createIcons();
}

function focusAddressBar() {
  requestAnimationFrame(() => {
    addressInput.focus();
    addressInput.select();
  });
}

function canFavorite(url) {
  return Boolean(url && url !== NEW_TAB_URL);
}

function isFavorite(url) {
  return canFavorite(url) && favorites.some((favorite) => favorite.url === url);
}

function loadFavorites() {
  try {
    const parsedFavorites = JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || '[]');
    return Array.isArray(parsedFavorites) ? parsedFavorites.filter((favorite) => favorite.url) : [];
  } catch {
    return [];
  }
}

function saveFavorites() {
  localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
}

function loadSavedTabs() {
  try {
    const savedState = JSON.parse(localStorage.getItem(TABS_STORAGE_KEY) || 'null');
    if (!savedState || !Array.isArray(savedState.tabs)) return null;
    return savedState;
  } catch {
    return null;
  }
}

function persistTabs() {
  if (isRestoringTabs) return;

  const tabList = [...tabs.values()].map((tab) => {
    if (tab.type === 'editor') {
      return {
        content: getEditorContent(tab),
        dirty: tab.dirty,
        editorMode: tab.editorMode,
        filePath: tab.filePath,
        name: tab.name,
        type: 'editor'
      };
    }

    return {
      title: tab.title,
      type: 'browser',
      url: tab.url || NEW_TAB_URL
    };
  });

  localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify({
    activeTabIndex: Math.max(0, [...tabs.keys()].indexOf(activeTabId)),
    tabs: tabList
  }));
}

function restoreTabs() {
  const savedState = loadSavedTabs();
  if (!savedState?.tabs?.length) {
    createTab();
    return;
  }

  isRestoringTabs = true;
  const restoredIds = [];

  for (const savedTab of savedState.tabs) {
    if (savedTab.type === 'editor') {
      const tab = createEditorTab({
        content: savedTab.content || '',
        filePath: savedTab.filePath || '',
        name: savedTab.name || 'Untitled.md'
      });
      tab.dirty = Boolean(savedTab.dirty);
      if (savedTab.editorMode === 'text') {
        tab.editorMode = savedTab.editorMode;
      }
      updateTabLabel(tab);
      restoredIds.push(tab.id);
    } else {
      const tab = createTab(savedTab.url || NEW_TAB_URL);
      tab.title = savedTab.title || tab.title;
      updateTabLabel(tab);
      restoredIds.push(tab.id);
    }
  }

  isRestoringTabs = false;
  const activeId = restoredIds[Math.min(savedState.activeTabIndex || 0, restoredIds.length - 1)];
  activateTab(activeId || restoredIds[0]);
  updateTabWidths();
  persistTabs();
}

function renderFavorites() {
  favoritesBar.replaceChildren();

  for (const favorite of favorites) {
    const button = document.createElement('button');
    const icon = document.createElement('span');

    button.className = 'favorite-shortcut';
    button.type = 'button';
    button.title = favorite.title || favorite.url;
    button.setAttribute('aria-label', button.title);
    icon.className = 'favorite-shortcut-icon';

    if (favorite.favicon) {
      icon.style.backgroundImage = `url("${favorite.favicon}")`;
    } else {
      icon.textContent = getFallbackIcon(favorite.url);
    }

    button.append(icon);
    button.addEventListener('click', () => {
      openUrlFromShortcut(favorite.url);
    });
    favoritesBar.append(button);
  }

  updateTabWidths();
}

function renderAllNewTabPages() {
  for (const tab of tabs.values()) {
    if (tab.type === 'browser') renderNewTabPage(tab);
  }
}

function renderNewTabPage(tab) {
  tab.newTabPage.replaceChildren();

  const content = document.createElement('div');
  const heading = document.createElement('h1');
  const grid = document.createElement('div');

  content.className = 'new-tab-content';
  heading.className = 'new-tab-heading';
  heading.textContent = 'Bookmarks';
  grid.className = 'bookmark-grid';

  if (favorites.length === 0) {
    const emptyState = document.createElement('p');
    emptyState.className = 'bookmark-empty';
    emptyState.textContent = 'No bookmarks yet';
    content.append(heading, emptyState);
    tab.newTabPage.append(content);
    return;
  }

  for (const favorite of favorites) {
    const button = document.createElement('button');
    const icon = document.createElement('span');
    const label = document.createElement('span');

    button.className = 'bookmark-tile';
    button.type = 'button';
    button.title = favorite.title || favorite.url;
    icon.className = 'bookmark-tile-icon';
    label.className = 'bookmark-tile-label';
    label.textContent = favorite.title || getDisplayUrl(favorite.url);

    if (favorite.favicon) {
      icon.style.backgroundImage = `url("${favorite.favicon}")`;
    } else {
      icon.textContent = getFallbackIcon(favorite.url);
    }

    button.append(icon, label);
    button.addEventListener('click', () => {
      tab.webview.loadURL(favorite.url);
    });
    grid.append(button);
  }

  content.append(heading, grid);
  tab.newTabPage.append(content);
}

function openUrlFromShortcut(url) {
  const tab = getActiveTab();
  if (tab?.url === NEW_TAB_URL) {
    tab.webview.loadURL(url);
    return;
  }

  createTab(url);
}

async function saveActiveEditorTab() {
  const tab = getActiveTab();
  if (tab?.type !== 'editor') return;

  const savedFile = await window.electronAPI?.saveTextFile({
    content: getEditorContent(tab),
    filePath: tab.filePath,
    name: tab.name
  });

  if (!savedFile) return;

  tab.filePath = savedFile.filePath;
  tab.name = savedFile.name;
  tab.title = savedFile.name;
  tab.content = getEditorContent(tab);
  tab.dirty = false;
  updateTabLabel(tab);
  updateControls();
  persistTabs();
}

renderIcons();
renderFavorites();
restoreTabs();
