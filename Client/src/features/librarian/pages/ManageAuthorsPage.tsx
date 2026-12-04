import * as booksService from "@/services/booksService";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import { can } from "@/utils/permissions";
import NameListManager from "../components/NameListManager";

export function ManageAuthorsPanel() {
  return <ManageAuthorsPage hideHero />;
}

export default function ManageAuthorsPage({ hideHero = false }: { hideHero?: boolean } = {}) {
  const list = useAsync(() => booksService.listAuthors(), []);
  const { user } = useAuth();
  return (
    <NameListManager
      title="Authors"
      description="Each title has one author. Authors linked to books cannot be deleted."
      noun="Author"
      items={list.data}
      loading={list.loading}
      error={list.error}
      hideHero={hideHero}
      readOnly={!can(user, "CATALOG_MANAGE")}
      onReload={() => void list.reload()}
      onSave={(name, id) => booksService.saveAuthor({ name }, id)}
      onDelete={(id) => booksService.deleteAuthor(id)}
    />
  );
}