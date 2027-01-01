const { closeMongo, connectMongo } = require('../config/mongo');
const { closePostgres, syncPostgres, verifyPostgres } = require('../config/postgres');
require('../models/postgres');
const { seedDemoData } = require('../services/seedService');

async function main() {
  try {
    await connectMongo();
    await verifyPostgres();
    if (process.env.NODE_ENV !== 'production') {
      await syncPostgres();
    }
    const result = await seedDemoData();
    console.log('Synthetic demo data is ready:', JSON.stringify(result));
  } finally {
    await Promise.all([closeMongo(), closePostgres()]);
  }
}

main().catch((error) => {
  console.error('Demo seed failed:', error.message);
  process.exitCode = 1;
});
