# TimeTrack V7 — Kế hoạch công việc

Bản cập nhật ngày 26/12/2026 bổ sung mục **Kế hoạch** vào cùng ứng dụng ghi chép thời gian. Công việc được lưu chung với nhật ký, bản sao lưu JSON và dữ liệu đồng bộ Google Drive.

## 1. Lập kế hoạch nhanh

1. Mở tab **Kế hoạch** bên cạnh **Nhật ký**.
2. Chọn **Ngày**, **Tuần**, **Tháng** hoặc **Năm**. Dùng mũi tên để chuyển kỳ, ô ngày/tháng/năm để đến một mốc, hoặc **Hôm nay** để trở về kỳ hiện tại.
3. Gõ tên vào **Thêm công việc cần làm…**, rồi bấm dấu **+**. Công việc được xếp vào ngày đang chọn, hiển thị ở dòng hướng dẫn ngay dưới ô nhập.
4. Bấm tên công việc hoặc nút sửa để thêm ghi chú, thời gian dự kiến, hạn hoàn thành và các bước nhỏ.
5. Đánh dấu ô vuông bên trái tên khi hoàn thành. Nhóm **Đã hoàn thành** có thể mở ra để xem lại hoặc bỏ đánh dấu.

Các chế độ ngày, tuần, tháng và năm là các cách xem cùng một danh sách. Một công việc xuất hiện ở nhiều chế độ vẫn chỉ là một bản ghi.

## 2. Xem theo từng khoảng thời gian

| Chế độ | Cách sử dụng |
| --- | --- |
| Ngày | Checklist cho ngày được chọn; kỳ hiện tại còn hiển thị các việc quá hạn chưa hoàn thành. |
| Tuần | Tuần từ Thứ Hai đến Chủ Nhật, có số việc còn lại từng ngày. Chạm vào một ngày để mở checklist ngày đó. |
| Tháng | Công việc của tháng, nhóm theo ngày. |
| Năm | Tổng quan 12 tháng với số việc đã xong/tổng số. Chạm một tháng để xem chi tiết. |
| Chưa xếp lịch | Lưu các ý tưởng hoặc việc chưa có ngày thực hiện và hạn hoàn thành. |
| Tất cả | Tra cứu toàn bộ công việc, kể cả chưa xếp lịch. |

**Ngày thực hiện** là ngày bạn dự định làm việc đó và quyết định nhóm lịch hiển thị. Nếu chưa có ngày thực hiện, ứng dụng dùng **Hạn hoàn thành**. Khi đánh giá quá hạn, ứng dụng ưu tiên hạn hoàn thành, rồi mới đến ngày thực hiện. Việc quá hạn vẫn được giữ lại để bạn sửa lịch hoặc hoàn thành.

## 3. Chi tiết của một công việc

- **Tên công việc** và **Ghi chú**: ghi kết quả cần đạt, thông tin hoặc tài liệu liên quan.
- **Ngày thực hiện**, **Giờ dự kiến**, **Hạn hoàn thành**: có thể bỏ trống ngày nếu muốn xếp lịch sau. Muốn chọn giờ dự kiến cần có ngày thực hiện.
- **Ưu tiên**: Cao, Vừa, Thấp.
- **Trạng thái**: Chưa làm, Đang làm, Hoàn thành.
- **Danh mục / Công việc cụ thể**: dùng chung các danh mục hiện có của nhật ký TimeTrack.
- **Dự kiến (phút)**: ví dụ nhập `90` cho 1 giờ 30 phút.
- **Các bước cần làm**: thêm nhiều dòng checklist con và đánh dấu riêng từng bước. Hoàn thành các bước không tự đánh dấu công việc chính.

Ví dụ: tạo công việc **Hoàn thiện hồ sơ thầu**, dự kiến 120 phút; chia thành **Kiểm tra bản vẽ**, **Bổ sung biện pháp thi công**, **Rà soát danh mục máy móc**. Bạn có thể theo dõi từng bước và thời gian thực tế đã dành cho cả công việc.

## 4. Công việc lặp lại

Hỗ trợ **Hằng ngày**, **Thứ Hai – Thứ Sáu**, **Hằng tuần**, **Hằng tháng**, **Hằng năm**. Cần có ngày thực hiện hoặc hạn hoàn thành để đặt lặp.

Khi hoàn thành một công việc lặp, ứng dụng giữ lần đã xong và tạo **một lần tiếp theo**. Các bước nhỏ của lần mới được đặt lại thành chưa hoàn thành. Những lần tương lai chưa được tạo không được tính vào tổng số việc và thời lượng dự kiến.

