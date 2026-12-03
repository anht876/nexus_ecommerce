type Product = {
  id: string;
  tag: string;
  cat: string;
  name: string;
  rating: string;
  price: string;
  oldPrice?: string;
  image: string;
  category: string;
};

type ProductSectionProps = {
  products: Product[];
  availableCategories: string[];
  activeFilter: string;
  onFilterChange: (category: string) => void;
  onOpenProducts?: () => void;
  onOpenProduct?: (id: string) => void;
};

export function ProductSection({
  products,
  availableCategories,
  activeFilter,
  onFilterChange,
  onOpenProducts,
  onOpenProduct,
}: ProductSectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-bold text-muted uppercase">
            LỰA CHỌN CHO MỖI NGÀY
          </span>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold text-heading">
              Những món đồ đáng khám phá
            </h2>
            <button
              type="button"
              onClick={onOpenProducts}
              className="text-xs font-bold text-primary hover:underline"
            >
              Xem tất cả →
            </button>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {["Tất cả", ...availableCategories].map((filter) => (
          <button
            key={filter}
            type="button"
            onClick={() => onFilterChange(filter)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors shrink-0 cursor-pointer ${activeFilter === filter ? "bg-primary text-white shadow-xs" : "bg-white border border-border-strong text-text-secondary hover:bg-slate-50"}`}
          >
            {filter}
          </button>
        ))}
      </div>
      {products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-8 text-center text-sm text-muted">
          Chưa có sản phẩm thực tế để hiển thị.
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
          {products.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <button
                  type="button"
                  onClick={() => onOpenProduct?.(item.id)}
                  className="aspect-[4/3] bg-slate-100 relative overflow-hidden group w-full text-left"
                >
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <span className="grid h-full place-items-center text-xs text-muted">
                      Chưa có hình ảnh
                    </span>
                  )}
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-amber-50 text-amber-800 text-[10px] font-bold rounded border border-amber-200">
                    {item.tag}
                  </span>
                </button>
                <div className="min-w-0 space-y-1 p-2 sm:p-4">
                  <div className="line-clamp-2 break-words text-[11px] text-muted">
                    {item.cat}
                  </div>
                  <h3 className="line-clamp-2 break-words text-xs font-bold text-heading hover:text-primary">
                    {item.name}
                  </h3>
                  <div className="text-[11px] text-amber-600 font-bold">
                    ★ {item.rating}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-1 pt-2">
                    <span className="break-words text-sm font-extrabold text-heading">
                      {item.price}
                    </span>
                    {item.oldPrice && (
                      <span className="text-[10px] text-slate-400 line-through">
                        {item.oldPrice}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="p-2 pt-0 sm:p-4 sm:pt-0">
                <button
                  type="button"
                  onClick={() => onOpenProduct?.(item.id)}
                  className="w-full py-1.5 bg-indigo-50 hover:bg-indigo-100 text-primary text-xs font-bold rounded-lg transition-colors"
                >
                  Chi tiết →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
