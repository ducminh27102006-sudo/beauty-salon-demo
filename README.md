# Mộc Beauty Studio

Website đồ án đặt lịch salon với ba vai trò: khách hàng, nhân viên và quản lý.

## Chạy trên máy

1. Cài Node.js 22 trở lên.
2. Tải mã nguồn bằng **Code → Download ZIP**, giải nén rồi mở terminal trong thư mục chứa `server.mjs`.
3. Chạy lệnh dưới đây và giữ terminal mở trong khi dùng web.

```sh
node server.mjs
```

4. Mở [http://localhost:8787](http://localhost:8787). Dữ liệu mẫu được tạo tự động khi chạy lần đầu.

## Tài khoản mẫu

Chọn **Đăng nhập** và dùng một trong ba tài khoản sau.

| Vai trò | Tên đăng nhập | Mật khẩu mẫu | Thao tác thử |
| --- | --- | --- | --- |
| Khách hàng | `an.customer` | `Salon@123` | Chọn dịch vụ, đặt lịch và xem lịch hẹn |
| Nhân viên | `lan.staff` | `Salon@123` | Xem lịch được giao và cập nhật trạng thái |
| Quản lý | `manager` | `Salon@123` | Xem lịch hẹn, quản lý dịch vụ và nhân viên, xem doanh thu |

## Demo đăng nhập Google

- **Trên máy đã cấu hình OAuth:** Chọn **Đăng nhập → Tiếp tục với Google**, chọn tài khoản Gmail và xác nhận. Khi trở về salon, giao diện hiển thị tài khoản với vai trò **Khách hàng**.
- **Trên máy tải dự án từ GitHub:** Ba tài khoản mẫu dùng được ngay. Để bật đăng nhập Google, tạo OAuth client loại **Web application**, thêm `http://localhost:8787/auth/google/callback` vào **Authorized redirect URIs**, lưu tệp tải từ Google thành `google-oauth.json` cạnh `server.mjs`, rồi khởi động lại máy chủ. Xem [hướng dẫn cấu hình chi tiết](CHAY-WEBSITE.md#bật-đăng-nhập-google).

Tệp `google-oauth.json` và thư mục dữ liệu `data/` được giữ trên máy cục bộ.
