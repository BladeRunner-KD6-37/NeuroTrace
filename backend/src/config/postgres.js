const { Sequelize } = require('sequelize');
const env = require('./env');

const sequelize = new Sequelize(env.DATABASE_URL, {
  dialect: 'postgres',
  logging: false,
});

async function verifyPostgres() {
  try {
    await sequelize.authenticate();
    console.log('PostgreSQL connected.');
  } catch (error) {
    console.error('PostgreSQL connection failed:', error.message);
    throw error;
  }
}

async function syncPostgres() {
  await sequelize.sync();
  console.log('PostgreSQL models synchronized.');
}

async function closePostgres() {
  await sequelize.close();
}

module.exports = { closePostgres, sequelize, syncPostgres, verifyPostgres };
