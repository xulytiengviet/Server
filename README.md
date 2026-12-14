# BilaVoice Server 2.1 · Tiếng nói tiếng Việt

[Demo](https://xulytiengviet.github.io/bilavoice2.0.0/) · [Lõi dùng chung](https://github.com/xulytiengviet/bilavoice2.0.0) · [IR v2, ngoại lệ và BitNet.cpp](https://github.com/xulytiengviet/bilavoice2.0.0/blob/main/docs/SPEECH-IR.md)

Long Ngo phát triển. Mã ứng dụng MIT. **V-TTS dùng theo CC BY-NC 4.0, chỉ dành cho mục đích phi thương mại**. Xem [ghi công](https://github.com/xulytiengviet/bilavoice2.0.0/blob/main/NOTICE.txt) và điều kiện riêng của codec, dữ liệu cùng mô hình.

Máy chủ chạy tự quản, chỉ phục vụ tổng hợp giọng nói, nhận dạng và chuyển đổi chữ–âm vị. Dùng chung phiên bản BilaVoice được cố định trong [tools/prepare.py](tools/prepare.py). Không cần khóa dịch vụ AI. Trang /voice/ tự suy luận trên thiết bị người dùng. Gọi API trực tiếp thì dữ liệu được xử lý trên máy chủ này. API không ghi nội dung ra tệp hoặc nhật ký.

## Cài đặt lần đầu

Cần Git, Node.js 22.9+, Python 3.10+, curl và Internet khi cài. Chạy trong thư mục kho.

```sh
npm ci --ignore-scripts
npm run setup
npm test
npm start
```

Trên Windows có thể dùng `py -3 tools/prepare.py` thay cho lệnh setup. Mở http://127.0.0.1:3000/voice/. Sau khi chuẩn bị có thể khởi động lại không cần mạng. BilaVoice 4.2 tự lưu khoảng 176 MiB và khởi tạo hai giọng ở cửa sổ Chrome khi mở /voice/. Đợi báo **Cả hai giọng đã sẵn sàng**, rồi có thể đọc lại tại địa chỉ cũ khi mất mạng. Dùng **Ctrl + Enter** để đọc và **Esc** để dừng. Nếu Chrome cung cấp nút **Cài ứng dụng**, có thể mở giao diện kiểu WinForms trong cửa sổ riêng. Khi cần chép lời ngoại tuyến, bấm **Tải bản ngoại tuyến** và đợi lưu xong, tổng cộng khoảng 240 MiB. Nếu xóa dữ liệu của trang, cần tải lại. Việc nạp trước áp dụng cho trình duyệt, API phía máy chủ vẫn khởi tạo mô hình khi có yêu cầu đầu tiên. Chép lời từ micro cần quyền truy cập micro và HTTPS hoặc localhost.

Mặc định chỉ nghe tại 127.0.0.1. Khi triển khai qua mạng, cấu hình HTTPS ở reverse proxy và đặt SERVER_TOKEN bí mật tối thiểu 24 ký tự. Dùng header `Authorization: Bearer <token>` cho mọi POST. Không đặt khóa trong URL. Trang tĩnh và /api/health công khai. Các lệnh dưới đây dùng mặc định cục bộ. Với Docker, dùng `docker build -t bilavoice .` và `docker run --rm -e SERVER_TOKEN -p 127.0.0.1:3000:3000 bilavoice` sau khi đặt biến môi trường.

## API

| Đường dẫn | Đầu vào | Kết quả |
|---|---|---|
| GET /api/health | Không có | Bảng, phiên bản, tần số, hai giọng và mô hình nhận dạng |
| POST /api/v2/ir | JSON `{"text":"Tôi yêu tiếng Việt.","kind":"cqn"}` | ir, source, cqn, cvnss và từng token |
| POST /api/v2/p2g | JSON `{"phone":"sˈin","profile":"SEA"}` | Danh sách cách viết theo chỉ số choice |
| POST /api/v2/speech | JSON chứa text và kind hoặc ir, thêm voice và rate | WAV giọng nói có khối bvIR và SHA-256 |
| POST /api/v2/restore | WAV nguyên vẹn hoặc đối tượng IR JSON | Nguồn gốc, Quốc ngữ, CVNSS4.0 và token |
| POST /api/v2/transcribe | WAV PCM16 mono hoặc stereo, 8–48 kHz | PhoWhisper-tiny nhận dạng từ mẫu âm thanh, exact luôn bằng false |

Hệ chữ `cqn` hoặc `cvnss`. Giọng miền Bắc `NF` nữ và `NM1` nam. Tốc độ 0,75–1,40. Tối đa 2.400 đơn vị UTF-16 Quốc ngữ mỗi lượt đọc và 12.000 mỗi IR. WAV tối đa 32 MiB, ASR tối đa 5 phút. Mỗi tiến trình chạy một yêu cầu suy luận tại một thời điểm. Khi bận, máy chủ trả HTTP 429. Các thao tác tra cứu vẫn dùng được.

```sh
curl -fsS http://127.0.0.1:3000/api/v2/speech -H 'Content-Type: application/json' \
  -d '{"text":"Xin chào, tôi yêu tiếng Việt.","kind":"cqn","voice":"NF","rate":1}' -o speech.wav
curl -fsS http://127.0.0.1:3000/api/v2/restore -H 'Content-Type: audio/wav' --data-binary @speech.wav
curl -fsS http://127.0.0.1:3000/api/v2/transcribe -H 'Content-Type: audio/wav' --data-binary @speech.wav
```

**Khôi phục** đọc IR, không nghe đoán chữ. WAV chứa văn bản có thể đọc lại. SHA-256 phát hiện lỗi, không xác thực tác giả hoặc bảo mật nội dung. **Chép lời** bỏ qua IR kể cả khi có sẵn. Từ đồng âm, chữ hoa, cách đặt dấu, dấu câu và số có thể khác. Kiểm thử theo lô ở lõi khôi phục 19.440/19.440 mã qua IR. Trong đó 2.559 mã chưa có âm vị B27 được giữ bằng mã gốc.

## Chuyển từ 1.x

- `/api/voice/ir`, `/api/voice/restore`, `/api/voice/wav`, `/api/voice/decode` giữ giao thức SDK v1, giới hạn 896 byte UTF-8 và WAV dữ liệu 27-FSK.
- `/api/speech` và `/api/transcribe` là tên rút gọn của v2, dùng WAV cục bộ. Tắt các cấu hình nhà cung cấp đám mây cũ. Chuyển MP3 sang WAV PCM16 trước khi gọi API hoặc mở tệp trực tiếp trên giao diện Chrome.
- Phiên bản 2 không chạy hội thoại LLM, điều khiển robot, WebSocket XiaoZhi hoặc dịch vụ đám mây. [Nhánh lưu 1.x](https://github.com/xulytiengviet/Server/tree/archive/before-local-voices-4.1) giữ mã, cấu hình và tài liệu các tính năng cũ.
- Khi cập nhật, thay REV trong tools/prepare.py, chạy setup và toàn bộ kiểm thử trước khi khởi động lại. Giữ phiên bản cũ để giải mã các IR có digest bảng cũ.
