// Server/services/notificationService.js
import { Notification, User, sequelize } from "../models/index.js";
import { recordAuditEntry } from "./auditLogService.js";
import { Op } from "sequelize";

export function formatNotification(item) {
  const plain = typeof item.get === "function" ? item.get({ plain: true }) : item;
  return {
    id: String(plain.notification_id),
    type: plain.type,
    title: plain.title,
    message: plain.message,
    relatedEntityType: plain.related_entity_type || null,
    relatedEntityId: plain.related_entity_id ? String(plain.related_entity_id) : null,
    readAt: plain.read_at ? new Date(plain.read_at).toISOString() : null,
    createdAt: plain.created_at ? new Date(plain.created_at).toISOString() : new Date().toISOString(),
  };
}

export async function createNotification({
  userId,
  type,
  title,
  message,
  relatedEntityType = null,
  relatedEntityId = null,
  audience = "Student",
  transaction = null,
}) {
  if (!userId || !type || !message) {
    throw new Error("userId, type, and message are required for creating a notification.");
  }

  // Inside a transaction the notice waits for the commit: a failed insert would abort the
  // transaction and roll back the business change, and a rolled-back change must not be announced.
  if (transaction) {
    transaction.afterCommit(() =>
      createNotification({ userId, type, title, message, relatedEntityType, relatedEntityId, audience }).catch((err) =>
        console.warn(`[Notification] Could not send ${type} to user ${userId}:`, err.message),
      ),
    );
    return null;
  }

  const notification = await Notification.create(
    {
      user_id: userId,
      type,
      title: title || type,
      message,
      related_entity_type: relatedEntityType,
      related_entity_id: relatedEntityId,
      read_at: null,
      audience,
    },
    { transaction },
  );

  return formatNotification(notification);
}

// view "student" or "staff" narrows to that view's notices plus account-wide ones; no view shows all.
const VIEW_AUDIENCES = { student: ["Student", "All"], staff: ["Staff", "All"] };
function userWhere(userId, view) {
  const audiences = VIEW_AUDIENCES[view];
  return audiences ? { user_id: userId, audience: audiences } : { user_id: userId };
}

export async function listUserNotifications(userId, { page = 1, pageSize = 20, unreadOnly = false, view } = {}) {
  const where = userWhere(userId, view);
  if (unreadOnly) {
    where.read_at = null;
  }

  const limit = Math.max(1, Math.min(100, Number(pageSize) || 20));
  const offset = Math.max(0, (Number(page) - 1) * limit);

  const { rows, count } = await Notification.findAndCountAll({
    where,
    order: [["created_at", "DESC"]],
    limit,
    offset,
  });

  return {
    items: rows.map(formatNotification),
    total: count,
    page: Number(page),
    pageSize: limit,
    totalPages: Math.ceil(count / limit),
  };
}

export async function getUnreadNotificationCount(userId, view) {
  return await Notification.count({
    where: { ...userWhere(userId, view), read_at: null },
  });
}

export async function markNotificationRead(userId, notificationId) {
  const notification = await Notification.findOne({
    where: {
      notification_id: notificationId,
      user_id: userId,
    },
  });

  if (!notification) {
    const error = new Error("Notification not found.");
    error.status = 404;
    throw error;
  }

  if (!notification.read_at) {
    notification.read_at = new Date();
    await notification.save();
  }

  return formatNotification(notification);
}

export async function markAllNotificationsRead(userId, view) {
  await Notification.update(
    { read_at: new Date() },
    {
      where: { ...userWhere(userId, view), read_at: null },
    },
  );
  return { message: "All notifications marked as read." };
}

/** Admin view of every notification, newest first. */
export async function listAllNotificationsForAdmin({ page = 1, pageSize = 20, type, search } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeSize = Math.min(100, Math.max(1, Number.parseInt(pageSize, 10) || 20));
  const where = {};
  if (type) where.type = String(type);
  if (search && String(search).trim()) {
    const like = { [Op.iLike]: `%${String(search).trim()}%` };
    where[Op.or] = [{ title: like }, { message: like }, { "$user.first_name$": like }, { "$user.last_name$": like }];
  }
  const { rows, count } = await Notification.findAndCountAll({
    where,
    include: [{ model: User, as: "user", attributes: ["first_name", "last_name"] }],
    order: [["created_at", "DESC"]],
    limit: safeSize,
    offset: (safePage - 1) * safeSize,
    subQuery: false,
  });
  return {
    data: rows.map((row) => ({
      ...formatNotification(row),
      recipientName: `${row.user?.first_name ?? ""} ${row.user?.last_name ?? ""}`.trim() || "Unknown",
    })),
    meta: { page: safePage, pageSize: safeSize, total: count },
  };
}

const BROADCAST_ROLES = {
  ALL_STUDENTS: ["Student"],
  ALL_STAFF: ["Librarian", "Admin"],
  EVERYONE: ["Student", "Librarian", "Admin"],
};
const BROADCAST_AUDIENCE = { ALL_STUDENTS: "Student", ALL_STAFF: "Staff", EVERYONE: "All" };

/** Sends an in-app GENERAL notice to every active account in the audience. */
export async function broadcastNotification({ audience, title, message, actorId }) {
  const roles = BROADCAST_ROLES[audience];
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  const cleanMessage = typeof message === "string" ? message.trim() : "";
  if (!roles || !cleanTitle || cleanTitle.length > 200 || !cleanMessage || cleanMessage.length > 2000) {
    const error = new Error("Choose an audience, a title (max 200 characters) and a message (max 2000 characters).");
    error.status = 422;
    throw error;
  }
  // A student upgraded to librarian keeps users.role Student: staff notices reach them through their librarians row.
  const users = await User.findAll({
    where: {
      status: "Active",
      ...(audience === "ALL_STAFF"
        ? { [Op.or]: [{ role: roles }, { user_id: { [Op.in]: sequelize.literal("(SELECT user_id FROM librarians)") } }] }
        : { role: roles }),
    },
    attributes: ["user_id"],
  });
  await sequelize.transaction(async (transaction) => {
    await Notification.bulkCreate(
      users.map((u) => ({ user_id: u.user_id, type: "GENERAL", title: cleanTitle, message: cleanMessage, audience: BROADCAST_AUDIENCE[audience] })),
      { transaction },
    );
    await recordAuditEntry({
      actorUserId: actorId, action: "NOTICE_BROADCAST", entityTable: "notifications",
      summary: `Sent the notice "${cleanTitle}" to ${users.length} recipients (${audience}).`, transaction,
    });
  });
  return { recipients: users.length };
}
