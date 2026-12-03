import React from "react";
import { Star } from "lucide-react";

interface AppraisalSectionProps {
  appraisal: string;
  unboxing: string;
}

export const AppraisalSection: React.FC<AppraisalSectionProps> = ({
  appraisal,
  unboxing,
}) => (
  <div className="grid gap-4 md:grid-cols-2">
    <div className="rounded-2xl border border-dashed border-border bg-page p-6">
      <h2 className="mb-2 flex items-center gap-2 font-extrabold text-heading">
        <Star size={17} className="text-primary" />
        Báo cáo thẩm định
      </h2>
      <p className="text-sm leading-6 text-text-secondary">{appraisal}</p>
    </div>
    <div className="rounded-2xl border border-dashed border-border bg-page p-6">
      <h2 className="mb-2 font-extrabold text-heading">
        Hình ảnh / video unbox
      </h2>
      <p className="text-sm leading-6 text-text-secondary">{unboxing}</p>
      <p className="mt-3 text-xs text-muted">
        Hình ảnh và video sẽ được bổ sung khi có sẵn.
      </p>
    </div>
  </div>
);
