const sequelize = require('../../config/postgres').sequelize;
const RiskScore = require('./RiskScore');
const Explanation = require('./Explanation');
const AuditLog = require('./AuditLog');

RiskScore.hasOne(Explanation, { foreignKey: 'riskScoreId' });
Explanation.belongsTo(RiskScore, { foreignKey: 'riskScoreId' });

module.exports = { AuditLog, Explanation, RiskScore, sequelize };
