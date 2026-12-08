// Test-only preload (node --import): an in-memory Xendit so no test ever touches the real one.
import { randomBytes } from "node:crypto";
import { setXenditClient, xenditError } from "../../utils/xenditClient.js";

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
const REQUIRED = ["reference_id", "session_type", "mode", "amount", "currency", "country", "customer"];

export class FakeXendit {
  constructor() {
    this.sessions = new Map();
    this.calls = [];
    this.failures = { createSession: [], getSession: [], cancelSession: [] };
    this.xenditError = xenditError;
  }

  async #run(method, args, fn) {
    this.calls.push({ method, args });
    const fail = this.failures[method].shift();
    if (fail) throw fail;
    return fn();
  }

  #find(id) {
    const s = this.sessions.get(id);
    if (!s) throw xenditError(404, "NOT_FOUND");
    return s;
  }

  createSession(body) {
    return this.#run("createSession", [body], () => {
      if (REQUIRED.some((k) => body?.[k] === undefined || body?.[k] === null)) throw xenditError(400, "API_VALIDATION_ERROR");
      if (!(Number(body.amount) > 0)) throw xenditError(400, "INVALID_AMOUNT");
      const id = `ps-${Array.from(randomBytes(24), (b) => ID_CHARS[b % ID_CHARS.length]).join("")}`;
      const now = new Date();
      const session = {
        ...body, payment_session_id: id, status: "ACTIVE",
        payment_link_url: `https://checkout-staging.xendit.co/${id}`,
        expires_ttl: 1800, expires_at: new Date(now.getTime() + 1800000).toISOString(),
        created: now.toISOString(), updated: now.toISOString(),
      };
      this.sessions.set(id, session);
      return { ...session };
    });
  }

  getSession(id) {
    return this.#run("getSession", [id], () => ({ ...this.#find(id) }));
  }

  cancelSession(id) {
    return this.#run("cancelSession", [id], () => {
      const s = this.#find(id);
      if (s.status !== "ACTIVE") throw xenditError(422, "INVALID_SESSION_STATUS");
      s.status = "CANCELED";
      delete s.expires_ttl;
      return { ...s };
    });
  }

  complete(id, { amount } = {}) {
    const s = this.#find(id);
    s.status = "COMPLETED";
    s.payment_id = `py-${randomBytes(8).toString("hex")}`;
    delete s.expires_ttl;
    if (amount !== undefined) s.amount = amount;
  }

  expire(id) {
    const s = this.#find(id);
    s.status = "EXPIRED";
    delete s.expires_ttl;
  }

  setTtl(id, seconds) { this.#find(id).expires_ttl = seconds; }
  failNext(method, err) { this.failures[method].push(err); }

  reset() {
    this.sessions.clear();
    this.calls.length = 0;
    for (const k of Object.keys(this.failures)) this.failures[k] = [];
  }
}

export const fakeXendit = new FakeXendit();
setXenditClient(fakeXendit);
