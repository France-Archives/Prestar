import Button from "@/components/common/Button";
import CustomSelect from "@/components/forms/CustomSelect";
import type { CategorySummary } from "@/types";
import CategoryFilter from "./CategoryFilter";

export interface BookFilterValues {
  search: string;
  categoryId: string;
  availability: "" | "AVAILABLE" | "UNAVAILABLE";
}

interface BookFiltersProps {
  values: BookFilterValues;
  categories: CategorySummary[];
  totalCount?: number;
  onChange: (next: BookFilterValues) => void;
}

export default function BookFilters({ values, categories, totalCount, onChange }: BookFiltersProps) {
  const dirty = Boolean(values.search.trim() || values.categoryId || values.availability);
  return (
    <div className="catalog-toolbar">
      <p className="subtle catalog-toolbar__count">
        {totalCount !== undefined ? `${totalCount} ${totalCount === 1 ? "book" : "books"}` : ""}
      </p>
      <div className="catalog-toolbar__controls">
        {categories.length > 0 && (
          <CategoryFilter
            className="catalog-toolbar__select"
            categories={categories}
            value={values.categoryId}
            onChange={(categoryId) => onChange({ ...values, categoryId })}
          />
        )}
        <CustomSelect
          className="catalog-toolbar__select"
          ariaLabel="Availability"
          value={values.availability}
          onChange={(next) => onChange({ ...values, availability: next as BookFilterValues["availability"] })}
        >
          <option value="">All availability</option>
          <option value="AVAILABLE">Available now</option>
          <option value="UNAVAILABLE">Not available</option>
        </CustomSelect>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => onChange({ search: "", categoryId: "", availability: "" })}>
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}