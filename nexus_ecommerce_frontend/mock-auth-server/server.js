require("dotenv").config();
const express = require("express");
const nodemailer = require("nodemailer");
const cors = require("cors");

const app = express();
app.use(express.json());
app.use(cors()); // Cho phép Frontend gọi sang mà không bị chặn CORS

// Bộ nhớ tạm lưu OTP theo email (Backend sau này thay bằng Redis/DB)
const otpStore = new Map();

// Cấu hình kết nối Gmail SMTP
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// 1. API Gửi OTP qua email
app.post("/api/auth/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email)
    return res
      .status(400)
      .json({ success: false, message: "Vui lòng cung cấp email" });

  // Sinh mã OTP ngẫu nhiên 6 chữ số
  const otp = Math.floor(100000 + Math.random() * 900000).toString();

  // Lưu OTP với thời hạn 5 phút
  otpStore.set(email, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

  try {
    await transporter.sendMail({
      from: `"Hỗ Trợ Tài Khoản" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: "Mã xác thực đặt lại mật khẩu",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 500px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
          <h2 style="color: #1e293b;">Yêu cầu đặt lại mật khẩu</h2>
          <p>Mã xác thực (OTP) của bạn là:</p>
          <div style="font-size: 28px; font-weight: bold; color: #2563eb; letter-spacing: 4px; padding: 12px 0;">${otp}</div>
          <p style="color: #64748b; font-size: 14px;">Mã này có hiệu lực trong vòng 5 phút. Vui lòng không chia sẻ mã này cho bất kỳ ai.</p>
        </div>
      `,
    });

    res.json({
      success: true,
      message: "Đã gửi mã xác thực về email thành công!",
    });
  } catch (error) {
    console.error("Lỗi gửi mail:", error);
    res.status(500).json({
      success: false,
      message: "Không thể gửi email. Kiểm tra lại thông tin SMTP!",
    });
  }
});

// 2. API Xác thực OTP
app.post("/api/auth/verify-otp", (req, res) => {
  const { email, otp } = req.body;
  const data = otpStore.get(email);

  if (!data) {
    return res.status(400).json({
      success: false,
      message: "Yêu cầu không tồn tại hoặc mã đã hết hạn.",
    });
  }
  if (Date.now() > data.expiresAt) {
    otpStore.delete(email);
    return res
      .status(400)
      .json({ success: false, message: "Mã OTP đã hết hạn." });
  }
  if (data.otp !== otp) {
    return res
      .status(400)
      .json({ success: false, message: "Mã OTP không chính xác." });
  }

  // Xóa OTP sau khi xác thực thành công và cấp resetToken tạm
  otpStore.delete(email);
  res.json({
    success: true,
    resetToken: "mock-temp-reset-token-" + Date.now(),
  });
});

// 3. API Đặt lại mật khẩu mới
app.post("/api/auth/reset-password", (req, res) => {
  const { email, newPassword, resetToken } = req.body;
  if (!resetToken) {
    return res
      .status(403)
      .json({ success: false, message: "Yêu cầu không hợp lệ." });
  }

  // Giả lập cập nhật mật khẩu thành công
  console.log(
    `[Mock DB] Đã cập nhật mật khẩu mới cho ${email}: ${newPassword}`,
  );
  res.json({ success: true, message: "Đặt lại mật khẩu thành công!" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Mock Auth Server đang chạy tại http://localhost:${PORT}`);
});
