# TimeTrack V8 — Giao diện sáng/tối và phần đầu thu gọn

Bản này bổ sung cài đặt giao diện cho ứng dụng TimeTrack hiện có. Mã phiên bản trong trang: `timetrack-v8-appearance-20261228`.

## Chọn giao diện

- Bấm biểu tượng mặt trăng hoặc mặt trời ở góc trên để đổi nhanh giữa sáng và tối.
- Bấm bánh răng **Cài đặt → Giao diện** để chọn **Sáng**, **Tối** hoặc **Theo máy**.
- **Theo máy** là lựa chọn mặc định, tự đổi khi điện thoại hoặc máy tính đổi giao diện hệ thống. Nếu thiết bị đang đặt lịch chuyển tối vào buổi tối, TimeTrack sẽ chuyển theo lịch của thiết bị.
- Sau khi dùng nút đổi nhanh, ứng dụng giữ lựa chọn sáng/tối đó. Muốn tự đổi theo điện thoại trở lại, chọn **Theo máy** trong Cài đặt.

Giao diện tối áp dụng cho Nhật ký, Kế hoạch, Thống kê, các cửa sổ thêm/sửa, đồng hồ chọn giờ và phần tài khoản/đồng bộ.

## Thu gọn phần đầu

Ứng dụng mặc định chỉ hiện tên, nút đổi giao diện, nút Cài đặt và ba tab điều hướng ở đầu trang. Khối tài khoản và tổng thời gian hôm nay được thu gọn để dành chỗ cho nội dung.

Muốn hiện lại khối cũ, mở **Cài đặt** và tắt **Thu gọn phần đầu**. Có thể bật lại bất kỳ lúc nào. Nút Cài đặt luôn nằm ở thanh trên cùng.

## Tài khoản, đồng bộ và dữ liệu

Mở **Cài đặt → Tài khoản & đồng bộ** để đăng nhập Google. Khi đã kết nối, phần này có **Đồng bộ ngay**, **Tùy chọn Drive**, **Đổi tài khoản** và **Đăng xuất**.

Các nút **Xuất dữ liệu** và **Nhập dữ liệu** nằm trong **Cài đặt → Dữ liệu & ứng dụng**. Nút **Cài lên màn hình chính** xuất hiện khi trình duyệt hỗ trợ lời nhắc cài ứng dụng.

Trạng thái đồng bộ hiển thị trong Cài đặt. Chấm nhỏ cạnh bánh răng phản ánh trạng thái cục bộ, đang chờ hoặc sẵn sàng.

## Màn hình Kế hoạch

- Ô thêm nhanh được đưa lên trước tổng quan và bộ lọc.
- Dòng **… việc hoàn thành** là phần tổng quan thu gọn. Bấm dòng này để xem tiến độ, thời gian dự kiến, thời gian đã ghi và số việc quá hạn.
- Bấm **Lọc & sắp xếp** để mở bộ lọc trạng thái, danh mục và cách sắp xếp. Số lựa chọn đang dùng vẫn hiện khi thu gọn. **Bỏ bộ lọc** cũng xóa nội dung tìm kiếm và đưa cách sắp xếp về ưu tiên cao trước.
- Ứng dụng nhớ tab Nhật ký, Kế hoạch hoặc Thống kê vừa mở để trở lại đúng tab ở lần sau.

## Lựa chọn được lưu ở đâu?

Giao diện, trạng thái thu gọn và tab gần nhất được lưu riêng trên thiết bị/trình duyệt đang dùng, trong khóa `timetrack_appearance_v1`. Các lựa chọn này không đi vào bản dữ liệu Nhật ký/Kế hoạch hoặc nội dung đồng bộ Google Drive. Mỗi thiết bị có thể chọn giao diện khác nhau.

Nếu trình duyệt không cho lưu cục bộ, giao diện vẫn đổi trong phiên đang mở và Cài đặt sẽ báo rằng chưa lưu được lựa chọn cho lần sau.

## Nhận bản cập nhật

Mở ứng dụng khi có mạng và tải lại trang. Nếu ứng dụng đã cài trên điện thoại vẫn hiện bản cũ, đóng hoàn toàn rồi mở lại sau khi tải xong bản cập nhật. Không cần xóa dữ liệu ứng dụng, đăng xuất hoặc nhập lại nhật ký.

Các kiểm tra tự động được mô tả tại [tests/README.md](tests/README.md). Kiểm tra giao diện dùng dữ liệu tổng hợp và tài khoản chưa kết nối; không thay thế việc người dùng xác nhận đăng nhập với tài khoản Google thật.
