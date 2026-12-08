import type { CategorySummary } from "@/types";

interface CategoryFilterProps {
  categories: CategorySummary[];
  value: string;
  onChange: (categoryId: string) => void;
  className?: string;
}

export default function CategoryFilter({ categories, value, onChange, className }: CategoryFilterProps) {
  return (
    <select
      className={className ? `select ${className}` : "select"}
      aria-label="Category"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">All categories</option>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </select>
  );
}
