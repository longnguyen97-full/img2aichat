# Img2AIChat

**Img2AIChat** is a Chrome Extension (Manifest V3) that captures crisp visible or full-page screenshots, lets you crop or slice them locally, and sends them directly to **Gemini**, **ChatGPT**, **Claude**, **Google AI Studio**, **Perplexity**, or **Grok** (compatible with both Web and Desktop apps).

---

## Features

- **Crisp Screenshots:** Captures at native `devicePixelRatio` resolution for sharp text, code, and charts. Supports both **Visible Area** (`Alt+Shift+S`) and **Full-Page Scrolling Capture** (`Alt+Shift+F`) with an interactive **Stop & Open Editor (`Esc`)** HUD for infinite-scroll pages.
- **Flexible Cropping & Slicing:**
  - **Multi-Crop:** Freely draw, move, and resize multiple crop regions on a single screenshot.
  - **Auto-Slice & AI Smart Slice:** Split tall captures into `2x` / `3x` / `4x` or **AI Smart Slice** (~1800px per piece) with configurable **Overlap %** so text lines are never cut in half.
  - **Fit Width View:** Automatically switches tall captures to `Fit Width` mode for comfortable vertical scrolling while cropping.
- **Web & Desktop App Friendly:**
  - **1-Click Copy, Batch Actions & Shortcuts:** Copy individual slices (`image/png`) to clipboard, or select multiple slices to **Copy (merged)**, **Download**, or **Delete** in bulk. Navigate slices quickly with `[`, `]`, `C` (*Copy & Next*), and `1`–`9`.
  - **Quick Send to AI Web:** Opens or focuses your chosen AI chat tab (**Gemini**, **ChatGPT**, **Claude**, **AI Studio**, **Perplexity**, or **Grok**) and automatically attaches images and an optional prompt preset. *(Note: Make sure you are signed in to the AI chat site in Chrome for auto-attach to work.)*
- **Local-First Privacy:** All screenshot stitching, cropping, and clipboard operations run 100% locally in your browser via HTML5 Canvas. See [PRIVACY.md](PRIVACY.md).

---

## Project Structure

```text
img2aichat/
├── manifest.json           # Chrome Extension Manifest V3 configuration
├── PRIVACY.md              # Privacy Policy for Chrome Web Store
├── popup/
│   ├── popup.html          # Capture mode selector popup
│   ├── popup.css           # Popup styles
│   └── popup.js            # Triggers visible / full-page capture
├── background/
│   └── service-worker.js   # Shortcuts, scrolling capture, Main-World attach
├── editor/
│   ├── editor.html         # Crop/slice workspace & prompt presets UI
│   ├── editor.css          # Editor styles
│   └── editor.js           # Canvas stitching, Multi-Crop, Auto-Slice, Clipboard
├── content/
│   └── auto-paste.js       # Content script for AI chat composer detection
└── assets/
    └── icons/              # Extension icons (16x16, 48x48, 128x128)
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

- **Chrome Extension API (Manifest V3):** `activeTab`, `tabs`, `storage`, `unlimitedStorage`, `scripting`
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
