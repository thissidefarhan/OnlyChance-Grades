const crypto = require('node:crypto');
module.exports = hash => crypto.createHmac('sha256',process.env.JWT_SECRET)
  .update('session:'+hash).digest('hex');
