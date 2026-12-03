import React from "react";
import { Phone, Mail, MapPin, CheckCircle } from "lucide-react";

export const HomeFooter: React.FC = () => {
  return (
    <footer className="w-full bg-heading text-slate-300 pt-16 pb-12 mt-20 border-t border-slate-800 font-sans">
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-slate-800">
          {/* Col 1 & 2: Brand & Identity */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="font-extrabold tracking-tight text-xl text-white">
                NEXUS
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
              Sàn giao dịch và nhà đấu giá trực tuyến tuyển chọn tiên phong tại
              Việt Nam. Minh bạch, chuẩn mực và bảo chứng toàn diện cho cộng
              đồng sưu tầm tinh hoa.
            </p>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-slate-800/80 border border-slate-700 text-xs font-medium text-emerald-400">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>CHỨNG NHẬN Sàn TMĐT Uy tín</span>
            </div>
          </div>

          {/* Col 3: Khám phá */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              KHÁM PHÁ NEXUS
            </h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li className="hover:text-white cursor-default transition-colors">
                Sàn Đấu giá Trực tiếp
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Bộ sưu tập Giám định
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Gian hàng Tinh hoa
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Bảng Xếp hạng Người bán
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Thành viên VIP & Privileges
              </li>
            </ul>
          </div>

          {/* Col 4: Hỗ trợ người mua */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              HỖ TRỢ NGƯỜI MUA
            </h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li className="hover:text-white cursor-default transition-colors">
                Quy trình Đấu giá & Đặt cọc
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Chính sách Bảo chứng & Thẩm định
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Vận chuyển Bảo hiểm Đặc biệt
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Giải quyết Khiếu nại & Trả hàng
              </li>
              <li className="hover:text-white cursor-default transition-colors">
                Biểu phí & Phương thức Thanh toán
              </li>
            </ul>
          </div>

          {/* Col 5: Kênh liên hệ */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              KÊNH LIÊN HỆ
            </h4>
            <ul className="space-y-2.5 text-xs text-slate-400">
              <li className="flex items-start gap-2">
                <Phone className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">
                    CSKH: 1900 8888
                  </span>
                  <div className="text-[11px] text-slate-500">
                    Hoạt động 24/7 toàn quốc
                  </div>
                </div>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="text-slate-300">support@nexus.vn</span>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>Tòa nhà Nexus Tower, Quận 1, TP. Hồ Chí Minh</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom copyright & legal links */}
        <div className="pt-8 flex flex-col md:flex-row items-center justify-between text-xs text-slate-500 gap-4">
          <div>© 2026 Nexus Marketplace Inc. Tất cả quyền được bảo lưu.</div>
          <div className="flex flex-wrap items-center gap-6">
            <span className="hover:text-slate-300 cursor-default">
              Điều khoản Dịch vụ
            </span>
            <span className="hover:text-slate-300 cursor-default">
              Chính sách Bảo mật
            </span>
            <span className="hover:text-slate-300 cursor-default">
              Quy chế Đấu giá
            </span>
            <span className="hover:text-slate-300 cursor-default">
              Cài đặt Cookie
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};
