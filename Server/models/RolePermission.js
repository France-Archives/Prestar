// Server/models/RolePermission.js
import { DataTypes } from "sequelize";

export default function defineRolePermission(sequelize) {
  return sequelize.define("RolePermission", {
    role_id: { type: DataTypes.INTEGER, primaryKey: true },
    permission_id: { type: DataTypes.SMALLINT, primaryKey: true },
  }, { tableName: "role_permissions", timestamps: false });
}
