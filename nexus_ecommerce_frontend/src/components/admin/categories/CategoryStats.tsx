/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Layers, CheckCircle2, AlertCircle, PackageCheck } from "lucide-react";
import { formatNumber } from "../../../lib/format";
import { CategoryStatsData } from "../../../types/categoryType";

interface CategoryStatsProps {
  stats: CategoryStatsData;
  loading?: boolean;
}

export const CategoryStats: React.FC<CategoryStatsProps> = ({
  stats,
  loading,
}) => {
  const cards = [
    {
      id: "total",
      label: "Tổng danh mục",
      value: stats.totalCategories,
      desc: "Danh mục sản phẩm toàn sàn",
      icon: Layers,
      iconColor: "text-indigo-600",
      iconBg: "bg-indigo-50",
    },
    {
      id: "active",
      label: "Danh mục đang sử dụng",
      value: stats.activeCategories,
      desc: "Đang có sản phẩm liên kết",
      icon: CheckCircle2,
      iconColor: "text-emerald-600",
      iconBg: "bg-emerald-50",
    },
    {
      id: "empty",
      label: "Chưa có sản phẩm",
      value: stats.emptyCategories,
      desc: "Sẵn sàng để gán hàng hóa",
      icon: AlertCircle,
      iconColor: "text-amber-600",
      iconBg: "bg-amber-50",
    },
    {
      id: "products",
      label: "Tổng sản phẩm",
      value: stats.totalProductsLinked,
      desc: "Hàng hóa đang được phân loại",
      icon: PackageCheck,
      iconColor: "text-sky-600",
      iconBg: "bg-sky-50",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.id}
            className="bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                  {card.label}
                </span>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums">
                    {loading ? "—" : formatNumber(card.value)}
                  </span>
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg ${card.iconBg} ${card.iconColor} shrink-0`}
              >
                <Icon className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center text-xs text-slate-500">
              <span>{card.desc}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
