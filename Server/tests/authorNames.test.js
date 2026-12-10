// Server/tests/authorNames.test.js
// One author per name: adding or renaming to a name that exists (capitals and spaces ignored) is refused,
// and a book typed with that name reuses the author.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { Author } from "../models/index.js";
import { createAuthor, findOrCreateAuthorByName, updateAuthor } from "../services/catalogService.js";

describe("author names are unique", () => {
  const stamp = Date.now();
  const name = `Ada Lovelace${stamp}`;
  const made = [];
  after(async () => { await Author.destroy({ where: { author_id: made } }); });

  it("a second author with the same name is refused with a clear message", async () => {
    const first = await createAuthor({ name }, null);
    made.push(first.authorId);
    await assert.rejects(() => createAuthor({ name: `  ada   LOVELACE${stamp} ` }, null),
      (e) => e.status === 409 && e.message === "An author with this name already exists.");
  });

  it("renaming an author to an existing name is refused; the author keeps its name", async () => {
    const other = await createAuthor({ name: `Grace Hopper${stamp}` }, null);
    made.push(other.authorId);
    await assert.rejects(() => updateAuthor(other.authorId, { name }, null), (e) => e.status === 409);
    assert.equal((await Author.findByPk(other.authorId)).last_name, `Hopper${stamp}`);
  });

  it("a book typed with the same name reuses the existing author", async () => {
    const id = await findOrCreateAuthorByName(` ADA  lovelace${stamp}`, null);
    assert.equal(String(id), String(made[0]));
  });
});
