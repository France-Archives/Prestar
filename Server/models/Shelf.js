// Server/models/Shelf.js
import { DataTypes } from "sequelize";

export default function defineShelf(sequelize) {
  return sequelize.define("Shelf", {
    shelf_id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
  }, { tableName: "shelves", timestamps: true, createdAt: "created_at", updatedAt: "updated_at" });
}
