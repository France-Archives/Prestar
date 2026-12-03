// Server/models/Course.js
import { DataTypes } from "sequelize";

export default function defineCourse(sequelize) {
  return sequelize.define("Course", {
    course_id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    college_id: { type: DataTypes.BIGINT, allowNull: false },
    name: { type: DataTypes.STRING(150), allowNull: false },
  }, { tableName: "courses", timestamps: false });
}
