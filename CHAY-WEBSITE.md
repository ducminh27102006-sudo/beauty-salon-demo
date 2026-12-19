# Chạy Mộc Beauty Studio trên localhost

Bấm đúp **run-website.bat** trong thư mục E:\foundation. Trang sẽ mở tại http://localhost:8787. Giữ cửa sổ lệnh mở trong khi dùng trang web. Bạn cũng có thể chạy **node server.mjs** ngay trong thư mục beauty-salon-demo bằng Node.js 22 trở lên.

| Vai trò | Tên đăng nhập | Mật khẩu mẫu |
| --- | --- | --- |
| Khách hàng | an.customer | Salon@123 |
| Nhân viên | lan.staff | Salon@123 |
| Quản lý | manager | Salon@123 |

Khách hàng có thể đăng ký bằng họ tên, tên đăng nhập, email và mật khẩu. Sau khi đăng ký, có thể dùng tên đăng nhập hoặc địa chỉ email để đăng nhập. Máy chủ lưu tài khoản và lịch hẹn trong **data\salon.json**.

## Bật đăng nhập Google

1. Mở [Google Auth Platform](https://console.cloud.google.com/auth/overview) và chọn dự án của bạn. Cấu hình màn hình đồng ý. Nếu ứng dụng đang ở chế độ Testing, thêm địa chỉ Gmail dùng thử vào danh sách Test users.
2. Tạo OAuth client loại **Web application**. Thêm chính xác **http://localhost:8787/auth/google/callback** vào **Authorized redirect URIs**.
3. Tải tệp JSON của OAuth client, đặt tên **google-oauth.json** và lưu cạnh **server.mjs** trong **beauty-salon-demo**. Tệp này chứa client secret. Giữ tệp trên máy và tránh chia sẻ qua Git hoặc chat.
4. Khởi động lại máy chủ, mở **Đăng nhập** hoặc **Đăng ký**, rồi chọn **Tiếp tục với Google**.

Lần đầu đăng nhập Google sẽ tạo tài khoản khách hàng. Nếu bạn đã đăng ký bằng cùng email, hãy đăng nhập bằng mật khẩu rồi bấm vào tên tài khoản và chọn **Liên kết Google**. Sau khi liên kết, cả hai phương thức dùng chung tài khoản và lịch hẹn.
