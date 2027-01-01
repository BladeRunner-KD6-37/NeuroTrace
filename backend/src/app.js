const cors = require('cors');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const mongoose = require('mongoose');
const env = require('./config/env');
const { sequelize } = require('./config/postgres');
const { AppError, errorHandler } = require('./middleware/errorHandler');
const { sendSuccess } = require('./utils/response');
const authRoutes = require('./routes/authRoutes');
const entryRoutes = require('./routes/entryRoutes');
const scoreRoutes = require('./routes/scoreRoutes');
const explanationRoutes = require('./routes/explanationRoutes');
const reviewerRoutes = require('./routes/reviewerRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

app.use(helmet());
app.use(cors({ origin: env.CLIENT_ORIGIN }));
app.use(express.json({ limit: '100kb' }));
app.use(generalLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/entries', entryRoutes);
app.use('/api/scores', scoreRoutes);
app.use('/api/explanations', explanationRoutes);
app.use('/api/reviewer', reviewerRoutes);
app.use('/api/admin', adminRoutes);

app.get('/', (req, res) => {
  return sendSuccess(res, { message: 'NeuroTrace API is running!' });
});

app.get('/api/health', async (req, res) => {
  const [mongoResult, postgresResult] = await Promise.allSettled([
    (async () => {
      if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        throw new Error('MongoDB is not connected');
      }
      await mongoose.connection.db.admin().ping();
    })(),
    sequelize.authenticate(),
  ]);

  if (mongoResult.status === 'rejected' || postgresResult.status === 'rejected') {
    throw new AppError('DEPENDENCY_UNAVAILABLE', 'A required database is unavailable', 503);
  }

  return sendSuccess(res, {
    status: 'healthy',
    databases: { mongo: 'connected', postgres: 'connected' },
  });
});

app.use(errorHandler);

module.exports = app;
