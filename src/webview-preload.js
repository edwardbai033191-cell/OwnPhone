const { ipcRenderer, webFrame } = require('electron');

const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 5;
const ZOOM_STEP = 0.1;

let zoomFactor = 1;

window.addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return;

    event.preventDefault();
    const direction = event.deltaY < 0 ? 1 : -1;
    zoomFactor = webFrame.getZoomFactor();
    const nextZoomFactor = clampZoom(zoomFactor + direction * ZOOM_STEP);
    if (nextZoomFactor === zoomFactor) return;

    zoomFactor = nextZoomFactor;
    webFrame.setZoomFactor(zoomFactor);
    ipcRenderer.sendToHost('zoom-changed', zoomFactor);
  },
  { passive: false }
);

function clampZoom(value) {
  return Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, Number(value.toFixed(2))));
}
