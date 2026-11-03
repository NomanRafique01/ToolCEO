/**
 * Persists the fact that an update was detected so the interface can keep showing it
 * across app restarts. Kept separate from autoUpdater so that module stays disk-free.
 */
'use strict';

const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 1;

function stateFilePath() {
  return path.join(app.getPath('userData'), 'updater_state.json');
}

function read() {
  try {
    const record = JSON.parse(fs.readFileSync(stateFilePath(), 'utf8'));
    if (!record || record.schemaVersion !== SCHEMA_VERSION || !record.detectedVersion) return null;
    return record;
  } catch (_) {
    return null;
  }
}

function write(record) {
  try {
    fs.writeFileSync(stateFilePath(), JSON.stringify(record, null, 2), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

function clear() {
  try {
    fs.rmSync(stateFilePath(), { force: true });
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = { SCHEMA_VERSION, clear, read, write };
