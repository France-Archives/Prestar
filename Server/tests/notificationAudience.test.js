// Server/tests/notificationAudience.test.js
// A student-and-librarian account sees student notices in the student view and staff notices in the staff view.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Librarian, Notification, User } from "../models/index.js";
import {
  broadcastNotification,
  createNotification,
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
} from "../services/notificationService.js";

describe("notification views for a student upgraded to librarian", () => {
  const stamp = Date.now();
  let user;

  before(async () => {
    user = await User.create({
      first_name: "Dual", last_name: "Role", email: `dual_${stamp}@wmsu.edu.ph`,
      password_hash: "dummyhash", role: "Student", status: "Active", email_verified: true,
    });
    await Librarian.create({ user_id: user.user_id, employee_number: `LIB-D${String(stamp).slice(-6)}` });
    for (const audience of ["Student", "Staff", "All"]) {
      await createNotification({ userId: user.user_id, type: "TEST", title: audience, message: `for ${audience}`, audience });
    }
  });

  after(async () => {
    await Notification.destroy({ where: { user_id: user.user_id } });
    await Librarian.destroy({ where: { user_id: user.user_id } });
    await user.destroy();
  });

  const titles = async (view) => (await listUserNotifications(user.user_id, { view })).items.map((n) => n.title).sort();

  it("each view lists its own notices plus account-wide ones; no view lists all", async () => {
    assert.deepEqual(await titles("student"), ["All", "Student"]);
    assert.deepEqual(await titles("staff"), ["All", "Staff"]);
    assert.deepEqual(await titles(undefined), ["All", "Staff", "Student"]);
    assert.equal(await getUnreadNotificationCount(user.user_id, "student"), 2);
    assert.equal(await getUnreadNotificationCount(user.user_id, "staff"), 2);
  });

  it("mark all read in the student view leaves staff notices unread", async () => {
    await markAllNotificationsRead(user.user_id, "student");
    assert.equal(await getUnreadNotificationCount(user.user_id, "student"), 0);
    assert.equal(await getUnreadNotificationCount(user.user_id, "staff"), 1);
  });

  it("an all-staff announcement reaches the upgraded librarian, in the staff view only", async () => {
    const title = `Staff notice ${stamp}`;
    await broadcastNotification({ audience: "ALL_STAFF", title, message: "Staff meeting.", actorId: null });
    const has = async (view) => (await listUserNotifications(user.user_id, { view, pageSize: 100 })).items.some((n) => n.title === title);
    assert.equal(await has("staff"), true);
    assert.equal(await has("student"), false);
  });
});
