// Loads the VitalLens browser library and hands it to the page (works with the Vite dev server and the built site).
import { VitalLens } from './vitallens.browser.js';
window.VitalLens = VitalLens;
window.dispatchEvent(new Event('vitallens-ready'));
