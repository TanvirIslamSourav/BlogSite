// quick smoke test
require('./memoryDb');
const mongoose = require('mongoose');
const User = mongoose.model('User', new mongoose.Schema({ username: String, email: String, password: String }));
(async () => {
  try {
    const u = new User({ username: 'x', email: '[email protected]', password: 'p' });
    await u.save();
    console.log('saved', JSON.stringify(u.toJSON()));
    const list = await User.find();
    console.log('found', list.length, JSON.stringify(list[0].toJSON()));
    process.exit(0);
  } catch (e) {
    console.error('ERR', e);
    process.exit(1);
  }
})();