# Img2AIChat 📸✂️

**Img2AIChat** là một tiện ích mở rộng (Chrome Extension - Manifest V3) giúp chụp ảnh màn hình, phân đoạn ảnh thành nhiều mảnh/vùng chọn chất lượng cao và gửi nhanh sang **Gemini** hoặc **ChatGPT** (hỗ trợ cả phiên bản Web và ứng dụng Desktop).

---

## ✨ Tính năng chính

- **Chụp màn hình sắc nét:** Chụp chính xác vùng hiển thị theo tỷ lệ điểm ảnh gốc (`devicePixelRatio`), giữ rõ nét chữ nhỏ, code và biểu đồ.
- **Phân đoạn ảnh linh hoạt:**
  - **Multi-Crop (Chọn nhiều vùng):** Khoanh vùng tự do nhiều khu vực quan trọng trên cùng một ảnh chụp.
  - **Auto-Slice (Chia mảnh tự động):** Chia ảnh dài thành 2, 3 hoặc 4 phần bằng nhau kèm vùng chồng lấp (overlap) tránh cắt ngang dòng chữ.
- **Tương thích cả Web & Desktop App:**
  - **1-Click Copy to Clipboard:** Đưa trực tiếp mảnh ảnh (`image/png`) vào bộ nhớ tạm để dán ngay (`Ctrl+V` / `Cmd+V`) vào ứng dụng **ChatGPT Desktop**, **Gemini** hoặc bất kỳ công cụ AI nào.
  - **Gửi nhanh sang Web:** Tự động chuyển hướng và hỗ trợ dán ảnh trực tiếp vào `gemini.google.com` hoặc `chatgpt.com`.
- **Bảo mật & Xử lý cục bộ (Local-first):** Toàn bộ quá trình chụp và cắt ảnh diễn ra 100% trên trình duyệt bằng HTML5 Canvas, không gửi dữ liệu qua máy chủ trung gian.

---

## 🏗️ Kiến trúc dự án

```text
img2aichat/
├── manifest.json           # Cấu hình Chrome Extension Manifest V3
├── background/
│   └── service-worker.js   # Xử lý phím tắt, lệnh chụp màn hình (captureVisibleTab)
├── editor/
│   ├── editor.html         # Giao diện cắt/phân đoạn ảnh
│   ├── editor.css          # Styling cho trình chỉnh sửa vùng chọn
│   └── editor.js           # Logic vẽ Canvas, Multi-Crop, Auto-Slice & Clipboard API
├── content/
│   └── auto-paste.js       # Content script hỗ trợ dán ảnh vào Gemini / ChatGPT Web
└── assets/
    └── icons/              # Icon của extension (16x16, 48x48, 128x128)

```

---

## 🚀 Cài đặt (Chế độ Developer)

1. Clone repository về máy:
```bash
git clone [https://github.com/](https://github.com/)<your-username>/img2aichat.git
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

1. **Chụp màn hình:** Nhấn vào biểu tượng **Img2AIChat** trên thanh công cụ (hoặc dùng phím tắt `Alt + Shift + S`).
2. **Phân đoạn ảnh:**
* Kéo chuột để chọn từng vùng mong muốn (**Multi-Crop**), hoặc chọn **Chia dọc (2x / 3x / 4x)** trên thanh công cụ.


3. **Gửi sang AI:**
* **Dùng cho bản Web:** Nhấn **Gửi sang Gemini** hoặc **Gửi sang ChatGPT**. Extension sẽ mở tab tương ứng và dán ảnh (hoặc nhấn `Ctrl+V` nếu trình duyệt yêu cầu xác nhận).
* **Dùng cho bản Desktop App:** Nhấn **Copy mảnh #1**, chuyển sang cửa sổ ứng dụng ChatGPT/Gemini trên máy tính và nhấn `Ctrl+V` (`Cmd+V` trên macOS).



---

## 🛠️ Công nghệ sử dụng

* **Chrome Extension API (Manifest V3):** `tabs`, `activeTab`, `storage`, `scripting`
* **HTML5 Canvas API:** Cắt, xuất ảnh chất lượng cao (`toBlob` / `image/png`)
* **Async Clipboard API:** `navigator.clipboard.write()` & `ClipboardItem`

---

## 🗺️ Lộ trình phát triển (Roadmap)

* [x] Chụp màn hình vùng hiển thị (`captureVisibleTab`)
* [x] Phân đoạn ảnh bằng Canvas (Multi-Crop & Auto-Slice)
* [x] Copy mảnh ảnh vào Clipboard & mở nhanh Gemini/ChatGPT Web
* [ ] Hỗ trợ chụp cuộn toàn trang (Full-page scrolling capture)
* [ ] Tích hợp phím tắt chuyển nhanh qua từng mảnh ảnh khi dán liên tiếp
* [ ] Tùy chọn kèm sẵn Prompt mẫu (ví dụ: *"Giải thích biểu đồ này"*, *"Chuyển bảng sang Markdown"*)

---

## 📄 Giấy phép

Phân phối dưới giấy phép **MIT License**. Xem tệp `LICENSE` để biết thêm chi tiết.
# img2aichat
