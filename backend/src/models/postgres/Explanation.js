const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/postgres');

const Explanation = sequelize.define(
  'Explanation',
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    riskScoreId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: 'risk_scores',
        key: 'id',
      },
    },
    explanationText: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    llmModel: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    generatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'explanations',
    timestamps: false,
  },
);

module.exports = Explanation;
