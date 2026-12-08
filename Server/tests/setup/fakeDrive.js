// Test-only preload (node --import): an in-memory Google Drive so no test ever touches the real one.
import { randomBytes } from "node:crypto";
import { setDriveClient } from "../../utils/driveStorage.js";

const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const FOLDER_MIME = "application/vnd.google-apps.folder";

// Shaped like a gaxios error.
export function driveError(status, data) {
  return Object.assign(new Error(`Drive error ${status}`), { code: status, response: { status, data } });
}

async function readAll(stream) {
  const chunks = [];
  for await (const c of stream) {
    // Strict like the real upload: anything but bytes (e.g. numbers from a byte-wise stream) is a bug.
    if (!Buffer.isBuffer(c) && !(c instanceof Uint8Array)) throw new Error(`fakeDrive: upload chunk is ${typeof c}, not bytes`);
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

export class FakeDrive {
  constructor() {
    this.items = new Map();
    this.calls = [];
    this.failures = { list: [], create: [], get: [], delete: [] };
    this.createHooks = [];
    this.files = {
      list: (args) => this.#run("list", args, () => this.#list(args)),
      create: (args) => this.#run("create", args, () => this.#create(args)),
      get: (args, opts) => this.#run("get", args, () => this.#get(args, opts)),
      delete: (args) => this.#run("delete", args, () => this.#delete(args)),
    };
  }

  async #run(method, args, fn) {
    this.calls.push({ method, args });
    const fail = this.failures[method].shift();
    if (fail) throw fail;
    return fn();
  }

  #newId() {
    return Array.from(randomBytes(20), (b) => ID_CHARS[b % 64]).join("");
  }

  #list({ q }) {
    const name = /name = '([^']*)'/.exec(q)?.[1];
    const parent = /'([^']*)' in parents/.exec(q)?.[1];
    const files = [...this.items.values()]
      .filter((i) => i.mimeType === FOLDER_MIME && !i.trashed && i.name === name && i.parents.includes(parent))
      .map(({ id, name: n }) => ({ id, name: n }));
    return { data: { files } };
  }

  async #create({ requestBody, media }) {
    const isFolder = requestBody.mimeType === FOLDER_MIME;
    let data = null;
    if (!isFolder) {
      const hook = this.createHooks.shift();
      if (hook) await hook();
    }
    if (media) data = await readAll(media.body);
    const id = this.#newId();
    this.items.set(id, { id, name: requestBody.name, mimeType: isFolder ? FOLDER_MIME : media?.mimeType, parents: requestBody.parents || [], data, trashed: false });
    return { data: isFolder ? { id } : { id, size: String(data?.length ?? 0) } };
  }

  #get({ fileId }) {
    const item = this.items.get(fileId);
    if (!item) throw driveError(404, { error: { code: 404 } });
    const d = item.data;
    return { data: d.buffer.slice(d.byteOffset, d.byteOffset + d.length) };
  }

  #delete({ fileId }) {
    if (!this.items.delete(fileId)) throw driveError(404, { error: { code: 404 } });
    return { data: "" };
  }

  failNext(method, error) { this.failures[method].push(error); }
  onNextCreate(fn) { this.createHooks.push(fn); }

  reset() {
    this.items.clear();
    this.calls.length = 0;
    for (const k of Object.keys(this.failures)) this.failures[k] = [];
    this.createHooks.length = 0;
  }

  get(id) { return this.items.get(id); }
  folders() { return [...this.items.values()].filter((i) => i.mimeType === FOLDER_MIME); }
  filesIn(folderName) {
    const ids = new Set(this.folders().filter((f) => f.name === folderName).map((f) => f.id));
    return [...this.items.values()].filter((i) => i.mimeType !== FOLDER_MIME && i.parents.some((p) => ids.has(p)));
  }
}

export const fakeDrive = new FakeDrive();
setDriveClient(fakeDrive);
