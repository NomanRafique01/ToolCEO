const crypto = require('crypto');

const sessions = new Map();
const MAX_SESSIONS = 8;

function createSession(prepared) {
  const session = {
    id: crypto.randomUUID(),
    buffer: prepared.buffer,
    width: prepared.width,
    height: prepared.height,
    format: prepared.format,
    hasAlpha: prepared.hasAlpha,
    assets: [],
    nextSequence: 1,
    createdAt: Date.now(),
  };
  sessions.set(session.id, session);
  const ordered = [...sessions.values()].sort((a, b) => a.createdAt - b.createdAt);
  while (sessions.size > MAX_SESSIONS && ordered.length) {
    sessions.delete(ordered.shift().id);
  }
  return session;
}

function getSession(id) {
  return sessions.get(id) || null;
}

function deleteSession(id) {
  return sessions.delete(id);
}

module.exports = { createSession, getSession, deleteSession };
