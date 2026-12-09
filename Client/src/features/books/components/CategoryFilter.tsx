import CustomSelect from "@/components/forms/CustomSelect";
import type { CategorySummary } from "@/types";

interface CategoryFilterProps {
  categories: CategorySummary[];
  value: string;
  onChange: (categoryId: string) => void;
  className?: string;
}

export default function CategoryFilter({ categories, value, onChange, className }: CategoryFilterProps) {
  return (
    <CustomSelect
      className={className}
      ariaLabel="Category"
      value={value}
      onChange={onChange}
    >
      <option value="">All categories</option>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </CustomSelect>
  );
}
