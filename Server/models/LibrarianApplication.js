// Server/models/LibrarianApplication.js
import { DataTypes } from "sequelize";

export default function defineLibrarianApplication(sequelize) {
  return sequelize.define(
    "LibrarianApplication",
    {
      application_id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      email: { type: DataTypes.STRING(255), allowNull: false },
      first_name: { type: DataTypes.STRING(100), allowNull: false },
      last_name: { type: DataTypes.STRING(100), allowNull: false },
      employee_number: { type: DataTypes.STRING(50), allowNull: false },
      password_hash: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "Pending" },
      submitted_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      reviewed_by: { type: DataTypes.BIGINT, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      review_reason: { type: DataTypes.TEXT, allowNull: true },
      approved_role_code: { type: DataTypes.STRING(50), allowNull: true },
      user_id: { type: DataTypes.BIGINT, allowNull: true },
    },
    {
      tableName: "librarian_applications",
      timestamps: false,
      underscored: true,
      // Use LibrarianApplication.unscoped() when the hash is really needed (approval).
      defaultScope: { attributes: { exclude: ["password_hash"] } },
    },
  );
}
