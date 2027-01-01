const { DataTypes } = require('sequelize');
const { sequelize } = require('../../config/postgres');

const RiskScore = sequelize.define(
  'RiskScore',
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    userId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    category: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    score: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: {
        min: 0,
        max: 100,
      },
    },
    trend: {
      type: DataTypes.ENUM('rising', 'stable', 'falling'),
      allowNull: false,
    },
    contributingEntryIds: {
      type: DataTypes.ARRAY(DataTypes.STRING),
      defaultValue: [],
    },
    contributingFactors: {
      type: DataTypes.JSONB,
      defaultValue: {},
    },
    scoringVersion: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    computedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'risk_scores',
    timestamps: false,
    indexes: [{ fields: ['userId'] }],
  },
);

module.exports = RiskScore;
