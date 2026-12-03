// Server/models/College.js
import { DataTypes } from "sequelize";

export default function defineCollege(sequelize) {
  return sequelize.define("College", {
    college_id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(150), allowNull: false, unique: true },
  }, { tableName: "colleges", timestamps: false });
}
