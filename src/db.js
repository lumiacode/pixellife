const mongoose = require("mongoose");

// Fail database-dependent requests quickly instead of leaving Mongoose operations
// buffered while Atlas is unreachable. Set this before application models are loaded.
mongoose.set("bufferCommands", false);
mongoose.set("bufferTimeoutMS", 5000);

const CONNECT_OPTIONS = {
  serverSelectionTimeoutMS: 8000,
  connectTimeoutMS: 8000,
  socketTimeoutMS: 20000,
  maxPoolSize: 20,
  minPoolSize: 0,
};

let connectionAttempt = null;
let retryTimer = null;

function scheduleInitialRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connectDB().catch((error) => {
      console.error("MongoDB retry failed:", error.message);
    });
  }, 10000);
  if (typeof retryTimer.unref === "function") retryTimer.unref();
}

mongoose.connection.on("connected", () => {
  console.log("✅ MongoDB Atlas Connected");
});

mongoose.connection.on("disconnected", () => {
  console.error("⚠️ MongoDB disconnected; the driver will attempt to reconnect");
});

mongoose.connection.on("error", (error) => {
  console.error("MongoDB connection error:", error.message);
});

async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (connectionAttempt) return connectionAttempt;

  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("❌ MONGO_URI is missing; database-backed routes will return 503");
    scheduleInitialRetry();
    return null;
  }

  connectionAttempt = (async () => {
    try {
      await mongoose.connect(uri, CONNECT_OPTIONS);
      return mongoose.connection;
    } catch (error) {
      console.error("❌ Initial MongoDB connection failed:", error.message);
      // Keep the HTTP process alive for static pages and retry the initial
      // connection. Mongoose handles reconnects after a successful connection.
      scheduleInitialRetry();
      return null;
    } finally {
      connectionAttempt = null;
    }
  })();

  return connectionAttempt;
}

module.exports = connectDB;
