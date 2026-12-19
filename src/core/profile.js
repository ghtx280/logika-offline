'use strict';
const crypto = require('node:crypto');

const ITERATIONS = 210000;

function sanitizeLogin(login) {
  return String(login || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
}

function hashPassword(password, saltHex, iterations = ITERATIONS) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256');
  return { salt: salt.toString('hex'), hash: hash.toString('hex'), iterations };
}

function createProfileRecord({ login, password, studentId = null, fullName = '', groupId = null, courseId = 1508 }) {
  const clean = sanitizeLogin(login);
  if (!clean) throw new Error('Порожній логін');
  if (!password) throw new Error('Порожній пароль');
  const h = hashPassword(password);
  return { login: clean, studentId, fullName, groupId, courseId,
    passwordSalt: h.salt, passwordHash: h.hash, passwordIterations: h.iterations,
    createdAt: new Date().toISOString() };
}

function verifyPassword(record, password) {
  if (!record || !record.passwordHash) return false;
  const h = hashPassword(password, record.passwordSalt, record.passwordIterations || ITERATIONS);
  const a = Buffer.from(h.hash, 'hex'); const b = Buffer.from(record.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { sanitizeLogin, hashPassword, createProfileRecord, verifyPassword, ITERATIONS };