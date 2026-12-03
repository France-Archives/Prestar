// Server/models/SystemSetting.js
import { DataTypes } from "sequelize";

export default function defineSystemSetting(sequelize) {
  return sequelize.define("SystemSetting", {
    key: { type: DataTypes.STRING(64), primaryKey: true },
    value: { type: DataTypes.INTEGER, allowNull: false },
    updated_by: { type: DataTypes.BIGINT, allowNull: true },
    updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, { tableName: "system_settings", timestamps: false });
}
