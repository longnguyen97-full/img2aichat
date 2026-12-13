# Privacy Policy for Img2AIChat

**Last updated:** December 14, 2026

## 1. Overview & Local-First Processing
Img2AIChat is a browser extension designed to capture visible, selected-area, or full-page screenshots (or open web images via right-click), annotate, crop, or slice them locally, and help you attach them to supported AI chat web applications.

All screenshot capture, image stitching, cropping, and clipboard operations are performed **100% locally inside your browser** using HTML5 Canvas and Chrome Extension APIs. Img2AIChat does **not** operate any backend servers, analytics, telemetry, or tracking scripts.

## 2. Data Handling & Temporary Storage
Img2AIChat does not collect, store remotely, sell, or share any personal information, browsing history, or screenshot contents.

To pass captured images between extension components, Img2AIChat uses browser-local storage strictly for temporary handoff:
- **`chrome.storage.local`**: Temporarily stores captured screenshot frames until the local Editor tab opens (deleted immediately after loading), as well as the selected image slices and optional prompt when you click a "Send to AI" button (deleted immediately once attached, or expires automatically after 60 seconds).
- **`chrome.storage.sync`**: Stores only your saved custom prompt presets and local editor preferences (export format, max width, new-tab preference, and page-URL toggle) via Chrome Sync; this data is never sent to any Img2AIChat server.

## 3. Permissions Used
- **`activeTab`**: Captures the currently active tab only when you explicitly trigger a screenshot via the extension popup or keyboard shortcut.
- **`contextMenus`**: Adds a right-click menu item on web images so you can open an image directly in the local Img2AIChat Editor.
- **`storage` & `unlimitedStorage`**: Enables temporary local handoff of full-resolution screenshot data between the background service worker and the Editor page, and persists your custom prompt presets and export preferences.
- **`scripting`**: Renders the area-selection overlay, scrolls the active page during full-page capture, extracts right-clicked images, and attaches your selected images/prompt into the composer of the AI chat page you selected.
- **Host permissions** (`gemini.google.com`, `chatgpt.com`, `claude.ai`, `aistudio.google.com`, `perplexity.ai`, `grok.com`): Allows the auto-paste script to run only on these supported AI chat websites when you send images from the Editor.

## 4. Third-Party Services
Images and prompts are only inserted into an AI chat web page when you explicitly click the corresponding send button. Any content you subsequently submit on those platforms is governed by the privacy policy of the respective AI service provider.

## 5. Contact
If you have questions about this Privacy Policy, please open an issue in the project repository.
