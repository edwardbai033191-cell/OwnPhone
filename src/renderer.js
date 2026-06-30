const settingsButton = document.getElementById('settingsButton');
const minimizeButton = document.getElementById('minimizeButton');
const smallButton = document.getElementById('smallButton');
const closeButton = document.getElementById('closeButton');
const settingsPage = document.getElementById('settingsPage');
const settingInputs = [...document.querySelectorAll('.toggle-input')];

let isSettingsOpen = false;

settingsButton.addEventListener('click', () => {
  setSettingsOpen(!isSettingsOpen);
});

minimizeButton.addEventListener('click', () => {
  window.ownPhone.minimizeWindow();
});

smallButton.addEventListener('click', () => {
  window.ownPhone.smallWindow().then((isSmallWindow) => {
    updateSmallWindowButton(isSmallWindow);
  });
});

closeButton.addEventListener('click', () => {
  window.ownPhone.closeWindow();
});

for (const input of settingInputs) {
  input.addEventListener('change', () => {
    window.ownPhone.updateSettings(getSettingsFromInputs());
  });
}

window.ownPhone.getSettings().then(applySettings);

window.ownPhone.onSmallWindowState((nextIsSmallWindow) => {
  updateSmallWindowButton(nextIsSmallWindow);
});

function setSettingsOpen(nextIsSettingsOpen) {
  isSettingsOpen = nextIsSettingsOpen;
  settingsPage.hidden = !isSettingsOpen;
  document.body.classList.toggle('is-settings-open', isSettingsOpen);
  settingsButton.classList.toggle('is-active', isSettingsOpen);
  settingsButton.title = isSettingsOpen ? 'Back to phone' : 'Settings';
  settingsButton.setAttribute('aria-label', settingsButton.title);
  window.ownPhone.setSettingsOpen(isSettingsOpen);
}

function applySettings(settings) {
  for (const input of settingInputs) {
    input.checked = Boolean(settings[input.id]);
  }
}

function getSettingsFromInputs() {
  return settingInputs.reduce((settings, input) => {
    settings[input.id] = input.checked;
    return settings;
  }, {});
}

function updateSmallWindowButton(isSmallWindow) {
  smallButton.classList.toggle('is-small-window', isSmallWindow);
  smallButton.title = isSmallWindow ? 'Restore size' : 'Mini size';
  smallButton.setAttribute('aria-label', smallButton.title);
}
