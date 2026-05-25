/**
 * socket/index.js — Singleton Socket.IO instance accessor.
 *
 * Usage:
 *   - Call initIO(io) once in server.js after creating the io instance.
 *   - Call getIO() anywhere in the app to emit events.
 */

let _io = null;

/**
 * Store the Socket.IO server instance.
 * Must be called once during server startup.
 */
const initIO = (io) => {
  _io = io;
};

/**
 * Retrieve the stored Socket.IO server instance.
 * Returns null if initIO() has not been called yet.
 */
const getIO = () => {
  if (!_io) {
    console.warn('[Socket] getIO() called before initIO(). Socket events will be skipped.');
    return null;
  }
  return _io;
};

module.exports = { initIO, getIO };
