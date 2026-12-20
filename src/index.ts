import express from 'express';
import { boot } from '../backend/src/boot';

const app = express();

app.use((req, res, next) => {
  boot()
    .then((inner) => {
      inner(req, res, next);
    })
    .catch(next);
});

export default app;
