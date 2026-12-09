// Server/models/LibrarianApplication.js
import { DataTypes } from "sequelize";

export default function defineLibrarianApplication(sequelize) {
  return sequelize.define(
    "LibrarianApplication",
    {
      application_id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.BIGINT, allowNull: false },
      note: { type: DataTypes.STRING(500), allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "Pending" },
      submitted_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      reviewed_by: { type: DataTypes.BIGINT, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      review_reason: { type: DataTypes.STRING(500), allowNull: true },
      approved_role_code: { type: DataTypes.STRING(50), allowNull: true },
      employee_number: { type: DataTypes.STRING(50), allowNull: true },
    },
    { tableName: "librarian_applications", timestamps: false, underscored: true },
  );
}
