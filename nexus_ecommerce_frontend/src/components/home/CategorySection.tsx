type Category = { title: string; sub: string; icon: string; cat: string };

type CategorySectionProps = {
  categories: Category[];
  selectedCategory: string | null;
  onSelect: (category: string) => void;
};

export function CategorySection({
  categories,
  selectedCategory,
  onSelect,
}: CategorySectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold text-heading">
          Bạn đang tìm điều gì?
        </h2>
        <button
          type="button"
          className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-default"
        >
          <span>Tất cả danh mục</span>
          <span>→</span>
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {categories.map((category) => (
          <div
            key={category.cat}
            onClick={() => onSelect(category.cat)}
            className={`bg-white rounded-2xl border p-4 text-center transition-all cursor-pointer group ${selectedCategory === category.cat ? "border-primary ring-2 ring-primary/20 shadow-md" : "border-border hover:border-primary hover:shadow-md"}`}
          >
            <div className="text-2xl mb-2 group-hover:scale-110 transition-transform">
              {category.icon}
            </div>
            <div className="font-bold text-xs text-heading">
              {category.title}
            </div>
            <div className="text-[10px] text-muted mt-0.5">{category.sub}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
