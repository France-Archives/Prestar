// Server/models/UserRole.js
import { DataTypes } from "sequelize";

export default function defineUserRole(sequelize) {
  return sequelize.define("UserRole", {
    user_id: { type: DataTypes.BIGINT, primaryKey: true },
    role_id: { type: DataTypes.INTEGER, primaryKey: true },
    assigned_by: { type: DataTypes.BIGINT, allowNull: true },
    assigned_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, { tableName: "user_roles", timestamps: false });
}
