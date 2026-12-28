# Kiểm tra TimeTrack

## Kiểm tra logic và hồi quy

Cần Node.js có hỗ trợ `node:test`, `fetch`, `Request` và `Response` (Node 20 trở lên).

Chạy tại thư mục gốc dự án:

```sh
node --test tests/*.test.cjs
```

| Tệp | Phạm vi |
| --- | --- |
| `auth.test.cjs` | Các quyền OAuth của TimeTrack, đổi tài khoản, callback, logout, session, làm mới access token và API Drive. |
| `service-worker.test.cjs` | API/auth không bị cache; giao diện ngoại tuyến; cập nhật cache; tài nguyên Kế hoạch và giao diện sáng/tối. |
| `planner-core.test.cjs` | Ngày/tuần/tháng/năm, múi giờ, checklist, lọc/sắp xếp, lịch lặp, nhận diện bản ghi, dấu xóa và cộng thời gian thực tế. |
| `planner-sync.test.cjs` | Hợp nhất kế hoạch với bản Drive cũ/mới, hàng đợi ghi, thay đổi trong lúc đang đồng bộ, đổi tài khoản và lỗi mạng. |

Các kiểm tra này dùng dữ liệu giả lập. Không cần Google client secret hoặc tài khoản Google, không gửi dữ liệu lên Drive.

## Kiểm tra thao tác trình duyệt

Dùng hồ sơ trình duyệt kiểm thử riêng với dữ liệu tổng hợp. Không dùng tài khoản hoặc nhật ký thật cho các kịch bản tạo/xóa/khôi phục.

`planner-browser.py` mở máy chủ cục bộ tạm thời, tạo hồ sơ Chromium mới và giả lập trạng thái chưa kết nối Google. Script không đăng nhập hoặc ghi vào Drive thật. Cần Python, Playwright và Chromium:

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/planner-browser.py --output /tmp/timetrack-browser-artifacts
```

Có thể dùng trình duyệt có sẵn qua `--browser /path/to/chromium`. Nếu môi trường chặn CDN, `--assets /path/to/assets` nhận bản Chart.js thật (`chart.js`) và Tailwind đã biên dịch từ `index.html` (`tailwind.css`); có thể kèm `fontawesome.css` và các tệp font. Các tài nguyên này chỉ dùng cho kiểm thử, không thay thế tệp của sản phẩm. Báo cáo JSON và ảnh chụp được ghi vào thư mục `--output`.

Script kiểm tra các luồng chính bên dưới. Service worker bị tắt trong hồ sơ kiểm thử giao diện để tránh ảnh hưởng giữa các lượt; hành vi cache được kiểm tra riêng trong `service-worker.test.cjs`.

Các luồng cần kiểm tra trước khi phát hành:

1. Mở Nhật ký, Kế hoạch và Thống kê; các chức năng cũ vẫn mở được.
2. Thêm nhanh, thêm chi tiết, sửa, đánh dấu hoàn thành, mở lại, xóa công việc và tải lại trang.
3. Chuyển ngày/tuần/tháng/năm, mở checklist từ một ngày của tuần và mở tháng từ tổng quan năm.
4. Thêm việc chưa xếp lịch; tìm kiếm, lọc theo danh mục/trạng thái và sắp xếp.
5. Tạo nhiều bước nhỏ; xóa một bước rồi thêm bước khác; đánh dấu độc lập.
6. Hoàn thành việc lặp; kiểm tra lần tiếp theo chỉ được tạo một lần khi hoàn thành rồi mở lại.
7. Bấm Ghi thời gian, lưu nhật ký liên kết, sửa/xóa bản ghi và đối chiếu thời gian thực tế; đánh dấu hoàn thành không tự sinh giờ làm.
8. Xuất/nhập JSON có kế hoạch, nhập bản cũ không có kế hoạch, kiểm tra dữ liệu còn sau tải lại.
9. Kiểm tra màn hình 360px, 390px và máy tính; không tràn ngang; cửa sổ thêm/sửa cuộn được và nút Lưu luôn thao tác được.

Kết quả kiểm tra OAuth giả lập không thay thế việc xác nhận biến môi trường và tài khoản Google trên đúng deployment Vercel. Khi kiểm tra ngoại tuyến thật, tải ứng dụng đầy đủ một lần và đợi service worker hoạt động trước khi ngắt mạng.

## Kiểm tra giao diện V8

Chạy kiểm tra Kế hoạch ở trên cùng với:

```sh
python3 tests/appearance-browser.py --output /tmp/timetrack-appearance-artifacts
```

Script này dùng cùng các tùy chọn `--browser`, `--launch-config` và `--assets`. Khi cung cấp Tailwind đã biên dịch, cần biên dịch từ `index.html`, `planner-ui.js` và `appearance.js` của bản đang kiểm tra.

Các tình huống được kiểm tra gồm: giao diện sáng/tối/theo máy; thay đổi giao diện hệ thống; đổi nhanh; lưu lựa chọn và tab gần nhất sau tải lại; thu gọn/mở lại phần đầu; vị trí thanh điều hướng; mở/đóng tổng quan và bộ lọc; hộp Cài đặt ở màn hình điện thoại, máy tính bảng và chiều cao ngắn; bàn phím Escape và khôi phục tiêu điểm; khả năng tiếp cận tài khoản/xuất/nhập; độ tương phản của chữ và ô nhập ở nền tối.

Script đối chiếu dữ liệu công việc trong bộ nhớ và bộ nhớ cục bộ trước/sau thao tác giao diện. Các yêu cầu API chỉ được giả lập với trạng thái chưa kết nối; script không đăng nhập, đồng bộ hoặc sử dụng dữ liệu thật. Báo cáo ghi rõ các mẫu tương phản và ảnh chụp đã kiểm tra, không thay thế đánh giá khả năng tiếp cận đầy đủ.
