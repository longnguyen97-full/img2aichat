# Img2AIChat

**Img2AIChat** is a Chrome Extension (Manifest V3) that captures crisp visible, selected-area, or full-page screenshots, lets you annotate, blur, crop, or slice them locally, and sends them directly to **Gemini**, **ChatGPT**, **Claude**, **Google AI Studio**, **Perplexity**, or **Grok** (compatible with both Web and Desktop apps).

---

## Features

- **Flexible Capture Modes:**
  - **Visible Area** (`Alt+Shift+S`): Instant high-DPI capture at native `devicePixelRatio`.
  - **Selected Area** (`Alt+Shift+X`): Interactive drag-to-select overlay on any page (`Esc` to cancel).
  - **Full-Page Scrolling** (`Alt+Shift+F`): Auto-scroll and stitch long pages with an interactive **Stop & Open Editor (`Esc`)** HUD for infinite-scroll feeds.
  - **Context Menu & External Images:** Right-click any web image -> **Open image in Img2AIChat**, or paste (`Ctrl+V`) / drag-and-drop local PNG/JPG/WebP files directly into the Editor.
- **Annotation & Redaction Tools:**
  - Built-in **Blur** (redact sensitive data), **Box** (red highlight), **Arrow**, **Numbered Callouts (`1·2·3`)**, and **Text** labels.
  - Full **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y`) history across crops and annotations.
- **Cropping, Slicing & Workspace:**
  - **Multi-Crop:** Freely draw, move, and resize multiple crop regions on a single screenshot.
  - **Auto-Slice & AI Smart Slice:** Split tall captures into `2x` / `3x` / `4x` or **AI Smart Slice** (~1800px per piece) with configurable **Overlap %** so text lines are never cut in half.
  - **View & Panels:** `Fit`, `Fit Width` (auto-enabled for tall captures), and `100%` zoom, plus collapsible bottom **Slices Filmstrip** and **AI Panel** sidebar.
- **Prompt Presets, Page Context & Export Controls:**
  - Use built-in presets or save/manage custom prompt presets (`chrome.storage.sync`), and optionally toggle **Include page URL** to append the source page title and URL.
  - Configure export **Format** (`PNG` / `WebP` / `JPEG`), **Max Width** (`Original` / `2048px` / `1600px`), and **New tab** behavior before sending.
- **Web & Desktop App Friendly:**
  - **1-Click Copy, Batch Actions & Shortcuts:** Copy individual slices to clipboard, or select multiple slices to **Copy (merged)**, **Download**, or **Delete** in bulk. Navigate slices quickly with `[`, `]`, `C` (*Copy & Next*), and `1`–`9`.
  - **Quick Send to AI Web:** Opens or focuses your chosen AI chat tab (**Gemini**, **ChatGPT**, **Claude**, **AI Studio**, **Perplexity**, or **Grok**) and automatically attaches images and your prompt. *(Note: Make sure you are signed in to the AI chat site in Chrome for auto-attach to work.)*
  - **Customizable Shortcuts:** Jump directly to `chrome://extensions/shortcuts` from the popup footer.
- **Local-First Privacy:** All screenshot stitching, annotation, cropping, and clipboard operations run 100% locally in your browser via HTML5 Canvas. See [PRIVACY.md](PRIVACY.md).

---

## Project Structure

```text
img2aichat/
├── manifest.json                 # Chrome Extension Manifest V3 configuration
├── PRIVACY.md                    # Privacy Policy for Chrome Web Store
├── README.md                     # Project documentation
├── popup/
│   ├── popup.html                # Capture mode selector popup
│   ├── popup.css                 # Popup styles
│   └── popup.js                  # Triggers visible / area / full-page capture
├── background/
│   ├── service-worker.js         # Command router, capture orchestration & lifecycle
│   ├── capture-area.js           # Drag-to-select area overlay & region capture
│   ├── capture-fullpage.js       # Auto-scrolling capture & Stop/Esc HUD
│   ├── context-menu.js           # Right-click "Open image in Img2AIChat" handler
│   ├── ai-sender.js              # Tab routing & image/prompt handoff to AI chats
│   ├── main-world-attach.js      # Main-world file attachment & prompt injection
│   └── constants.js              # Shared background constants & storage cleanup
├── editor/
│   ├── editor.html               # Editor workspace, filmstrip & AI sidebar UI
│   ├── editor.css                # Core editor & toolbar styles
│   ├── filmstrip.css             # Bottom slices filmstrip styles
│   ├── panels.css                # Sidebar prompt presets & send panel styles
│   ├── editor.js                 # Editor bootstrap, lifecycle & keyboard shortcuts
│   ├── state.js                  # Central editor state, history (undo/redo) & DOM refs
│   ├── stitcher.js               # Full-page frame stitching & image loading
│   ├── canvas-renderer.js        # High-DPI canvas rendering, annotations & export
│   ├── interactions.js           # Mouse/pointer tools (crop, blur, box, arrow, callout, text)
│   ├── sidebar.js                # Filmstrip thumbnails, sequential & bulk actions
│   ├── external-images.js        # Paste / drag-and-drop external image slices
│   └── prompts-and-settings.js   # Custom prompt presets, page context & AI send logic
├── content/
│   └── auto-paste.js             # Content script for AI chat composer detection
├── shared/
│   └── ai-targets.js             # Supported AI chat targets & URL patterns
├── scripts/
│   ├── preflight.mjs             # Manifest, ESM/JS syntax, CSP & CWS preflight checks
│   └── release.ps1               # Version bump, zip packaging & git release script
├── .github/workflows/
│   └── publish.yml               # Automated GitHub Release & Chrome Web Store publish
└── assets/
    └── icons/                    # Extension icons (16x16, 48x48, 128x128)
```

---

## Installation (Developer Mode)

1. Clone this repository:
   ```bash
   git clone https://github.com/longnguyen97-full/img2aichat.git
   cd img2aichat
   ```
2. Open `chrome://extensions/` in Google Chrome (or Edge/Brave).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `img2aichat` folder.

---

## Tech Stack

- **Chrome Extension API (Manifest V3):** `activeTab`, `contextMenus`, `storage`, `unlimitedStorage`, `scripting`
- **HTML5 Canvas API:** High-DPI stitching, cropping, and `image/png` export
- **Async Clipboard API:** `navigator.clipboard.write()` & `ClipboardItem`

---

## Release & Deployment

- **Local Preflight & Packaging:**
  ```powershell
  # Validate manifest, JS syntax, CSP, and build dist/img2aichat-v<version>.zip
  .\scripts\release.ps1

  # Bump version (patch | minor | major), build zip, commit, tag, and push
  .\scripts\release.ps1 -Bump patch -Push
  ```
- **Automated CI/CD (`.github/workflows/publish.yml`):**
  Pushing a `v*` tag triggers preflight checks, builds the `.zip` artifact, creates a GitHub Release, and automatically uploads/publishes to the Chrome Web Store when the 4 repository secrets (`CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`) are configured.

---

## License

Distributed under the **MIT License**. See `LICENSE` for more information.
