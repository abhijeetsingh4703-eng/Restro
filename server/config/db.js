const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

// Fixed port for the bundled MongoDB — same port = same data across restarts
const BUNDLED_MONGO_PORT = 27018;

const connectDB = async () => {
  // Try system MongoDB first (port 27017)
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/restro';
  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
    return;
  } catch (error) {
    console.log('System MongoDB not available, trying bundled MongoDB on port', BUNDLED_MONGO_PORT, '...');
  }

  // Try connecting to a previously started bundled MongoDB on the fixed port
  try {
    const conn = await mongoose.connect(`mongodb://127.0.0.1:${BUNDLED_MONGO_PORT}/restro`, {
      serverSelectionTimeoutMS: 2000,
    });
    console.log(`Reconnected to existing bundled MongoDB: ${conn.connection.host}`);
    return;
  } catch {
    // Not running yet — start it
  }

  // Start the bundled MongoDB with persistent storage on the fixed port
  try {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    const dbPath = path.join(__dirname, '..', 'data', 'db');

    // Ensure data directory exists
    if (!fs.existsSync(dbPath)) {
      fs.mkdirSync(dbPath, { recursive: true });
    }

    // Always clean up the lock file on startup — it is ALWAYS stale because
    // when Node.js exits (including nodemon restarts), the MongoDB child
    // process also exits, making any lock file left behind a stale artifact.
    // IMPORTANT: we ONLY delete the lock file, never the data directory.
    const lockFile = path.join(dbPath, 'mongod.lock');
    if (fs.existsSync(lockFile)) {
      try {
        fs.unlinkSync(lockFile);
        console.log('Cleaned up stale MongoDB lock file.');
      } catch (err) {
        // Could not delete — just log and continue. MongoDB will try WiredTiger recovery.
        console.log('Note: Could not remove lock file, will attempt MongoDB recovery:', err.message);
      }
    }

    const mongod = await MongoMemoryServer.create({
      instance: {
        port: BUNDLED_MONGO_PORT, // ← fixed port so reconnects work across restarts
        dbPath,                   // ← persistent data directory
        storageEngine: 'wiredTiger',
      },
    });

    const conn = await mongoose.connect(`mongodb://127.0.0.1:${BUNDLED_MONGO_PORT}/restro`);
    console.log(`Persistent MongoDB started on port ${BUNDLED_MONGO_PORT}: ${conn.connection.host}`);
    console.log(`Data stored at: ${dbPath}`);

    // Graceful shutdown
    const shutdown = async () => {
      await mongod.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (memError) {
    console.error('MongoDB connection failed:', memError.message);
    process.exit(1);
  }
};

module.exports = connectDB;
