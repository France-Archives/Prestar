// Server/models/Permission.js
import { DataTypes } from "sequelize";

export default function definePermission(sequelize) {
  return sequelize.define("Permission", {
    permission_id: { type: DataTypes.SMALLINT, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(50), allowNull: false, unique: true },
    description: { type: DataTypes.STRING(255), allowNull: false },
  }, { tableName: "permissions", timestamps: false });
}
