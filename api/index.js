module.exports = async function handler(req, res) {
  const { boot } = require('../backend/dist/boot.js');
  const app = await boot();
  return app(req, res);
};
