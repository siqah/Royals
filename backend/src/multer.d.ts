declare module 'multer' {
  import type { RequestHandler } from 'express';

  interface Options {
    storage?: unknown;
    limits?: { fileSize?: number; files?: number };
  }

  interface Instance {
    single(fieldName: string): RequestHandler;
  }

  interface Multer {
    (options?: Options): Instance;
    memoryStorage(): unknown;
  }

  const multer: Multer;
  export default multer;
}
