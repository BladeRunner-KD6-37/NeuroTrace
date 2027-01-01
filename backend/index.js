const app = require('./src/app');
const env = require('./src/config/env');
const { closeMongo, connectMongo } = require('./src/config/mongo');
const { closePostgres, syncPostgres, verifyPostgres } = require('./src/config/postgres');
require('./src/models/postgres');

let server;
let shuttingDown = false;

async function startServer() {
  await connectMongo();
  await verifyPostgres();

  if (process.env.NODE_ENV === 'development') {
    await syncPostgres();
  }

  return new Promise((resolve, reject) => {
    server = app.listen(env.PORT, () => {
      console.log(`NeuroTrace API listening on port ${env.PORT}`);
      process.once('SIGINT', () => shutdown('SIGINT'));
      process.once('SIGTERM', () => shutdown('SIGTERM'));
      resolve(server);
    });
    server.once('error', reject);
  });
}

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received; shutting down gracefully.`);

  if (server) {
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      console.error('HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
  }

  const results = await Promise.allSettled([closeMongo(), closePostgres()]);
  results.forEach((result) => {
    if (result.status === 'rejected') {
      console.error('Database shutdown failed:', result.reason.message);
      process.exitCode = 1;
    }
  });

  console.log('Shutdown complete.');
}

startServer().catch(async (error) => {
  console.error('Server startup failed:', error.message);

  const results = await Promise.allSettled([closeMongo(), closePostgres()]);
  results.forEach((result) => {
    if (result.status === 'rejected') {
      console.error('Database cleanup failed:', result.reason.message);
    }
  });

  process.exitCode = 1;
});
