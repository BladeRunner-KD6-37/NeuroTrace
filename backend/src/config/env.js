require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function parseUrl(name, value, protocols) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }

  if (!protocols.includes(url.protocol)) {
    throw new Error(`${name} must use ${protocols.join(' or ')}`);
  }

  return url;
}

const portValue = process.env.PORT || '5000';
const PORT = Number(portValue);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const MONGO_URI = required('MONGO_URI');
parseUrl('MONGO_URI', MONGO_URI, ['mongodb:', 'mongodb+srv:']);

const DATABASE_URL = required('DATABASE_URL');
parseUrl('DATABASE_URL', DATABASE_URL, ['postgres:', 'postgresql:']);

const JWT_SECRET = required('JWT_SECRET');
const JWT_REFRESH_SECRET = required('JWT_REFRESH_SECRET');
if (JWT_SECRET.length < 32 || JWT_REFRESH_SECRET.length < 32) {
  throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must each be at least 32 characters');
}

const LLM_BASE_URL = process.env.LLM_BASE_URL || 'https://api.openai.com/v1';
parseUrl('LLM_BASE_URL', LLM_BASE_URL, ['http:', 'https:']);

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const clientUrl = parseUrl('CLIENT_ORIGIN', CLIENT_ORIGIN, ['http:', 'https:']);
if (clientUrl.origin !== CLIENT_ORIGIN) {
  throw new Error('CLIENT_ORIGIN must be an origin without a path');
}

module.exports = Object.freeze({
  PORT,
  MONGO_URI,
  DATABASE_URL,
  JWT_SECRET,
  JWT_REFRESH_SECRET,
  LLM_API_KEY: process.env.LLM_API_KEY ? process.env.LLM_API_KEY.trim() : '',
  LLM_BASE_URL,
  LLM_MODEL: process.env.LLM_MODEL || 'gpt-4o-mini',
  SCORING_VERSION: process.env.SCORING_VERSION || 'v1.0-rules',
  CLIENT_ORIGIN,
});
