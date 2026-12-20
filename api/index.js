module.exports = async function handler(req, res) {
  try {
    const { boot } = require('../backend/dist/boot.js');
    const app = await boot();
    return app(req, res);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'API failed to start');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'The shop could not start' }));
  }
};
