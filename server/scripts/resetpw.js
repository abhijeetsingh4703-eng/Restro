const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

mongoose.connect('mongodb://127.0.0.1:27018/restro', { serverSelectionTimeoutMS: 3000 }).then(async () => {
  const hash = await bcrypt.hash('admin123', 10);
  const result = await mongoose.connection.db.collection('users').updateOne(
    { email: 'ex3@m.com' },
    { $set: { password: hash } }
  );
  if (result.modifiedCount > 0) {
    console.log('✅ Password for ex3@m.com reset to: admin123');
  } else {
    console.log('❌ User not found');
  }
  mongoose.disconnect();
}).catch(e => console.error('DB error:', e.message));
