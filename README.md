# NetBlock

Extension Chrome (Manifest V3) chặn trang web ở tầng request mạng bằng `declarativeNetRequest`.
Request bị Chrome huỷ trước khi gửi đi (`ERR_BLOCKED_BY_CLIENT`) — không có trang "bị chặn" giả, không content script, không gọi về server nào.

## Chặn được gì

| Nhập | Kiểu | Chặn |
|---|---|---|
| `facebook.com`, `https://www.facebook.com/abc` | domain | domain và mọi subdomain, mọi loại request (trang, iframe, script, ảnh, XHR, WebSocket…) |
| `1.2.3.4` | ip | truy cập thẳng bằng IPv4 |
| `10.0.0.0/8`, `192.168.1.64/27` | cidr | cả dải IPv4 |
| `2001:db8::1` | ip6 | truy cập thẳng bằng IPv6 |
| `*://*/ads/*`, `example.com/path` | pattern | theo cú pháp urlFilter của Chrome |

Tuỳ chọn **Chặn cả IP của domain**: khi thêm domain, phân giải A/AAAA qua DNS-over-HTTPS (Cloudflare) rồi chặn luôn các IP đó, để không vượt được bằng cách gõ IP.

Nhập nhiều mục cùng lúc (mỗi dòng / dấu phẩy), `Ctrl/Cmd + Enter` để thêm. Nút **Chặn trang đang mở** chặn host của tab hiện tại và tải lại tab.

## Chặn theo giờ

Tick **Theo giờ**, chọn một hoặc nhiều khung giờ (mỗi khung có ngày riêng) rồi bấm Chặn. Bấm vào tên một trang trong danh sách để sửa/thêm/xoá khung giờ của trang đó; không còn khung nào thì trang bị chặn luôn. Khung qua đêm (vd `22:00–06:00`) tính từ ngày được chọn sang sáng hôm sau.
Service worker chỉ thức dậy đúng lúc tới mốc giờ (qua `chrome.alarms`) để bật/tắt rule rồi ngủ lại, không chạy liên tục.

## Cài

1. `chrome://extensions` → bật **Developer mode**
2. **Load unpacked** → chọn thư mục này
3. Muốn chặn cả trong cửa sổ ẩn danh: mở chi tiết extension → bật **Allow in Incognito**

## Giới hạn

Extension chỉ chặn được request đi qua Chrome. Muốn chặn cho cả máy (mọi trình duyệt, mọi app) thì phải dùng file `hosts`, firewall (`pf` trên macOS) hoặc DNS filter.
