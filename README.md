# Img2AIChat 📸✂️

**Img2AIChat** là một tiện ích mở rộng (Chrome Extension - Manifest V3) giúp chụp ảnh màn hình, phân đoạn ảnh thành nhiều mảnh/vùng chọn chất lượng cao và gửi nhanh sang **Gemini**, **ChatGPT**, **Claude**, **Google AI Studio**, **Perplexity** hoặc **Grok** (hỗ trợ cả phiên bản Web và ứng dụng Desktop).

---

## ✨ Tính năng chính

- **Chụp màn hình sắc nét:** Chụp chính xác vùng hiển thị theo tỷ lệ điểm ảnh gốc (`devicePixelRatio`), giữ rõ nét chữ nhỏ, code và biểu đồ. Hỗ trợ cả **chụp cuộn toàn trang (Full-page capture)**.
- **Phân đoạn ảnh linh hoạt:**
  - **Multi-Crop (Chọn nhiều vùng):** Khoanh vùng tự do nhiều khu vực quan trọng trên cùng một ảnh chụp.
  - **Auto-Slice (Chia mảnh tự động):** Chia ảnh dài thành 2, 3 hoặc 4 phần bằng nhau kèm vùng chồng lấp (overlap) tránh cắt ngang dòng chữ.
- **Tương thích cả Web & Desktop App:**
  - **1-Click Copy, Xử lý hàng loạt & Phím tắt chuyển mảnh:** Đưa trực tiếp mảnh ảnh (`image/png`) vào bộ nhớ tạm để dán ngay (`Ctrl+V` / `Cmd+V`) vào **ChatGPT Desktop**, **Claude**, **Gemini** hoặc bất kỳ công cụ AI nào. Hỗ trợ tick chọn nhiều mảnh để **Copy / Tải / Xóa hàng loạt**, cùng phím `C` (**Copy & Tiếp**), `[` / `]` và `1`–`9`.
  - **Gửi nhanh sang Web kèm Prompt mẫu:** Tự động mở/focus tab **Gemini**, **ChatGPT**, **Claude**, **Google AI Studio**, **Perplexity** hoặc **Grok**, dán ảnh và điền sẵn Prompt mẫu.
- **Bảo mật & Xử lý cục bộ (Local-first):** Toàn bộ quá trình chụp và cắt ảnh diễn ra 100% trên trình duyệt bằng HTML5 Canvas, không gửi dữ liệu qua máy chủ trung gian.

---

## 🏗️ Kiến trúc dự án

```text
img2aichat/
├── manifest.json           # Cấu hình Chrome Extension Manifest V3
├── popup/
│   ├── popup.html          # Giao diện chọn chế độ chụp
│   ├── popup.css           # Styling cho popup
│   └── popup.js            # Kích hoạt chụp vùng hiển thị / toàn trang
├── background/
│   └── service-worker.js   # Xử lý phím tắt, chụp màn hình & cuộn toàn trang
├── editor/
│   ├── editor.html         # Giao diện cắt/phân đoạn ảnh & prompt mẫu
│   ├── editor.css          # Styling cho trình chỉnh sửa vùng chọn
│   └── editor.js           # Logic vẽ Canvas, Multi-Crop, Auto-Slice & Clipboard API
├── content/
│   └── auto-paste.js       # Content script hỗ trợ dán ảnh & prompt vào Gemini / ChatGPT Web
└── assets/
    └── icons/              # Icon của extension (16x16, 48x48, 128x128)
```

---

## 🚀 Cài đặt (Chế độ Developer)

1. Clone repository về máy:
```bash
git clone https://github.com/<your-username>/img2aichat.git
cd img2aichat
```

2. Mở trình duyệt **Google Chrome** (hoặc Edge/Brave) và truy cập:
```text
chrome://extensions/
```

3. Bật công tắc **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
4. Nhấn **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `img2aichat`.

---

## 📖 Hướng dẫn sử dụng

1. **Chụp màn hình:** Nhấn vào biểu tượng **Img2AIChat** trên thanh công cụ để chọn **Chụp vùng hiển thị** (`Alt + Shift + S`) hoặc **Chụp toàn trang (Cuộn)** (`Alt + Shift + F`).
2. **Phân đoạn ảnh:**
   - Kéo chuột để chọn từng vùng mong muốn (**Multi-Crop**), hoặc chọn **Chia 2x / 3x / 4x** kèm tỷ lệ **Overlap** trên thanh công cụ.
   - Trong trình chỉnh sửa, dùng phím `C` (**Copy & Tiếp**), `[` / `]` để chuyển qua lại giữa các mảnh, hoặc phím `1`–`9` để chọn và copy nhanh từng mảnh.
   - Có thể chọn hoặc tùy chỉnh **Prompt mẫu** trước khi gửi.
3. **Gửi sang AI:**
   - **Dùng cho bản Web:** Nhấn nút AI tương ứng (**Gemini**, **ChatGPT**, **Claude**, **AI Studio**, **Perplexity** hoặc **Grok**). Extension sẽ mở/focus tab tương ứng và tự động dán ảnh + prompt. **Lưu ý:** Bạn cần đăng nhập sẵn tài khoản trên trang AI Chat tương ứng thì extension mới tự động dán/đính kèm ảnh vào được (nếu chưa đăng nhập, mảnh #1 vẫn có sẵn trong Clipboard để bạn nhấn `Ctrl+V` sau khi đăng nhập).
   - **Dùng cho bản Desktop App:** Nhấn **Copy** hoặc **Copy & Tiếp** (`C`), chuyển sang cửa sổ ứng dụng ChatGPT/Gemini trên máy tính và nhấn `Ctrl+V` (`Cmd+V` trên macOS).

---

## 🛠️ Công nghệ sử dụng

* **Chrome Extension API (Manifest V3):** `tabs`, `activeTab`, `storage`, `scripting`
* **HTML5 Canvas API:** Ghép ảnh cuộn, cắt & xuất ảnh chất lượng cao (`toBlob` / `image/png`)
* **Async Clipboard API:** `navigator.clipboard.write()` & `ClipboardItem`

---

## 🗺️ Lộ trình phát triển (Roadmap)

* [x] Chụp màn hình vùng hiển thị (`captureVisibleTab`)
* [x] Phân đoạn ảnh bằng Canvas (Multi-Crop & Auto-Slice)
* [x] Copy mảnh ảnh vào Clipboard & mở nhanh Gemini/ChatGPT Web
* [x] Hỗ trợ chụp cuộn toàn trang (Full-page scrolling capture)
* [x] Tích hợp phím tắt chuyển nhanh qua từng mảnh ảnh khi dán liên tiếp
* [x] Tùy chọn kèm sẵn Prompt mẫu (ví dụ: *"Giải thích biểu đồ này"*, *"Chuyển bảng sang Markdown"*)

---

## 📄 Giấy phép

Phân phối dưới giấy phép **MIT License**. Xem tệp `LICENSE` để biết thêm chi tiết.