- Hoàn thành muộn: bỏ qua các kỳ đã qua và chọn lần tiếp theo sau ngày hoàn thành; không tạo hàng loạt việc tồn.
- Hằng tuần: giữ ngày trong tuần của lịch gốc.
- Hằng tháng: giữ ngày gốc nếu tháng có ngày đó. Ví dụ 31/01 → 28/02 → 31/03 trong năm không nhuận.
- Hằng năm vào 29/02: dùng 28/02 trong năm không nhuận, trở lại 29/02 khi có năm nhuận.
- Bỏ đánh dấu rồi hoàn thành lại không tạo thêm bản lặp trùng.
- Chỉnh lịch lặp ở lần tiếp theo chưa hoàn thành nếu muốn thay đổi những lần sau. Xóa một lần đã hoàn thành không tự xóa lần tiếp theo đã tạo.

## 5. Đối chiếu kế hoạch với thời gian thực tế

Mỗi thẻ công việc có **Dự kiến**, **Thực tế** và nút **Ghi thời gian**.

1. Bấm **Ghi thời gian** tại công việc cần theo dõi.
2. TimeTrack mở biểu mẫu ghi nhận quen thuộc, điền sẵn tên/ghi chú và danh mục của công việc.
3. Chọn thời điểm, nhập thời lượng rồi lưu. Bản ghi được gắn với công việc đó và cộng vào **Thực tế**.
4. Nếu công việc đang ở trạng thái Chưa làm, bản ghi đầu tiên chuyển nó sang Đang làm. Bạn tự đánh dấu Hoàn thành khi việc đã xong.

Để trống **Nhập nhanh thời lượng** vẫn dùng chức năng có sẵn: thời gian tính từ lúc bắt đầu đến ghi nhận tiếp theo theo thứ tự thời gian. Khi chưa có ghi nhận tiếp theo, thời lượng tạm bằng 0. Một công việc có thể có nhiều bản ghi thời gian; tổng thực tế cộng tất cả các bản ghi gắn với nó.

Đánh dấu Hoàn thành chỉ cập nhật tiến độ, không tự tạo giờ làm. Xóa công việc khỏi kế hoạch vẫn giữ các bản ghi nhật ký trước đó.

## 6. Tìm kiếm, lọc và sắp xếp

Tìm theo tên, ghi chú, danh mục hoặc nội dung các bước. Có thể lọc theo trạng thái, danh mục và sắp xếp theo ưu tiên, ngày thực hiện, hạn hoàn thành, tên hoặc thời điểm tạo. Danh sách vẫn được nhóm theo ngày/tháng; thứ tự đã chọn áp dụng trong mỗi nhóm.

Khối tổng hợp hiển thị tỷ lệ hoàn thành, thời gian dự kiến, thời gian đã ghi nhận và số việc quá hạn của **những công việc đang hiển thị**, kể cả nhóm quá hạn được đưa vào kỳ hiện tại.

## 7. Lưu và đồng bộ

- Mọi thao tác lưu vào bộ nhớ cục bộ của trình duyệt trước. Mất mạng vẫn có thể chỉnh kế hoạch sau khi ứng dụng đã được tải đầy đủ.
- Khi đã kết nối Google Drive, dữ liệu kế hoạch đi cùng nhật ký trong cùng bản đồng bộ.
- Ứng dụng ghép kế hoạch theo mã công việc và thời điểm sửa; việc đã xóa có dấu xóa để bản cũ từ thiết bị khác không làm xuất hiện lại.
- Nhập bản sao lưu cũ không có trường kế hoạch vẫn giữ kế hoạch hiện có. Bản sao lưu mới có cả kế hoạch.
- Hai thiết bị sửa cùng một công việc: phiên bản có thời điểm sửa mới hơn được ưu tiên. Đồng bộ vẫn dùng cơ chế Drive hiện có, không phải cộng tác trực tiếp theo từng thao tác.
- Không cần thêm quyền Google Tasks hoặc YouTube. Bản V7 giữ cấu hình đăng nhập đã sửa ở V6.

Phiên bản này có lịch công việc trong ứng dụng; chưa có thông báo nhắc việc nền hoặc kết nối lịch Google Calendar.

## 8. Tệp triển khai và kiểm tra dành cho người bảo trì

Ứng dụng vẫn là web/PWA tĩnh cùng các API Vercel sẵn có. Các tệp mới cần đi cùng `index.html` là `planner-core.js`, `planner-ui.js`, `planner.css`. `service-worker.js` được tăng phiên bản cache và lưu các tệp này để dùng ngoại tuyến.

Không cần đổi biến môi trường OAuth hoặc tạo Google OAuth client mới. Giữ `api/`, `vercel.json`, manifest và các biểu tượng hiện có. Khi phát hành, triển khai trọn bộ cùng một lần.

Các bài kiểm tra Node dùng dữ liệu và phản hồi Google giả lập, không truy cập tài khoản thật:

```sh
node --test tests/*.test.cjs
```

Kiểm tra trình duyệt được mô tả trong `tests/README.md`. Trước khi phát hành chính thức, đối chiếu đúng nhánh/commit và trạng thái Vercel của dự án TimeTrack.
