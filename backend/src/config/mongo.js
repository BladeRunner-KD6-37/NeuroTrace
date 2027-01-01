const mongoose = require('mongoose');
const env = require('./env');

async function connectMongo() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('MongoDB connected.');
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
    throw error;
  }
}

async function closeMongo() {
  await mongoose.disconnect();
}

module.exports = { closeMongo, connectMongo };
