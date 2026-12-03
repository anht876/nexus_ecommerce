import React, { useEffect, useState } from "react";
import { useToast } from "../components/ToastProvider";
import { Search, SlidersHorizontal } from "lucide-react";
import { fetchCategories, listProducts, type Product } from "../api/productApi";
import { SupportPagination } from "../components/support/SupportPagination";
import { ProductCard } from "../components/ProductCard";
import {
  formatNumber,
  formatNumericInput,
  normalizeNumericInput,
} from "../lib/format";

export const ProductsView: React.FC<{
  onBack: () => void;
  onOpenProduct: (id: string) => void;
  initialQuery?: string;
}> = ({ onBack, onOpenProduct, initialQuery = "" }) => {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState("Tất cả");
  const [brand, setBrand] = useState("Tất cả");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [limit] = useState(12);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<
    Array<{ value: string; label: string }>
  >([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { error: showError } = useToast();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [category, brand, minPrice, maxPrice, sort]);

  // Full category list from Catalog, not just the ones on this page.
  useEffect(() => {
    let active = true;
    fetchCategories()
      .then((rows) => {
        if (active) {
          setCategories(
            rows.map((row) => ({ value: row.id, label: row.name })),
          );
        }
      })
      .catch(() => {
        if (active) setCategories([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listProducts({
      search: debouncedQuery || undefined,
      category: category === "Tất cả" ? undefined : category,
      brand: brand === "Tất cả" ? undefined : brand,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      page,
      limit,
      sort,
    })
      .then((result) => {
        if (!active) return;
        setProducts(result.items);
        setBrands(
          Array.from(
            new Set(result.items.map((item) => item.brand).filter(Boolean)),
          ).sort((a, b) => a.localeCompare(b, "vi")),
        );
        setTotal(result.pagination.total);
        setTotalPages(result.pagination.totalPages);
      })
      .catch(() => {
        if (!active) return;
        const message = "Không thể tải danh sách sản phẩm. Vui lòng thử lại.";
        setError(message);
        showError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery, category, brand, minPrice, maxPrice, page, limit, sort]);

  const resetFilters = () => {
    setQuery("");
    setCategory("Tất cả");
    setBrand("Tất cả");
    setMinPrice("");
    setMaxPrice("");
    setSort("newest");
    setPage(1);
  };

  // Catalog's /products returns newest first and takes no sort parameter, so
  // the other options reorder only what is on screen.
  const visible = [...products].sort((left, right) => {
    if (sort === "price-asc") return left.price - right.price;
    if (sort === "price-desc") return right.price - left.price;
    if (sort === "name") return left.name.localeCompare(right.name, "vi");
    return 0;
  });
  const pageLocalSort = sort !== "newest";

  return (
    <main className="min-h-screen bg-page px-4 py-8 md:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary">
              NEXUS MARKETPLACE
            </p>
            <h1 className="mt-1 text-3xl font-black text-heading">
              Danh sách sản phẩm
            </h1>
          </div>
          <span className="rounded-full bg-white px-4 py-2 text-sm font-bold text-text-secondary">
            {formatNumber(total)} sản phẩm
          </span>
        </div>
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr]">
          <aside className="h-fit space-y-4 rounded-2xl border border-border bg-white p-5">
            <div className="flex items-center gap-2 font-bold text-heading">
              <SlidersHorizontal size={17} /> Bộ lọc
            </div>
            <label className="block text-xs font-semibold text-text-secondary">
              Tìm kiếm
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tên, thương hiệu, người bán"
                className="mt-1.5 w-full rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>
            <label className="block text-xs font-semibold text-text-secondary">
              Danh mục
              <select
                value={category === "Tất cả" ? "Tất cả" : category}
                onChange={(event) => setCategory(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-border px-3 py-2 text-sm"
              >
                <option value="Tất cả">Tất cả</option>
                {categories.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-text-secondary">
              Thương hiệu
              <select
                value={brand}
                onChange={(event) => setBrand(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-border px-3 py-2 text-sm"
              >
                <option value="Tất cả">Tất cả</option>
                {brands.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <p className="mb-1.5 text-xs font-semibold text-text-secondary">
                Khoảng giá (VNĐ)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  inputMode="decimal"
                  value={formatNumericInput(minPrice)}
                  onChange={(event) =>
                    setMinPrice(normalizeNumericInput(event.target.value))
                  }
                  placeholder="Từ"
                  className="min-w-0 rounded-lg border border-border px-2 py-2 text-sm"
                />
                <input
                  inputMode="decimal"
                  value={formatNumericInput(maxPrice)}
                  onChange={(event) =>
                    setMaxPrice(normalizeNumericInput(event.target.value))
                  }
                  placeholder="Đến"
                  className="min-w-0 rounded-lg border border-border px-2 py-2 text-sm"
                />
              </div>
            </div>
            <button
              onClick={resetFilters}
              className="w-full rounded-lg border border-border py-2 text-xs font-bold text-text-secondary hover:border-primary hover:text-primary"
            >
              Xóa bộ lọc
            </button>
          </aside>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3">
              <div className="flex items-center gap-2 text-xs text-muted">
                <Search size={15} /> Kết quả phù hợp với bộ lọc
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
                Sắp xếp
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                  className="rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <option value="newest">Mới nhất</option>
                  <option value="price-asc">Giá tăng dần</option>
                  <option value="price-desc">Giá giảm dần</option>
                  <option value="name">Tên A-Z</option>
                </select>
              </label>
              {pageLocalSort && (
                <p className="basis-full text-[11px] text-muted">
                  Thứ tự này chỉ áp dụng cho các sản phẩm đang hiển thị ở trang
                  hiện tại.
                </p>
              )}
            </div>
            {loading && (
              <div className="rounded-2xl border border-border bg-white p-12 text-center text-sm text-muted">
                Đang tải sản phẩm...
              </div>
            )}
            {error && !loading && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-12 text-center text-sm text-red-700">
                {error}
              </div>
            )}
            {!loading && !error && visible.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-3">
                {visible.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onOpenProduct={onOpenProduct}
                  />
                ))}
              </div>
            )}
            {!loading && !error && visible.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border bg-white p-12 text-center text-sm text-muted">
                Không có dữ liệu phù hợp. Hãy thử thay đổi bộ lọc.
              </div>
            )}
            {!loading && !error && totalPages > 1 && (
              <SupportPagination
                page={page}
                totalPages={totalPages}
                total={total}
                limit={limit}
                onPageChange={setPage}
              />
            )}
          </div>
        </section>
      </div>
    </main>
  );
};
