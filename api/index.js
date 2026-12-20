module.exports = async function handler(req, res) {
  try {
    const { boot } = require('../backend/dist/boot.js');
    const app = await boot();
    return app(req, res);
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'API failed to start';
    const reason = raw.replace(/postgres(?:ql)?:\/\/\S+/gi, '[database]').slice(0, 180);
    console.error(reason);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'The shop could not start', reason }));
  }
};
